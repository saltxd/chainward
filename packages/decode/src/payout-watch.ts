// ─── Payout watch: what listed wallets do with the money afterwards ───────────
//
// The list check looks at who funded a wallet before the payout. This looks at
// the days after it: many listed wallets sending to one address within a short
// time is what one owner emptying their wallets looks like. Pure logic here;
// chain reads in payout-watch-sources.ts.

import { MIN_STABLE_USD, type PayoutList } from './payout-screen.js';

/** Listed wallets must reach the address within this long of each other. */
export const WATCH_WINDOW_MIN = 60;
/**
 * Who else pays the address is counted this long before and after. An hour is too short:
 * on 2026-12-29 a quiet service had 5 other payers in an hour that 5 of 321 unrelated
 * wallets paid it.
 */
export const WATCH_OTHERS_HOURS = 24;
/** Fewer wallets than this can meet at one address by chance. */
export const WATCH_MIN_WALLETS = 5;

export interface WatchToken {
  /** Lowercased. */
  address: string;
  symbol: string;
  decimals: number;
  /** One token is one dollar. The program's own token has no price here, so it is only counted. */
  usd: boolean;
}

export interface WatchTransfer {
  from: string;
  to: string;
  token: string;
  /** In the token's smallest unit, as a decimal string. */
  raw: string;
  tx: string;
  logIndex: number;
  block: number;
  /** Unix seconds. */
  at: number;
}

/** Listed wallets that sent to one address inside the window. */
export interface Gathering {
  to: string;
  wallets: string[];
  transfers: WatchTransfer[];
}

/** What the chain says about the address they sent to. */
export interface Destination {
  isContract: boolean;
  /** Different addresses not on the list that paid it an amount that counts, from WATCH_OTHERS_HOURS before the first payment to as long after the last. The count stops once it is as high as the listed wallets. */
  otherSenders: number;
}

/**
 * suspected: a wallet that mostly listed wallets paid. contract: the same, but it
 * is a contract, so an app they all use looks just like one owner's smart wallet.
 * shared: as many others paid it, so it says nothing about who is behind them.
 * unchecked: the lookup failed.
 */
export type FindingKind = 'suspected' | 'contract' | 'shared' | 'unchecked';

export interface WatchFinding extends Gathering {
  kind: FindingKind;
  destination: Destination | null;
}

/** Payments that count: a dollar token's from $1 (as in the list check and the published cases), any other token's unless it is nothing. */
export function countable<T extends Pick<WatchTransfer, 'token' | 'raw'>>(transfers: T[], tokens: WatchToken[]): T[] {
  const least = new Map(tokens.map((t) => [t.address, t.usd ? BigInt(MIN_STABLE_USD) * 10n ** BigInt(t.decimals) : 1n]));
  return transfers.filter((t) => BigInt(t.raw) >= (least.get(t.token) ?? 1n));
}

const key = (t: WatchTransfer): string => `${t.tx}:${t.logIndex}`;

/** The same transfer read twice counts once; oldest first. */
export function mergeTransfers(...lists: WatchTransfer[][]): WatchTransfer[] {
  const byKey = new Map(lists.flat().map((t) => [key(t), t]));
  return [...byKey.values()].sort((a, b) => a.at - b.at || a.block - b.block || a.logIndex - b.logIndex);
}

/**
 * Every address that `minWallets` or more listed wallets paid within `windowSec`
 * of each other. Windows that overlap or touch are one gathering, so a cash-out
 * that takes hours is reported whole.
 */
export function findGatherings(
  transfers: WatchTransfer[],
  listed: ReadonlySet<string>,
  opts: { windowSec: number; minWallets: number; ignore?: ReadonlySet<string> },
): Gathering[] {
  const byTo = new Map<string, WatchTransfer[]>();
  for (const t of mergeTransfers(transfers)) {
    if (!listed.has(t.from) || t.from === t.to || opts.ignore?.has(t.to)) continue;
    const paid = byTo.get(t.to);
    if (paid) paid.push(t);
    else byTo.set(t.to, [t]);
  }
  const out: Gathering[] = [];
  for (const [to, all] of byTo) {
    if (new Set(all.map((t) => t.from)).size < opts.minWallets) continue;
    const inWindow = new Map<string, number>();
    const spans: [number, number][] = [];
    let start = 0;
    all.forEach((t, end) => {
      inWindow.set(t.from, (inWindow.get(t.from) ?? 0) + 1);
      while (t.at - all[start]!.at > opts.windowSec) {
        const left = inWindow.get(all[start]!.from)! - 1;
        if (left === 0) inWindow.delete(all[start]!.from);
        else inWindow.set(all[start]!.from, left);
        start++;
      }
      if (inWindow.size < opts.minWallets) return;
      const last = spans.at(-1);
      if (last && start <= last[1]) last[1] = end;
      else spans.push([start, end]);
    });
    for (const [a, b] of spans) {
      const part = all.slice(a, b + 1);
      out.push({ to, wallets: [...new Set(part.map((t) => t.from))].sort(), transfers: part });
    }
  }
  return out.sort((a, b) => b.wallets.length - a.wallets.length || (a.to < b.to ? -1 : 1));
}

/** An address that at least as many other people paid at that time is an exchange, a shop or a contract everyone uses. */
export function judge(g: Gathering, destination: Destination | null): WatchFinding {
  if (!destination) return { ...g, destination, kind: 'unchecked' };
  if (destination.otherSenders >= g.wallets.length) return { ...g, destination, kind: 'shared' };
  return { ...g, destination, kind: destination.isContract ? 'contract' : 'suspected' };
}

/** Addresses looked up at the same time. */
const CHECKED_AT_ONCE = 3;

/** What one run hands to the next. */
export interface WatchState {
  /** Blocks and unix seconds read so far, without a gap. */
  from: { block: number; at: number };
  to: { block: number; at: number };
  /** Payments still needed: those of the last window, and those of every finding. */
  transfers: WatchTransfer[];
  /** Everything found so far. A shared address is judged once and not looked at again. */
  findings: WatchFinding[];
}

/** A gathering keeps its first payment while it grows. */
const findingKey = (f: Gathering): string => `${f.to}:${f.transfers[0]!.tx}`;

/** Adds what the listed wallets sent up to `to`, and says which findings are new, have more wallets than before, or could now be checked. A contract is only news once. */
export async function advance(
  state: WatchState,
  sent: WatchTransfer[],
  to: WatchState['to'],
  opts: { listed: ReadonlySet<string>; windowSec: number; minWallets: number; ignore: ReadonlySet<string>; destination: (g: Gathering) => Promise<Destination> },
): Promise<{ state: WatchState; fresh: WatchFinding[] }> {
  const shared = state.findings.filter((f) => f.kind === 'shared');
  const before = new Map(state.findings.map((f) => [findingKey(f), f]));
  const contracts = new Set(state.findings.filter((f) => f.kind === 'contract').map((f) => f.to));
  const transfers = mergeTransfers(state.transfers, sent);
  const found: WatchFinding[] = [];
  const gatherings = findGatherings(transfers, opts.listed, { ...opts, ignore: new Set([...opts.ignore, ...shared.map((f) => f.to)]) });
  for (let i = 0; i < gatherings.length; i += CHECKED_AT_ONCE) {
    const judged = gatherings.slice(i, i + CHECKED_AT_ONCE).map(async (g) => {
      const old = before.get(findingKey(g));
      const same = old && old.kind !== 'unchecked' && old.transfers.length === g.transfers.length;
      return same ? old : judge(g, await opts.destination(g).catch(() => null));
    });
    found.push(...(await Promise.all(judged)));
  }
  // One address is one answer: if it turned out shared at one hour, it is shared at every hour.
  const nowShared = new Map(found.filter((f) => f.kind === 'shared').reverse().map((f) => [f.to, f]));
  const flagged = found.filter((f) => !nowShared.has(f.to));
  const findings = [...shared, ...nowShared.values(), ...flagged];
  const kept = new Set(flagged.map((f) => f.to));
  return {
    state: { from: state.from, to, findings, transfers: transfers.filter((t) => kept.has(t.to) || t.at >= to.at - opts.windowSec) },
    fresh: found.filter((f) => {
      const old = before.get(findingKey(f));
      // Told before as "could not check": the answer is news, whatever it is.
      if (old?.kind === 'unchecked' && f.kind !== 'unchecked') return true;
      return f.kind !== 'shared' && !nowShared.has(f.to) && !contracts.has(f.to) && f.wallets.length > (old?.wallets.length ?? 0);
    }),
  };
}

// ─── Words ────────────────────────────────────────────────────────────────────

const plain = (n: number, digits: number): string => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const count = (n: number): string => plain(n, 0);

/** "98 seconds", "42 minutes", "5 hours". */
export function duration(seconds: number): string {
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (seconds < 120) return say(seconds, 'second');
  if (seconds < 7200) return say(Math.round(seconds / 60), 'minute');
  return say(Math.round(seconds / 3600), 'hour');
}

/** Dollar tokens as one sum, any other token on its own. */
export function amountText(transfers: WatchTransfer[], tokens: WatchToken[]): string {
  const known = new Map(tokens.map((t) => [t.address, t]));
  const sums = new Map<string, { raw: bigint; token: WatchToken }>();
  for (const t of transfers) {
    const token = known.get(t.token);
    if (!token) continue;
    const sum = sums.get(token.address) ?? { raw: 0n, token };
    sum.raw += BigInt(t.raw);
    sums.set(token.address, sum);
  }
  const units = (s: { raw: bigint; token: WatchToken }) => Number(s.raw) / 10 ** s.token.decimals;
  const all = [...sums.values()];
  const dollars = all.filter((s) => s.token.usd);
  const parts = all.filter((s) => !s.token.usd).map((s) => `${plain(units(s), 2)} ${s.token.symbol}`);
  if (dollars.length > 0) parts.unshift(`$${plain(dollars.reduce((n, s) => n + units(s), 0), 2)}`);
  return parts.join(' and ');
}

const spanOf = (f: Gathering): number => f.transfers.at(-1)!.at - f.transfers[0]!.at;

/** One line: how many wallets, how much, how fast, and how sure. */
export function verdict(f: WatchFinding, listedCount: number, tokens: WatchToken[]): string {
  const seconds = spanOf(f);
  const when = seconds === 0 ? 'at the same moment' : `within ${duration(seconds)}`;
  const fact = `${count(f.wallets.length)} of the ${count(listedCount)} wallets on the list sent ${amountText(f.transfers, tokens)} to one address ${when}.`;
  if (f.kind === 'shared') return `${fact} At least as many other people paid it too, so this links nobody.`;
  if (f.kind === 'contract') return `${fact} It is a contract: an app they all use, or one owner's smart wallet. Look at it before you decide.`;
  if (f.kind === 'unchecked') return `${fact} We could not check who else uses that address.`;
  return `${fact} Suspected: one owner is emptying them.`;
}

export interface WatchReport {
  chain: { name: string; txUrl: (tx: string) => string; addressUrl: (address: string) => string };
  list: PayoutList;
  tokens: WatchToken[];
  /** Unix seconds and blocks of what has been read, without a gap. */
  from: { block: number; at: number };
  to: { block: number; at: number };
  windowMin: number;
  minWallets: number;
  findings: WatchFinding[];
}

const utc = (at: number): string => `${new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** Links printed for each finding; the JSON has all of them. */
const SHOWN = 10;

export function renderPayoutWatch(r: WatchReport): string {
  const listed = r.list.entries.length;
  const planned = new Map(r.list.entries.map((e) => [e.address, e.amount]));
  const order: FindingKind[] = ['suspected', 'unchecked', 'contract'];
  const flagged = order.flatMap((kind) => r.findings.filter((f) => f.kind === kind));
  const shared = r.findings.filter((f) => f.kind === 'shared');
  const lines = ['# After the payout', ''];
  lines.push(`${count(listed)} wallets on ${r.chain.name}, watched from ${utc(r.from.at)} to ${utc(r.to.at)}.`, '');
  if (flagged.length === 0) lines.push(`No ${r.minWallets} wallets on the list sent to the same address within ${r.windowMin} minutes of each other.`, '');
  flagged.forEach((f, i) => {
    lines.push(`## ${i + 1}. ${verdict(f, listed, r.tokens)}`, '');
    const amounts = f.wallets.map((w) => planned.get(w)).filter((n): n is number => typeof n === 'number');
    if (amounts.length > 0) lines.push(`The list pays these wallets ${plain(amounts.reduce((a, b) => a + b, 0), 2)} in all.${f.kind === 'suspected' ? ' That is the amount at risk.' : ''}`, '');
    lines.push(`- Address: [${f.to}](${r.chain.addressUrl(f.to)})`);
    lines.push(`- From ${utc(f.transfers[0]!.at)} to ${utc(f.transfers.at(-1)!.at)}`);
    if (f.destination) lines.push(`- Others who paid it within a day of that: ${count(f.destination.otherSenders)}`);
    lines.push('', '| Wallet | Sent | Transaction |', '|---|---|---|');
    for (const t of f.transfers.slice(0, SHOWN)) lines.push(`| ${t.from} | ${amountText([t], r.tokens)} | [${t.tx.slice(0, 10)}…](${r.chain.txUrl(t.tx)}) |`);
    if (f.transfers.length > SHOWN) lines.push('', `${count(f.transfers.length - SHOWN)} more in payout-watch.json.`);
    lines.push('');
  });
  if (shared.length > 0) {
    lines.push('## Not flagged', '', 'Many wallets on the list paid these addresses, but so did at least as many others. That is what an exchange or a contract everyone uses looks like.', '');
    for (const f of shared) lines.push(`- [${f.to}](${r.chain.addressUrl(f.to)}): ${count(f.wallets.length)} from the list, at least ${count(f.destination!.otherSenders)} others`);
    lines.push('');
  }
  lines.push(
    '## What this does not see',
    '',
    `- Only ${r.tokens.map((t) => t.symbol).join(', ')} on ${r.chain.name}. The chain's own coin and other chains are not read.`,
    `- Payments under $${MIN_STABLE_USD}.`,
    '- Wallets that take turns over days, or use a new address each time.',
    '- A shared address can have an innocent reason. Ask before you hold a payment back.',
    '',
  );
  return lines.join('\n');
}
