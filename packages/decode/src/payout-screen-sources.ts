// ─── Payout screen: live sources ──────────────────────────────────────────────
//
// First fundings, with their transactions, and what a funder has paid out, from
// Alchemy's transfer index (alchemy_getAssetTransfers); contracts and incoming
// payments as the hire check's funding graph reads them (hire-sources.ts).

import { TRANSFER_TOPIC, addressTopic, jsonRpcResult, type RpcLog } from './data-fetch.js';
import { chainFundingGraph, inflowHubSource, sentTransactions, type FundingGraphOptions } from './hire-sources.js';
import { MIN_STABLE_USD, type ScreenFundingSource } from './payout-screen.js';
import { SELLER_STABLECOINS, alchemyFirstFunderSource, alchemyRecipientsSource, sellerWindowStartBlock, type SellerChain } from './seller-demand.js';

/** The inflow hub rule counts stablecoin transfers over the last 30 days. */
const HUB_WINDOW_DAYS = 30;
const RPC_TIMEOUT_MS = 15_000;

export function payoutScreenSource(opts: Omit<FundingGraphOptions, 'windowFromBlock'> & { chain: SellerChain; head: number }): ScreenFundingSource {
  const graphOpts = { ...opts, windowFromBlock: Number(sellerWindowStartBlock(opts.chain, BigInt(opts.head), HUB_WINDOW_DAYS)) };
  const rpcCall = opts.rpcCall ?? jsonRpcResult;
  const tokens = new Set(SELLER_STABLECOINS[opts.chain].map((t) => t.toLowerCase()));
  return {
    firstFunding: alchemyFirstFunderSource(opts.alchemyUrl, SELLER_STABLECOINS[opts.chain], opts.log, { minStableUsd: MIN_STABLE_USD }),
    isContract: chainFundingGraph(graphOpts).isContract,
    sent: (address) => sentTransactions(opts, address),
    recipients: alchemyRecipientsSource(opts.alchemyUrl, SELLER_STABLECOINS[opts.chain], opts.log),
    isHub: inflowHubSource(graphOpts),
    paidInTx: async (tx, from) => {
      const receipt = (await rpcCall(opts.rpcUrl, 'eth_getTransactionReceipt', [tx], RPC_TIMEOUT_MS)) as { from: string; logs: RpcLog[] } | null;
      if (!receipt) throw new Error('no receipt');
      const paid = receipt.logs
        .filter((l) => tokens.has(l.address.toLowerCase()) && l.topics[0] === TRANSFER_TOPIC && l.topics[1]?.toLowerCase() === addressTopic(from))
        .map((l) => `0x${l.topics[2]!.slice(-40).toLowerCase()}`);
      return [...new Set(paid)].filter((a) => a !== receipt.from.toLowerCase());
    },
  };
}
