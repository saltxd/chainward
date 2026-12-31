import { afterEach, describe, expect, it, vi } from 'vitest';
import { pacedLookups, payoutLookSource } from '../src/payout-look-sources.js';
import { payoutScreenSource } from '../src/payout-screen-sources.js';
import { SELLER_STABLECOINS, alchemyAssetTransfers } from '../src/seller-demand.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const WALLET = a(1);

type Row = { category: 'external' | 'erc20'; from: string; value: number; hash: string; blockNum: string };
const row = (category: Row['category'], from: number, value: number, block: number): Row => ({ category, from: a(from), value, hash: `0x${block.toString(16)}`, blockNum: `0x${block.toString(16)}` });

/** Alchemy as far as the two sources need it: oldest first, by category, in pages. */
function alchemy(transfers: Row[], opts: { page?: number } = {}) {
  const asked: Array<{ category: string[]; pageKey?: string }> = [];
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const p = JSON.parse(init.body).params[0] as { category: string[]; maxCount: string; pageKey?: string };
    asked.push(p);
    const rows = transfers.filter((t) => p.category.includes(t.category));
    const start = Number(p.pageKey ?? 0);
    const end = start + Math.min(Number(BigInt(p.maxCount)), opts.page ?? 1000);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { transfers: rows.slice(start, end), ...(end < rows.length ? { pageKey: String(end) } : {}) } }));
  });
  return asked;
}

const opts = { chain: 'base' as const, alchemyUrl: 'https://alchemy.test', rpcUrl: 'https://rpc.test', rpcCall: async () => '0x5', head: 45_000_000 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('payoutLookSource', () => {
  it('reads both first fundings of a wallet in one lookup', async () => {
    const asked = alchemy([row('erc20', 0xd0, 0.004, 5), row('external', 0xf1, 0.1, 7), row('erc20', 0xf2, 25, 9), row('external', 0xf3, 1, 11)]);
    const source = payoutLookSource(opts);
    expect(await source.firstFunding('native', WALLET)).toEqual({ from: a(0xf1), hash: '0x7', block: 7 });
    // The dust before it isn't a payment.
    expect(await source.firstFunding('stable', WALLET)).toEqual({ from: a(0xf2), hash: '0x9', block: 9 });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ category: ['external', 'erc20'], contractAddresses: SELLER_STABLECOINS.base, order: 'asc', fromBlock: '0x0', excludeZeroValue: true, toAddress: WALLET });
  });

  it('says "none" after one lookup only when it has seen every transfer', async () => {
    const asked = alchemy([row('external', 0xf1, 1, 3)]);
    expect(await payoutLookSource(opts).firstFunding('stable', WALLET)).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it('asks again for what a full page does not settle', async () => {
    const busy = [...Array.from({ length: 1000 }, (_, i) => row('erc20', 0xd0, 5, i + 1)), row('external', 0xf1, 1, 5000)];
    const asked = alchemy(busy);
    const source = payoutLookSource(opts);
    expect(await source.firstFunding('native', WALLET)).toEqual({ from: a(0xf1), hash: '0x1388', block: 5000 });
    expect(asked.map((q) => q.category)).toEqual([['external', 'erc20'], ['external']]);
  });

  it.each([
    ['coin first', [row('external', 0xf1, 1, 1), row('erc20', 0xf2, 3, 2)]],
    ['dust only', [row('erc20', 0xd0, 0.5, 1), row('external', 0xf1, 1, 2)]],
    ['nothing at all', []],
    ['a dust page before the first payment', [...Array.from({ length: 1500 }, (_, i) => row('erc20', 0xd0, 0.001, i + 1)), row('erc20', 0xf2, 3, 9000)]],
  ])('answers what the screen answers: %s', async (_name, transfers) => {
    for (const kind of ['native', 'stable'] as const) {
      alchemy(transfers);
      expect(await payoutLookSource(opts).firstFunding(kind, WALLET)).toEqual(await payoutScreenSource(opts).firstFunding(kind, WALLET));
    }
  });
});

describe('pacing the lookups', () => {
  it('lets one through a second, and stops at the cap', async () => {
    vi.useFakeTimers({ now: 0 });
    const pace = pacedLookups({ perSecond: 1, max: () => 3, until: 60_000 });
    const at: number[] = [];
    const all = Promise.allSettled([1, 2, 3, 4].map(() => pace.beforeCall().then(() => at.push(Date.now()))));
    await vi.runAllTimersAsync();
    expect((await all).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
    expect(at).toEqual([0, 1000, 2000]);
    expect(pace.count()).toBe(3);
  });

  it('starts none that would have to wait past the end of the time', async () => {
    vi.useFakeTimers({ now: 0 });
    const pace = pacedLookups({ perSecond: 1, max: () => 100, until: 2_000 });
    const all = Promise.allSettled([1, 2, 3].map(() => pace.beforeCall()));
    await vi.runAllTimersAsync();
    expect((await all).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect(pace.count()).toBe(2);
  });

  it('counts a retry too, and a refusal ends the lookup without a request', async () => {
    let requests = 0;
    vi.stubGlobal('fetch', async () => {
      requests += 1;
      return new Response(JSON.stringify(requests === 1 ? { error: { code: 429, message: 'slow down' } } : { result: { transfers: [] } }), { status: requests === 1 ? 429 : 200 });
    });
    let calls = 0;
    const count = { warn: () => {}, beforeCall: async () => void (calls += 1) };
    await alchemyAssetTransfers('https://alchemy.test', {}, count);
    expect([requests, calls]).toEqual([2, 2]);
    const stop = { warn: () => {}, beforeCall: async () => Promise.reject(new Error('lookup cap reached')) };
    await expect(alchemyAssetTransfers('https://alchemy.test', {}, stop)).rejects.toThrow('lookup cap reached');
    expect(requests).toBe(2);
  });
});
