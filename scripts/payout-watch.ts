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
 * live site's Alchemy key; PAYOUT_WATCH_RPC_URL puts your own node first (the
 * nodes see the list's addresses). Each run picks up at the block where the last
 * one stopped, and stops with an error rather than skip blocks it could not
 * read. Writes payout-watch.md (one page) and payout-watch.json (every payment
 * behind it, and where to pick up) to --out (default: the list's folder).
 *
 * Exit code 2, with the files written, when there is something new to look at
 * (pnpm turns every failure into 1; run it with tsx to see the 2).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { getRiskChain, parseRiskChain, riskChainAddressUrl, riskChainTxUrl, type RiskChainId, type RiskChainRpc } from '../packages/common/src/constants/riskChains.js';
import { jsonRpcResult } from '../packages/decode/src/data-fetch.js';
import { parsePayoutList } from '../packages/decode/src/payout-screen.js';
import { payoutWatchSource } from '../packages/decode/src/payout-watch-sources.js';
import { WATCH_MIN_WALLETS, WATCH_OTHERS_HOURS, WATCH_WINDOW_MIN, advance, countable, renderPayoutWatch, verdict, type WatchState, type WatchToken } from '../packages/decode/src/payout-watch.js';

/** Keyless nodes that answer a filter on a whole list of senders, and the widest range each takes (measured 2026-12-29). */
const NODES: Record<RiskChainId, RiskChainRpc[]> = {
  base: [{ url: 'https://base.gateway.tenderly.co', logChunkBlocks: 9_000 }],
  bsc: [{ url: 'https://56.rpc.thirdweb.com', logChunkBlocks: 1_000 }],
};
/** The newest blocks can still change. */
const HEAD_LAG = 20;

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
  --notify   post what is new to the Discord webhook in PAYOUT_WATCH_WEBHOOK`;

function fail(msg: string): never {
  console.error(`payout-watch: ${msg}`);
  process.exit(1);
}

const ADDRESS = /^0x[0-9a-f]{40}$/;

/** The settings a saved run belongs to: another list or window can't pick up where it stopped. */
interface Saved {
  settings: string;
  state: WatchState;
}

async function notify(lines: string[]): Promise<void> {
  const url = process.env.PAYOUT_WATCH_WEBHOOK;
  if (!url) fail('--notify needs PAYOUT_WATCH_WEBHOOK');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: lines.join('\n').slice(0, 1_900), allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`the Discord webhook answered ${res.status}`);
}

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

  const own = process.env.PAYOUT_WATCH_RPC_URL;
  const rpcs = [...(own ? [{ url: own, logChunkBlocks: NODES[chain][0]!.logChunkBlocks }] : []), ...NODES[chain]];
  const source = payoutWatchSource({ rpcs, rpcCall: (url, method, params, timeoutMs) => jsonRpcResult(url, method, params, timeoutMs) });
  const tokens: WatchToken[] = getRiskChain(chain).stablecoins.map((t) => ({ address: t.address.toLowerCase(), symbol: t.symbol, decimals: t.decimals, usd: true }));
  for (const address of extra!) if (!tokens.some((t) => t.address === address)) tokens.push(await source.token(address));

  const blockOf = async (text: string): Promise<number> => {
    if (/^\d+$/.test(text)) return Number(text);
    const at = Date.parse(text);
    if (Number.isNaN(at)) fail(`not a time or a block: ${text}`);
    return source.blockAt(Math.floor(at / 1000));
  };

  const statePath = join(outDir, 'payout-watch.json');
  const settings = JSON.stringify({ chain, windowMin, minWallets, tokens: tokens.map((t) => t.address), ignored, wallets });
  let state: WatchState;
  if (existsSync(statePath)) {
    const saved = JSON.parse(readFileSync(statePath, 'utf8')) as Saved;
    if (saved.settings !== settings) fail(`${statePath} is from another list or other settings; give another --out`);
    if (values.since) fail(`${statePath} already has a start; leave --since out to go on, or give another --out`);
    state = saved.state;
  } else {
    if (!values.since) fail('--since is needed for the first run: when did the payout go out?');
    const block = await blockOf(values.since);
    const at = await source.timeOf(block);
    state = { from: { block, at }, to: { block: block - 1, at }, transfers: [], findings: [] };
  }
  mkdirSync(outDir, { recursive: true });

  const look = async (): Promise<number> => {
    const end = Math.min((await source.head()) - HEAD_LAG, values.until ? await blockOf(values.until) : Infinity);
    if (end <= state.to.block) return 0;
    const first = state.to.block + 1;
    const sent = countable(await source.sentBy(wallets, tokens, first, end), tokens);
    const to = { block: end, at: await source.timeOf(end) };
    const next = await advance(state, sent, to, {
      listed,
      windowSec: windowMin * 60,
      minWallets,
      ignore: new Set(ignored),
      destination: (g) => source.destination(g, listed, tokens, WATCH_OTHERS_HOURS * 3600, end),
    });
    const says = next.fresh.map((f) => `${verdict(f, wallets.length, tokens)} ${riskChainAddressUrl(chain, f.to)}`);
    console.log(`blocks ${first} to ${end}: ${sent.length} payments from the list, ${next.fresh.length} new`);
    says.forEach((s) => console.log(s));
    // Before anything is saved: a message that fails to go out is new again next time.
    if (values.notify && says.length > 0) await notify(says);
    state = next.state;
    // Written whole, then swapped in: a run that is cut off leaves the last good file.
    writeFileSync(`${statePath}.part`, JSON.stringify({ settings, state } satisfies Saved, null, 1) + '\n');
    renameSync(`${statePath}.part`, statePath);
    const report = {
      chain: { name: getRiskChain(chain).name, txUrl: (tx: string) => riskChainTxUrl(chain, tx), addressUrl: (a: string) => riskChainAddressUrl(chain, a) },
      list,
      tokens,
      from: state.from,
      to: state.to,
      windowMin,
      minWallets,
      findings: state.findings,
    };
    writeFileSync(join(outDir, 'payout-watch.md'), renderPayoutWatch(report));
    return next.fresh.length;
  };

  if (every === null) {
    if ((await look()) > 0) process.exitCode = 2;
    return;
  }
  for (;;) {
    await look().catch((err) => console.error(`payout-watch: ${err instanceof Error ? err.message : String(err)}; trying again in ${every} minutes`));
    await new Promise((r) => setTimeout(r, every * 60_000));
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
