// ─── Payout look: live sources ────────────────────────────────────────────────
//
// The payout screen's sources, with both first fundings of a wallet from one lookup,
// and a pace for the lookups: the site, its webhooks and our own checks share one
// Alchemy plan.

import { MIN_STABLE_USD, type ScreenFundingSource } from './payout-screen.js';
import { payoutScreenSource } from './payout-screen-sources.js';
import { SELLER_STABLECOINS, alchemyAssetTransfers, alchemyFirstFunderSource, type AlchemyTransfer, type LookupHooks } from './seller-demand.js';

/** Incoming transfers read per wallet: the oldest ones, native coin and stablecoins together. */
const FIRST_PAGE = 1000;

/**
 * The first incoming transfer of each kind, from one lookup of a wallet's oldest transfers.
 * What that page can't settle, because the wallet has more and none of the kind is among
 * them, is asked for on its own, as the screen does.
 */
function firstFundingsTogether(alchemyUrl: string, tokens: string[], log?: LookupHooks): ScreenFundingSource['firstFunding'] {
  const alone = alchemyFirstFunderSource(alchemyUrl, tokens, log, { minStableUsd: MIN_STABLE_USD });
  const pages = new Map<string, ReturnType<typeof alchemyAssetTransfers>>();
  const firstPage = (address: string) => {
    const known = pages.get(address);
    if (known) return known;
    const page = alchemyAssetTransfers(
      alchemyUrl,
      {
        // contractAddresses only filters the token category.
        category: ['external', 'erc20'],
        contractAddresses: tokens,
        order: 'asc',
        maxCount: `0x${FIRST_PAGE.toString(16)}`,
        excludeZeroValue: true,
        withMetadata: false,
        fromBlock: '0x0',
        toAddress: address,
      },
      log,
    );
    pages.set(address, page);
    return page;
  };
  const isFirst = { native: (t: AlchemyTransfer) => t.category === 'external', stable: (t: AlchemyTransfer) => t.category === 'erc20' && Number(t.value ?? 0) >= MIN_STABLE_USD };
  return async (kind, address) => {
    const { transfers, pageKey } = await firstPage(address);
    const t = transfers.find(isFirst[kind]);
    if (t) return { from: t.from.toLowerCase(), hash: t.hash ?? '', block: t.blockNum ? Number(BigInt(t.blockNum)) : 0 };
    return pageKey ? alone(kind, address) : null;
  };
}

export function payoutLookSource(opts: Parameters<typeof payoutScreenSource>[0]): ScreenFundingSource {
  return { ...payoutScreenSource(opts), firstFunding: firstFundingsTogether(opts.alchemyUrl, SELLER_STABLECOINS[opts.chain], opts.log) };
}

/** Lets `perSecond` lookups through a second, as long as there are fewer than `max()`, and none after `until` (a Date.now() time). */
export function pacedLookups(opts: { perSecond: number; max: () => number; until: number }): { beforeCall: () => Promise<void>; count: () => number } {
  let count = 0;
  let nextSlot = 0;
  return {
    count: () => count,
    beforeCall: async () => {
      const now = Date.now();
      if (count >= opts.max()) throw new Error('lookup cap reached');
      const slot = Math.max(now, nextSlot);
      if (slot >= opts.until) throw new Error('out of time');
      count += 1;
      nextSlot = slot + 1000 / opts.perSecond;
      if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
    },
  };
}
