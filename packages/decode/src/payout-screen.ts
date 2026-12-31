// ─── Payout screen: which wallets on a payout list share a funder ─────────────
//
// chainward.ai/screen: a project sends the list of wallets it is about to pay
// (rewards, cashback, an airdrop) and gets back the groups of wallets that share
// a funder, with the transactions that link each group, and any OFAC hits. For
// every wallet, follow its first direct transfer of the native coin and its first
// stablecoin payment of $1 or more back up to SCREEN_MAX_HOPS funders, stopping
// at contracts and at any wallet that behaves like a service (leftOut): a gas
// station, an exchange or a payout wallet pays half the list and says nothing
// about who holds the wallets. Wallets whose trails meet at one wallet, that
// funded one another, or that were first funded in one transaction form a group.
// Describes where money moved, never who controls a wallet or why.

import { isSanctioned, ofacList } from './ofac.js';
import { HUB_INFLOWS, mapLimit, type FirstFunding, type FundingKind, type Recipients, type SellerChain } from './seller-demand.js';

/** Funders followed back from each wallet, per kind. Each hop is one transfer lookup. */
export const SCREEN_MAX_HOPS = 2;
/** A smaller first stablecoin payment is dust or a welcome gift, not who funded the wallet. */
export const MIN_STABLE_USD = 1;
/**
 * A funder that looks like a service links nobody, and the report names it instead.
 * Speed does most of the work: many services pay the same wallets again and again,
 * so few different addresses show up among their newest 1,000 payments. Raising
 * SERVICE_RECIPIENTS without the speed stop groups strangers by chance.
 * There is no shorter window for wallets with fewer than 1,000 payments: funding many
 * wallets within hours is what one owner does. So a young or small service isn't
 * recognised, and only the note (CHECK_RECIPIENTS) and the question at the top catch it.
 */
/** Its newest 1,000 payments fit into this many days. */
export const FAST_DAYS = 30;
/** It has paid this many different addresses. */
export const SERVICE_RECIPIENTS = 500;
/** It has sent this many transactions. The hire check's own limit (HUB_NONCE) is higher. */
export const SERVICE_SENT = 10_000;
/** A funder that has paid this many addresses, but isn't left out, still links wallets; the group says to look at it. */
export const CHECK_RECIPIENTS = 60;
/** A funder we didn't group on is in the report's table when it is behind this many listed wallets: with fewer there was nothing to group. */
const NOT_GROUPED_MIN = 2;
/** A funder that ties this many wallets, or this share of the list but at least WIDE_MIN, together is asked about at the top of the report. */
const WIDE_WALLETS = 20;
const WIDE_SHARE = 0.1;
const WIDE_MIN = 5;
/** Wallets traced at once. */
export const SCREEN_CONCURRENCY = 3;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

// ─── The list ─────────────────────────────────────────────────────────────────

export interface PayoutEntry {
  /** Lowercased. */
  address: string;
  /** What the project plans to pay this wallet, in its own unit; null when the list gives none. */
  amount: number | null;
}

export interface PayoutList {
  entries: PayoutEntry[];
  /** Non-empty lines with no EVM address (a first-line header is skipped, not listed here). */
  invalid: string[];
  /** Addresses listed more than once; their amounts are added up. */
  duplicates: string[];
}

/**
 * A CSV (or tab- or semicolon-separated) payout list: the first EVM address on
 * each line, and the first number after it as the amount. A first line with no
 * address is a header.
 */
export function parsePayoutList(text: string): PayoutList {
  const byAddress = new Map<string, PayoutEntry>();
  const invalid: string[] = [];
  const duplicates = new Set<string>();
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const first = lines.findIndex((l) => l !== '');
  lines.forEach((line, i) => {
    if (line === '') return;
    const fields = line.split(/[,\t;]/).map((f) => f.trim().replace(/^["']|["']$/g, ''));
    const at = fields.findIndex((f) => ADDRESS.test(f));
    if (at < 0) {
      if (i !== first) invalid.push(line);
      return;
    }
    const address = fields[at]!.toLowerCase();
    const amountField = fields.slice(at + 1).find((f) => f !== '' && Number.isFinite(Number(f.replace(/[$_\s]/g, ''))));
    const amount = amountField === undefined ? null : Number(amountField.replace(/[$_\s]/g, ''));
    const prev = byAddress.get(address);
    if (prev) {
      duplicates.add(address);
      if (amount !== null) prev.amount = (prev.amount ?? 0) + amount;
      return;
    }
    byAddress.set(address, { address, amount });
  });
  return { entries: [...byAddress.values()], invalid, duplicates: [...duplicates] };
}

// ─── Funding trails ───────────────────────────────────────────────────────────

/** Where the funding facts come from. Implementations may throw (a budget, a transport error): the wallet is then reported untraced. */
export interface ScreenFundingSource {
  /** Sender, transaction and block of the address's first incoming transfer of this kind, or null when there is none. Native coin that arrived inside a contract call isn't seen. */
  firstFunding(kind: FundingKind, address: string): Promise<FirstFunding | null>;
  isContract(address: string): Promise<boolean>;
  /** How many transactions it has sent. */
  sent(address: string): Promise<number>;
  /** How many different addresses it has paid, and how fast. */
  recipients(address: string): Promise<Recipients>;
  /** It takes in as many stablecoin payments as an exchange, a router or a custodian. */
  isHub(address: string): Promise<boolean>;
  /** Every address `from` sent stablecoins to in one transaction, except whoever sent the transaction. */
  paidInTx(tx: string, from: string): Promise<string[]>;
}

/** Why we make no group on a funder: it is a contract, or it behaves like a service. */
export type LeftOutReason = 'contract' | 'transactions' | 'fast' | 'receivers' | 'inflows';

/**
 * listed: the funder is another wallet on the list. mint: the transfer came
 * from the zero address (a mint, or a bridge that mints). left_out: the funder
 * links nobody (its hop says why). not_traced: a lookup failed, so the trail is
 * incomplete.
 */
export type TrailStop = 'listed' | 'no_funding' | 'mint' | 'left_out' | 'cycle' | 'max_hops' | 'not_traced';

export interface TrailHop {
  from: string;
  tx: string;
  block: number;
  /** What `from` has paid out, where we looked. */
  paid?: Recipients;
  /** Why `from` links nobody. */
  leftOut?: LeftOutReason;
  /** The lookups failed before we knew whether `from` is a service or a contract, so it can't link wallets. */
  unchecked?: true;
}

export interface ScreenTrail {
  kind: FundingKind;
  /** Funders, nearest first: hops[0] sent the wallet its first transfer of `kind`. */
  hops: TrailHop[];
  stop: TrailStop;
}

function memoSource(source: ScreenFundingSource): Omit<ScreenFundingSource, 'paidInTx'> {
  const memo = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    if (!memo.has(key)) memo.set(key, fn());
    return memo.get(key) as Promise<T>;
  };
  return {
    firstFunding: (kind, a) => once(`f:${kind}:${a}`, () => source.firstFunding(kind, a)),
    isContract: (a) => once(`c:${a}`, () => source.isContract(a)),
    sent: (a) => once(`s:${a}`, () => source.sent(a)),
    recipients: (a) => once(`r:${a}`, () => source.recipients(a)),
    isHub: (a) => once(`h:${a}`, () => source.isHub(a)),
  };
}

/**
 * Whether a funder links nobody, and why. A listed wallet is only asked about what it
 * sends, because the payer's own wallet can be on its list. A contract's payments
 * are looked up too: with `contract` as the only reason, one of its batches still
 * links the wallets it paid; a busy batch tool or payout contract links nobody.
 */
async function leftOut(hop: TrailHop, source: Pick<ScreenFundingSource, 'isContract' | 'sent' | 'recipients' | 'isHub'>, isListed: boolean): Promise<LeftOutReason | undefined> {
  const contract = !isListed && (await source.isContract(hop.from));
  if (!contract && (await source.sent(hop.from)) >= SERVICE_SENT) return 'transactions';
  hop.paid = await source.recipients(hop.from);
  if (hop.paid.days !== null && hop.paid.days <= FAST_DAYS) return 'fast';
  if (hop.paid.addresses >= SERVICE_RECIPIENTS) return 'receivers';
  if (contract) return 'contract';
  if (!isListed && (await source.isHub(hop.from))) return 'inflows';
  return undefined;
}

async function walk(start: string, kind: FundingKind, source: Omit<ScreenFundingSource, 'paidInTx'>, listed: Set<string>, maxHops: number): Promise<ScreenTrail> {
  const hops: TrailHop[] = [];
  const seen = new Set([start]);
  let node = start;
  let checking: TrailHop | null = null;
  try {
    for (let hop = 1; hop <= maxHops; hop++) {
      const funding = await source.firstFunding(kind, node);
      if (!funding) return { kind, hops, stop: 'no_funding' };
      const from = funding.from.toLowerCase();
      hops.push({ from, tx: funding.hash.toLowerCase(), block: funding.block });
      if (from === ZERO_ADDRESS) return { kind, hops, stop: 'mint' };
      if (seen.has(from)) return { kind, hops, stop: 'cycle' };
      checking = hops[hops.length - 1]!;
      const why = await leftOut(checking, source, listed.has(from));
      if (why) {
        checking.leftOut = why;
        return { kind, hops, stop: 'left_out' };
      }
      checking = null;
      if (listed.has(from)) return { kind, hops, stop: 'listed' };
      seen.add(from);
      node = from;
    }
    return { kind, hops, stop: 'max_hops' };
  } catch {
    if (checking) checking.unchecked = true;
    return { kind, hops, stop: 'not_traced' };
  }
}

/** Both funding trails of every wallet, keyed by address. Lookups are shared across wallets. */
export async function traceWallets(
  wallets: string[],
  source: ScreenFundingSource,
  opts: { maxHops?: number; concurrency?: number; onWallet?: (done: number) => void } = {},
): Promise<Map<string, ScreenTrail[]>> {
  const memo = memoSource(source);
  const listed = new Set(wallets);
  const maxHops = opts.maxHops ?? SCREEN_MAX_HOPS;
  let done = 0;
  const trails = await mapLimit(wallets, opts.concurrency ?? SCREEN_CONCURRENCY, async (w) => {
    const both = [await walk(w, 'native', memo, listed, maxHops), await walk(w, 'stable', memo, listed, maxHops)];
    opts.onWallet?.(++done);
    return both;
  });
  return new Map(wallets.map((w, i) => [w, trails[i]!]));
}

async function firstHop(wallet: string, kind: FundingKind, source: Pick<ScreenFundingSource, 'firstFunding'>): Promise<ScreenTrail> {
  try {
    const funding = await source.firstFunding(kind, wallet);
    if (!funding) return { kind, hops: [], stop: 'no_funding' };
    const from = funding.from.toLowerCase();
    const stop = from === ZERO_ADDRESS ? 'mint' : from === wallet ? 'cycle' : 'max_hops';
    return { kind, hops: [{ from, tx: funding.hash.toLowerCase(), block: funding.block }], stop };
  } catch {
    return { kind, hops: [], stop: 'not_traced' };
  }
}

/**
 * Only the wallets' own first funders, for a quick look. It finds the groups traceWallets
 * finds with maxHops 1, in far fewer lookups: a funder that shares neither a second listed
 * wallet nor a transaction links nobody, so only the others are checked for being a service.
 */
export async function traceFirstFunders(
  wallets: string[],
  source: ScreenFundingSource,
  opts: { concurrency?: number; onWallet?: (done: number) => void } = {},
): Promise<Map<string, ScreenTrail[]>> {
  const memo = memoSource(source);
  const listed = new Set(wallets);
  const concurrency = opts.concurrency ?? SCREEN_CONCURRENCY;
  let done = 0;
  const both = await mapLimit(wallets, concurrency, async (w) => {
    const trails = [await firstHop(w, 'native', memo), await firstHop(w, 'stable', memo)];
    opts.onWallet?.(++done);
    return trails;
  });

  // What findLinks joins wallets on: the funder, and the transaction, which can hold payments of several senders.
  const joints = (t: ScreenTrail) => t.hops.flatMap((h) => [h.from, h.tx].map((node) => `${t.kind}:${node}`));
  const behind = new Map<string, number>();
  for (const joint of both.flat().flatMap(joints)) behind.set(joint, (behind.get(joint) ?? 0) + 1);
  const canLink = both.flat().filter((t) => t.stop === 'max_hops' && (listed.has(t.hops[0]!.from) || joints(t).some((j) => behind.get(j)! > 1)));
  await mapLimit(canLink, concurrency, async (t) => {
    const hop = t.hops[0]!;
    try {
      const why = await leftOut(hop, memo, listed.has(hop.from));
      if (why) hop.leftOut = why;
      t.stop = why ? 'left_out' : listed.has(hop.from) ? 'listed' : 'max_hops';
    } catch {
      hop.unchecked = true;
      t.stop = 'not_traced';
    }
  });
  return new Map(wallets.map((w, i) => [w, both[i]!]));
}

/** One transaction of a sender we don't group on that was the first funding of two or more listed wallets, and paid nobody else. */
export interface BatchByHand {
  tx: string;
  from: string;
  /** The listed wallets it paid. */
  wallets: string[];
  /** false: we couldn't read the transaction, so it may have paid others too. */
  complete: boolean;
}

/** Batches through a busy sender make no group, but one that paid only listed wallets is worth a look: a person can fund their own wallets with a public batch tool. */
export async function batchesByHand(trails: Map<string, ScreenTrail[]>, source: Pick<ScreenFundingSource, 'paidInTx'>): Promise<BatchByHand[]> {
  const byTx = new Map<string, { from: string; wallets: string[] }>();
  for (const [wallet, ts] of trails) {
    const first = ts.find((t) => t.kind === 'stable')?.hops[0];
    if (!first?.tx || !first.leftOut || first.leftOut === 'contract') continue;
    const batch = byTx.get(first.tx) ?? { from: first.from, wallets: [] };
    batch.wallets.push(wallet);
    byTx.set(first.tx, batch);
  }
  const out: BatchByHand[] = [];
  for (const [tx, { from, wallets }] of byTx) {
    if (wallets.length < 2) continue;
    const paid = await source.paidInTx(tx, from).catch(() => null);
    if (paid?.some((a) => !trails.has(a))) continue;
    out.push({ tx, from, wallets: [...new Set([...wallets, ...(paid ?? [])])].sort(), complete: paid !== null });
  }
  return out.sort((a, b) => b.wallets.length - a.wallets.length || (a.tx < b.tx ? -1 : 1));
}

// ─── Groups ───────────────────────────────────────────────────────────────────

/**
 * shared_funder: the wallets' trails meet at `via`, which is not a service, a
 * contract or the zero address. listed_funder: `via` is itself on the list and
 * is in the others' trails. same_tx: one transaction (`txs[0]`, sent by `via`)
 * was the first funding of each wallet.
 */
export type LinkKind = 'shared_funder' | 'listed_funder' | 'same_tx';

export interface GroupLink {
  kind: LinkKind;
  funding: FundingKind;
  via: string;
  /** Listed wallets the link joins (for listed_funder, `via` included). */
  wallets: string[];
  /** The transactions that make the link: every hop from each wallet up to `via`. */
  txs: string[];
  /** How far up the farthest wallet's trail `via` is: 1 = it sent the wallet its first transfer. */
  hops: number;
}

export interface ScreenGroup {
  /** 1 = look at first: the largest amount, else the most wallets. */
  rank: number;
  wallets: string[];
  amount: number | null;
  /** Of the whole list's amount. */
  amount_share: number | null;
  links: GroupLink[];
  link_kinds: LinkKind[];
  /** Linked through both the native-coin and the stablecoin trails. */
  both_kinds: boolean;
  /** Funders behind its links that have paid CHECK_RECIPIENTS addresses or more: a person looks at them before the group is used. */
  check_funders: Array<{ address: string; paid: Recipients }>;
  sanctioned: string[];
}

export interface PayoutScreenReport {
  chain: SellerChain;
  generated_at: string;
  max_hops: number;
  wallets: {
    listed: number;
    invalid: number;
    duplicates: number;
    /** At least one trail incomplete because a lookup failed. */
    not_traced: number;
    /** No direct transfer of the native coin and no stablecoin payment visible at all. */
    no_funding: number;
  };
  summary: {
    groups: number;
    grouped_wallets: number;
    grouped_share: number;
    largest_group: number;
    amount_total: number | null;
    grouped_amount: number | null;
    grouped_amount_share: number | null;
    sanctioned: string[];
    /** Funders in any trail that are on the OFAC list, with the listed wallets they funded. */
    sanctioned_funders: Array<{ address: string; wallets: string[] }>;
    /** Funders that tie WIDE_WALLETS wallets or WIDE_SHARE of the list together: the customer's own wallet or a service? */
    wide_funders: Array<{ address: string; wallets: string[] }>;
    /**
     * Every funder no group was made on, and why, most listed wallets first. `wallets` are the listed
     * ones whose trail it ended (and itself, when listed); wallets one of its batches links are left out.
     */
    not_grouped: Array<{ address: string; reason: LeftOutReason; paid: Recipients | null; wallets: string[] }>;
  };
  groups: ScreenGroup[];
  by_hand: BatchByHand[];
  /** How each trail ended, over every wallet and both kinds. */
  trail_stops: Record<TrailStop, number>;
  invalid_lines: string[];
  /** YYYY-MM-DD of the copy of the sanctions list the wallets were compared with. */
  ofac_list_date: string;
  method: string;
  limits: string[];
}

const KIND_LABEL: Record<FundingKind, string> = { native: 'native coin', stable: 'stablecoin' };
const round = (n: number) => Math.round(n * 10_000) / 10_000;
const fmt = (n: number) => n.toLocaleString('en-US');

export const screenMethod = (maxHops: number = SCREEN_MAX_HOPS): string =>
  `For every listed wallet the screen follows the first direct transfer of the native coin it received (ETH on Base, BNB on BNB Chain) and its first incoming stablecoin payment of $${MIN_STABLE_USD} or more (USDC on Base, USDT or USDC on BNB Chain) back to their senders, up to ${maxHops} funder${maxHops === 1 ? '' : 's'}. ` +
  `A trail stops at a contract, at a mint or bridge (the zero address), at another listed wallet, and at a wallet that looks like a service: its newest 1,000 payments fit into ${FAST_DAYS} days, or it has paid ${SERVICE_RECIPIENTS} or more different addresses (counted in those 1,000), sent ${fmt(SERVICE_SENT)} or more transactions, or taken in ${fmt(HUB_INFLOWS)} or more stablecoin payments of at least $0.01 in 30 days. ` +
  'shared_funder: two or more wallets\' trails meet at a wallet that is none of these. listed_funder: a listed wallet is in other listed wallets\' trails. ' +
  'same_tx: one transaction made the first of these payments to two or more listed wallets. ' +
  'Wallets joined by any of these links, directly or through each other, form one group. Groups are ranked by the amount they would receive, else by size.';

export const SCREEN_LIMITS: string[] = [
  'A shared funder is not proof that one person controls the wallets. Teams, families and services fund wallets too.',
  `A wallet that looks like a service links nobody here. One person with many wallets can look the same, so the ones behind ${NOT_GROUPED_MIN} or more wallets on the list are named under "Not grouped", with the reason.`,
  `The other way round, a young or small service can look like one person: with fewer than 1,000 payments and fewer than ${SERVICE_RECIPIENTS} addresses we don't recognise it by its payments. A group whose funder has paid ${CHECK_RECIPIENTS} or more addresses says so: check that funder before you use the group.`,
  "Only each wallet's first direct transfer of the native coin and first incoming stablecoin payment of $1 or more are followed. Later funding, and transfers between listed wallets after that, are not checked.",
  'Trails stop at exchanges, faucets and other services, at contracts, and at mints and bridges: money that passed through one is not followed further, so wallets funded from the same exchange are not grouped, even minutes apart.',
  'Coins (ETH or BNB) that arrived inside a contract call don\'t show up here, so a wallet can have been funded earlier, and "no link found" in payout-screen.csv can miss a link.',
  'A batch payout can fund many wallets in one transaction. same_tx links name the sender so you can judge. A batch through a contract that looks like a service makes no group, even when one person used a public batch tool for their own wallets. When everyone paid in that transaction is on the list, it is named under "Look at these by hand".',
  'OFAC hits are listed wallets, and funders in their trails, whose exact address is in a public copy of the US sanctions list. The summary gives the date of that copy. No hit is not a clearance.',
  'Counts are addresses, not people. Use the result as a list to review, not an automatic ban list. This is on-chain analysis, not compliance advice.',
];

/** Disjoint sets over listed wallets. */
function unionFind(items: string[]) {
  const parent = new Map(items.map((a) => [a, a]));
  const find = (a: string): string => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(a, r);
    return r;
  };
  return {
    find,
    union: (a: string, b: string) => {
      const [ra, rb] = [find(a), find(b)];
      if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
    },
  };
}

/** Trail nodes that say who funded it: every funder but a mint, one we left out, or one we couldn't check. */
function linkHops(t: ScreenTrail): TrailHop[] {
  return t.hops.filter((h) => h.from !== ZERO_ADDRESS && !h.leftOut && !h.unchecked);
}

/** Funders behind enough of the list that only the customer can say what they are. */
const isWide = (wallets: number, listed: number): boolean => wallets >= WIDE_WALLETS || wallets >= Math.max(WIDE_MIN, listed * WIDE_SHARE);

/**
 * Every link between listed wallets the trails show. A funder that links
 * exactly the wallets a nearer funder of the same kind links (the funder's own
 * funder, say) adds nothing and is left out.
 */
export function findLinks(trails: Map<string, ScreenTrail[]>): GroupLink[] {
  const listed = new Set(trails.keys());
  // funding kind + node -> wallet -> the transactions from that wallet up to the node
  const byNode = new Map<string, Map<string, string[]>>();
  // funding kind + first-funding tx -> sender and wallets
  const byTx = new Map<string, { via: string; wallets: Set<string> }>();

  for (const [wallet, ts] of trails) {
    for (const t of ts) {
      const hops = linkHops(t);
      hops.forEach((hop, i) => {
        const key = `${t.kind}:${hop.from}`;
        const members = byNode.get(key) ?? new Map<string, string[]>();
        if (!members.has(wallet)) members.set(wallet, hops.slice(0, i + 1).map((h) => h.tx));
        byNode.set(key, members);
      });
      const first = t.hops[0];
      // A batch paid through a contract still counts, unless the contract pays everybody: whoever sent it paid them all at once.
      const byService = first?.unchecked || (first?.leftOut && first.leftOut !== 'contract');
      if (first?.tx && !byService) {
        const key = `${t.kind}:${first.tx}`;
        const entry = byTx.get(key) ?? { via: first.from, wallets: new Set<string>() };
        entry.wallets.add(wallet);
        byTx.set(key, entry);
      }
    }
  }

  // funding kind + joined wallets -> the nearest funder link for exactly those wallets
  const funderLinks = new Map<string, GroupLink>();
  for (const [key, members] of byNode) {
    const [kind, via] = key.split(':') as [FundingKind, string];
    const isListed = listed.has(via);
    const wallets = [...members.keys()].filter((w) => w !== via).sort();
    if (wallets.length < (isListed ? 1 : 2)) continue;
    const link: GroupLink = {
      kind: isListed ? 'listed_funder' : 'shared_funder',
      funding: kind,
      via,
      wallets: isListed ? [via, ...wallets] : wallets,
      txs: [...new Set(wallets.flatMap((w) => members.get(w)!))],
      hops: Math.max(...wallets.map((w) => members.get(w)!.length)),
    };
    const same = `${kind}:${[...link.wallets].sort().join(',')}`;
    const prev = funderLinks.get(same);
    if (!prev || link.hops < prev.hops) funderLinks.set(same, link);
  }
  const links = [...funderLinks.values()];
  for (const [key, { via, wallets }] of byTx) {
    if (wallets.size < 2) continue;
    links.push({ kind: 'same_tx', funding: key.split(':')[0] as FundingKind, via, wallets: [...wallets].sort(), txs: [key.slice(key.indexOf(':') + 1)], hops: 1 });
  }
  return links;
}

export function buildPayoutScreen(input: {
  chain: SellerChain;
  list: PayoutList;
  trails: Map<string, ScreenTrail[]>;
  /** From batchesByHand. */
  byHand?: BatchByHand[];
  generatedAt: string;
  maxHops?: number;
}): PayoutScreenReport {
  const { list, trails } = input;
  const amounts = new Map(list.entries.map((e) => [e.address, e.amount]));
  const hasAmounts = list.entries.some((e) => e.amount !== null);
  const amountOf = (ws: string[]) => ws.reduce((a, w) => a + (amounts.get(w) ?? 0), 0);
  const amountTotal = hasAmounts ? amountOf(list.entries.map((e) => e.address)) : null;
  const share = (n: number) => (amountTotal ? round(n / amountTotal) : null);

  const links = findLinks(trails);
  const uf = unionFind([...trails.keys()]);
  for (const l of links) for (const w of l.wallets.slice(1)) uf.union(l.wallets[0]!, w);

  const members = new Map<string, string[]>();
  for (const w of trails.keys()) {
    const root = uf.find(w);
    members.set(root, [...(members.get(root) ?? []), w]);
  }
  const paidBy = new Map([...trails.values()].flat().flatMap((t) => t.hops.flatMap((h) => (h.paid ? [[h.from, h.paid] as const] : []))));
  const groups: ScreenGroup[] = [...members.values()]
    .filter((ws) => ws.length >= 2)
    .map((ws) => {
      const wallets = ws.sort();
      const root = uf.find(wallets[0]!);
      const groupLinks = links.filter((l) => uf.find(l.wallets[0]!) === root);
      const amount = hasAmounts ? amountOf(wallets) : null;
      return {
        rank: 0,
        wallets,
        amount,
        amount_share: amount === null ? null : share(amount),
        links: groupLinks,
        link_kinds: [...new Set(groupLinks.map((l) => l.kind))],
        both_kinds: new Set(groupLinks.map((l) => l.funding)).size === 2,
        check_funders: [...new Set(groupLinks.map((l) => l.via))].flatMap((address) => {
          const paid = paidBy.get(address);
          return paid && paid.addresses >= CHECK_RECIPIENTS ? [{ address, paid }] : [];
        }),
        sanctioned: wallets.filter((w) => isSanctioned(w)),
      };
    })
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0) || b.wallets.length - a.wallets.length || (a.wallets[0]! < b.wallets[0]! ? -1 : 1));
  groups.forEach((g, i) => (g.rank = i + 1));

  const trailStops = Object.fromEntries(
    (['listed', 'no_funding', 'mint', 'left_out', 'cycle', 'max_hops', 'not_traced'] as TrailStop[]).map((s) => [s, 0]),
  ) as Record<TrailStop, number>;
  const sanctionedFunders = new Map<string, Set<string>>();
  const tied = new Map<string, Set<string>>();
  for (const l of links) tied.set(l.via, new Set([...(tied.get(l.via) ?? []), ...l.wallets]));
  const notGrouped = new Map<string, { reason: LeftOutReason; paid: Recipients | null; wallets: Set<string> }>();
  let notTraced = 0;
  let noFunding = 0;
  for (const [wallet, ts] of trails) {
    for (const t of ts) {
      trailStops[t.stop] += 1;
      const last = t.hops.at(-1);
      if (last?.leftOut && !tied.get(last.from)?.has(wallet)) {
        const f = notGrouped.get(last.from) ?? { reason: last.leftOut, paid: last.paid ?? null, wallets: new Set(trails.has(last.from) ? [last.from] : []) };
        f.wallets.add(wallet);
        notGrouped.set(last.from, f);
      }
      for (const h of t.hops) {
        if (h.from !== ZERO_ADDRESS && isSanctioned(h.from)) sanctionedFunders.set(h.from, (sanctionedFunders.get(h.from) ?? new Set()).add(wallet));
      }
    }
    if (ts.some((t) => t.stop === 'not_traced')) notTraced += 1;
    if (ts.every((t) => t.stop === 'no_funding' && t.hops.length === 0)) noFunding += 1;
  }

  const grouped = groups.flatMap((g) => g.wallets);
  const listedCount = list.entries.length;
  const byWallets = (a: { address: string; wallets: string[] }, b: typeof a) => b.wallets.length - a.wallets.length || (a.address < b.address ? -1 : 1);
  return {
    chain: input.chain,
    generated_at: input.generatedAt,
    max_hops: input.maxHops ?? SCREEN_MAX_HOPS,
    wallets: { listed: listedCount, invalid: list.invalid.length, duplicates: list.duplicates.length, not_traced: notTraced, no_funding: noFunding },
    summary: {
      groups: groups.length,
      grouped_wallets: grouped.length,
      grouped_share: listedCount ? round(grouped.length / listedCount) : 0,
      largest_group: Math.max(0, ...groups.map((g) => g.wallets.length)),
      amount_total: amountTotal,
      grouped_amount: hasAmounts ? amountOf(grouped) : null,
      grouped_amount_share: hasAmounts ? share(amountOf(grouped)) : null,
      sanctioned: list.entries.map((e) => e.address).filter((a) => isSanctioned(a)),
      sanctioned_funders: [...sanctionedFunders].map(([address, ws]) => ({ address, wallets: [...ws].sort() })),
      wide_funders: [...tied].filter(([, ws]) => isWide(ws.size, listedCount)).map(([address, ws]) => ({ address, wallets: [...ws].sort() })).sort(byWallets),
      not_grouped: [...notGrouped].map(([address, f]) => ({ address, reason: f.reason, paid: f.paid, wallets: [...f.wallets].sort() })).sort(byWallets),
    },
    groups,
    by_hand: input.byHand ?? [],
    trail_stops: trailStops,
    invalid_lines: list.invalid,
    ofac_list_date: ofacList().fetched_at,
    method: screenMethod(input.maxHops),
    limits: SCREEN_LIMITS,
  };
}

// ─── The report a project reads ───────────────────────────────────────────────

const CHAIN_NAME: Record<SellerChain, string> = { base: 'Base', bsc: 'BNB Chain' };
const EXPLORER: Record<SellerChain, string> = { base: 'https://basescan.org', bsc: 'https://bscscan.com' };
/** Wallets and links printed per group, and transactions per link; the JSON has all of them. */
const MD_MAX_ROWS = 25;
const MD_MAX_TXS = 10;
const MD_MAX_WIDE = 5;
const MD_MAX_NOT_GROUPED = 25;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const pct = (n: number | null) => (n === null ? '' : `${(n * 100).toFixed(1)}%`);
const paidCount = (p: Recipients) => `${p.more ? 'at least ' : ''}${fmt(p.addresses)}`;
const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const LINK_LABEL: Record<LinkKind, string> = { shared_funder: 'shared funder', listed_funder: 'funded by a listed wallet', same_tx: 'same funding transaction' };

/** What a funder we didn't group on is, after "a wallet that" or in a table. */
function leftOutText(reason: LeftOutReason, paid: Recipients | null | undefined): string {
  switch (reason) {
    case 'contract':
      return 'is a contract';
    case 'transactions':
      return `has sent ${fmt(SERVICE_SENT)} or more transactions`;
    case 'fast':
      return `made its newest 1,000 payments within ${FAST_DAYS} days`;
    case 'receivers':
      return `has paid ${paidCount(paid!)} addresses`;
    case 'inflows':
      return `took in ${fmt(HUB_INFLOWS)} or more payments in 30 days`;
  }
}

/** The one-page summary first, then each group with the transactions that link it, then method and limits. */
export function renderPayoutScreen(r: PayoutScreenReport): string {
  const x = EXPLORER[r.chain];
  const addr = (a: string) => `[${short(a)}](${x}/address/${a})`;
  const tx = (h: string) => `[${h.slice(0, 10)}…](${x}/tx/${h})`;
  const s = r.summary;
  const out: string[] = [];

  out.push(`# Payout list screen: ${CHAIN_NAME[r.chain]}`, '', `Screened ${r.generated_at.slice(0, 10)}. ${fmt(r.wallets.listed)} wallets.`, '');
  if (s.wide_funders.length > 0) {
    out.push('**Is this your own wallet or a service? Tell us before you use this list.**', '');
    for (const f of s.wide_funders.slice(0, MD_MAX_WIDE)) out.push(`- ${addr(f.address)} ties ${fmt(f.wallets.length)} of the ${fmt(r.wallets.listed)} wallets together.`);
    if (s.wide_funders.length > MD_MAX_WIDE) out.push(`- and ${fmt(s.wide_funders.length - MD_MAX_WIDE)} more (all in payout-screen.json)`);
    out.push('');
  }
  out.push('## Summary', '');
  out.push(`- **${fmt(s.grouped_wallets)} of ${fmt(r.wallets.listed)} wallets (${pct(s.grouped_share)}) fall into ${fmt(s.groups)} group${s.groups === 1 ? '' : 's'} that share a funder.**`);
  if (s.groups > 0) out.push(`- The largest group has ${fmt(s.largest_group)} wallets.`);
  if (s.amount_total !== null && s.grouped_amount !== null) {
    out.push(`- Grouped wallets would receive ${money(s.grouped_amount)} of ${money(s.amount_total)} (${pct(s.grouped_amount_share)}).`);
  }
  out.push(
    s.sanctioned.length > 0
      ? `- **OFAC: ${s.sanctioned.length} listed wallet${s.sanctioned.length === 1 ? ' is' : 's are'} on the sanctions list:** ${s.sanctioned.map(addr).join(', ')}. We used the copy of the list from ${r.ofac_list_date}.`
      : `- OFAC: no listed wallet is on the sanctions list, in the copy we downloaded on ${r.ofac_list_date}. Only exact addresses count.`,
  );
  if (s.sanctioned_funders.length > 0) {
    out.push(`- **OFAC: ${s.sanctioned_funders.length} funder${s.sanctioned_funders.length === 1 ? '' : 's'} in the trails ${s.sanctioned_funders.length === 1 ? 'is' : 'are'} on the sanctions list** (${s.sanctioned_funders.map((f) => `${addr(f.address)}, ${f.wallets.length} wallet${f.wallets.length === 1 ? '' : 's'}`).join('; ')}).`);
  }
  const groupOf = new Map(r.groups.flatMap((g) => g.wallets.map((w) => [w, g.rank] as const)));
  // An exchange behind a group's own funder took nothing from the reader: its wallets are together already.
  const togetherAnyway = (ws: string[]) => groupOf.has(ws[0]!) && new Set(ws.map((w) => groupOf.get(w))).size === 1;
  const notGrouped = s.not_grouped.filter((f) => f.wallets.length >= NOT_GROUPED_MIN && !togetherAnyway(f.wallets));
  if (notGrouped.length > 0) {
    const n = new Set(notGrouped.flatMap((f) => f.wallets)).size;
    out.push(`- The first funds we can see for ${fmt(n)} wallets lead to ${notGrouped.length === 1 ? 'a funder' : `${fmt(notGrouped.length)} funders`} we don't group on, such as a service, an exchange or a contract: see "Not grouped" below.`);
  }
  if (r.by_hand.length > 0) {
    out.push(`- ${r.by_hand.length === 1 ? 'One transaction' : `${fmt(r.by_hand.length)} transactions`} of a busy sender paid only wallets on your list: see "Look at these by hand" below.`);
  }
  const gaps: string[] = [];
  if (r.wallets.not_traced) gaps.push(`${fmt(r.wallets.not_traced)} could not be fully traced`);
  if (r.wallets.no_funding) gaps.push(`${fmt(r.wallets.no_funding)} have no direct transfer of the native coin and no stablecoin payment of $${MIN_STABLE_USD} or more coming in`);
  if (r.wallets.invalid) gaps.push(`${fmt(r.wallets.invalid)} lines had no wallet address`);
  if (r.wallets.duplicates) gaps.push(`${fmt(r.wallets.duplicates)} wallets were listed twice or more (amounts added up)`);
  if (gaps.length) out.push(`- Gaps: ${gaps.join('; ')}.`);
  out.push('');

  if (r.groups.length > 0) {
    out.push('## Look at these first', '');
    out.push(`| # | Wallets |${s.amount_total !== null ? ' Amount (share) |' : ''} Linked by |`);
    out.push(`|---:|---:|${s.amount_total !== null ? '---:|' : ''}---|`);
    for (const g of r.groups.slice(0, 10)) {
      const amount = g.amount !== null ? ` ${money(g.amount)} (${pct(g.amount_share)}) |` : '';
      const how = g.link_kinds.map((k) => LINK_LABEL[k]).join(', ') + (g.both_kinds ? '; native coin and stablecoin' : '') + (g.check_funders.length ? '; **check the funder**' : '');
      out.push(`| ${g.rank} | ${fmt(g.wallets.length)} |${amount} ${how} |`);
    }
    out.push('');

    out.push('## Groups', '');
    for (const g of r.groups) {
      out.push(`### Group ${g.rank}: ${fmt(g.wallets.length)} wallets${g.amount !== null ? `, ${money(g.amount)} (${pct(g.amount_share)})` : ''}`, '');
      if (g.sanctioned.length) out.push(`**On the OFAC list:** ${g.sanctioned.map(addr).join(', ')}`, '');
      for (const f of g.check_funders) out.push(`${addr(f.address)}: **This wallet has paid ${paidCount(f.paid)} other addresses. Check that it isn't a service.**`, '');
      out.push('Linked by:', '');
      for (const l of g.links.slice(0, MD_MAX_ROWS)) {
        const via = l.kind === 'same_tx' ? `sent by ${addr(l.via)}` : `${addr(l.via)}, ${l.hops === 1 ? 'the direct funder' : `up to ${l.hops} hops up`}`;
        const txs = l.txs.slice(0, MD_MAX_TXS).map(tx).join(', ') + (l.txs.length > MD_MAX_TXS ? `, and ${fmt(l.txs.length - MD_MAX_TXS)} more` : '');
        out.push(`- **${LINK_LABEL[l.kind]}** (${KIND_LABEL[l.funding]}), ${via}: ${fmt(l.wallets.length)} wallets. Transactions: ${txs}`);
      }
      if (g.links.length > MD_MAX_ROWS) out.push(`- and ${fmt(g.links.length - MD_MAX_ROWS)} more links (all in payout-screen.json)`);
      out.push('', 'Wallets:', '');
      for (const w of g.wallets.slice(0, MD_MAX_ROWS)) out.push(`- ${addr(w)}`);
      if (g.wallets.length > MD_MAX_ROWS) out.push(`- and ${fmt(g.wallets.length - MD_MAX_ROWS)} more (all in payout-screen.csv)`);
      out.push('');
    }
  }

  if (r.by_hand.length > 0) {
    out.push('## Look at these by hand', '');
    out.push("Each of these transactions paid several wallets on your list at once. The sender pays very many others, so we made no group. It can be one person using a batch tool, or an ordinary payout.", '');
    for (const b of r.by_hand.slice(0, MD_MAX_ROWS)) {
      out.push(`- ${tx(b.tx)}, from ${addr(b.from)}: ${fmt(b.wallets.length)} wallets, ${b.complete ? 'and everyone it paid is on your list' : "and we couldn't read whether it paid others too"}.`);
    }
    if (r.by_hand.length > MD_MAX_ROWS) out.push(`- and ${fmt(r.by_hand.length - MD_MAX_ROWS)} more (all in payout-screen.json)`);
    out.push('');
  }

  if (notGrouped.length > 0) {
    out.push('## Not grouped', '');
    out.push('These funders look like services, exchanges or contracts, so we make no group on them. One person with many wallets can look the same. If you know one of these, tell us.', '');
    out.push("| Funder | Why we don't group on it | Wallets on your list |", '|---|---|---:|');
    for (const f of notGrouped.slice(0, MD_MAX_NOT_GROUPED)) out.push(`| ${addr(f.address)} | It ${leftOutText(f.reason, f.paid)}. | ${fmt(f.wallets.length)} |`);
    if (notGrouped.length > MD_MAX_NOT_GROUPED) out.push('', `And ${fmt(notGrouped.length - MD_MAX_NOT_GROUPED)} more (all in payout-screen.json).`);
    if (s.not_grouped.length > notGrouped.length) out.push('', 'Not in this table, but in payout-screen.json: funders like these behind a single wallet, or behind wallets that are one group already.');
    out.push('');
  }

  out.push('## Method', '', r.method, '');
  out.push('## Limits', '', ...r.limits.map((l) => `- ${l}`), '');
  return out.join('\n');
}

// ─── The file with every wallet ───────────────────────────────────────────────

/** In the CSV's group column, next to the group numbers. */
export const NO_LINK = 'no link found';
/** It leads to a funder that is behind other listed wallets too, but that we don't group on. */
export const NOT_GROUPED = 'not grouped';
export const NOT_TRACED = 'not traced';

const csvField = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const others = (n: number) => `${fmt(n)} other wallet${n === 1 ? '' : 's'} on the list`;

/** In front of where a trail ends. The native coin's carries its limit, so that "none" and "no link found" don't read as more than they are. */
const TRAIL_LABEL: Record<FundingKind, string> = { native: 'native coin (direct transfers only)', stable: 'stablecoin' };
const FIRST_LABEL: Record<FundingKind, string> = { native: 'first direct transfer of the native coin', stable: `first stablecoin payment of $${MIN_STABLE_USD} or more` };

/** One link, told from one wallet's side, with the transactions between it and the funder. */
function linkReason(wallet: string, l: GroupLink, trails: ScreenTrail[]): string {
  const first = FIRST_LABEL[l.funding];
  if (l.kind === 'same_tx') return `${first} came in one transaction with ${others(l.wallets.length - 1)}: ${l.txs[0]}, sent by ${l.via}`;
  if (l.via === wallet) return `funded ${others(l.wallets.length - 1)}${l.hops > 1 ? ', directly or through another wallet' : ''} (${KIND_LABEL[l.funding]})`;
  const hops = linkHops(trails.find((t) => t.kind === l.funding)!);
  const steps = hops.findIndex((h) => h.from === l.via) + 1;
  const txs = hops.slice(0, steps).map((h) => h.tx);
  const from = `${first} ${steps === 1 ? 'came from' : `goes back ${steps} steps to`} ${l.via}`;
  const shared = l.kind === 'listed_funder' ? 'which is on the list too' : `like that of ${others(l.wallets.length - 1)}`;
  return `${from}, ${shared}: ${txs.join(' ')}`;
}

/** What a finished trail that links nothing showed. */
function trailNote(t: ScreenTrail): string {
  const hop = t.hops.at(-1);
  const last = hop?.from;
  if (hop?.leftOut) return `stops at a ${hop.leftOut === 'contract' ? 'contract' : `wallet that ${leftOutText(hop.leftOut, hop.paid)}`}, ${last}`;
  switch (t.stop) {
    case 'no_funding':
      return t.hops.length === 0 ? `none${t.kind === 'stable' ? ` of $${MIN_STABLE_USD} or more` : ''} seen coming in` : `followed back to ${last}`;
    case 'mint':
      return 'came from a mint or a bridge';
    default:
      return `followed back to ${last}`;
  }
}

/**
 * One line per wallet, in the list's order: its group's number, "not grouped",
 * "no link found" or "not traced", and why. "No link found" is only said of a
 * wallet whose two trails were both followed to their end, and that shares no
 * funder with another listed wallet, not even one we don't group on.
 */
export function renderPayoutCsv(r: PayoutScreenReport, list: PayoutList, trails: Map<string, ScreenTrail[]>): string {
  const groups = new Map<string, { rank: number; links: GroupLink[]; check: Map<string, Recipients> }>();
  for (const g of r.groups) {
    const check = new Map(g.check_funders.map((f) => [f.address, f.paid]));
    for (const w of g.wallets) groups.set(w, { rank: g.rank, links: [], check });
    for (const l of g.links) for (const w of l.wallets) groups.get(w)!.links.push(l);
  }
  const finished = (w: string) => {
    const ts = trails.get(w);
    return ts !== undefined && ts.length > 0 && ts.every((t) => t.stop !== 'not_traced');
  };
  const shared = new Map(r.summary.not_grouped.filter((f) => f.wallets.length >= NOT_GROUPED_MIN).map((f) => [f.address, f]));
  /** The funders a wallet shares with others although we don't group on them, and where its other trail ends. */
  const leads = (address: string, ts: ScreenTrail[]): string[] => {
    const ends = new Map<string, FundingKind[]>();
    const rest: string[] = [];
    for (const t of ts) {
      const from = t.hops.at(-1)?.from;
      if (from && t.stop === 'left_out' && shared.get(from)?.wallets.includes(address)) ends.set(from, [...(ends.get(from) ?? []), t.kind]);
      else rest.push(`${TRAIL_LABEL[t.kind]}: ${trailNote(t)}`);
    }
    const out = [...ends].map(([from, kinds]) => {
      const f = shared.get(from)!;
      return `leads to ${from}, which ${leftOutText(f.reason, f.paid)}, like ${others(f.wallets.length - 1)} (${kinds.map((k) => KIND_LABEL[k]).join(' and ')})`;
    });
    const own = shared.get(address);
    if (own) out.unshift(`funded ${others(own.wallets.length - 1)}, but it ${leftOutText(own.reason, own.paid)}`);
    if (out.length === 0) return [];
    const batch = r.by_hand.find((b) => b.wallets.includes(address));
    if (batch) out.push(`paid in one transaction with ${others(batch.wallets.length - 1)}${batch.complete ? ' and nobody else' : ''}: ${batch.tx}`);
    return [...out, ...rest];
  };
  const everyWallet = list.entries.every((e) => finished(e.address));
  const rows = list.entries.map(({ address }) => {
    const ts = trails.get(address) ?? [];
    const group = groups.get(address);
    if (group) {
      const why = group.links.map((l) => linkReason(address, l, ts));
      for (const via of new Set(group.links.map((l) => l.via))) {
        const paid = group.check.get(via);
        if (paid) why.push(`${via} has paid ${paidCount(paid)} other addresses, so check that it isn't a service`);
      }
      if (!finished(address)) why.push('a lookup failed, so there may be more links');
      return [address, String(group.rank), why.join('; ')];
    }
    if (!finished(address)) return [address, NOT_TRACED, 'a lookup failed or we ran out of lookups before this wallet was fully checked'];
    const why = leads(address, ts);
    if (why.length > 0) return [address, NOT_GROUPED, why.join('; ')];
    const found = `no link found to ${everyWallet ? 'another wallet on the list' : 'the wallets we could trace'}`;
    return [address, NO_LINK, [found, ...ts.map((t) => `${TRAIL_LABEL[t.kind]}: ${trailNote(t)}`)].join('; ')];
  });
  return [['wallet', 'group', 'why'], ...rows].map((row) => row.map(csvField).join(',')).join('\n') + '\n';
}
