// ─── Payout look: a quick look at a payout list, for the MCP server ───────────
//
// check_payout_list in packages/mcp-server: an assistant sends up to LOOK_MAX_WALLETS
// wallets and gets back how many look linked and the clearest groups. It is the first
// step of the payout screen (payout-screen.ts) and no more than that: each wallet's own
// first funders, read by a machine. Everything beyond that is ours to do, and the answer
// says where to ask for it.
//
// The API takes the list (apps/api/src/routes/screenLooks.ts), the indexer reads the
// chain (packages/indexer/src/workers/payoutLook.ts), and LookState is what they pass
// each other through Redis.

import { riskChainTxUrl } from '@chainward/common';
import { isAddress } from 'viem';
import {
  MIN_STABLE_USD,
  buildPayoutScreen,
  parsePayoutList,
  traceFirstFunders,
  type GroupLink,
  type PayoutList,
  type PayoutScreenReport,
  type ScreenFundingSource,
  type ScreenGroup,
  type ScreenTrail,
} from './payout-screen.js';
import type { FundingKind, SellerChain } from './seller-demand.js';

export const LOOK_MIN_WALLETS = 2;
export const LOOK_MAX_WALLETS = 100;
/** Groups shown with their wallets and transactions; the others are only counted. */
export const LOOK_GROUPS_SHOWN = 3;
const WALLETS_SHOWN = 10;
const LINKS_SHOWN = 4;
const TXS_SHOWN = 6;
/** Addresses named in one sentence. */
const ADDRESSES_NAMED = 5;

const ASK = 'https://chainward.ai/#ask or hello@chainward.ai';

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const some = (addresses: string[]) =>
  addresses.slice(0, ADDRESSES_NAMED).join(', ') + (addresses.length > ADDRESSES_NAMED ? ` and ${fmt(addresses.length - ADDRESSES_NAMED)} more` : '');

// ─── Between the API and the indexer ──────────────────────────────────────────

export const LOOK_QUEUE = 'payout-look';
/** The answer is kept this long, under an id only the caller has. */
export const LOOK_KEPT_SEC = 86_400;
export const lookKey = (id: string) => `payout-look:${id}`;
/** One takes 120 of the 300 units a second that the site and its webhooks need as well. */
export const LOOKUPS_PER_SECOND = 1;
/** Lookups spent on looks on a UTC day (YYYY-MM-DD). The API reserves one a wallet, the indexer puts the true number there. */
export const lookupsKey = (day: string) => `payout-look:lookups:${day}`;

export interface LookJob {
  chain: SellerChain;
  list: PayoutList;
  /** The UTC day its lookups were reserved on. */
  day: string;
}

export type LookState =
  | { status: 'waiting'; wallets: number }
  | { status: 'running'; wallets: number; wallets_read: number; updated_at: string }
  | { status: 'ready'; look: PayoutLook }
  | { status: 'failed'; error: string };

// ─── The list ─────────────────────────────────────────────────────────────────

/** 0x and hex, of any length: a wallet address has 40 characters after the 0x. */
const HEX = /0x[0-9a-fA-F]+/g;
/** 1,250 or 1.250,00 or 2.5k: read as a plain number it would be another amount. */
const NOT_PLAIN = /\d,\d{3}(?!\d)|\.\d{3},\d|\d[km]\b/i;
/** Shorter hex is a label or a number, not an address somebody cut short. */
const HEX_WORTH_NAMING = 12;

/** Upper and lower case in an address are a checksum: a wrong one means a character changed on the way. */
function copiedWrong(hex: string): boolean {
  if (hex.length !== 42) return true;
  const digits = hex.slice(2);
  const oneCase = digits === digits.toLowerCase() || digits === digits.toUpperCase();
  return !oneCase && !isAddress(hex);
}

/**
 * A list as an assistant pastes it: one wallet on each line and its amount after it. Stricter
 * than parsePayoutList, because an assistant copies addresses character by character and
 * can slip: what looks wrong is refused with a message it can act on. Only addresses and
 * amounts come out, never the rest of a line.
 */
export function parseLookList(text: string): { ok: true; list: PayoutList } | { ok: false; message: string } {
  const refuse = (message: string) => ({ ok: false as const, message });
  const kept: string[] = [];
  const wrong: string[] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line.trim() === '') continue;
    const hexes = (line.match(HEX) ?? []).filter((h) => h.length > HEX_WORTH_NAMING);
    if (hexes.length > 1) return refuse(`Line ${i + 1} has ${hexes.length} addresses. Put one wallet on each line, with its amount after it.`);
    const [address] = hexes;
    if (!address) {
      kept.push('-');
      continue;
    }
    if (copiedWrong(address)) {
      wrong.push(address);
      continue;
    }
    const rest = line.slice(line.indexOf(address) + address.length);
    if (NOT_PLAIN.test(rest)) return refuse(`Line ${i + 1}: write the amount as one plain number, like 1234.50.`);
    kept.push(`${address},${/\d+(?:\.\d+)?/.exec(rest)?.[0] ?? ''}`);
  }
  if (wrong.length > 0) {
    const one = wrong.length === 1;
    return refuse(
      `${one ? 'One address was' : `${wrong.length} addresses were`} copied wrong (a character is missing, extra or changed): ${some(wrong)}. Copy ${one ? 'it' : 'them'} again from the source and send the whole list.`,
    );
  }
  const list = parsePayoutList(kept.join('\n'));
  const n = list.entries.length;
  if (n < LOOK_MIN_WALLETS) {
    return refuse(
      `The list has ${n === 0 ? 'no 0x address' : 'only one wallet'} on it. This look reads ${LOOK_MIN_WALLETS} to ${LOOK_MAX_WALLETS} wallets on Base or BNB Chain, one on each line, with the amount after it if there is one.`,
    );
  }
  if (n > LOOK_MAX_WALLETS) {
    return refuse(
      `The list has ${fmt(n)} wallets, and this quick look takes up to ${LOOK_MAX_WALLETS}. Send the ${LOOK_MAX_WALLETS} with the largest amounts, or ask ChainWard to check the whole list, the first check is free: ${ASK}.`,
    );
  }
  return { ok: true, list };
}

// ─── The answer ───────────────────────────────────────────────────────────────

export interface LookGroup {
  wallet_count: number;
  /** Up to ten of them. */
  wallets: string[];
  /** What the list would pay them, in its own unit. */
  amount?: number;
  why: string[];
  /** Some of the transactions that link them. */
  transactions: string[];
  check_first?: string[];
}

/** What an assistant reads and passes on. The sentences carry the wording, so it doesn't have to find its own. */
export interface PayoutLook {
  result: string;
  /** Senders behind so much of the list that only the payer can say what they are. */
  ask_first?: string[];
  clearest_groups?: LookGroup[];
  groups_not_shown?: string;
  sanctions: string;
  notes?: string[];
  how_to_read_it: string[];
  next_step: string;
  chain: string;
  read_at: string;
}

const CHAIN: Record<SellerChain, { name: string; coin: Record<FundingKind, string> }> = {
  base: { name: 'Base', coin: { native: 'ETH', stable: 'USDC' } },
  bsc: { name: 'BNB Chain', coin: { native: 'BNB', stable: 'USDT or USDC' } },
};

const wallets = (n: number) => `${fmt(n)} wallet${n === 1 ? '' : 's'}`;
/** "Both", "All 5" or "3 of them", of a group of `size`. */
const who = (n: number, size: number) => (n < size ? `${fmt(n)} of them` : n === 2 ? 'Both' : `All ${fmt(n)}`);

function whyLinked(link: GroupLink, size: number, chain: SellerChain): string {
  const coin = CHAIN[chain].coin[link.funding];
  const first = link.funding === 'native' ? `the first ${coin} sent to them directly` : `their first ${coin} payment of $${MIN_STABLE_USD} or more`;
  const n = link.wallets.length;
  switch (link.kind) {
    case 'shared_funder':
      return `${who(n, size)} got ${first} from the same wallet, ${link.via}.`;
    case 'listed_funder':
      return `${link.via}, which is on the list itself, sent the first ${coin} that ${n === 2 ? 'another one of them' : `${fmt(n - 1)} others of them`} got.`;
    case 'same_tx':
      return `${who(n, size)} got ${first} in the same transaction, sent by ${link.via}.`;
  }
}

function lookGroup(g: ScreenGroup, chain: SellerChain): LookGroup {
  const size = g.wallets.length;
  const txs = [...new Set(g.links.flatMap((l) => l.txs))].filter((t) => t !== '');
  return {
    wallet_count: size,
    wallets: g.wallets.slice(0, WALLETS_SHOWN),
    ...(g.amount !== null ? { amount: g.amount } : {}),
    why: g.links.slice(0, LINKS_SHOWN).map((l) => whyLinked(l, size, chain)),
    transactions: txs.slice(0, TXS_SHOWN).map((t) => riskChainTxUrl(chain, t)),
    ...(g.check_funders.length > 0
      ? {
          check_first: g.check_funders.map(
            (f) => `${f.address} has paid ${f.paid.more ? 'at least ' : ''}${fmt(f.paid.addresses)} different addresses. Make sure it isn't a service before you use this group.`,
          ),
        }
      : {}),
  };
}

function sanctionsLine({ summary, ofac_list_date }: PayoutScreenReport): string {
  const copy = `our copy of the US sanctions list from ${ofac_list_date}`;
  const { sanctioned, sanctioned_funders } = summary;
  const one = sanctioned.length === 1;
  const hits = [
    ...(sanctioned.length > 0 ? [`${sanctioned.join(', ')} ${one ? 'is' : 'are'} on ${copy}. Don't pay ${one ? 'it' : 'them'} before you have looked into it.`] : []),
    ...sanctioned_funders.map((f) => `${f.address}, which sent the first money to ${some(f.wallets)}, is on ${copy}.`),
  ];
  return hits.length > 0 ? hits.join(' ') : `None of the wallets is on ${copy}. Only exact addresses count.`;
}

function lookNotes(r: PayoutScreenReport, trails: Map<string, ScreenTrail[]>): string[] {
  const { name, coin } = CHAIN[r.chain];
  const { duplicates, invalid } = r.wallets;
  const those = (is: (ts: ScreenTrail[]) => boolean) => [...trails].flatMap(([wallet, ts]) => (is(ts) ? [wallet] : []));
  const nothing = those((ts) => ts.every((t) => t.stop === 'no_funding'));
  const unread = those((ts) => ts.some((t) => t.stop === 'not_traced'));
  // A sender that pays strangers too says nothing about the wallets behind it.
  const service = new Set(r.summary.not_grouped.filter((f) => f.wallets.length >= 2).flatMap((f) => f.wallets));
  for (const g of r.groups) for (const w of g.wallets) service.delete(w);
  return [
    ...(service.size > 0
      ? [`${wallets(service.size)} got their first money from a sender that pays many strangers too, such as an exchange, a service or a contract. That links nobody, so they aren't counted as linked.`]
      : []),
    ...(nothing.length > 0
      ? [`${wallets(nothing.length)} never got ${coin.native} sent directly or a ${coin.stable} payment of $${MIN_STABLE_USD} or more: ${some(nothing)}. Check that ${nothing.length === 1 ? 'the address is' : 'the addresses are'} right and on ${name}.`]
      : []),
    ...(unread.length > 0 ? [`${wallets(unread.length)} couldn't be read to the end, so a link may be missing: ${some(unread)}.`] : []),
    ...(duplicates > 0 ? [`${wallets(duplicates)} ${duplicates === 1 ? 'is' : 'are'} on the list more than once. The amounts were added up.`] : []),
    ...(invalid > 0 ? [`${invalid === 1 ? 'One line' : `${fmt(invalid)} lines`} had no wallet address and ${invalid === 1 ? 'was' : 'were'} skipped.`] : []),
  ];
}

/** "9 of the 48 wallets look linked, in 3 groups …", or that nothing was found and what that is worth. */
function resultLine({ summary: s, wallets: { listed } }: PayoutScreenReport): string {
  if (s.groups === 0) {
    return `No links found among the ${wallets(listed)} in this quick look. That isn't an all-clear: it only reads who sent each wallet its first money.`;
  }
  const groups = s.groups === 1 ? 'one group' : `${fmt(s.groups)} groups. The largest has ${fmt(s.largest_group)}`;
  const amounts =
    s.amount_total && s.grouped_amount !== null
      ? ` They would get ${fmt(s.grouped_amount)} of the ${fmt(s.amount_total)} on the list (${((s.grouped_amount / s.amount_total) * 100).toFixed(1)}%).`
      : '';
  // The number must not travel without the question it hangs on.
  const wide = s.wide_funders.length > 0 ? ' Read ask_first before you use that number.' : '';
  return `${fmt(s.grouped_wallets)} of the ${wallets(listed)} look linked, in ${groups}.${amounts}${wide}`;
}

/** The screen's report of first funders, as the answer to an assistant. */
function describeLook(r: PayoutScreenReport, trails: Map<string, ScreenTrail[]>): PayoutLook {
  const { name, coin } = CHAIN[r.chain];
  const wide = r.summary.wide_funders;
  const hidden = r.groups.length - LOOK_GROUPS_SHOWN;
  const notes = lookNotes(r, trails);
  return {
    result: resultLine(r),
    ...(wide.length > 0
      ? {
          ask_first: wide.map(
            (f) => `${f.address} stands behind ${fmt(f.wallets.length)} of the ${wallets(r.wallets.listed)}. Is it the project's own wallet, or a service it uses? Then that group means nothing.`,
          ),
        }
      : {}),
    ...(r.groups.length > 0 ? { clearest_groups: r.groups.slice(0, LOOK_GROUPS_SHOWN).map((g) => lookGroup(g, r.chain)) } : {}),
    ...(hidden > 0 ? { groups_not_shown: `${hidden === 1 ? 'One more group was' : `${fmt(hidden)} more groups were`} found. This look shows the first ${LOOK_GROUPS_SHOWN}.` } : {}),
    sanctions: sanctionsLine(r),
    ...(notes.length > 0 ? { notes } : {}),
    how_to_read_it: [
      'Looking linked is a sign, not proof that one person holds the wallets: teams, families and small services fund wallets too. Open the transactions before anybody is left out of a payout.',
      `This is a quick look by a machine. It reads only who sent each wallet its first ${coin.native} and its first ${coin.stable} payment of $${MIN_STABLE_USD} or more, so wallets without a link here can still belong together.`,
    ],
    next_step: `ChainWard's own check of a list goes further than this, takes longer lists, and somebody goes through the result before you get it. The first check is free: ${ASK}.`,
    chain: name,
    read_at: r.generated_at,
  };
}

/** Reads the list's first funders and answers. Throws when not one wallet could be read. */
export async function lookAtList(input: {
  chain: SellerChain;
  list: PayoutList;
  source: ScreenFundingSource;
  generatedAt: string;
  onWallet?: (read: number) => void;
}): Promise<PayoutLook> {
  const { chain, list, source, generatedAt, onWallet } = input;
  const trails = await traceFirstFunders(list.entries.map((e) => e.address), source, { onWallet });
  if ([...trails.values()].flat().every((t) => t.stop === 'not_traced')) throw new Error('no wallet could be read');
  return describeLook(buildPayoutScreen({ chain, list, trails, generatedAt, maxHops: 1 }), trails);
}
