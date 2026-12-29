import { afterEach, describe, expect, it, vi } from 'vitest';
import { HUB_INFLOWS, SELLER_STABLECOINS, alchemyFirstFunderSource, alchemyRecipientsSource } from '../src/seller-demand.js';

// alchemy_getAssetTransfers, earliest inbound transfer first. No network: fetch is stubbed.
function stubAlchemy(transfers: unknown[]) {
  const calls: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      calls.push(JSON.parse(init.body).params[0]);
      return { status: 200, json: async () => ({ result: { transfers } }) };
    }),
  );
  return calls;
}

describe('alchemyFirstFunderSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the first top-level BNB transfer in, over all history', async () => {
    const calls = stubAlchemy([{ from: '0xFUNDER', to: '0xhirer', hash: '0xabc', blockNum: '0x10', value: 0.01 }]);
    const first = await alchemyFirstFunderSource('https://x.test', SELLER_STABLECOINS.bsc)('native', '0xHirer');
    expect(calls[0]).toMatchObject({
      category: ['external'],
      order: 'asc',
      maxCount: '0x1',
      fromBlock: '0x0',
      toAddress: '0xhirer',
      excludeZeroValue: true,
    });
    expect(calls[0]).not.toHaveProperty('contractAddresses');
    expect(first).toEqual({ from: '0xfunder', hash: '0xabc', block: 16 });
  });

  it('asks for the first stablecoin transfer in, limited to the given tokens', async () => {
    const calls = stubAlchemy([{ from: '0xAa', to: '0xhirer', hash: '0xdef', blockNum: '0x20', value: 5 }]);
    const first = await alchemyFirstFunderSource('https://x.test', SELLER_STABLECOINS.bsc)('stable', '0xhirer');
    expect(calls[0]).toMatchObject({ category: ['erc20'], contractAddresses: SELLER_STABLECOINS.bsc, order: 'asc' });
    expect(first).toEqual({ from: '0xaa', hash: '0xdef', block: 32 });
  });

  it('returns null when nothing ever came in', async () => {
    stubAlchemy([]);
    expect(await alchemyFirstFunderSource('https://x.test', SELLER_STABLECOINS.bsc)('native', '0xnew')).toBeNull();
  });

  it('surfaces a JSON-RPC error as a thrown Error (so the route can map "not enabled")', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        json: async () => ({ error: { code: -32600, message: 'BNB_MAINNET is not enabled for this app' } }),
      })),
    );
    await expect(alchemyFirstFunderSource('https://x.test', [])('native', '0x1')).rejects.toThrow(/not enabled/);
  });

  it('shares the seller check hub threshold', () => {
    expect(HUB_INFLOWS).toBe(1000);
  });
});

// The payout screen skips dust and welcome gifts; the hire check still takes the very first transfer.
describe('alchemyFirstFunderSource with a minimum', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** One answer per call, in order. */
  function stubPages(pages: Array<{ transfers: unknown[]; pageKey?: string }>) {
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      calls.push(JSON.parse(init.body).params[0]);
      return new Response(JSON.stringify({ result: pages[Math.min(calls.length, pages.length) - 1] }));
    });
    return calls;
  }
  const dust = { from: '0xD1', to: '0xw', hash: '0xd', blockNum: '0x1', value: 0.2 };
  const real = { from: '0xF1', to: '0xw', hash: '0xf', blockNum: '0x2', value: 1 };
  const first = alchemyFirstFunderSource('https://x.test', SELLER_STABLECOINS.base, undefined, { minStableUsd: 1 });

  it('takes the first stablecoin transfer of at least that much', async () => {
    const calls = stubPages([{ transfers: [dust, dust, real] }]);
    expect(await first('stable', '0xw')).toEqual({ from: '0xf1', hash: '0xf', block: 2 });
    expect(calls).toHaveLength(1);
  });

  it('reads on past a page of dust', async () => {
    const calls = stubPages([{ transfers: [dust], pageKey: 'next' }, { transfers: [real] }]);
    expect((await first('stable', '0xw'))!.from).toBe('0xf1');
    expect(calls.map((c) => c.pageKey)).toEqual([undefined, 'next']);
  });

  it('says none only when it has seen every transfer, and fails when the dust does not end', async () => {
    stubPages([{ transfers: [dust] }]);
    expect(await first('stable', '0xw')).toBeNull();
    const calls = stubPages([{ transfers: [dust], pageKey: 'more' }]);
    await expect(first('stable', '0xw')).rejects.toThrow(/no stablecoin transfer of \$1 or more/);
    expect(calls).toHaveLength(5);
  });

  it('has no minimum for the native coin', async () => {
    const calls = stubPages([{ transfers: [{ ...dust, value: 0.0001 }] }]);
    expect((await first('native', '0xw'))!.from).toBe('0xd1');
    expect(calls[0]!.maxCount).toBe('0x1');
  });
});

describe('alchemyRecipientsSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts different addresses, not transfers, in one lookup', async () => {
    const calls = stubAlchemy([
      { from: '0xs', to: '0xAA', value: 1 },
      { from: '0xs', to: '0xaa', value: 2 },
      { from: '0xs', to: '0xbb', value: 1 },
      { from: '0xs', to: null, value: 1 },
      { from: '0xs', to: '0xS', value: 1 },
    ]);
    expect(await alchemyRecipientsSource('https://x.test', SELLER_STABLECOINS.base)('0xS')).toEqual({ addresses: 2, more: false, days: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ category: ['external', 'erc20'], contractAddresses: SELLER_STABLECOINS.base, fromAddress: '0xs', maxCount: '0x3e8', excludeZeroValue: true, withMetadata: true });
  });

  /** A full page, newest first, one payment every `minutes`. */
  const page = (minutes: number, n = 1000) =>
    Array.from({ length: n }, (_, i) => ({ from: '0xs', to: `0x${i % 7}`, value: 1, metadata: { blockTimestamp: new Date(Date.UTC(2026, 10, 30) - i * minutes * 60_000).toISOString() } }));

  it('says how many days its newest 1,000 payments took', async () => {
    const recipients = alchemyRecipientsSource('https://x.test', SELLER_STABLECOINS.base);
    stubAlchemy(page(1));
    const fast = await recipients('0xS');
    expect(fast.addresses).toBe(7);
    expect(fast.days).toBeCloseTo(999 / 1440);
    stubAlchemy(page(60));
    expect((await recipients('0xS')).days).toBeCloseTo(999 / 24);
    stubAlchemy(page(1, 999));
    expect((await recipients('0xS')).days).toBeNull();
  });

  it('fails rather than call a full page without times slow', async () => {
    stubAlchemy(page(1).map(({ metadata: _, ...t }) => t));
    await expect(alchemyRecipientsSource('https://x.test', SELLER_STABLECOINS.base)('0xS')).rejects.toThrow(/without their times/);
  });
});
