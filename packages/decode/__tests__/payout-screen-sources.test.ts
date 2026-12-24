import { afterEach, describe, expect, it, vi } from 'vitest';
import { payoutScreenSource } from '../src/payout-screen-sources.js';
import { sellerWindowStartBlock, type SellerChain } from '../src/seller-demand.js';

const HEAD = 45_000_000;
const FUNDER = `0x${'f0'.padStart(40, '0')}`;

afterEach(() => vi.unstubAllGlobals());

describe('payoutScreenSource', () => {
  // The screen once took its 30-day window from a table with no entry for Base, and every Base list crashed.
  it.each<SellerChain>(['base', 'bsc'])('reads the last 30 days of inflows for the hub rule on %s', async (chain) => {
    const asked: Array<{ fromBlock: string; toAddress: string }> = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      asked.push(JSON.parse(init.body).params[0]);
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { transfers: [] } }));
    });
    const source = payoutScreenSource({ chain, alchemyUrl: 'https://alchemy.test', rpcUrl: 'https://rpc.test', rpcCall: async () => '0x5', head: HEAD });
    expect(await source.isHub(FUNDER)).toBe(false);
    expect(asked[0]!.toAddress).toBe(FUNDER);
    const from = Number(BigInt(asked[0]!.fromBlock));
    expect(from).toBe(Number(sellerWindowStartBlock(chain, BigInt(HEAD), 30)));
    expect(from).toBeLessThan(HEAD);
  });
});
