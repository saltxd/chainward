/**
 * Watch the wallets on a payout list after they were paid: many of them sending
 * to one address within a short time is what one owner emptying their wallets
 * looks like.
 *
 * Run: pnpm payout:watch --chain base --in list.csv --since 2026-12-29T12:00:00Z
 *      pnpm payout:watch --chain base --in list.csv --every 5 --notify
 *      pnpm payout:watch --help
 *
 * The list is the one pnpm payout:screen takes. Reads public nodes, never the
 * live site's Alchemy key; PAYOUT_WATCH_RPC_URLS (comma separated) uses your own
 * nodes instead (the nodes see the list's addresses). They share the work, and
 * when one refuses the others carry on. PAYOUT_WATCH_HISTORY_URL (Base) is a copy
 * of your own for the days it has; the live nodes then only read what came after.
 *
 * Stays two minutes behind the newest block, because a block that young can still
 * be replaced; how many blocks that is gets measured on every look. A long
 * catch-up is saved every PIECE_HOURS hours of blocks, so a refusal costs one
 * piece and the next run picks up there. It stops with an error rather than skip
 * blocks it could not read.
 *
 * With --notify it also says when it has read nothing for 30 minutes, once, and
 * once when it reads again. A process that is not running can't say so: whatever
 * starts it has to watch that.
 *
 * Writes payout-watch.md (one page), payout-watch.json (every payment behind it,
 * and where to pick up) and payout-watch-health.json to --out (default: the
 * list's folder).
 *
 * Exit code 2, with the files written, when there is something new to look at
 * (pnpm turns every failure into 1; run it with tsx to see the 2).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { getRiskChain, parseRiskChain, riskChainAddressUrl, riskChainTxUrl, type RiskChainId } from '../packages/common/src/constants/riskChains.js';
import { jsonRpcResult } from '../packages/decode/src/data-fetch.js';
import { parsePayoutList } from '../packages/decode/src/payout-screen.js';
import { HEALTHY, OUTAGE_SEC, WatchHealth, type HealthState } from '../packages/decode/src/payout-watch-health.js';
import { payoutWatchSource, type WatchNode } from '../packages/decode/src/payout-watch-sources.js';
import { WATCH_MIN_WALLETS, WATCH_OTHERS_HOURS, WATCH_WINDOW_MIN, advance, countable, follow, renderPayoutWatch, verdict, type WatchState, type WatchToken } from '../packages/decode/src/payout-watch.js';

/** Keyless nodes that gave the true answer for a known payment and a whole list of senders, with the widest range each takes (measured 2026-12-29). */
const NODES: Record<RiskChainId, WatchNode[]> = {
  base: [
    { url: 'https://base.gateway.tenderly.co', logChunkBlocks: 9_000, senders: 4_000 },
    { url: 'https://base-rpc.publicnode.com', logChunkBlocks: 9_000, senders: 4_000, gapMs: 1_000 },
    { url: 'https://base.public.blockpi.network/v1/rpc/public', logChunkBlocks: 5_000, senders: 4_000, gapMs: 1_000 },
    // Slow, but the only other one with months-old blocks.
    { url: 'https://8453.rpc.thirdweb.com', logChunkBlocks: 1_000, senders: 4_000, gapMs: 2_000, spare: true },
  ],
  bsc: [
    { url: 'https://56.rpc.thirdweb.com', logChunkBlocks: 1_000, senders: 1_000, gapMs: 2_000 },
    { url: 'https://rpc.sentio.xyz/bsc', logChunkBlocks: 100, senders: 1_000, gapMs: 500 },
  ],
};
/** What a history copy takes in one question: a whole piece, any list. */
const HISTORY = { logChunkBlocks: 110_000, senders: 10_000 };
/** What was read is saved after this much chain time. */
const PIECE_HOURS = 6;
/** After a failed look, try again at least this often. */
const RETRY_MIN = 5;

const HELP = `Watches the wallets on a payout list and says when many of them send to one address.

  pnpm payout:watch --chain base|bsc --in list.csv --since <time>

  --in       the list: one wallet per line, then the amount if there is one
  --chain    base (default) or bsc
  --since    when the payout went out (like 2026-12-29T12:00:00Z), or a block. Only for the first run
  --until    stop at this time or block instead of now, to look at the past
  --out      folder for the results (default: the list's folder)
  --window   minutes the wallets must send within (default ${WATCH_WINDOW_MIN})
  --min      how many wallets it takes (default ${WATCH_MIN_WALLETS})
  --token    also watch this token, such as the program's own. Can be repeated
  --ignore   leave out this address, such as the program's own contract. Can be repeated
  --every    keep running, and look again after this many minutes
  --notify   post what is new to the Discord webhook in PAYOUT_WATCH_WEBHOOK, and
             say so when nothing could be read for ${OUTAGE_SEC / 60} minutes`;

function fail(msg: string): never {
  console.error(`payout-watch: ${msg}`);
  process.exit(1);
}

const ADDRESS = /^0x[0-9a-f]{40}$/;

/** A message that did not go out. The chain was read, so this is no outage. */
class NotSent extends Error {}

/** The settings a saved run belongs to: another list or window can't pick up where it stopped. */
interface Saved {
  settings: string;
  state: WatchState;
}

async function notify(lines: string[]): Promise<void> {
  const url = process.env.PAYOUT_WATCH_WEBHOOK;
  if (!url) throw new NotSent('PAYOUT_WATCH_WEBHOOK is not set');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: lines.join('\n').slice(0, 1_900), allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(10_000),
  }).catch((err: unknown) => {
    throw new NotSent(`Discord could not be reached (${err instanceof Error ? err.name : 'error'})`);
  });
  if (!res.ok) throw new NotSent(`the Discord webhook answered ${res.status}`);
}

/** Written whole, then swapped in: a run that is cut off leaves the last good file. */
function save(path: string, value: unknown): void {
  writeFileSync(`${path}.part`, JSON.stringify(value, null, 1) + '\n');
  renameSync(`${path}.part`, path);
}

const nowSec = (): number => Math.floor(Date.now() / 1000);
const utc = (at: number): string => `${new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      chain: { type: 'string', default: 'base' },
      in: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      out: { type: 'string' },
      window: { type: 'string', default: String(WATCH_WINDOW_MIN) },
      min: { type: 'string', default: String(WATCH_MIN_WALLETS) },
      token: { type: 'string', multiple: true, default: [] },
      ignore: { type: 'string', multiple: true, default: [] },
      every: { type: 'string' },
      notify: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);
  const chain = parseRiskChain(values.chain);
  if (!chain) fail('--chain must be base or bsc');
  if (!values.in) fail('--in <list.csv> is required');
  const windowMin = Number(values.window);
  const minWallets = Number(values.min);
  const every = values.every === undefined ? null : Number(values.every);
  if (!(windowMin > 0) || !(minWallets >= 2) || (every !== null && !(every > 0))) fail('--window and --every must be positive numbers, and --min at least 2');
  if (every !== null && values.until) fail('--until looks at the past, so it does not go with --every');
  if (values.notify && !process.env.PAYOUT_WATCH_WEBHOOK) fail('--notify needs PAYOUT_WATCH_WEBHOOK');
  const [extra, ignored] = [values.token, values.ignore].map((list) => list.map((a) => a.toLowerCase()));
  const bad = [...extra!, ...ignored!].find((a) => !ADDRESS.test(a));
  if (bad) fail(`not an address: ${bad}`);

  const listPath = resolve(values.in);
  const outDir = resolve(values.out ?? dirname(listPath));
  const list = parsePayoutList(readFileSync(listPath, 'utf8'));
  if (list.entries.length === 0) fail(`no wallet addresses in ${listPath}`);
  const wallets = list.entries.map((e) => e.address).sort();
  const listed = new Set(wallets);

  const own = (process.env.PAYOUT_WATCH_RPC_URLS ?? '').split(',').map((u) => u.trim()).filter(Boolean);
  const nodes = own.length > 0 ? own.map((url) => ({ ...NODES[chain][0]!, url })) : NODES[chain];
  const stables: WatchToken[] = getRiskChain(chain).stablecoins.map((t) => ({ address: t.address.toLowerCase(), symbol: t.symbol, decimals: t.decimals, usd: true }));
  const historyUrl = process.env.PAYOUT_WATCH_HISTORY_URL?.trim();
  if (historyUrl && chain !== 'base') fail('PAYOUT_WATCH_HISTORY_URL is for Base only');
  const source = payoutWatchSource({
    nodes,
    rpcCall: (url, method, params, timeoutMs) => jsonRpcResult(url, method, params, timeoutMs),
    onRead: () => health.alive(nowSec()),
    history: historyUrl ? { ...HISTORY, url: historyUrl, tokens: stables.map((t) => t.address) } : undefined,
    onHistoryLost: (why) => console.error(`payout-watch: the history copy can't be used (${why}); the live nodes read those days`),
  });
  const others = extra!.filter((address) => !stables.some((t) => t.address === address));

  const isBlock = (text: string): boolean => /^\d+$/.test(text);
  for (const text of [values.since, values.until]) if (text && !isBlock(text) && Number.isNaN(Date.parse(text))) fail(`not a time or a block: ${text}`);
  const blockOf = async (text: string): Promise<number> => (isBlock(text) ? Number(text) : source.blockAt(Math.floor(Date.parse(text) / 1000)));

  const statePath = join(outDir, 'payout-watch.json');
  const settings = JSON.stringify({ chain, windowMin, minWallets, tokens: [...stables.map((t) => t.address), ...others], ignored, wallets });
  let state: WatchState | null = null;
  if (existsSync(statePath)) {
    const saved = JSON.parse(readFileSync(statePath, 'utf8')) as Saved;
    if (saved.settings !== settings) fail(`${statePath} is from another list or other settings; give another --out`);
    if (values.since) fail(`${statePath} already has a start; leave --since out to go on, or give another --out`);
    state = saved.state;
  } else if (!values.since) {
    fail('--since is needed for the first run: when did the payout go out?');
  }
  mkdirSync(outDir, { recursive: true });

  const healthPath = join(outDir, 'payout-watch-health.json');
  const health = new WatchHealth(existsSync(healthPath) ? (JSON.parse(readFileSync(healthPath, 'utf8')) as HealthState) : HEALTHY);
  const name = `Payout watch (${basename(listPath)}, ${getRiskChain(chain).name})`;

  let tokens: WatchToken[] | null = null;
  /** One piece at a time, each saved before the next is read. */
  const look = async (): Promise<number> => {
    tokens ??= [...stables, ...(await Promise.all(others.map((address) => source.token(address))))];
    const all = tokens;
    const tip = await source.tip();
    const end = Math.min(tip.block, values.until ? await blockOf(values.until) : Infinity);
    if (!state) {
      const block = await blockOf(values.since!);
      const at = await source.timeOf(block);
      state = { from: { block, at }, to: { block: block - 1, at }, transfers: [], findings: [] };
    }
    const piece = Math.max(1, Math.round((PIECE_HOURS * 3600) / tip.secondsPerBlock));
    let fresh = 0;
    for (let first = state.to.block + 1; first <= end; first = state.to.block + 1) {
      const last = Math.min(end, first + piece - 1);
      const sentFrom = async (addresses: string[], from: number) => countable(await source.sentBy(addresses, all, Math.max(first, from), last), all);
      const to = { block: last, at: await source.timeOf(last) };
      const sent = await sentFrom(wallets, first);
      const { onward, between } = await follow(state.between ?? [], sent, {
        listed,
        ignore: new Set([...ignored!, ...state.findings.map((f) => f.to)]),
        to,
        blocksAMinute: Math.ceil(60 / tip.secondsPerBlock),
        sentBy: sentFrom,
      });
      const theirs = new Set([...wallets, ...between.filter((b) => b.wallet !== null).map((b) => b.address)]);
      const next = await advance({ ...state, between }, [...sent, ...onward], to, {
        listed,
        windowSec: windowMin * 60,
        minWallets,
        ignore: new Set(ignored),
        destinations: (gatherings) =>
          source.destinations(gatherings, theirs, all, WATCH_OTHERS_HOURS * 3600, end).catch((err: unknown) => {
            console.error(`payout-watch: could not check who else paid ${gatherings.map((g) => g.to).join(', ')}: ${words(err)}`);
            throw err;
          }),
      });
      const says = next.fresh.map((f) => `${verdict(f, wallets.length, all)} ${riskChainAddressUrl(chain, f.to)}`);
      console.log(`blocks ${first} to ${last} (up to ${utc(next.state.to.at)}): ${sent.length} payments from the list, ${onward.length} passed on, ${next.fresh.length} new`);
      says.forEach((s) => console.log(s));
      // Before anything is saved: a message that fails to go out is new again next time.
      if (values.notify && says.length > 0) await notify(says);
      state = next.state;
      fresh += says.length;
      save(statePath, { settings, state } satisfies Saved);
      writeFileSync(
        join(outDir, 'payout-watch.md'),
        renderPayoutWatch({
          chain: { name: getRiskChain(chain).name, txUrl: (tx: string) => riskChainTxUrl(chain, tx), addressUrl: (a: string) => riskChainAddressUrl(chain, a) },
          list,
          tokens: all,
          from: state.from,
          to: state.to,
          windowMin,
          minWallets,
          findings: state.findings,
        }),
      );
      await seen();
    }
    return fresh;
  };

  /** Something was read: an outage that was told is over. */
  async function seen(): Promise<void> {
    const before = health.state;
    const back = health.read(nowSec());
    if (before.failingSince !== null) save(healthPath, health.state);
    if (!back) return;
    const line = `${name} reads the chain again. It picked up where it stopped, so nothing was skipped.`;
    console.log(line);
    if (values.notify) await notify([line]).catch((err) => console.error(`payout-watch: ${words(err)}`));
  }

  /** Says once that it can't see. Until that message is out, it tries again. */
  let telling = false;
  async function sayIfBlind(): Promise<void> {
    if (telling || !health.due(nowSec())) return;
    telling = true;
    const last = state ? `Nothing after ${utc(state.to.at)} has been checked` : 'Nothing has been checked yet';
    const line = `${name} has not been able to read the chain for ${OUTAGE_SEC / 60} minutes or more. ${last}, so silence does not mean nothing happened. It says so here when it reads again.`;
    console.error(line);
    try {
      if (values.notify) await notify([line]);
      health.tell(nowSec());
      save(healthPath, health.state);
    } catch (err) {
      console.error(`payout-watch: ${words(err)}`);
    } finally {
      telling = false;
    }
  }

  /** One look, with its outcome kept. Null when it failed. */
  const tryLook = async (): Promise<number | null> => {
    health.begin(nowSec());
    try {
      const fresh = await look();
      await seen();
      health.finish();
      return fresh;
    } catch (err) {
      if (err instanceof NotSent) health.finish();
      else {
        health.fail(nowSec());
        save(healthPath, health.state);
      }
      const kept = state && state.to.block >= state.from.block ? ` Everything up to ${utc(state.to.at)} is saved.` : '';
      console.error(`payout-watch: ${words(err)}.${kept}`);
      await sayIfBlind();
      return null;
    }
  };

  // A look that hangs never fails, so the clock runs beside it.
  const clock = setInterval(() => void sayIfBlind(), 30_000);
  try {
    if (every === null) {
      const fresh = await tryLook();
      console.log(`calls: ${Object.entries(source.calls()).map(([host, n]) => `${host} ${n}`).join(', ')}`);
      process.exitCode = fresh === null ? 1 : fresh > 0 ? 2 : 0;
      return;
    }
    for (;;) {
      const wait = (await tryLook()) === null ? Math.min(every, RETRY_MIN) : every;
      await new Promise((r) => setTimeout(r, wait * 60_000));
    }
  } finally {
    clearInterval(clock);
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
