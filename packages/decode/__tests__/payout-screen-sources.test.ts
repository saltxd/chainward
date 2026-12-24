import { afterEach, describe, expect, it, vi } from 'vitest';
import { TRANSFER_TOPIC } from '../src/data-fetch.js';
import { payoutScreenSource } from '../src/payout-screen-sources.js';
import { SELLER_STABLECOINS, sellerWindowStartBlock, type SellerChain } from '../src/seller-demand.js';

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

  const rpc = (answers: Record<string, unknown>) => {
    const asked: string[] = [];
    const source = payoutScreenSource({
      chain: 'base',
      alchemyUrl: 'https://alchemy.test',
      rpcUrl: 'https://rpc.test',
      rpcCall: async (_url, method) => {
        asked.push(method);
        return answers[method];
      },
      head: HEAD,
    });
    return { source, asked };
  };

  it('reads the number of sent transactions from the public node, not from Alchemy', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('no lookup expected')));
    const { source, asked } = rpc({ eth_getTransactionCount: '0x2710' });
    expect(await source.sent(FUNDER)).toBe(10_000);
    expect(asked).toEqual(['eth_getTransactionCount']);
  });

  it('names everyone a sender paid in one transaction, once, without whoever sent it', async () => {
    const word = (address: string) => `0x${address.slice(2).padStart(64, '0')}`;
    const to = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
    const CALLER = to(0xca);
    const log = (from: string, dest: string, address = SELLER_STABLECOINS.base[0]!, topic = TRANSFER_TOPIC) => ({ address, topics: [topic, word(from), word(dest)] });
    const logs = [
      log(CALLER, FUNDER), // the caller pays the batch contract
      log(FUNDER, to(1)),
      log(FUNDER, to(2)),
      log(FUNDER, to(2)),
      log(FUNDER, CALLER), // the rest goes back
      log(FUNDER, to(3), to(0x70)), // another token
      log(FUNDER, to(4), undefined, `0x${'8c'.padEnd(64, '0')}`), // not a transfer
    ];
    expect(await rpc({ eth_getTransactionReceipt: { from: CALLER, logs } }).source.paidInTx('0xbatch', FUNDER)).toEqual([to(1), to(2)]);
    await expect(rpc({ eth_getTransactionReceipt: null }).source.paidInTx('0xbatch', FUNDER)).rejects.toThrow(/no receipt/);
  });
});
