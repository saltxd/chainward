import { count, dollars, wholeDollars } from '@/lib/money';
import type { Agent, AgentCase, NamedAddress } from './types';
import data from './four-agents-one-wallet.data.json';

// Figures: scripts/cases/build-four-agents-case.py, which reads each payment of the four agents again on Base.
// Registration times, dashboard counts and the owner on record are the published decode's, from Virtuals.

const { totals, crowd, agents } = data;

const OWNER: NamedAddress = { label: 'Owner', address: '0x476FFF09a555C223e98c1E8571676FcCA7Af9849', chain: 'base' };
const PAYMENTS: NamedAddress = { label: 'Virtuals payments', address: '0xEF4364Fe4487353dF46eb7c811D4FAc78b856c7F', chain: 'base' };
const PRIZES: NamedAddress = { label: 'Virtuals prizes', address: '0xD4D1e8F000BCE71b2fe89d59989FcD2Cd5128275', chain: 'base' };
const JOBS: NamedAddress = { label: 'Virtuals jobs', address: '0xa6C9BA866992cfD7fd6460ba912bfa405adA9df0', chain: 'base' };

/** Synapse's dashboard counts about 900 buyers who are on no list. */
const ON_DASHBOARDS = 2_053 + 1_007 + 999 + 1_017;

const SHORT = ['Synapse', 'AutoForge', 'MechaMind', 'RoboSphere'];

export const fourAgents: AgentCase = {
  kind: 'agents',
  slug: 'four-agents-one-wallet',
  program: 'Virtuals agent directory',
  checks: [{ chain: 'base', block: 43_890_127 }],
  operatorAnchor: OWNER.address,
  linked: {
    verdict: `One wallet made four agents and collected ${wholeDollars(totals.ownerUsd)} from them.`,
    who: 'Four agents',
    flaggedUsd: totals.ownerUsd,
    flaggedText: 'sent by all four agents to the wallet that made them',
    facts: [
      { name: 'Agents listed', value: agents.length },
      { name: 'Buyers on their dashboards', value: ON_DASHBOARDS },
      { name: 'Wallets on their buyer lists', value: crowd.wallets },
    ],
    chain: 'base',
    // The four agents and the owner: every one of the five paid, or was paid by, another.
    ties: { wallets: 5, byTransfer: 5, inBurst: 4, atSignup: 0, sameCashOut: 4 },
    crowd,
    owner: OWNER,
    steps: [
      {
        when: 'The buyers',
        title: `${count(crowd.wallets)} wallets pay`,
        text: `${count(crowd.paidAll)} of them paid all four agents. The four dashboards together show ${count(ON_DASHBOARDS)} buyers.`,
      },
      {
        when: 'The agents',
        title: 'Four agents, made in 77 seconds',
        text: 'Four names and four tokens on March 4, 2026, with nearly the same services for sale.',
      },
      {
        when: 'The owner',
        title: `One wallet gets ${wholeDollars(totals.ownerUsd)}`,
        text: `In ${totals.sweeps} payments, from all four.`,
        node: OWNER,
      },
    ],
    note: 'Every dot is a wallet that paid the agents. Every red line is a payment, read from Base.',
  },
  signals: [
    { name: 'Same owner', hit: 4, of: 4, text: "agents have one owner address in Virtuals' records" },
    { name: 'Same cash-out', hit: 4, of: 4, text: 'agents sent most of their money to that address' },
    { name: 'Paid out together', hit: 4, of: 4, text: `agents sent their last prize on within ${totals.lastPrize.sentWithinSeconds} seconds of each other` },
    { name: 'Made together', hit: 4, of: 4, text: `tokens were launched within ${totals.launchSeconds} seconds` },
    { name: 'Same buyers', hit: crowd.paidAll, of: crowd.wallets, text: 'buyer wallets paid all four agents' },
  ],
  caveat: "This is about the agents, not their buyers. The same crowd also hires agents with a different owner address.",
  agents: agents.map(
    (a, i): Agent => ({
      name: a.name,
      short: SHORT[i]!,
      address: a.address,
      launch: a.launch,
      from: [a.paidUsd, a.prizesUsd],
      to: [a.ownerUsd, a.jobsUsd],
      lastPrize: a.lastPrize,
      passedOn: a.lastSweep,
      sweeps: { count: a.sweeps, largest: a.largestSweep },
    }),
  ),
  flow: {
    verdict: `${wholeDollars(totals.inUsd)} came in from buyers and prizes. ${wholeDollars(totals.ownerUsd)} of it went to one wallet.`,
    from: [
      { usd: totals.paidUsd, text: 'from buyers, after Virtuals kept its 20%', node: PAYMENTS },
      { usd: totals.prizesUsd, text: "prize money from Virtuals' weekly contest", node: PRIZES },
    ],
    to: [
      { usd: totals.ownerUsd, text: 'to the wallet that made all four', node: OWNER },
      { usd: totals.jobsUsd, text: 'spent on jobs from sellers we did not trace', node: JOBS },
    ],
    rest: `The last ${dollars(totals.backUsd)} went back to the payment contract. What came in and what went out match to the cent.`,
  },
  proof: {
    verdict: `${wholeDollars(totals.lastPrize.usd)} in prizes arrived. Within ${totals.lastPrize.longestHeldSeconds} seconds, all of it was with the owner.`,
    text: `On March 25 each of the four got its last prize and passed on exactly that amount, all within ${totals.lastPrize.sentWithinSeconds} seconds of each other. Open any payment and check it yourself.`,
    note: "Times are UTC. That one wallet made all four is in Virtuals' records. The launch transactions don't name the owner.",
  },
};
