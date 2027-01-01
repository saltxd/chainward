import type { AgentCase, CaseFile, NamedAddress, Payment, StrandCase, ThreadCase, TradeCase, TwinWallet } from '@/cases/types';
import { count, dollars, wholeDollars } from '@/lib/money';
import { AGENTS_TALL, AGENTS_WIDE, drawAgents } from './agents';
import { STRAND_ROOM, STRAND_TALL, string } from './strand';
import { TALL, WIDE, drawThreads, type Shape } from './threads';
import type { Point } from './view';
import { WHEEL_TALL, WHEEL_WIDE, radiusOf } from './wheel';

/** A sentence about one payment, with the amount leading to the transaction. */
export interface Line {
  before: string;
  amount: string;
  after: string;
  tx: string;
}

/** A dot in a drawing that opens: one whose address the page already gives. */
export interface Spot {
  id: string;
  title: string;
  /** On its button: a name, or a number in a row of wallets. */
  button?: string;
  row?: string;
  at: Record<Shape, Point>;
  /** Half its width. */
  size: Record<Shape, number>;
  /** Half its length, if it is a word and no dot. */
  half?: Record<Shape, number>;
  node: Pick<NamedAddress, 'address' | 'chain' | 'digits'>;
  text?: string;
  lines: Line[];
  /** Where its money went next. */
  next?: { id: string; text: string };
  /** One of very many: it opens, but gets no button and no ring to say so. */
  quiet?: boolean;
}

export interface Spots {
  spots: Spot[];
  /** What every other dot says. */
  other: string;
  /** Dots that stay unnamed for another reason than the rest. */
  apart?: { at: Record<Shape, Point[]>; text: string }[];
  /** What to do, before anything is open. */
  hint?: string;
}

export const when = (iso: string) =>
  `${new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}, ${iso.slice(11, 19)} UTC`;
const line = (before: string, p: Payment, after = ''): Line => ({ before, amount: dollars(p.usd), after: `${after}${after && ', '}${when(p.at)}`, tx: p.tx });

const END = { wide: 17, tall: 13 };

function onThreads({ linked, twins, caveat, flow }: ThreadCase): Spots {
  const drawn = { wide: drawThreads(linked.threads, WIDE), tall: drawThreads(linked.threads, TALL) };
  const [paid, , emptied] = linked.steps;
  const spots: Spot[] = [
    {
      id: 'account',
      title: flow.from.label,
      button: flow.from.label,
      at: { wide: drawn.wide.account, tall: drawn.tall.account },
      size: END,
      node: flow.from,
      // Others use it too: the reader is told so wherever it is shown.
      text: `${paid!.title}. ${paid!.text} ${caveat}`,
      lines: [],
      next: { id: '0-0', text: 'Follow the money to one wallet' },
    },
    {
      id: 'collector',
      title: flow.to.label,
      button: flow.to.label,
      at: { wide: drawn.wide.collector, tall: drawn.tall.collector },
      size: END,
      node: flow.to,
      text: `${emptied!.title}. ${emptied!.text}`,
      lines: [],
    },
  ];
  // The rows shown wallet by wallet are the first two threads of the drawing.
  const last = twins.rows.length - 1;
  (['left', 'right'] as const).forEach((side, thread) => {
    twins.rows.forEach((row, k) => {
      const w: TwinWallet = row[side];
      const on = { id: `${thread}-${k + 1}`, text: 'Follow the money to the next wallet' };
      const out = { id: 'collector', text: 'Follow the money to the collecting wallet' };
      spots.push({
        id: `${thread}-${k}`,
        title: `Wallet ${k + 1} of ${twins.rows.length} on its thread`,
        button: String(k + 1),
        row: thread ? 'Its twin' : 'One thread',
        at: { wide: drawn.wide.places[thread]![k]!, tall: drawn.tall.places[thread]![k]! },
        size: { wide: 2.7, tall: 1.9 },
        node: { address: w.address, chain: linked.chain },
        text: `It and its twin hired only each other: ${count(row.jobs)} jobs for ${wholeDollars(row.usd)}.`,
        lines: [
          ...w.got.map((p) => line('Got', p, k ? 'from the wallet before it' : 'from the custodial account')),
          ...(w.sent ? [line('Sent', w.sent, 'to the collecting wallet')] : []),
        ],
        next: k < last ? on : w.sent && out,
      });
    });
  });
  const rest = linked.wallets - 2 * twins.rows.length;
  return {
    spots,
    other: `One of the ${rest} wallets we don't name here. A full check comes with every wallet and the payments behind it.`,
  };
}

function onAgents({ linked, agents, flow }: AgentCase): Spots {
  const sweeps = agents.map((a) => a.sweeps.count);
  const drawn = { wide: drawAgents(linked.crowd, sweeps, AGENTS_WIDE), tall: drawAgents(linked.crowd, sweeps, AGENTS_TALL) };
  const payments = sweeps.reduce((a, b) => a + b, 0);
  return {
    spots: [
      ...agents.map((agent, i): Spot => {
        const [buyers, prizes] = agent.from as [number, number];
        return {
          id: agent.address,
          title: agent.name,
          button: agent.name,
          at: { wide: drawn.wide.agents[i]!, tall: drawn.tall.agents[i]! },
          size: { wide: 11, tall: 9 },
          node: { address: agent.address, chain: linked.chain },
          text: `${dollars(buyers)} came in from buyers and ${dollars(prizes)} in prizes. ${dollars(agent.to[0]!)} went to the owner address in ${agent.sweeps.count} payments.`,
          lines: [
            line('Largest payment to the owner address:', agent.sweeps.largest),
            line('Got its last prize,', agent.lastPrize),
            line('Sent on', agent.passedOn),
          ],
          next: { id: 'owner', text: 'Follow the money to the owner address' },
        };
      }),
      {
        id: 'owner',
        title: 'Owner address',
        button: 'Owner address',
        at: { wide: drawn.wide.owner, tall: drawn.tall.owner },
        size: END,
        node: linked.owner,
        text: `${dollars(flow.to[0]!.usd)} came in from the four agents, in ${payments} payments.`,
        lines: [],
      },
    ],
    other: `One of the ${count(linked.crowd.wallets)} wallets that paid the agents. We don't publish buyers' addresses.`,
  };
}

/** The trades themselves come with everyTrade.ts, once the drawing is opened. */
function onTrades({ linked, wheel: { trades, money, others } }: TradeCase): Spots {
  // There and back, there and back: in the order it happened, so nobody adds the two sums up.
  const round = (there: string, back: string) =>
    [...money.lent.map((p) => line(there, p)), ...money.returned.map((p) => line(back, p))].sort((a, b) => (a.after < b.after ? -1 : 1));
  const size = (usd: number) => ({ wide: radiusOf(usd, WHEEL_WIDE), tall: radiusOf(usd, WHEEL_TALL) });
  return {
    spots: [
      {
        id: 'owner',
        title: money.owner.label,
        button: money.owner.label,
        at: { wide: WHEEL_WIDE.owner, tall: WHEEL_TALL.owner },
        size: END,
        node: money.owner,
        lines: [line('Got', money.got), ...round('Handed the second wallet', 'Got back')],
        next: { id: 'money', text: 'Follow the money into the wheel' },
      },
      {
        id: 'money',
        title: 'The money it traded with',
        button: 'The money',
        at: { wide: WHEEL_WIDE.centre, tall: WHEEL_TALL.centre },
        size: size(money.usd),
        node: money.trader,
        lines: round('Got', 'Gave back'),
        next: { id: 'trade-1', text: 'Follow it into its first trade' },
      },
      {
        id: 'others',
        title: "Outsiders' trades",
        button: 'Outsiders',
        at: { wide: WHEEL_WIDE.others, tall: WHEEL_TALL.others },
        // The ring around it, not the speck: nobody could tap that.
        size: { wide: 15, tall: 11 },
        node: others.pool,
        lines: [],
        text: `${others.trades} purchases and sales came to ${dollars(others.usd)} in all. The dot is that sum, on the same scale as the ${trades.length} around the money. The address is the pool they all traded in.`,
      },
    ],
    other: `One of the ${trades.length} trades of ${linked.flaggedLabel ? 'the second wallet' : 'one wallet'}.`,
    hint: 'Drag to move, pinch or scroll to zoom. Open a dot to see the trade and its transaction.',
  };
}

/** The tokens themselves come with everyToken.ts, once the drawing is opened. */
function onStrand({ strand: { beads, first, last } }: StrandCase): Spots {
  const drawn = { wide: string(beads, STRAND_ROOM), tall: string(beads, STRAND_TALL) };
  return {
    spots: [
      {
        id: 'start',
        title: first.node.label,
        button: 'To April 20',
        at: { wide: drawn.wide.start, tall: drawn.tall.start },
        size: END,
        node: first.node,
        lines: [],
        text: 'Our count starts here. This wallet got $113,143 that day, in five payments. The same wallets had been trading since March 29, with small sums at first.',
        next: { id: 'token-1', text: 'Follow the money to the first token' },
      },
      {
        id: 'end',
        title: last.node.label,
        button: 'To December 31',
        at: { wide: drawn.wide.end, tall: drawn.tall.end },
        size: END,
        node: last.node,
        lines: [line('Got', last.got, 'from the wallet before it')],
      },
    ],
    other: `One of the ${count(beads.length)} tokens.`,
    hint: 'Tap a name to see what happened to that token. Drag to move, pinch or scroll to zoom.',
  };
}

/** What opens in a finding's drawing, and what it says. */
export function spotsOf(file: CaseFile): Spots {
  if (file.kind === 'strand') return onStrand(file);
  if (file.kind === 'trades') return onTrades(file);
  return file.kind === 'agents' ? onAgents(file) : onThreads(file);
}
