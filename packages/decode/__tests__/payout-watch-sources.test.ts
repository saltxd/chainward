import { describe, expect, it } from 'vitest';
import { TRANSFER_TOPIC, addressTopic } from '../src/data-fetch.js';
import { growing, payoutWatchSource } from '../src/payout-watch-sources.js';
import type { WatchToken } from '../src/payout-watch.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const USDC: WatchToken = { address: a(0xd1), symbol: 'USDC', decimals: 6, usd: true };
const hex = (n: number) => `0x${n.toString(16)}`;
type Filter = { fromBlock: string; toBlock: string; address: string[]; topics: (string | string[] | null)[] };
type Pay = { from: string; to: string; block: number };

/** A chain with these payments and a block every two seconds. `widest` is the most blocks it answers at once. */
function chain(pays: Pay[], opts: { widest?: number; head?: number; down?: (method: string, call: number) => boolean; code?: string } = {}) {
  const asked: { url: string; method: string; from: number; to: number }[] = [];
  let calls = 0;
  const rpcCall = async (url: string, method: string, params: unknown[]): Promise<unknown> => {
    calls += 1;
    if (opts.down?.(method, calls)) throw new Error(`${method}: 503`);
    if (method === 'eth_blockNumber') return hex(opts.head ?? 100_000);
    if (method === 'eth_getBlockByNumber') return { timestamp: hex(1_000_000 + 2 * Number(params[0])) };
    if (method === 'eth_getCode') return opts.code ?? '0x';
    const f = params[0] as Filter;
    const [from, to] = [Number(f.fromBlock), Number(f.toBlock)];
    asked.push({ url, method, from, to });
    if (to - from + 1 > (opts.widest ?? 1e9)) throw new Error('eth_getLogs: limited to a range of fewer blocks');
    const match = (want: string | string[] | null | undefined, topic: string) => !want || [want].flat().includes(topic);
    return pays
      .filter((p) => p.block >= from && p.block <= to && match(f.topics[1], addressTopic(p.from)) && match(f.topics[2], addressTopic(p.to)))
      .map((p, i) => ({ address: USDC.address, topics: [TRANSFER_TOPIC, addressTopic(p.from), addressTopic(p.to)], data: hex(5_000_000), blockNumber: hex(p.block), transactionHash: `0x${p.block}${i}`, logIndex: hex(i) }));
  };
  return { asked, source: payoutWatchSource({ rpcs: [{ url: 'one', logChunkBlocks: 1_000 }, { url: 'two', logChunkBlocks: 1_000 }], rpcCall, pause: async () => {} }) };
}

describe('sentBy', () => {
  it('reads every block once, in order, and dates each payment', async () => {
    const { source, asked } = chain([{ from: a(1), to: a(9), block: 10 }, { from: a(2), to: a(9), block: 2_400 }, { from: a(77), to: a(9), block: 11 }]);
    const sent = await source.sentBy([a(1), a(2)], [USDC], 10, 2_500);
    expect(sent.map((t) => [t.from, t.block, t.at])).toEqual([[a(1), 10, 1_000_020], [a(2), 2_400, 1_004_800]]);
    const spans = asked.map((x) => [x.from, x.to]).sort((x, y) => x[0]! - y[0]!);
    expect([spans[0]![0], spans.at(-1)![1]]).toEqual([10, 2_500]);
    spans.slice(1).forEach((s, i) => expect(s[0]).toBe(spans[i]![1]! + 1));
  });

  it('asks about a long list in parts and misses nobody', async () => {
    const wallets = Array.from({ length: 2_300 }, (_, i) => a(i + 1));
    const { source, asked } = chain([1, 1_000, 1_001, 2_300].map((i) => ({ from: a(i), to: a(9_999), block: 50 })));
    expect(await source.sentBy(wallets, [USDC], 1, 100)).toHaveLength(4);
    expect(asked).toHaveLength(3);
  });

  it('halves a range the node finds too wide, and still reads all of it', async () => {
    const pays = [1, 249, 250, 251, 500, 777, 1_000].map((block) => ({ from: a(1), to: a(9), block }));
    const { source } = chain(pays, { widest: 130 });
    expect((await source.sentBy([a(1)], [USDC], 1, 1_000)).map((t) => t.block)).toEqual([1, 249, 250, 251, 500, 777, 1_000]);
  });

  it('goes to the next node when one fails, and throws rather than leave a hole', async () => {
    const flaky = chain([{ from: a(1), to: a(9), block: 5 }], { down: (method, call) => method === 'eth_getLogs' && call === 1 });
    expect(await flaky.source.sentBy([a(1)], [USDC], 1, 10)).toHaveLength(1);
    const dead = chain([], { down: (method) => method === 'eth_getLogs' });
    await expect(dead.source.sentBy([a(1)], [USDC], 1, 10)).rejects.toThrow('503');
  });
});

it('finds the first block at or after a moment', async () => {
  const { source } = chain([]);
  expect(await source.blockAt(1_000_000 + 2 * 4_321)).toBe(4_321);
  expect(await source.blockAt(1_000_000 + 2 * 4_321 - 1)).toBe(4_321);
});

const gathering = (first: number, last: number) => ({
  to: a(9),
  wallets: [1, 2, 3, 4, 5].map(a),
  transfers: [first, last].map((block) => ({ from: a(1), to: a(9), token: USDC.address, raw: '5000000', tx: '0x1', logIndex: 0, block, at: 1_000_000 + 2 * block })),
});

it('counts the others who paid an address, each once, and leaves the listed wallets out', async () => {
  const pays = [1, 2, 50, 51, 51].map((from, i) => ({ from: a(from), to: a(9), block: i + 1 }));
  const g = gathering(3, 4);
  const listed = new Set([1, 2, 3, 4, 5].map(a));
  const ask = (code?: string) => chain(pays, { code }).source.destination(g, listed, [USDC], 60, 100);
  expect(await ask()).toEqual({ isContract: false, otherSenders: 2 });
  expect((await ask('0x6080')).isContract).toBe(true);
  // A wallet that delegates to code (EIP-7702) is still a person's wallet.
  expect((await ask(`0xef0100${'11'.repeat(20)}`)).isContract).toBe(false);
});

it('looks an hour to each side of the payments, not past the end, and not at other hours', async () => {
  const others = [8_199, 8_200, 10_000, 11_800, 11_801].map((block, i) => ({ from: a(60 + i), to: a(9), block }));
  const look = (end: number) => chain(others).source.destination(gathering(10_000, 10_000), new Set(), [USDC], 3_600, end);
  expect((await look(100_000)).otherSenders).toBe(3);
  expect((await look(10_500)).otherSenders).toBe(2);
});

it('stops at the first slice of a busy address', async () => {
  const busy = Array.from({ length: 50 }, (_, i) => ({ from: a(100 + i), to: a(9), block: 5_000 + i }));
  const { source, asked } = chain(busy);
  expect((await source.destination(gathering(5_000, 9_000), new Set(), [USDC], 3_600, 90_000)).otherSenders).toBe(50);
  expect(asked).toHaveLength(1);
});

it('covers every block once with ranges that grow to the widest', () => {
  const ranges = growing(10, 5_000, 1_000);
  expect(ranges.map((x) => x.to - x.from + 1)).toEqual([200, 600, 1_000, 1_000, 1_000, 1_000, 191]);
  ranges.slice(1).forEach((x, i) => expect(x.from).toBe(ranges[i]!.to + 1));
  expect([ranges[0]!.from, ranges.at(-1)!.to]).toEqual([10, 5_000]);
  expect(growing(10, 9, 1_000)).toEqual([]);
});
