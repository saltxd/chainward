import { describe, expect, it } from 'vitest';
import { parsePayoutList } from '../src/payout-screen.js';
import {
  advance,
  amountText,
  countable,
  duration,
  findGatherings,
  follow,
  renderPayoutWatch,
  verdict,
  type Destination,
  type GoBetween,
  type WatchState,
  type WatchToken,
  type WatchTransfer,
} from '../src/payout-watch.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const COLLECTOR = a(0xc0);
const USDC: WatchToken = { address: a(0xd1), symbol: 'USDC', decimals: 6, usd: true };
const USDT: WatchToken = { address: a(0xd2), symbol: 'USDT', decimals: 18, usd: true };
const PTS: WatchToken = { address: a(0xd3), symbol: 'PTS', decimals: 18, usd: false };
const T0 = 1_790_000_000;

let n = 0;
function pay(from: number, at: number, opts: { to?: string; raw?: string; token?: WatchToken } = {}): WatchTransfer {
  n += 1;
  return { from: a(from), to: opts.to ?? COLLECTOR, token: (opts.token ?? USDC).address, raw: opts.raw ?? '10000000', tx: `0x${n.toString(16).padStart(64, '0')}`, logIndex: 0, block: at, at: T0 + at };
}
const listed = new Set(Array.from({ length: 30 }, (_, i) => a(i + 1)));
const rule = { windowSec: 3600, minWallets: 5 };
const many = (count: number, start = 0, gap = 10) => Array.from({ length: count }, (_, i) => pay(i + 1, start + i * gap));

describe('findGatherings', () => {
  it('finds listed wallets that paid one address inside the window', () => {
    const [g, ...rest] = findGatherings(many(5), listed, rule);
    expect(rest).toEqual([]);
    expect(g).toMatchObject({ to: COLLECTOR, wallets: [1, 2, 3, 4, 5].map(a) });
  });

  it('needs different wallets: one wallet paying five times is not five', () => {
    expect(findGatherings(Array.from({ length: 5 }, (_, i) => pay(1, i)), listed, rule)).toEqual([]);
    expect(findGatherings(many(4), listed, rule)).toEqual([]);
  });

  it('leaves out wallets that came at other times', () => {
    const spread = Array.from({ length: 5 }, (_, i) => pay(i + 1, i * 3000));
    expect(findGatherings(spread, listed, rule)).toEqual([]);
    const [g] = findGatherings([...many(5), pay(9, 90_000)], listed, rule);
    expect(g!.wallets).not.toContain(a(9));
  });

  it('counts the window from the first payment to the last, both included', () => {
    const edge = [...many(4, 0, 1), pay(5, 3600)];
    expect(findGatherings(edge, listed, rule)).toHaveLength(1);
    expect(findGatherings([...many(4, 0, 1), pay(5, 3604)], listed, rule)).toEqual([]);
  });

  it('reports a cash-out that takes longer than the window as one', () => {
    const found = findGatherings(many(20, 0, 600), listed, rule);
    expect(found).toHaveLength(1);
    expect(found[0]!.wallets).toHaveLength(20);
  });

  it('reports two cash-outs days apart as two', () => {
    expect(findGatherings([...many(5), ...many(6, 200_000)], listed, rule).map((g) => g.wallets.length)).toEqual([6, 5]);
  });

  it('ignores senders not on the list, addresses told to ignore, and payments to oneself', () => {
    expect(findGatherings(Array.from({ length: 5 }, (_, i) => pay(100 + i, i)), listed, rule)).toEqual([]);
    expect(findGatherings(many(5), listed, { ...rule, ignore: new Set([COLLECTOR]) })).toEqual([]);
    const [g] = findGatherings([...many(5).map((t) => ({ ...t, to: a(1) }))], listed, { ...rule, minWallets: 4 });
    expect(g!.wallets).toEqual([2, 3, 4, 5].map(a));
  });

  it('counts a payment that was read twice once', () => {
    const once = many(5);
    expect(findGatherings([...once, ...once], listed, rule)[0]!.transfers).toHaveLength(5);
  });
});

it('skips dollar payments under $1, as the list check does, but no other token by size', () => {
  const rows = [pay(1, 0, { raw: '999999' }), pay(2, 0, { raw: '1000000' }), pay(3, 0, { token: USDT, raw: '999999999999999999' }), pay(4, 0, { token: PTS, raw: '1' }), pay(5, 0, { token: PTS, raw: '0' })];
  expect(countable(rows, [USDC, USDT, PTS]).map((t) => t.from)).toEqual([2, 4].map(a));
});

describe('follow', () => {
  const between = (i: number) => a(0x500 + i);
  /** Everything other wallets sent, on a chain with a block a second. */
  const run = (sent: WatchTransfer[], others: WatchTransfer[], opts: { known?: GoBetween[]; at?: number; ignore?: string[] } = {}) => {
    const at = opts.at ?? 1_000;
    const asked: string[][] = [];
    const sentBy = async (addresses: string[], from: number) => {
      asked.push(addresses);
      return others.filter((t) => addresses.includes(t.from) && t.block >= from && t.block <= at);
    };
    return follow(opts.known ?? [], sent, { listed, ignore: new Set(opts.ignore), to: { block: at, at: T0 + at }, blocksAMinute: 60, sentBy }).then((r) => ({ ...r, asked }));
  };
  const toOwn = (count: number, start = 0) => Array.from({ length: count }, (_, i) => pay(i + 1, start + i, { to: between(i + 1) }));
  const passOn = (count: number, start: number) => Array.from({ length: count }, (_, i) => pay(0x501 + i, start + i));

  it('finds wallets that each went through one of their own', async () => {
    const sent = toOwn(5);
    const { onward } = await run(sent, passOn(5, 100));
    expect(findGatherings(sent, listed, rule)).toEqual([]);
    const [g] = findGatherings([...sent, ...onward], listed, rule);
    expect(g).toMatchObject({ to: COLLECTOR, wallets: [1, 2, 3, 4, 5].map(a) });
    expect(g!.transfers[0]).toMatchObject({ from: between(1), by: a(1), byTx: sent[0]!.tx });
  });

  it('counts a wallet once when it paid both directly and through another', async () => {
    const sent = [...toOwn(4), pay(1, 50)];
    const { onward } = await run(sent, passOn(4, 100));
    expect(findGatherings([...sent, ...onward], listed, rule)).toEqual([]);
  });

  it('does not count what an address sent before it was paid', async () => {
    expect((await run(toOwn(5, 500), passOn(5, 100))).onward).toEqual([]);
  });

  it('keeps following into the next look, for a day', async () => {
    const one = await run(toOwn(5), []);
    expect(one.onward).toEqual([]);
    expect((await run([], passOn(5, 2_000), { known: one.between, at: 3_000 })).onward).toHaveLength(5);
    const late = await run([], passOn(5, 100_000), { known: one.between, at: 101_000 });
    expect([late.onward, late.between, late.asked]).toEqual([[], [], []]);
  });

  it('follows nobody that two listed wallets paid, also when the second came later', async () => {
    const shop = between(1);
    const both = await run([pay(1, 0, { to: shop }), pay(2, 1, { to: shop })], [pay(0x501, 50)]);
    expect([both.onward, both.asked]).toEqual([[], []]);
    const one = await run([pay(1, 0, { to: shop })], []);
    const two = await run([pay(2, 1_500, { to: shop })], [pay(0x501, 1_600)], { known: one.between, at: 2_000 });
    expect([two.onward, two.asked]).toEqual([[], []]);
    // It stays nobody's go-between when only the first wallet pays it again.
    expect((await run([pay(1, 2_100, { to: shop })], [pay(0x501, 2_200)], { known: two.between, at: 2_500 })).onward).toEqual([]);
  });

  it('leaves out an address that pays many, and reads no more of one that never stops', async () => {
    const shop = Array.from({ length: 11 }, (_, i) => pay(0x501, 100 + i, { to: a(0x900 + i) }));
    expect((await run(toOwn(1), shop)).onward).toEqual([]);
    const pool = Array.from({ length: 30 }, (_, i) => pay(0x501, 950 + i));
    const { onward, asked } = await run(toOwn(2), [...pool, pay(0x502, 200)]);
    expect(onward.map((t) => t.by)).toEqual([a(2)]);
    expect(asked.at(-1)).toEqual([between(2)]);
  });

  it('does not follow listed wallets or addresses told to ignore', async () => {
    const sent = [pay(1, 0, { to: a(2) }), pay(3, 0, { to: between(3) })];
    expect((await run(sent, [pay(2, 5), pay(0x503, 5)], { ignore: [between(3)] })).asked).toEqual([]);
  });
});

describe('advance', () => {
  const start: WatchState = { from: { block: 0, at: T0 }, to: { block: -1, at: T0 }, transfers: [], findings: [] };
  const own: Destination = { isContract: false, otherSenders: 0 };
  const go = (state: WatchState, sent: WatchTransfer[], at: number, d: Destination | Error = own) => {
    const asked: string[] = [];
    const destinations = async (gatherings: { to: string }[]) => {
      asked.push(...gatherings.map((g) => g.to));
      if (d instanceof Error) throw d;
      return gatherings.map(() => d);
    };
    return advance(state, sent, { block: at, at: T0 + at }, { listed, ...rule, ignore: new Set(), destinations }).then((r) => ({ ...r, asked }));
  };

  it('says a finding once, and again only when more wallets joined', async () => {
    const one = await go(start, many(5), 100);
    expect(one.fresh.map((f) => [f.kind, f.wallets.length])).toEqual([['suspected', 5]]);
    const two = await go(one.state, [], 200);
    expect(two.fresh).toEqual([]);
    expect(two.asked).toEqual([]);
    const three = await go(two.state, [pay(6, 250)], 300);
    expect(three.fresh.map((f) => f.wallets.length)).toEqual([6]);
    expect(three.state.findings).toHaveLength(1);
  });

  it('joins a cash-out that straddles two runs', async () => {
    const one = await go(start, many(3), 100);
    expect(one.fresh).toEqual([]);
    const two = await go(one.state, [pay(4, 150), pay(5, 160)], 200);
    expect(two.fresh[0]!.wallets).toHaveLength(5);
  });

  it('keeps an old finding, and forgets payments nothing needs', async () => {
    const one = await go(start, [...many(5), pay(20, 0, { to: a(0xee) })], 100);
    const two = await go(one.state, [], 500_000);
    expect(two.state.findings.map((f) => f.wallets.length)).toEqual([5]);
    expect(two.state.transfers.map((t) => t.to)).not.toContain(a(0xee));
  });

  it('does not flag an address at least as many others paid, and judges it once', async () => {
    const one = await go(start, many(5), 100, { isContract: false, otherSenders: 5 });
    expect(one.fresh).toEqual([]);
    expect(one.state.findings.map((f) => f.kind)).toEqual(['shared']);
    const two = await go(one.state, many(9, 150), 300);
    expect([two.fresh, two.asked]).toEqual([[], []]);
    expect((await go(start, many(5), 100, { isContract: false, otherSenders: 4 })).fresh).toHaveLength(1);
  });

  it('gives one address one answer, whatever hour it was paid', async () => {
    const sent = [...many(6), ...many(5, 50_000)];
    const r = await advance(start, sent, { block: 60_000, at: T0 + 60_000 }, { listed, ...rule, ignore: new Set(), destinations: async (gs) => gs.map((_, i) => ({ isContract: false, otherSenders: i === 0 ? 0 : 5 })) });
    expect(r.fresh).toEqual([]);
    expect(r.state.findings.map((f) => f.kind)).toEqual(['shared']);
  });

  it('never calls a contract suspected, and brings it up once', async () => {
    const one = await go(start, many(5), 100, { isContract: true, otherSenders: 0 });
    expect(one.fresh.map((f) => f.kind)).toEqual(['contract']);
    const two = await go(one.state, many(9, 150), 300, { isContract: true, otherSenders: 0 });
    expect(two.fresh).toEqual([]);
  });

  it('says so when the address could not be checked, and checks again next time', async () => {
    const one = await go(start, many(5), 100, new Error('busy'));
    expect(one.fresh.map((f) => f.kind)).toEqual(['unchecked']);
    const two = await go(one.state, [], 200);
    expect(two.fresh.map((f) => f.kind)).toEqual(['suspected']);
    expect(two.state.findings.map((f) => f.kind)).toEqual(['suspected']);
    // It was told, so it is also told that it was nothing.
    const cleared = await go(one.state, [], 200, { isContract: false, otherSenders: 9 });
    expect(cleared.fresh.map((f) => f.kind)).toEqual(['shared']);
    expect((await go(cleared.state, [], 300)).fresh).toEqual([]);
  });
});

describe('words', () => {
  const g = { to: COLLECTOR, wallets: [1, 2, 3, 4, 5].map(a), transfers: many(5) };
  const say = (kind: 'suspected' | 'contract' | 'shared' | 'unchecked') => verdict({ ...g, kind, destination: { isContract: false, otherSenders: 7 } }, 1200, [USDC]);

  it('gives the wallets, the dollars and the time in one line, and no certainty', () => {
    expect(say('suspected')).toBe('5 of the 1,200 wallets on the list sent $50.00 to one address within 40 seconds. Suspected: one owner is emptying them.');
    expect(say('shared')).toContain('links nobody');
    for (const kind of ['contract', 'shared', 'unchecked'] as const) expect(say(kind), kind).not.toMatch(/suspected/i);
  });

  it('says when the money went through another wallet', () => {
    const via = (n: number) => verdict({ ...g, transfers: g.transfers.map((t, i) => (i < n ? { ...t, from: a(0x500 + i), by: t.from, byTx: '0xfeed' } : t)), kind: 'suspected', destination: null }, 1200, [USDC]);
    expect(via(5)).toContain('to one address within 40 seconds, each through another wallet. Suspected');
    expect(via(2)).toContain('within 40 seconds, 2 of them through another wallet. Suspected');
  });

  it('adds up dollar tokens of different sizes, and keeps other tokens apart', () => {
    expect(amountText([pay(1, 0), pay(2, 0, { token: USDT, raw: '2500000000000000000' }), pay(3, 0, { token: PTS, raw: '1200000000000000000000' })], [USDC, USDT, PTS])).toBe('$12.50 and 1,200.00 PTS');
  });

  it('says times the way people do', () => {
    expect([1, 98, 125, 3600, 7200, 90_000].map(duration)).toEqual(['1 second', '98 seconds', '2 minutes', '60 minutes', '2 hours', '25 hours']);
  });

  it('puts what the list pays the wallets in the report, as at risk and never as saved', () => {
    const list = parsePayoutList([1, 2, 3, 4, 5, 6].map((i) => `${a(i)},100`).join('\n'));
    const report = { chain: { name: 'Base', txUrl: (t: string) => `tx/${t}`, addressUrl: (x: string) => `address/${x}` }, list, tokens: [USDC], from: { block: 0, at: T0 }, to: { block: 9, at: T0 + 9 }, windowMin: 60, minWallets: 5 };
    const md = renderPayoutWatch({ ...report, findings: [{ ...g, kind: 'suspected', destination: { isContract: false, otherSenders: 0 } }] });
    expect(md).toContain('The list pays these wallets 500.00 in all. That is the amount at risk.');
    expect(md).toContain(`(tx/${g.transfers[0]!.tx})`);
    expect(md).not.toMatch(/saved|—/);
    const through = renderPayoutWatch({ ...report, findings: [{ ...g, transfers: g.transfers.map((t) => ({ ...t, from: a(0x501), by: a(1), byTx: '0xfeed' })), kind: 'suspected', destination: { isContract: false, otherSenders: 0 } }] });
    expect(through).toContain(`| ${a(1)} through ${a(0x501)} | $10.00 | [0xfeed…](tx/0xfeed), then [`);
    expect(renderPayoutWatch({ ...report, findings: [] })).toContain('No 5 wallets on the list sent to the same address within 60 minutes of each other.');
  });
});
