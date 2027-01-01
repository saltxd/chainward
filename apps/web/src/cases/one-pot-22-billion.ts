import { count } from '@/lib/money';
import { anthropicToken } from './anthropic-token-220k-pool';
import type { NamedAddress, StrandCase } from './types';
import data from './one-pot-22-billion.data.json';

// Figures: scripts/cases/build-one-pot-case.py. It takes them from a count of every payment of the wallets below on Base, made
// twice and apart from each other, and stops if the tokens don't add up to the total.

const { beads, totals, wallets, block } = data;

const START: NamedAddress = { label: 'Money wallet, Apr 20', address: '0x93825221a7860b82557a327ef7c667c3d672527d', chain: 'base' };
const NOW: NamedAddress = { label: 'Money wallet, Dec 23', address: '0xb7d34844385fe7107204854b3ac8a11af41eac66', chain: 'base' };

export const onePot: StrandCase = {
  kind: 'strand',
  slug: 'one-pot-22-billion',
  program: 'Tokens on Base, April 20 to December 31, 2026',
  checks: [{ chain: 'base', block }],
  // The first wallet of that finding is one of the 18 here, so both carry the same operator ID.
  operatorAnchor: anthropicToken.operatorAnchor,
  linked: {
    verdict: `One pot of about $${count(totals.atWork)} went through ${totals.tokens}\u00a0tokens and made $${(totals.usd / 1e9).toFixed(1)}\u00a0billion of trades.`,
    about: 'Every name is one token, in the order they were first traded. The red thread is the money, going from one to the next. OpenAI and Claude come in June. Look closer, and every name opens and says what happened to that token.',
    who: `${wallets.money} money wallets and ${wallets.trading} trading wallets`,
    flaggedLabel: 'Traded with one pot',
    flaggedUsd: totals.usd,
    flaggedText: 'from April 20 to December 31, 2026, all of it on Base',
    facts: [
      { name: 'Tokens', value: totals.tokens },
      { name: 'With a famous name', value: totals.famous },
      { name: 'Trades', value: totals.trades },
      { name: `Days with trades, of ${totals.ofDays}`, value: totals.days },
    ],
    chain: 'base',
    // Every money wallet got the pot from another one or gave it to one, and every trading wallet has payments straight with a money
    // wallet or its helper, in dollars or tokens. Six of the money wallets were made ready within the same eight minutes.
    ties: { wallets: wallets.money + wallets.trading, byTransfer: wallets.money + wallets.trading, inBurst: 6, atSignup: 0, sameCashOut: 0 },
    steps: [
      {
        when: 'Apr 20, 05:43 UTC',
        title: 'Our count starts',
        text: 'This wallet gets $113,143 that day. The same wallets had been trading since March 29, with small sums at first.',
        node: START,
      },
      {
        when: `On ${totals.days} of ${totals.ofDays} days`,
        title: 'The same pot, token after token',
        text: 'One wallet holds the money: the money wallet. A trading wallet buys and sells the same token with it, over and over, until the trades add up. Then the money goes into the next token.',
      },
      {
        when: 'Dec 31, 09:31 UTC',
        title: 'Our count ends',
        text: 'The money has been with this wallet since December 23. At 22:24 that evening, a trading wallet sold again.',
        node: NOW,
      },
    ],
    note: 'The sums are real, how the thread runs is only our drawing. Nothing we found ties these tokens to the companies or people they are named after.',
  },
  signals: [
    { name: 'Handed on', hit: 14, of: 17, text: 'The pot changed wallets 17 times. 14 times it went straight on, three times it took a detour.' },
    { name: 'Tied by payments', hit: wallets.trading, of: wallets.trading, text: 'Every trading wallet got dollars or tokens straight from a money wallet or its helper, or sent them to one.' },
    { name: 'Made ready together', hit: 8, of: 8, text: 'Eight wallets made their first transaction within eight minutes, on March 23. They were put to use in exactly the reverse order, from May to December.' },
  ],
  caveat: "We don't know who holds these wallets. A trading service hired by whoever launched the tokens would look the same.",
  strand: {
    beads,
    piece: [526, 554],
    list: '/decodes/one-pot-22-billion/tokens.csv',
    first: { node: START },
    last: { node: NOW, got: { usd: 153_212.12, at: '2026-12-23T02:03:26Z', tx: '0xd2511f7d81bd6d4f7c902983a45ffc7a3824e1b6caeb71acd93070eb30f22568' } },
  },
  seen: {
    verdict: 'What a buyer saw, and what was behind it.',
    sub: `One of the ${totals.tokens}: a token called NVIDIA 3x Long, on November 24. "The group" means the wallets behind the pot.`,
    token: { label: 'Token, named NVIDIA 3x Long', address: '0xe581bda8d6a29a34a91cd717bd292f2e237b234a', chain: 'base' },
    parts: [
      { name: 'Volume', pot: 23_674_238, others: 390, money: true, text: 'Volume is all trades added up, here without the cents of the small wallets. Outsiders bought for $306 and sold for $84. On the same scale, that is the speck inside the ring at the lower right.' },
      { name: 'Holders', pot: 3_042, others: 31, text: 'All who ever held it. 2,842 had only been given it, and 200 were small wallets of the group. The white dots are the other 31, and 13 of those had bought it.' },
      { name: 'Traders', pot: 201, others: 13, text: '200 were small wallets that the group had loaded with dollars, and one was its trading wallet. The 13 white dots are outsiders.' },
    ],
    note: 'Not the worst case, a usual one: in dollars traded, this token sits near the middle of the 347 since late July.',
  },
};
