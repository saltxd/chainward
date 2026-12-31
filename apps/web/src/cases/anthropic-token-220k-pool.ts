import { count, wholeDollars } from '@/lib/money';
import type { NamedAddress, TradeCase } from './types';
import data from './anthropic-token-220k-pool.data.json';

// Figures: scripts/cases/build-anthropic-token-case.py, which reads each trade of the pool on Base, each dollar payment of the
// two wallets while the large trades were made, and who gave the small traders their money. It stops if these don't match each
// other, or the article.

const { trades, totals, loop, crowd, first, last } = data;

const OWNER: NamedAddress = { label: 'The first wallet', address: '0x017c6044af12d5ccbfd9c4ba3639b5557be2095d', chain: 'base' };
const TRADER: NamedAddress = { label: 'The second wallet', address: '0x969f5efc408400048e921bd8d5b0a148167a77a9', chain: 'base' };
const POOL: NamedAddress = { label: 'The pool', address: '0x95b81e69cc6c2822af77d001278a054f2e318880', chain: 'base' };

const [most, then] = loop.lent.map((p) => p.usd) as [number, number];
const payers = (crowd.paidBy as [string, number][]).map(([address, paid], i) => ({
  node: { label: i ? `Passed it to the other ${paid}` : `Passed the money to ${paid}`, address, chain: 'base' } satisfies NamedAddress,
  paid,
}));
const minutes = Math.round((Date.parse(last) - Date.parse(first)) / 60_000);

export const anthropicToken: TradeCase = {
  kind: 'trades',
  slug: 'anthropic-token-220k-pool',
  program: 'A token on Base named “Anthropic” (not the company)',
  checks: [{ chain: 'base', block: 53_372_433 }],
  operatorAnchor: OWNER.address,
  linked: {
    verdict: `At most ${wholeDollars(most)} at a time, traded ${trades.length}\u00a0times, made $${Math.round(totals.traderUsd / 1e6)}\u00a0million of volume.`,
    who: 'Two wallets',
    flaggedLabel: 'Traded by one wallet',
    flaggedUsd: totals.traderUsd,
    flaggedText: `of ${wholeDollars(totals.usd)} in all`,
    facts: [
      { name: 'Its large trades', value: trades.length },
      { name: 'Minutes they took', value: minutes },
      { name: 'Trades by outsiders', value: crowd.outsideTrades },
    ],
    chain: 'base',
    // The first gave the second its first ETH, its tokens and its dollars. Both sent the tokens they had left to one address.
    ties: { wallets: 2, byTransfer: 2, inBurst: 0, atSignup: 0, sameCashOut: 2 },
    steps: [
      {
        when: 'Oct 31, 12:38 UTC',
        title: 'The first wallet gets $220,000',
        text: `It puts $30,000 into a new pool and hands a second wallet ${wholeDollars(most)}.`,
        node: OWNER,
      },
      {
        when: '12:50 to 13:59',
        title: 'The second wallet trades with that pool',
        text: `It buys, and within ${loop.longestSeconds} seconds the money is back. It does that ${loop.in} times.`,
        node: TRADER,
      },
      {
        when: 'Outsiders',
        title: 'About $1,500 of trades, all together',
        text: 'On Nov 1 the first wallet takes the $220,000 out again. Whoever still holds the token has no pool to sell it into.',
      },
    ],
    note: `Each red dot is one trade, in the order they were made, from the inside out. Not drawn: ${totals.traderSmall} small trades of the same wallet (${wholeDollars(totals.traderSmallUsd)}), the first wallet's ${totals.ownerTrades} (${wholeDollars(totals.ownerUsd)}) and those of ${crowd.wallets} small traders (${wholeDollars(crowd.usd)}).`,
  },
  signals: [
    { name: 'Its money', hit: trades.length, of: trades.length, text: 'large trades were made with dollars or tokens the first wallet had handed over' },
    { name: 'Handed back', hit: loop.returned.length, of: loop.lent.length, text: 'times it was given dollars, what was left went back when it stopped' },
    { name: 'Same end', hit: 2, of: 2, text: 'wallets sent the tokens they had left to one address, 18 seconds apart' },
  ],
  caveat: `We don't know who holds the two wallets. A trading service hired by whoever launched the token would look like this too. The $220,000 went back to the wallet that had put it in. What outsiders paid in was about ${wholeDollars(Math.round(crowd.outsideNet / 10) * 10)}.`,
  wheel: {
    trades: trades.map(([, usd]) => usd!),
    money: { usd: most, then, owner: OWNER, trader: TRADER, got: loop.got, lent: loop.lent, returned: loop.returned },
    others: { usd: crowd.outsideUsd, trades: crowd.outsideTrades, pool: POOL },
  },
  crowd: {
    verdict: `${crowd.wallets} of its traders got their dollars from the first\u00a0wallet.`,
    sub: 'One dollar each, the day before the pool opened.',
    text: `On Oct 3 the first wallet gave two others $500 and about 0.3 ETH each (ETH is the coin that pays network fees). Those two sent ${count(crowd.ofPaid)} new wallets $1 and 0.0005 ETH each, and what was left of the ETH back to the first wallet. On Oct 30 they gave ${crowd.wallets} of the ${count(crowd.ofPaid)} another dollar. In this pool the ${crowd.wallets} made ${count(crowd.trades)} trades of about a cent and a half, ${wholeDollars(crowd.usd)} in all. Outsiders made ${crowd.outsideTrades}, for ${wholeDollars(crowd.outsideUsd)}.`,
    note: "The wallets and payments are real. Where a dot stands is only our drawing. We don't know who holds them.",
    payers,
    second: trades.length,
    outsiders: crowd.outsiders,
  },
};
