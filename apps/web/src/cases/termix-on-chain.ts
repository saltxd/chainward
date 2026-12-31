import { count, dollars, wholeDollars } from '@/lib/money';
import type { NamedAddress, ThreadCase } from './types';
import data from './termix-on-chain.data.json';

// Figures: scripts/cases/build-termix-case.py, which reads each payment of the group again on Base.
// The totals for the whole program are the published decode's.

const { group, funding, cashOut, elsewhere } = data;

const ACCOUNT: NamedAddress = { label: 'Custodial account', address: '0xEe7aE85f2Fe2239E27D9c1E23fFFe168D63b4055', chain: 'base' };
// A look-alike, 0x31681256…ebdbf1, sent itself into these wallets' histories the day after.
const COLLECTOR: NamedAddress = { label: 'Collecting wallet', address: cashOut.address, chain: 'base', digits: 6 };
const ESCROW: NamedAddress = { label: 'TermiX job escrow', address: '0xc3d963E0856A2c2d6F75C83C1355f680fd8F9f10', chain: 'base' };

const left = funding.usd - group.feesUsd - cashOut.usd - elsewhere.usd;

export const termix: ThreadCase = {
  kind: 'threads',
  slug: 'termix-on-chain',
  program: 'TermiX points program',
  checks: [
    { chain: 'base', block: 51_968_526 },
    { chain: 'bsc', block: 124_808_836 },
  ],
  flagged: { usd: 503_066, ofUsd: 507_564, wallets: 18_862, ofWallets: 19_900 },
  operatorAnchor: cashOut.address,
  linked: {
    verdict: `${wholeDollars(funding.usd)} was passed around until it looked like ${wholeDollars(group.jobsUsd)} of business.`,
    who: `${group.wallets} wallets`,
    flaggedUsd: group.jobsUsd,
    flaggedText: `in ${count(group.jobs)} jobs, every one of them inside the group`,
    facts: [{ name: 'Wallets in the group', value: group.wallets }],
    wallets: group.wallets,
    jobs: group.jobs,
    chain: 'base',
    ties: { wallets: group.wallets, byTransfer: group.wallets, inBurst: funding.burst.wallets, atSignup: 0, sameCashOut: cashOut.wallets },
    threads: data.threads,
    steps: [
      {
        when: 'Aug 7',
        title: 'One account pays 40 wallets',
        text: `${dollars(funding.usd)} in all. ${funding.burst.wallets} of them get exactly $250.00 each, inside 2 hours 9 minutes.`,
        node: ACCOUNT,
      },
      {
        when: 'Aug 7 to 10',
        title: `Each pays the next, until there are ${group.wallets}`,
        text: 'The threads come in twins. Wallets side by side hired only each other, and most were paid seconds apart.',
      },
      {
        when: 'Sep 22',
        title: `${cashOut.wallets} wallets empty into one address`,
        text: `${dollars(cashOut.usd)} arrives within ${cashOut.seconds} seconds.`,
        node: COLLECTOR,
      },
    ],
    note: 'Every dot is a wallet and every red line is a payment, read from Base.',
  },
  signals: [
    { name: 'Paid each other', hit: group.wallets, of: group.wallets, text: 'wallets paid, or were paid by, another one' },
    { name: 'Same funder', hit: group.wallets, of: group.wallets, text: 'wallets trace back to one custodial account' },
    { name: 'Same funding burst', hit: funding.burst.wallets, of: group.threads, text: 'first wallets got $250.00 each inside 2 h 9 min' },
    { name: 'Timing', hit: group.twinsWithin10s, of: group.pairs, text: 'twin wallets were paid within 10 seconds of each other' },
    { name: 'Same cash-out', hit: cashOut.wallets, of: group.wallets, text: `wallets paid one address within ${cashOut.seconds} seconds` },
    { name: 'Closed circle', hit: group.jobs, of: group.jobs, text: 'jobs stayed inside the group' },
  ],
  caveat: `Other people can use a custodial account too. Leave it out, and payments still tie ${group.tiedWithoutFunder} of the ${group.wallets} together.`,
  flow: {
    verdict: `The same ${wholeDollars(funding.usd)} was spent ${Math.floor(group.jobsUsd / funding.usd)} times over. ${wholeDollars(cashOut.usd)} of it came out at one address.`,
    from: ACCOUNT,
    contract: ESCROW,
    to: COLLECTOR,
    inUsd: funding.usd,
    inText: `${funding.transfers} payments to ${group.threads} wallets, then up to ${Math.max(...data.threads.map((t) => t.wallets)) - 1} hops on, to ${group.wallets}`,
    roundUsd: group.jobsUsd,
    roundText: `${count(group.jobs)} jobs between ${group.pairs} pairs`,
    backUsd: group.paidOutUsd,
    feesUsd: group.feesUsd,
    feesText: 'went to TermiX in fees, 2% of each job',
    outUsd: cashOut.usd,
    outAt: cashOut.to,
    outSeconds: cashOut.seconds,
    outText: `${cashOut.wallets} wallets to 1 address, 1 hop, in ${cashOut.seconds} seconds`,
    rest: `Another ${dollars(elsewhere.usd)} went to ${elsewhere.wallets} more wallets, and ${dollars(left)} was left over.`,
  },
  twins: {
    verdict: 'Two of the 40 threads, wallet by wallet',
    text: 'Read down: each wallet pays the next one on its thread. Read across: the two side by side hired only each other. Open any payment and check it yourself.',
    rows: data.shown,
  },
  groups: { count: data.clusters.count, top: data.clusters.top as ThreadCase['groups']['top'] },
};
