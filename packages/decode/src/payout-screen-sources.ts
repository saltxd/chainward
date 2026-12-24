// ─── Payout screen: live sources ──────────────────────────────────────────────
//
// First fundings, with their transactions, from Alchemy's transfer index
// (alchemy_getAssetTransfers, oldest first); hubs and contracts decided exactly
// as the hire check's funding graph decides them (hire-sources.ts).

import { chainFundingGraph, type FundingGraphOptions } from './hire-sources.js';
import { MIN_STABLE_USD, type ScreenFundingSource } from './payout-screen.js';
import { SELLER_STABLECOINS, alchemyFirstFunderSource, alchemyRecipientsSource, sellerWindowStartBlock, type SellerChain } from './seller-demand.js';

/** The inflow hub rule counts stablecoin transfers over the last 30 days. */
const HUB_WINDOW_DAYS = 30;

export function payoutScreenSource(opts: Omit<FundingGraphOptions, 'windowFromBlock'> & { chain: SellerChain; head: number }): ScreenFundingSource {
  const windowFromBlock = Number(sellerWindowStartBlock(opts.chain, BigInt(opts.head), HUB_WINDOW_DAYS));
  const graph = chainFundingGraph({ ...opts, windowFromBlock });
  return {
    firstFunding: alchemyFirstFunderSource(opts.alchemyUrl, SELLER_STABLECOINS[opts.chain], opts.log, { minStableUsd: MIN_STABLE_USD }),
    recipients: alchemyRecipientsSource(opts.alchemyUrl, SELLER_STABLECOINS[opts.chain], opts.log),
    isHub: graph.isHub,
    isContract: graph.isContract,
  };
}
