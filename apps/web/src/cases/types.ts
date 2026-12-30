import type { ChainCheck } from '@/components/evidence/ChainBadge';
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

/** The evidence behind a published finding, for the diagrams on its page and in the sample report. */
export interface CaseFile {
  slug: string;
  program: string;
  checks: ChainCheck[];
  /** The whole program: what we flagged, of what. */
  flagged: { usd: number; ofUsd: number; wallets: number; ofWallets: number };
  /** The address that identifies whoever is behind the group, for a stable operator ID. */
  operatorAnchor: string;
  linked: {
    verdict: string;
    flaggedUsd: number;
    flaggedText: string;
    wallets: number;
    chain: ExplorerChain;
    ties: Ties;
    threads: Thread[];
    steps: { when: string; title: string; text: string; node?: NamedAddress }[];
    note: string;
  };
  signals: Signal[];
  /** What weakens the evidence, said where the evidence is shown. */
  caveat?: string;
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
