import type { ChainCheck } from '@/components/evidence/ChainBadge';
import type { Bead } from '@/components/evidence/strand';
import type { Thread } from '@/components/evidence/threads';
import type { ExplorerChain } from '@/lib/explorer';

/** One wallet, contract or account a case names. */
export interface NamedAddress {
  label: string;
  address: string;
  chain: ExplorerChain;
  /** Six digits a side where a look-alike shares the usual four. */
  digits?: number;
}

/** One kind of evidence: how much of what could show it does. */
export interface Signal {
  name: string;
  hit: number;
  of: number;
  text: string;
}

export type Confidence = 'High' | 'Medium' | 'Low';

/** What ties a group together, as counts of its wallets. */
export interface Ties {
  wallets: number;
  /** Paid, or were paid by, another wallet of the group. A shared exchange or custodian does not count. */
  byTransfer: number;
  /** First money in the same burst of payments from one account. */
  inBurst: number;
  /** Hired within minutes of signing up. */
  atSignup: number;
  sameCashOut: number;
}

export interface GroupRow extends Ties {
  chain: ExplorerChain;
  usd: number;
  /** The group the page draws. */
  shown: boolean;
}

export interface Payment {
  usd: number;
  at: string;
  tx: string;
}

export interface TwinWallet {
  address: string;
  /** What it was given: once, by the wallet before it, or by the account at the start. */
  got: Payment[];
  /** What it paid the collecting address. */
  sent?: Payment;
}

/** What every drawing of linked wallets says beside itself, whatever shape the evidence has. */
interface Linked {
  verdict: string;
  /** How to read the drawing, above it, where that can't be seen at a glance. */
  about?: string;
  /** Who is tied together, as the line under the verdict starts: "326 wallets". */
  who: string;
  /** What the big number is called. Trades add up to it with the same money over and over, so those aren't "flagged" dollars. */
  flaggedLabel?: string;
  flaggedUsd: number;
  flaggedText: string;
  /** Counts for the panel, in order. */
  facts: { name: string; value: number }[];
  chain: ExplorerChain;
  ties: Ties;
  steps: { when: string; title: string; text: string; node?: NamedAddress }[];
  note: string;
}

interface CaseCommon {
  slug: string;
  program: string;
  checks: ChainCheck[];
  /** The address that identifies whoever is behind the group, for a stable operator ID. */
  operatorAnchor: string;
  signals: Signal[];
  /** What weakens the evidence, said where the evidence is shown. */
  caveat?: string;
}

/** Wallets that passed money along to each other: threads from one account to one address. */
export interface ThreadCase extends CaseCommon {
  kind: 'threads';
  /** The whole program: what we flagged, of what. */
  flagged: { usd: number; ofUsd: number; wallets: number; ofWallets: number };
  linked: Linked & { wallets: number; jobs: number; threads: Thread[] };
  flow: {
    verdict: string;
    from: NamedAddress;
    contract: NamedAddress;
    to: NamedAddress;
    inUsd: number;
    inText: string;
    roundUsd: number;
    roundText: string;
    backUsd: number;
    feesUsd: number;
    feesText: string;
    outUsd: number;
    /** When the last of it arrived, and how long the whole burst took. */
    outAt: string;
    outSeconds: number;
    outText: string;
    rest: string;
  };
  twins: {
    verdict: string;
    text: string;
    rows: { left: TwinWallet; right: TwinWallet; jobs: number; usd: number }[];
  };
  groups: { count: number; top: GroupRow[] };
}

/** One of several sellers that turn out to be one operation. */
export interface Agent {
  name: string;
  /** Fits on a phone, four in a row. */
  short: string;
  address: string;
  /** The transaction that launched its token. */
  launch: { at: string; tx: string };
  /** What came in, from each source of the flow, and what went out to each end of it. */
  from: number[];
  to: number[];
  /** The last prize it won, and the payment that passed it to the owner. */
  lastPrize: Payment;
  passedOn: Payment;
  /** All its payments to the owner: how many, and the largest. */
  sweeps: { count: number; largest: Payment };
}

export interface FlowEnd {
  usd: number;
  text: string;
  node: NamedAddress;
}

/** Sellers listed as separate businesses, with one crowd of buyers and one owner. */
export interface AgentCase extends CaseCommon {
  kind: 'agents';
  linked: Linked & {
    /** The buyers: all of them, and those that paid every agent. */
    crowd: { wallets: number; paidAll: number };
    owner: NamedAddress;
  };
  agents: Agent[];
  flow: { verdict: string; from: FlowEnd[]; to: FlowEnd[]; rest: string };
  proof: { verdict: string; text: string; note: string };
}

/** One wallet that made nearly all of a token's trading, with money that went round and round. */
export interface TradeCase extends CaseCommon {
  kind: 'trades';
  linked: Linked;
  wheel: {
    /** Dollars of every large trade in the order they were made. Below zero it sold. */
    trades: number[];
    /** The most they were made with, and what they were made with after that. */
    money: { usd: number; then: number; owner: NamedAddress; trader: NamedAddress; got: Payment; lent: Payment[]; returned: Payment[] };
    others: { usd: number; trades: number; pool: NamedAddress };
  };
  /** The token's traders, and how many of them lead back to one wallet. */
  crowd: {
    verdict: string;
    sub: string;
    text: string;
    note: string;
    /** The wallets in between, and how many traders each of them paid. */
    payers: { node: NamedAddress; paid: number }[];
    /** Large trades of the second wallet, as in the wheel. */
    second: number;
    /** Everybody else who got the tokens or gave them. */
    outsiders: number;
  };
}

/** One sum of money that went through many tokens, one after the other. */
export interface StrandCase extends CaseCommon {
  kind: 'strand';
  linked: Linked;
  strand: {
    beads: (Bead & {
      /** It carries the name of a company, a product or a person that has nothing to do with it. */
      famous: boolean;
    })[];
    /** From which token to which, where there is room for a piece only. */
    piece: [number, number];
    /** All of them as a file. */
    list: string;
    /** The wallet that had the money when our count starts, and the one that had it last. */
    first: { node: NamedAddress };
    last: { node: NamedAddress; got: Payment };
  };
  /** One of the tokens: what its page showed a buyer, and how much of that came from the pot. */
  seen: {
    verdict: string;
    sub: string;
    token: NamedAddress;
    parts: { name: string; pot: number; others: number; money?: boolean; text: string }[];
    note: string;
  };
}

/** The evidence behind a published finding, for the diagrams on its page and in the sample report. */
export type CaseFile = ThreadCase | AgentCase | TradeCase | StrandCase;
