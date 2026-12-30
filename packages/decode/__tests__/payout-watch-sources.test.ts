import { describe, expect, it } from 'vitest';
import { TRANSFER_TOPIC, addressTopic } from '../src/data-fetch.js';
import { QUICK_GAP_MS, SLOW_GAP_MS, STALE_HEAD_SEC, TIP_LAG_SEC, growing, payoutWatchSource } from '../src/payout-watch-sources.js';
import type { WatchToken } from '../src/payout-watch.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const USDC: WatchToken = { address: a(0xd1), symbol: 'USDC', decimals: 6, usd: true };
const hex = (n: number) => `0x${n.toString(16)}`;
type Filter = { fromBlock: string; toBlock: string; address: string[]; topics: (string | string[] | null)[] };
type Pay = { from: string; to: string; block: number };

interface ChainOptions {
  /** The most blocks it answers at once. */
  widest?: number;
  head?: number;
  down?: (method: string, call: number, url: string) => string | false;
  code?: string;
  /** Unix seconds of a block; every two seconds when not given. */
  time?: (block: number) => number;
  /** Logs come without their time. */
  undated?: boolean;
  senders?: number;
}

/** A chain with these payments, behind two nodes. Time only passes when something waits. */
function chain(pays: Pay[], opts: ChainOptions = {}) {
  const time = opts.time ?? ((block) => 1_000_000 + 2 * block);
  const head = opts.head ?? 100_000;
  const asked: { url: string; method: string; from: number; to: number; at: number }[] = [];
  let calls = 0;
  let clock = time(head) * 1000;
  const rpcCall = async (url: string, method: string, params: unknown[]): Promise<unknown> => {
    calls += 1;
    const f = params[0] as Filter;
    const [from, to] = method === 'eth_getLogs' ? [Number(f.fromBlock), Number(f.toBlock)] : [0, 0];
    asked.push({ url, method, from, to, at: clock });
    const why = opts.down?.(method, calls, url);
    if (why) throw new Error(`${method}: ${why}`);
    if (method === 'eth_getBlockByNumber') {
      const block = params[0] === 'latest' ? head : Number(params[0]);
      return { number: hex(block), timestamp: hex(Math.floor(time(block))) };
    }
    if (method === 'eth_getCode') return opts.code ?? '0x';
    if (to - from + 1 > (opts.widest ?? 1e9)) throw new Error('eth_getLogs: limited to a range of fewer blocks');
    const match = (want: string | string[] | null | undefined, topic: string) => !want || [want].flat().includes(topic);
    return pays
      .filter((p) => p.block >= from && p.block <= to && match(f.topics[1], addressTopic(p.from)) && match(f.topics[2], addressTopic(p.to)))
      .map((p, i) => ({
        address: USDC.address,
        topics: [TRANSFER_TOPIC, addressTopic(p.from), addressTopic(p.to)],
        data: hex(5_000_000),
        blockNumber: hex(p.block),
        transactionHash: `0x${p.block}${i}`,
        logIndex: hex(i),
        ...(opts.undated ? {} : { blockTimestamp: hex(Math.floor(time(p.block))) }),
      }));
  };
  const nodes = ['https://one.test', 'https://two.test'].map((url) => ({ url, logChunkBlocks: 1_000, senders: opts.senders ?? 1_000 }));
  const source = payoutWatchSource({
    nodes,
    rpcCall,
    now: () => clock,
    pause: async (ms) => {
      clock += ms;
    },
  });
  return { asked, logs: () => asked.filter((x) => x.method === 'eth_getLogs'), source, clock: () => clock };
}

describe('sentBy', () => {
  it('reads every block once, in order, and dates each payment', async () => {
    const { source, logs } = chain([{ from: a(1), to: a(9), block: 10 }, { from: a(2), to: a(9), block: 2_400 }, { from: a(77), to: a(9), block: 11 }]);
    const sent = await source.sentBy([a(1), a(2)], [USDC], 10, 2_500);
    expect(sent.map((t) => [t.from, t.block, t.at])).toEqual([[a(1), 10, 1_000_020], [a(2), 2_400, 1_004_800]]);
    const spans = logs().map((x) => [x.from, x.to]).sort((x, y) => x[0]! - y[0]!);
    expect([spans[0]![0], spans.at(-1)![1]]).toEqual([10, 2_500]);
    spans.slice(1).forEach((s, i) => expect(s[0]).toBe(spans[i]![1]! + 1));
  });

  it('asks about a long list in parts and misses nobody', async () => {
    const wallets = Array.from({ length: 2_300 }, (_, i) => a(i + 1));
    const { source, logs } = chain([1, 1_000, 1_001, 2_300].map((i) => ({ from: a(i), to: a(9_999), block: 50 })));
    expect(await source.sentBy(wallets, [USDC], 1, 100)).toHaveLength(4);
    expect(logs()).toHaveLength(3);
  });

  it('halves a range the node finds too wide, and still reads all of it', async () => {
    const pays = [1, 249, 250, 251, 500, 777, 1_000].map((block) => ({ from: a(1), to: a(9), block }));
    const { source } = chain(pays, { widest: 130 });
    expect((await source.sentBy([a(1)], [USDC], 1, 1_000)).map((t) => t.block)).toEqual([1, 249, 250, 251, 500, 777, 1_000]);
  });

  it('goes to the next node when one fails, and throws rather than leave a hole', async () => {
    const flaky = chain([{ from: a(1), to: a(9), block: 5 }], { down: (method, call) => method === 'eth_getLogs' && call === 1 && '503' });
    expect(await flaky.source.sentBy([a(1)], [USDC], 1, 10)).toHaveLength(1);
    const dead = chain([], { down: (method) => method === 'eth_getLogs' && '503' });
    await expect(dead.source.sentBy([a(1)], [USDC], 1, 10)).rejects.toThrow('503');
  });
});

it('asks a node for the time of a payment that came without one', async () => {
  const { source } = chain([{ from: a(1), to: a(9), block: 321 }], { undated: true });
  expect((await source.sentBy([a(1)], [USDC], 1, 500))[0]!.at).toBe(1_000_642);
});

describe('free nodes that give out', () => {
  it('leaves a node that says "too many requests" alone, and the other one carries on', async () => {
    const pays = Array.from({ length: 20 }, (_, i) => ({ from: a(1), to: a(9), block: i * 1_000 + 5 }));
    const { source, logs } = chain(pays, { down: (method, _call, url) => method === 'eth_getLogs' && url.includes('one') && '429' });
    expect(await source.sentBy([a(1)], [USDC], 1, 20_000)).toHaveLength(20);
    // The three ranges read at once each found out; then nobody asked again for a minute.
    expect(logs().filter((x) => x.url.includes('one')).length).toBeLessThanOrEqual(3);
  });

  it('asks slowly once a catch-up gets long, and quickly when it is short', async () => {
    const { source, logs } = chain([]);
    await source.sentBy([a(1)], [USDC], 1, 400_000);
    const at = logs().map((x) => x.at).sort((x, y) => x - y);
    expect(at).toHaveLength(400);
    const minutes = (at.at(-1)! - at[0]!) / 60_000;
    expect(400 / minutes).toBeLessThan(120);
    const short = chain([]);
    const begin = short.clock();
    await short.source.sentBy([a(1)], [USDC], 1, 5_000);
    expect(short.clock() - begin).toBeLessThanOrEqual(5 * QUICK_GAP_MS);
    expect(SLOW_GAP_MS).toBeGreaterThan(QUICK_GAP_MS);
  });

  it('keeps to the pace a node asks for', async () => {
    const at: number[] = [];
    let clock = 0;
    const source = payoutWatchSource({
      nodes: [{ url: 'https://slow.test', logChunkBlocks: 1_000, senders: 1_000, gapMs: 2_000 }],
      rpcCall: async () => {
        at.push(clock);
        return [];
      },
      now: () => clock,
      pause: async (ms) => {
        clock += ms;
      },
    });
    await source.sentBy([a(1)], [USDC], 1, 10_000);
    expect(at).toHaveLength(10);
    expect(clock).toBeGreaterThanOrEqual(9 * 2_000);
  });

  it('gives up in minutes, not never, when every node refuses', async () => {
    const dead = chain([], { down: () => '429' });
    const begin = dead.clock();
    await expect(dead.source.tip()).rejects.toThrow('429');
    expect(dead.clock() - begin).toBeLessThan(5 * 60_000);
  });
});

describe('tip', () => {
  it('stays two minutes behind, whatever the block time is', async () => {
    for (const seconds of [2, 0.45, 0.2, 0.05]) {
      const { source } = chain([], { head: 1_000_000, time: (b) => 1_000_000 + b * seconds });
      const tip = await source.tip();
      const behind = (1_000_000 - tip.block) * seconds;
      expect(behind, `${seconds} s`).toBeGreaterThanOrEqual(119);
      expect(behind, `${seconds} s`).toBeLessThanOrEqual(185);
      expect(tip.secondsPerBlock).toBeCloseTo(seconds, 2);
    }
  });

  it('is still two minutes behind when blocks just got faster', async () => {
    // Two seconds a block until 100 blocks ago, 0.2 since: the average alone would stop too close to the newest block.
    const { source } = chain([], { head: 100_000, time: (b) => (b <= 99_900 ? 1_000_000 + 2 * b : 1_000_000 + 2 * 99_900 + 0.2 * (b - 99_900)) });
    const tip = await source.tip();
    expect(1_000_000 + 2 * 99_900 + 20 - tip.at).toBeGreaterThanOrEqual(TIP_LAG_SEC);
  });

  it('does not take the word of a node that stopped following the chain', async () => {
    const { source } = chain([], { time: (b) => 1_000_000 + 2 * b });
    expect((await source.tip()).block).toBe(100_000 - 60);
    const stuck = payoutWatchSource({
      nodes: [{ url: 'https://one.test', logChunkBlocks: 1_000, senders: 1_000 }],
      rpcCall: async () => ({ number: hex(5_000), timestamp: hex(1_000_000) }),
      now: () => (1_000_000 + STALE_HEAD_SEC + 60) * 1000,
      pause: async () => {},
    });
    await expect(stuck.tip()).rejects.toThrow('newest block is 6 minutes old');
  });
});

describe('blockAt', () => {
  it('finds the first block at or after a moment', async () => {
    const { source } = chain([]);
    expect(await source.blockAt(1_000_000 + 2 * 4_321)).toBe(4_321);
    expect(await source.blockAt(1_000_000 + 2 * 4_321 - 1)).toBe(4_321);
    expect(await source.blockAt(5)).toBe(1);
    expect(await source.blockAt(9_999_999)).toBe(100_000);
  });

  it('finds it across a change of block time, and among blocks of the same second, in few questions', async () => {
    const at = (b: number) => (b <= 50_000_000 ? 1_000_000 + 2 * b : 101_000_000 + 0.2 * (b - 50_000_000));
    for (const want of [3, 12_345_678, 49_999_999, 50_000_005, 61_234_565]) {
      const { source, asked } = chain([], { head: 70_000_000, time: at });
      const found = await source.blockAt(Math.floor(at(want)));
      expect(Math.floor(at(found))).toBe(Math.floor(at(want)));
      expect(Math.floor(at(found - 1))).toBeLessThan(Math.floor(at(want)));
      expect(asked.length, String(want)).toBeLessThan(40);
    }
  });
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
  const { source, logs } = chain(busy);
  expect((await source.destination(gathering(5_000, 9_000), new Set(), [USDC], 3_600, 90_000)).otherSenders).toBe(50);
  expect(logs()).toHaveLength(1);
});

it('covers every block once with ranges that grow to the widest', () => {
  const ranges = growing(10, 5_000, 1_000);
  expect(ranges.map((x) => x.to - x.from + 1)).toEqual([200, 600, 1_000, 1_000, 1_000, 1_000, 191]);
  ranges.slice(1).forEach((x, i) => expect(x.from).toBe(ranges[i]!.to + 1));
  expect([ranges[0]!.from, ranges.at(-1)!.to]).toEqual([10, 5_000]);
  expect(growing(10, 9, 1_000)).toEqual([]);
});
