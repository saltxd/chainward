import data from './bankr-season-2.data.json';

/** A payment that ties a winner to the wallet its group stands around, or the fee it paid to join. */
export interface TyingPayment {
  at: string;
  /** "0.0130 ETH", "$0.67" or "a launched token": most of what went back and forth was not dollars. */
  amount: string;
  way: 'got' | 'sent' | 'club';
  /** It had next to nothing of that coin left afterwards. */
  all?: boolean;
  tx: string;
}

export interface Winner {
  address: string;
  /** What the season paid it. */
  bnkr: number;
  claimed: number;
  /** What a list of its payments doesn't show. */
  note?: string;
  payments: TyingPayment[];
}

export interface WinnerGroup {
  /** The wallet they are tied to. It is not on the list itself. */
  hub: string;
  wallets: Winner[];
  /** Which of them tie one more winner to the group, through another wallet. That one is only counted. */
  aside?: number[];
}

/**
 * A payout list as a customer's would look: every winner of a public rewards season, checked for shared
 * wallets. Our own pick, from public data. The two groups below are shown with every payment. The other
 * linked winners are only counted: nobody outside those two groups is named here, in the data either.
 *
 * The totals come from the 85 payout transactions of 0xa695 to the payout contract 0x37643e36357cc3eadfc440ff2d8bb543825c508e.
 */
export const bankr = {
  slug: 'bankr-season-2',
  program: 'Bankr Rewards, Season 2',
  days: 'July 18 to October 9, 2026',
  chain: 'base',
  winners: 916,
  bnkr: 239_423_076,
  payouts: 85,
  /** `beyond` is what is left when every group keeps its largest reward. */
  linked: data.linked,
  groups: data.groups as WinnerGroup[],
  /** Two to five winners each. */
  small: data.small,
  /**
   * Winners tied to another one, but not by enough to hold them: friends pay each other too, so they are for the
   * customer to judge. `second` of them only the second check found, which followed the money one wallet further.
   * How they are drawn: tied among themselves (by size), one beside each of these small groups, and so many whose
   * tie leads to a wallet that is not on the list.
   */
  loose: data.loose,
  /** Dollars for one BNKR, and the day of it. */
  price: 0.0002,
  priceDay: 'December 30, 2026',
} as const;

/** Nothing we would hold them for. Many of them have paid each other: on this list that alone says nothing. */
export const QUIET = bankr.winners - bankr.linked.wallets - bankr.loose.wallets;
export const quietBnkr = bankr.bnkr - bankr.linked.bnkr - bankr.loose.bnkr;
export const smallWallets = bankr.small.reduce((sum, n) => sum + n, 0);
export const hubWallets = bankr.groups.reduce((sum, g) => sum + g.wallets.length, 0);
export const asideWallets = bankr.groups.reduce((sum, g) => sum + (g.aside?.length ?? 0), 0);
export const earned = (g: WinnerGroup) => g.wallets.reduce((sum, w) => sum + w.bnkr, 0);
export const hubBnkr = bankr.groups.reduce((sum, g) => sum + earned(g), 0);

/** The list as its drawing needs it (components/evidence/stars.ts): how many, and who stands with whom. */
export const sky = {
  hubs: bankr.groups.map((g) => ({ size: g.wallets.length, aside: g.aside ?? [] })),
  knots: bankr.small,
  loose: bankr.loose.drawn,
  quiet: QUIET,
};

/** The ETH from the shared wallet that paid for a membership, if any did: a swap of it brought the dollars four seconds earlier. */
export function ethFor({ payments }: Winner, fee: TyingPayment): { eth: TyingPayment; seconds: number } | null {
  if (fee.way !== 'club') return null;
  const before = (p: TyingPayment) => (Date.parse(fee.at) - Date.parse(p.at)) / 1000;
  const got = payments.filter((p) => p.way === 'got' && before(p) >= 0 && before(p) < 300);
  // One of them got a little more for the network's fees just after the ETH that paid.
  const [eth] = got.sort((a, b) => parseFloat(b.amount) - parseFloat(a.amount));
  return eth ? { eth, seconds: before(eth) } : null;
}
/** The membership it paid for, where there is one. A winner can have bought another one before, with money of its own. */
export function paidFor(w: Winner): { eth: TyingPayment; fee: TyingPayment; seconds: number } | null {
  for (const fee of w.payments) {
    const found = ethFor(w, fee);
    if (found) return { ...found, fee };
  }
  return null;
}
/** "18 seconds later" */
export const later = (seconds: number) => (seconds < 120 ? `${seconds} seconds later` : `${Math.round(seconds / 60)} minutes later`);
