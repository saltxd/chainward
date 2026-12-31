/**
 * The site's default title, description and share card. The root layout uses
 * them as fallbacks for every page; the home page uses them too and owns the
 * canonical URL (a canonical in the root layout is inherited by every page).
 */

export const SITE_URL = 'https://chainward.ai';

/** Our account on X. The footer links to it, and /screen tells people we wrote to that it is ours. */
export const X_HANDLE = 'chainwardai';
export const X_URL = `https://x.com/${X_HANDLE}`;

export const SITE_TITLE = 'ChainWard: check any address before you pay it';

export const SITE_DESCRIPTION =
  'Paste any Base or BNB Chain address before you pay or hire it. ChainWard tells you Pay or Hold, and why, from the wallet’s on-chain history. Free.';

/** The home page speaks to reward programs; the defaults above speak to someone about to pay an address. */
export const HOME_TITLE = 'ChainWard: how many of your winners are the same person?';

/** The browser tab and the search result: what the buyer types is "sybil check". */
export const HOME_SEARCH_TITLE = 'Sybil check for airdrops, points and contest payouts | ChainWard';

export const HOME_DESCRIPTION =
  'At one project, 18,862 of 19,900 wallets were paying each other. Before you pay out an airdrop, points or contest prizes, we find how many wallets on your list are linked (sybils), and what ties them. The first check is free.';

/** The longest list a check takes without asking first, the free one and the full one. */
export const LIST_LIMIT = '1,000 wallets';

/** What the full check of a payout list costs, in the same words everywhere. */
export const FULL_CHECK_PRICE = '$125';
export const FULL_CHECK_TERMS = `${FULL_CHECK_PRICE} for one list of up to ${LIST_LIMIT} on Base or BNB Chain`;

/** Rendered by `pnpm --filter @chainward/web og:render home`. A new picture needs a new name: X keeps the old one. */
export const HOME_OG_IMAGE = {
  url: '/story/og-threads.png',
  width: 1200,
  height: 630,
  alt: 'How many of your winners are the same person? At one project 18,862 of 19,900 wallets were paying each other: hundreds of red lines between dots on black.',
};

/** public/chainward-og-card.png, rendered by `pnpm --filter @chainward/web og:render default`. */
export const DEFAULT_OG_IMAGE = {
  url: '/chainward-og-card.png',
  width: 1200,
  height: 630,
  alt: 'ChainWard. About to pay or hire an AI agent? Paste its address first. Pay or Hold, and why. Free.',
};
