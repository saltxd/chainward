// Shared by the sample page and its share card (lib/og/cards.tsx, `og:render screen`).

/** The decode's "Who paid the fees" table, in the words a payout list uses. Adds up to 19,900. */
export const SAMPLE_SPLIT: {
  wallets: string;
  found: string;
  /** For the share card, where `found` doesn't fit. */
  short?: string;
  share: string;
  tone: 'hold' | 'look' | 'pay';
}[] = [
  { wallets: '5,384', found: 'Also linked by a direct transfer', short: 'Linked by a transfer', share: '27.02%', tone: 'hold' },
  { wallets: '13,417', found: 'Linked by timing: same withdrawal burst, or hired within minutes of signing up', share: '71.82%', tone: 'look' },
  { wallets: '611', found: 'Part of the same pattern, or no link found', share: '0.77%', tone: 'look' },
  { wallets: '488', found: 'Nothing found. They look like ordinary users', share: '0.39%', tone: 'pay' },
];
