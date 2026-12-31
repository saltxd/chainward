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
/** Contracts behind several wallets that get a sentence of their own. */
const CONTRACTS_NAMED = 3;

const ASK = 'https://chainward.ai/#ask or hello@chainward.ai';

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
/** An amount in the list's own unit: 0.004 ETH must not read as 0. */
const fmtAmount = (n: number) => (Math.abs(n) < 1 ? n.toLocaleString('en-US', { maximumSignificantDigits: 2 }) : fmt(n));
const some = (addresses: string[]) =>
  addresses.slice(0, ADDRESSES_NAMED).join(', ') + (addresses.length > ADDRESSES_NAMED ? ` and ${fmt(addresses.length - ADDRESSES_NAMED)} more` : '');

// ─── Between the API and the indexer ──────────────────────────────────────────

export const LOOK_QUEUE = 'payout-look';
/** The answer is kept this long, under an id only the caller has. */
export const LOOK_KEPT_SEC = 86_400;
export const lookKey = (id: string) => `payout-look:${id}`;
/** The list waits under its own key, so that it is gone after a day even when nothing reads it. */
export const lookListKey = (id: string) => `payout-look:list:${id}`;
/** One takes 120 of the 300 units a second that the site and its webhooks need as well. */
export const LOOKUPS_PER_SECOND = 1;
/** Lookups spent on looks on a UTC day (YYYY-MM-DD), and those set aside for lists that wait. */
export const lookupsKey = (day: string) => `payout-look:lookups:${day}`;
/**
 * The most one list may take: one lookup a wallet, two or more for each sender that several
 * share, and a second page for a busy wallet. The API sets this many aside before it takes a
 * list, so that no number of lists gets past the day's allowance, and the indexer gives back
 * what the list didn't need.
 */
export const lookupsFor = (wallets: number) => 2 * wallets + 40;

export interface LookJob {
  chain: SellerChain;
  wallets: number;
  /** The UTC day its lookups were reserved on. */
  day: string;
}

export type LookState =
  | { status: 'waiting'; wallets: number }
  | { status: 'running'; wallets: number; wallets_read: number; updated_at: string }
  | { status: 'ready'; look: PayoutLook }
  | { status: 'failed'; error: string };

// ─── The list ─────────────────────────────────────────────────────────────────
//
// Anybody can send 200,000 characters, and the API reads them on its one thread: every
// pattern here has to get through a line in one pass.

/** A shortened address with its dots, 0x and hex of any length, or an address without its 0x. An address has 40 characters after the 0x. */
const HEX = /0x[0-9a-f]{1,39}(?:…|\.{2,3})|0x[0-9a-f]+|(?<![0-9a-z])[0-9a-f]{40}(?![0-9a-z])/gi;
/** Shorter hex without dots is a label or a number, not an address. */
const HEX_WORTH_NAMING = 12;
/** As much of a wrong address as the answer repeats. */
const HEX_NAMED = 60;

const SEND_THIS = `This look reads ${LOOK_MIN_WALLETS} to ${LOOK_MAX_WALLETS} wallets on Base or BNB Chain, one on each line, with the amount after it if there is one.`;

/** Upper and lower case in an address are a checksum: a wrong one means a character changed on the way. */
function copiedWrong(hex: string): boolean {
  if (hex.length !== 42) return true;
  const digits = hex.slice(2);
  const oneCase = digits === digits.toLowerCase() || digits === digits.toUpperCase();
  return !oneCase && !isAddress(hex);
}

/** An amount and nothing else: a currency sign or a dash may stand before it, the coin it is paid in after it. */
const AMOUNT = /^(?:[\s$€£"'*`:=([–—→]|-\s)*(\d+(?:\.\d+)?|\.\d+)(?:\s*(?:[$€£]|usd[ct]?|eth|bnb|dollars?|euros?))?[\s."'*`)\]]*$/i;

/**
 * The amount after an address: '' when there is none, null when it would have to be guessed.
 * 1,250 and 2.5k and "1.5 million" can be read as another amount than was meant, and the number
 * in "tier 2" or alice2024 isn't one. An assistant can write its list again, so only one column
 * after the address may hold a number, and nothing but a currency goes with it.
 */
function amountAfter(rest: string): string | null {
  const withNumber = rest.split(/[,;|\t]/).filter((column) => /\p{N}/u.test(column));
  if (withNumber.length === 0) return '';
  return withNumber.length === 1 ? (AMOUNT.exec(withNumber[0]!)?.[1] ?? null) : null;
}

/**
 * A list as an assistant pastes it: one wallet on each line and its amount after it. Stricter
 * than parsePayoutList, because an assistant copies addresses character by character and
 * can slip: what looks wrong is refused with a message it can act on. Only addresses and
 * amounts come out, never the rest of a line.
 */
export function parseLookList(text: string): { ok: true; list: PayoutList } | { ok: false; message: string } {
  const refuse = (message: string) => ({ ok: false as const, message });
  // parsePayoutList takes a first line without an address for a header. Here that is decided below.
  const kept = ['wallet,amount'];
  const wrong: string[] = [];
  let skipped = 0;
  let first = true;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line.trim() === '') continue;
    // "vitalik.eth, 100" on the first line is somebody we would leave out, not a header.
    const header = first && !/[\d.]/.test(line);
    first = false;
    const hexes = (line.match(HEX) ?? []).filter((h) => h.length > HEX_WORTH_NAMING || /[….]$/.test(h));
    if (hexes.length > 1) return refuse(`Line ${i + 1} has ${hexes.length} addresses. Put one wallet on each line, with its amount after it.`);
    const [found] = hexes;
    if (!found) {
      if (!header) kept.push(`line ${i + 1}`);
      if (!header && ++skipped > LOOK_MAX_WALLETS) return refuse(`More than ${LOOK_MAX_WALLETS} lines have no 0x address on them. ${SEND_THIS}`);
      continue;
    }
    // Some lists leave the 0x out or write it 0X. All of the address is there, so it needn't be asked for again.
    const address = `0x${found.replace(/^0x/i, '')}`;
    if (copiedWrong(address)) {
      wrong.push(found.slice(0, HEX_NAMED));
      continue;
    }
    const amount = amountAfter(line.slice(line.indexOf(found) + found.length));
    if (amount === null) return refuse(`Line ${i + 1}: after the address write only the amount, as one plain number like 1250.50, and do the same on the other lines.`);
    kept.push(`${address},${amount}`);
  }
  if (wrong.length > 0) {
    const one = wrong.length === 1;
    return refuse(
      `${one ? 'One address was' : `${wrong.length} addresses were`} copied wrong (a character is missing, extra or changed): ${some(wrong)}. Copy ${one ? 'it' : 'them'} again from the source and send the whole list.`,
    );
  }
  const list = parsePayoutList(kept.join('\n'));
  const n = list.entries.length;
  if (n < LOOK_MIN_WALLETS) return refuse(`The list has ${n === 0 ? 'no 0x address' : 'only one wallet'} on it. ${SEND_THIS}`);
  if (n > LOOK_MAX_WALLETS) {
    return refuse(
      `The list has ${fmt(n)} wallets, and this quick look takes up to ${LOOK_MAX_WALLETS}. Don't cut it into pieces: links between them would be missed. Send the ${LOOK_MAX_WALLETS} with the largest amounts, or the user can ask ChainWard to check the whole list, the first check is free for up to 1,000 wallets: ${ASK}.`,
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
    case 'listed_funder': {
      const [others, got, their] = n === 2 ? ['another one', 'it got', 'its'] : [`${fmt(n - 1)} others`, 'they got', 'their'];
      const payment = link.funding === 'native' ? `the first ${coin} ${got} directly` : `${their} first ${coin} payment of $${MIN_STABLE_USD} or more`;
      return `${link.via}, which is on the list itself, sent ${others} of them ${payment}.`;
    }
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
    // Rounded: 0.1 and 0.2 add up to 0.30000000000000004.
    ...(g.amount !== null ? { amount: Number(g.amount.toPrecision(12)) } : {}),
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

const walletsWhere = (trails: Map<string, ScreenTrail[]>, is: (ts: ScreenTrail[]) => boolean) => [...trails].flatMap(([wallet, ts]) => (is(ts) ? [wallet] : []));
const notRead = (trails: Map<string, ScreenTrail[]>) => walletsWhere(trails, (ts) => ts.some((t) => t.stop === 'not_traced'));

function lookNotes(r: PayoutScreenReport, trails: Map<string, ScreenTrail[]>, list: PayoutList): string[] {
  const { name, coin } = CHAIN[r.chain];
  const { duplicates, invalid } = list;
  const nothing = walletsWhere(trails, (ts) => ts.every((t) => t.stop === 'no_funding'));
  const unread = notRead(trails);
  const hasAmounts = r.summary.amount_total !== null;
  const noAmount = hasAmounts ? list.entries.filter((e) => e.amount === null).map((e) => e.address) : [];
  const grouped = new Set(r.groups.flatMap((g) => g.wallets));
  const leftOut = r.summary.not_grouped.map((f) => ({ ...f, wallets: f.wallets.filter((w) => !grouped.has(w)) })).filter((f) => f.wallets.length >= 2);
  // A sender that works like a service says nothing about the wallets behind it. A contract can be anybody's.
  // A busy sender can be on the list itself, and nobody sent it its own money.
  const service = new Set(leftOut.filter((f) => f.reason !== 'contract').flatMap((f) => f.wallets.filter((w) => w !== f.address)));
  const contracts = leftOut.filter((f) => f.reason === 'contract');
  return [
    ...contracts.slice(0, CONTRACTS_NAMED).map(
      (f) =>
        `${wallets(f.wallets.length)} (${some(f.wallets)}) got their first money from the contract ${f.address}, which has paid ${f.paid?.more ? 'at least ' : ''}${fmt(f.paid?.addresses ?? 0)} different addresses. Many contracts are services, so this look only links wallets that a contract paid in one transaction. Look at this one yourself: if it is somebody's smart wallet or multisig, these wallets look linked too.`,
    ),
    ...(service.size > 0
      ? [
          `${wallets(service.size)} got ${service.size === 1 ? 'its' : 'their'} first money from a sender that looks like a service, such as an exchange: it has paid hundreds of addresses, or it moves money very often. That links nobody, so ${service.size === 1 ? "it isn't" : "they aren't"} counted as linked.`,
        ]
      : []),
    ...(nothing.length > 0
      ? [`${wallets(nothing.length)} never got ${coin.native} sent directly or a ${coin.stable} payment of $${MIN_STABLE_USD} or more: ${some(nothing)}. Check that ${nothing.length === 1 ? 'the address is' : 'the addresses are'} right and on ${name}.`]
      : []),
    ...(unread.length > 0 ? [`${wallets(unread.length)} couldn't be read to the end, so a link may be missing: ${some(unread)}.`] : []),
    ...(!hasAmounts && grouped.size > 0 ? ["There was no amount after any address, so this can't say what the linked wallets would get."] : []),
    ...(noAmount.length > 0 ? [`${wallets(noAmount.length)} had no amount on the list and ${noAmount.length === 1 ? 'counts' : 'count'} as 0: ${some(noAmount)}.`] : []),
    ...(duplicates.length > 0 ? [`On the list more than once: ${some(duplicates)}.${hasAmounts ? ' The amounts were added up.' : ''}`] : []),
    ...(invalid.length > 0 ? [`Skipped for having no wallet address: ${some(invalid)}.`] : []),
  ];
}

/** "9 of the 48 wallets look linked, in 3 groups …", or that nothing was found and what that is worth. */
function resultLine({ summary: s, wallets: { listed } }: PayoutScreenReport, unread: number): string {
  if (s.groups === 0) {
    const but = unread > 0 ? `, but ${fmt(unread)} of them couldn't be read to the end` : '';
    return `No links found among the ${wallets(listed)} in this quick look${but}. That isn't an all-clear: it only reads who sent each wallet its first money.`;
  }
  const groups = s.groups === 1 ? 'one group' : `${fmt(s.groups)} groups. The largest has ${fmt(s.largest_group)}`;
  const amounts =
    s.amount_total && s.grouped_amount
      ? ` They would get ${fmtAmount(s.grouped_amount)} of the ${fmtAmount(s.amount_total)} on the list (${((s.grouped_amount / s.amount_total) * 100).toFixed(1)}%).`
      : '';
  const missing = unread > 0 ? ` ${wallets(unread)} couldn't be read to the end, so there may be more.` : '';
  // The number must not travel without the question it hangs on.
  const wide = s.wide_funders.length > 0 ? ' Read ask_first before you use that number.' : '';
  return `${fmt(s.grouped_wallets)} of the ${wallets(listed)} look linked, in ${groups}.${amounts}${missing}${wide}`;
}

/** The screen's report of first funders, as the answer to an assistant. */
function describeLook(r: PayoutScreenReport, trails: Map<string, ScreenTrail[]>, list: PayoutList): PayoutLook {
  const { name, coin } = CHAIN[r.chain];
  const wide = r.summary.wide_funders;
  const hidden = r.groups.length - LOOK_GROUPS_SHOWN;
  const notes = lookNotes(r, trails, list);
  return {
    result: resultLine(r, notRead(trails).length),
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
      'Looking linked is a sign, not proof that one person holds the wallets: teams, families and small services fund wallets too. Open the transactions before anybody is left out of a payout or named in public.',
      `This is a quick look by a machine. It reads only who sent each wallet its first ${coin.native} and its first ${coin.stable} payment of $${MIN_STABLE_USD} or more, so wallets without a link here can still belong together. If this is part of a longer list, links to the rest of it are missing.`,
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
  return describeLook(buildPayoutScreen({ chain, list, trails, generatedAt, maxHops: 1 }), trails, list);
}
