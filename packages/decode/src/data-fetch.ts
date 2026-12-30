import { assessNodeFreshness, baseBlocksBack, baseSecondsBetween, getMaxHeadLagSec, type NodeFreshness } from '@chainward/common';
import { fetchCurrentBlock } from './sentinel-block.js';
import { alchemyAssetTransfers, type AlchemyTransfer } from './seller-demand.js';
import type { DecodeDataSource, TransferListSource } from './types.js';

// USDC contract on Base mainnet (8453). balanceOf(address) selector + 32-byte address arg.
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const BALANCE_OF_SELECTOR = '0x70a08231';

// ERC-20 Transfer(address indexed from, address indexed to, uint256 value).
export const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
// A log's timestamp is approximated from its block number against the head's, so the
// node transfer fetch needs no eth_getBlockByNumber per block. Base's block time changed
// from 2 s to 200 ms on 2026-11-05: the approximation follows that schedule.
function secondsBehindHead(headBlockNumber: number, block: number, blockSeconds?: number): number {
  const back = Math.max(0, headBlockNumber - block);
  return blockSeconds === undefined ? baseSecondsBetween(headBlockNumber - back, headBlockNumber) : back * blockSeconds;
}

const SENTINEL_WINDOW_DAYS = 30; // matches ACTIVITY_WINDOW_MS
// SENTINEL_TRANSFER_WINDOW_BLOCKS, when set, pins the window to a fixed block count.
const SENTINEL_WINDOW_BLOCKS_OVERRIDE = process.env.SENTINEL_TRANSFER_WINDOW_BLOCKS
  ? parseInt(process.env.SENTINEL_TRANSFER_WINDOW_BLOCKS, 10)
  : null;

/** First block of the ~30-day Base window ending at `headBlockNumber`, chunked later for eth_getLogs. */
export function sentinelWindowFromBlock(headBlockNumber: number): number {
  return SENTINEL_WINDOW_BLOCKS_OVERRIDE !== null
    ? Math.max(0, headBlockNumber - SENTINEL_WINDOW_BLOCKS_OVERRIDE)
    : baseBlocksBack(headBlockNumber, SENTINEL_WINDOW_DAYS * 86_400);
}
// cw-sentinel's reth caps eth_getLogs at a 100k-block range (toBlock - fromBlock).
// The loop scans [end - CHUNK + 1, end] (span = CHUNK - 1), so CHUNK = 100000 gives
// a 99,999-block span — safely under the cap. 120000 was over it → every chunk threw
// → blanket Blockscout fallback. Keep this <= 100001 for any reth with that limit.
const SENTINEL_CHUNK_BLOCKS = parseInt(
  process.env.SENTINEL_TRANSFER_CHUNK_BLOCKS ?? '100000',
  10,
);
const MAX_SENTINEL_TRANSFERS = 2000;
// Wall-clock budget for the newest→oldest chunk scan. reth serves recent ranges
// fast and deep/cold ranges slowly; once the budget is hit we stop scanning deeper
// and flag the result truncated — recent activity (what survival keys on) is already
// captured, so we don't block on slow historical chunks.
const SENTINEL_SCAN_BUDGET_MS = parseInt(
  process.env.SENTINEL_TRANSFER_BUDGET_MS ?? '12000',
  10,
);

export function addressTopic(address: string): string {
  return '0x' + address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

/**
 * Provenance of the RPC that served the `latest`-based reads (balances, code,
 * nonce, head block). Recorded on every fixture set so the report can state the
 * data source it was actually built from — and never imply a node it didn't use.
 */
export interface NodeDataSource {
  /** Which RPC supplied the `latest` reads. */
  rpc_role: DecodeDataSource;
  /** Head block number of the chosen source. */
  head_number: number;
  /** Head age of the chosen source, in seconds. */
  head_age_seconds: number;
  /**
   * True only if the CHOSEN source is itself still stale — should never happen,
   * because {@link selectFreshRpc} fails loudly before returning a stale source.
   * Carried as a belt-and-suspenders signal for downstream flag suppression.
   */
  head_stale: boolean;
}

/**
 * Thrown when no fresh RPC is available to source a NEW report — the sentinel node
 * is stale-but-answering (or unreachable) and no fallback RPC is fresh either.
 * The worker surfaces this as a job failure (loud) rather than emitting a report
 * built on a stale chain view. This is the core fix: never silently degrade.
 */
export class NodeStaleError extends Error {
  readonly code = 'NODE_UNFIT';
  constructor(
    readonly detail: {
      reason: 'stale' | 'unreachable';
      sentinelHeadNumber: number | null;
      sentinelHeadAgeSeconds: number | null;
      maxLagSec: number;
      fallbackConfigured: boolean;
    },
  ) {
    super(
      detail.reason === 'stale'
        ? `sentinel node head stale (age ${detail.sentinelHeadAgeSeconds}s > ${detail.maxLagSec}s) and no fresh fallback RPC available`
        : 'sentinel node unreachable for head probe and no fresh fallback RPC available',
    );
    this.name = 'NodeStaleError';
  }
}

/**
 * The transfer list behind a report, and where it came from. `unavailable` means
 * every source failed: the list is UNKNOWN, not empty, and nothing downstream may
 * read the empty `items` as "no transfers".
 */
export interface TransferRead {
  items: any[];
  truncated: boolean;
  source?: TransferListSource;
  /** Every source failed. Public-safe text naming each source and its error (never a URL). */
  unavailable?: string;
}

export interface FetchedFixtures {
  acp_details: any;
  blockscout_counters: any;
  blockscout_transfers: TransferRead;
  sentinel_code: { result: string };
  sentinel_nonce: { result: string };
  sentinel_eth_balance: { result: string };
  sentinel_usdc_balance: { result: string };
  geckoterminal?: any;
  sentinel_block?: { number: string; hash: string };
  /** Which RPC actually served the reads above (freshness-gated). */
  data_source: NodeDataSource;
  /**
   * State reads that failed on every RPC (throttled, timed out). Their fixture
   * holds a placeholder, never a value: a throttled balanceOf is not a zero
   * balance, and every check that reads it is not assessed.
   */
  state_unavailable?: StateRead[];
}

export type StateRead = 'code' | 'nonce' | 'eth_balance' | 'usdc_balance';

/**
 * Minimal logger shape so this module stays free of any concrete logging
 * dependency. Callers (acp-decoder, the indexer risk worker) inject their own
 * pino instance; if omitted, failures degrade silently (still graceful).
 */
export interface FetchLogger {
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface FetchOptions {
  sentinelRpc: string;
  /**
   * A secondary RPC (e.g. BASE_RPC_FALLBACK_URL) used for ALL `latest` reads when
   * the sentinel node's head is stale — exactly as if the sentinel had failed.
   * Omit it and a stale sentinel with no fresh alternative fails the decode loudly.
   */
  fallbackRpc?: string;
  /**
   * An Alchemy RPC for the transfer list (alchemy_getAssetTransfers), tried when
   * the node's own logs can't be read and before Blockscout. Public fallback RPCs
   * refuse a 30-day eth_getLogs scan, and Blockscout blocks the cluster, so
   * without this a stale node leaves no transfer source at all.
   */
  alchemyRpc?: string;
  /** Head-lag threshold (seconds). Defaults to {@link getMaxHeadLagSec}. */
  maxHeadLagSec?: number;
  fetchTimeoutMs: number;
  agentName?: string;
  logger?: FetchLogger;
}

/**
 * Our own node is on the LAN, over plain http. With SENTINEL_RPC unset the primary
 * is https://mainnet.base.org, and a report must not call that our own node.
 */
const isOwnNode = (rpc: string): boolean => rpc.startsWith('http://');

/**
 * Freshness gate. Chooses the RPC used for every `latest`-based read so a report is
 * never built on a stale node head. Probes the sentinel; if fresh, uses it. If the
 * sentinel is stale-but-answering or unreachable, prefers the fallback RPC; if that
 * is fresh, uses it. If NO fresh RPC exists, throws {@link NodeStaleError} (fail
 * loud). Every trip of the guard emits a structured warn line for prod observability.
 */
async function selectFreshRpc(
  opts: FetchOptions,
  maxLagSec: number,
): Promise<{ rpc: string; source: NodeDataSource }> {
  const log = opts.logger;
  const probe = { maxLagSec, timeoutMs: opts.fetchTimeoutMs };

  let sentinel: NodeFreshness | null = null;
  try {
    sentinel = await assessNodeFreshness(opts.sentinelRpc, probe);
  } catch (err: any) {
    log?.warn(
      { err: err?.message ?? String(err), rpc: 'sentinel' },
      'freshness: sentinel head probe failed',
    );
  }

  if (sentinel?.fresh) {
    return {
      rpc: opts.sentinelRpc,
      source: {
        rpc_role: isOwnNode(opts.sentinelRpc) ? 'sentinel' : 'public',
        head_number: sentinel.headNumber,
        head_age_seconds: sentinel.ageSeconds,
        head_stale: false,
      },
    };
  }

  // Sentinel is unfit — the exact failure mode this guard exists for.
  const reason: 'stale' | 'unreachable' = sentinel ? 'stale' : 'unreachable';
  log?.warn(
    {
      reason,
      sentinelHeadNumber: sentinel?.headNumber ?? null,
      sentinelHeadAgeSeconds: sentinel?.ageSeconds ?? null,
      maxLagSec,
      fallbackConfigured: Boolean(opts.fallbackRpc),
    },
    'freshness: sentinel node unfit as data source; attempting fallback RPC',
  );

  if (opts.fallbackRpc) {
    try {
      const fb = await assessNodeFreshness(opts.fallbackRpc, probe);
      if (fb.fresh) {
        log?.warn(
          { fallbackHeadNumber: fb.headNumber, fallbackHeadAgeSeconds: fb.ageSeconds, maxLagSec },
          'freshness: falling back to secondary RPC (sentinel unfit)',
        );
        return {
          rpc: opts.fallbackRpc,
          source: {
            rpc_role: 'fallback',
            head_number: fb.headNumber,
            head_age_seconds: fb.ageSeconds,
            head_stale: false,
          },
        };
      }
      log?.warn(
        { fallbackHeadAgeSeconds: fb.ageSeconds, maxLagSec },
        'freshness: fallback RPC head also stale',
      );
    } catch (err: any) {
      log?.warn(
        { err: err?.message ?? String(err), rpc: 'fallback' },
        'freshness: fallback RPC head probe failed',
      );
    }
  }

  throw new NodeStaleError({
    reason,
    sentinelHeadNumber: sentinel?.headNumber ?? null,
    sentinelHeadAgeSeconds: sentinel?.ageSeconds ?? null,
    maxLagSec,
    fallbackConfigured: Boolean(opts.fallbackRpc),
  });
}

/**
 * Fetches all data sources needed for quickDecode against a live wallet.
 * Each source is fetched independently — partial failures degrade gracefully.
 * Every fetch has an AbortSignal.timeout so a hung upstream can't lock the caller.
 */
export async function fetchFixtures(
  walletAddress: string,
  opts: FetchOptions,
): Promise<FetchedFixtures> {
  const t = opts.fetchTimeoutMs;
  const log = opts.logger;

  // Freshness gate FIRST: pick the RPC that will serve every `latest` read. Throws
  // NodeStaleError if neither the sentinel nor a fallback is fresh — so a stale node
  // can never silently source a report. All reads below use this one effective RPC,
  // which keeps balances, head block, and as_of_block internally consistent.
  const maxLagSec = opts.maxHeadLagSec ?? getMaxHeadLagSec();
  const { rpc: effectiveRpc, source: data_source } = await selectFreshRpc(opts, maxLagSec);

  const [
    acpResult,
    countersResult,
    transfersResult,
    codeResult,
    nonceResult,
    ethBalanceResult,
    usdcBalanceResult,
    blockResult,
  ] = await Promise.allSettled([
    fetchAcpDetails(walletAddress, t, opts.agentName),
    fetchBlockscoutCounters(walletAddress, t),
    fetchTransfers(walletAddress, opts, effectiveRpc, data_source),
    fetchSentinelCode(walletAddress, effectiveRpc, t),
    fetchSentinelNonce(walletAddress, effectiveRpc, t),
    fetchSentinelEthBalance(walletAddress, effectiveRpc, t),
    fetchSentinelUsdcBalance(walletAddress, effectiveRpc, t),
    fetchCurrentBlock(effectiveRpc).then((b) => ({
      number: '0x' + b.number.toString(16),
      hash: b.hash,
    })),
  ]);

  const acp_details = settled(acpResult, { data: null }, log);
  const blockscout_counters = settled(countersResult, {
    transactions_count: '0',
    token_transfers_count: '0',
  }, log);
  // fetchTransfers reports its own failures; a throw here is a bug, and still not "no transfers".
  const blockscout_transfers = settled<TransferRead>(
    transfersResult,
    { items: [], truncated: false, unavailable: 'The transfer list could not be read.' },
    log,
  );
  const sentinel_code = settled(codeResult, { result: '0x' }, log);
  const sentinel_nonce = settled(nonceResult, { result: '0x0' }, log);
  const sentinel_eth_balance = settled(ethBalanceResult, { result: '0x0' }, log);
  const sentinel_usdc_balance = settled(usdcBalanceResult, { result: '0x0' }, log);
  const sentinel_block = settled(blockResult, undefined, log);
  const state_unavailable = (
    [
      ['code', codeResult],
      ['nonce', nonceResult],
      ['eth_balance', ethBalanceResult],
      ['usdc_balance', usdcBalanceResult],
    ] as Array<[StateRead, PromiseSettledResult<unknown>]>
  )
    .filter(([, r]) => r.status === 'rejected')
    .map(([name]) => name);

  const tokenAddress: string | null =
    acp_details?.data?.tokenAddress ?? acp_details?.tokenAddress ?? null;
  let geckoterminal: any = null;
  if (tokenAddress) {
    try {
      geckoterminal = await fetchGeckoterminal(tokenAddress, t);
    } catch (err: any) {
      log?.warn(
        { err: err.message, tokenAddress },
        'data-fetch: geckoterminal failed; using null',
      );
    }
  }

  return {
    acp_details,
    blockscout_counters,
    blockscout_transfers,
    sentinel_code,
    sentinel_nonce,
    sentinel_eth_balance,
    sentinel_usdc_balance,
    geckoterminal,
    sentinel_block,
    data_source,
    ...(state_unavailable.length ? { state_unavailable } : {}),
  };
}

function settled<T>(result: PromiseSettledResult<T>, fallback: T, log?: FetchLogger): T {
  if (result.status === 'fulfilled') return result.value;
  log?.warn(
    { err: result.reason?.message ?? String(result.reason) },
    'data-fetch: source failed',
  );
  return fallback;
}

async function fetchAcpDetails(walletAddress: string, timeoutMs: number, agentName?: string): Promise<any> {
  if (agentName) {
    const handle = agentName.replace(/^@/, '');
    const resp = await fetch(
      `https://acpx.virtuals.io/api/agents?filters[twitterHandle][$eqi]=${encodeURIComponent(handle)}&pagination[pageSize]=1`,
      { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    if (resp.ok) {
      const body: any = await resp.json();
      const agent = body?.data?.[0];
      if (agent?.id) {
        const detailResp = await fetch(
          `https://acpx.virtuals.io/api/agents/${agent.id}/details`,
          { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'Mozilla/5.0' } },
        );
        if (detailResp.ok) return await detailResp.json();
      }
    }
  }

  const resp = await fetch(
    `https://acpx.virtuals.io/api/agents?filters[walletAddress][$eqi]=${walletAddress}&pagination[pageSize]=1`,
    { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'Mozilla/5.0' } },
  );
  if (!resp.ok) return { data: null };
  const body: any = await resp.json();
  const agent = body?.data?.[0];
  if (!agent?.id) return { data: null };
  const detailResp = await fetch(`https://acpx.virtuals.io/api/agents/${agent.id}/details`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!detailResp.ok) return { data: null };
  return await detailResp.json();
}

async function fetchBlockscoutCounters(walletAddress: string, timeoutMs: number): Promise<any> {
  const resp = await fetch(
    `https://base.blockscout.com/api/v2/addresses/${walletAddress}/counters`,
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  if (!resp.ok) throw new Error(`blockscout counters: ${resp.status}`);
  return await resp.json();
}

const MAX_TRANSFER_PAGES = 20; // ~50 transfers/page → ~1000 max; bounds latency for mega-agents
const ACTIVITY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // widest window computeActivity looks back

/**
 * Paginates the wallet's ERC-20 transfers, following Blockscout `next_page_params`
 * until the history is exhausted, the oldest item on a page falls outside the 30d
 * activity window (computeActivity never looks further back), or a hard page cap is
 * hit. Returns `truncated: true` only when the cap was reached with more pages still
 * available — so a capped count can never silently masquerade as complete (the
 * structural lesson from the lifetime-undercount bug; the old single-page fetch
 * undercounted any agent with >1 page of recent transfers).
 */
export async function fetchBlockscoutTransfers(
  walletAddress: string,
  timeoutMs: number,
): Promise<{ items: any[]; truncated: boolean }> {
  const base = `https://base.blockscout.com/api/v2/addresses/${walletAddress}/token-transfers?type=ERC-20`;
  const cutoff = Date.now() - ACTIVITY_WINDOW_MS;
  const items: any[] = [];
  let pageParams: Record<string, unknown> | null = null;
  let truncated = false;

  for (let page = 0; page < MAX_TRANSFER_PAGES; page++) {
    const url = pageParams
      ? `${base}&${Object.entries(pageParams)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')}`
      : base;
    const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!resp.ok) {
      if (page === 0) throw new Error(`blockscout transfers: ${resp.status}`);
      break; // a later page failed — return what we have rather than nothing
    }
    const body: any = await resp.json();
    const pageItems: any[] = Array.isArray(body?.items) ? body.items : [];
    items.push(...pageItems);

    pageParams = (body?.next_page_params as Record<string, unknown> | null) ?? null;
    if (!pageParams) break; // history exhausted
    if (pageItems.length === 0) break; // cursor present but empty page — no progress, don't spin

    const oldest = pageItems[pageItems.length - 1];
    const oldestMs = oldest?.timestamp ? new Date(oldest.timestamp).getTime() : NaN;
    if (Number.isFinite(oldestMs) && oldestMs < cutoff) break; // covered the 30d window
    if (!Number.isFinite(oldestMs)) {
      // unparseable/absent timestamp — can't confirm we're still inside the window, so stop
      // rather than page blindly (up to 20× the per-request timeout), and flag it uncertain.
      truncated = true;
      break;
    }

    if (page === MAX_TRANSFER_PAGES - 1) truncated = true; // cap reached, more pages remain
  }

  return { items, truncated };
}

// ── Node-native ERC-20 transfers (PRIMARY; Blockscout is the fallback) ───────
// A plain node has no by-address transaction index, so we get the transfer LIST
// via eth_getLogs on the Transfer topic filtered by the address (as the from/to
// topic), chunked across the window. This reads from OUR OWN node — reliable and
// on-brand — instead of the eventually-consistent Blockscout endpoint that
// intermittently returned empty for active ERC-4337 agents.

export interface RpcLog {
  address: string;
  topics: string[];
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
}

export interface NodeTransfer {
  from: { hash: string };
  to: { hash: string };
  timestamp: string;
  token: { address: string };
}

/**
 * Pure: does a provider's error text name an eth_getLogs block-range cap? Some
 * providers send the cap with a rate-limit status (Sentio's public BSC RPC:
 * HTTP 429, "public eth_getLogs is limited to 1000 blocks"). That is a range to
 * split, not a busy source: waiting and retrying the same range never works.
 */
export function isBlockRangeCapMessage(text: string): boolean {
  return /\bblocks?\b/i.test(text) && /\brange|limited to/i.test(text);
}

const PROVIDER_ERROR_MAX_CHARS = 300;

/**
 * The provider's own words from a non-2xx body: a JSON error's message, or a
 * short line of plain text. An error page (markup, or anything long) is not the
 * provider speaking about the request, so it yields nothing.
 */
function providerErrorText(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { message?: unknown; error?: { message?: unknown } | string } | null;
    const nested = typeof parsed?.error === 'object' ? parsed.error?.message : parsed?.error;
    const message = nested ?? parsed?.message;
    return typeof message === 'string' ? message : '';
  } catch {
    const text = raw.trim();
    return text.length <= PROVIDER_ERROR_MAX_CHARS && !text.includes('<') ? text : '';
  }
}

export async function jsonRpcResult<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  timeoutMs: number,
): Promise<T> {
  // A provider's rate limit (HTTP 429, or a JSON-RPC error with code 429) usually clears
  // within a second, so try twice more with a short backoff before giving up. Any other
  // error is thrown at once.
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
    });
    const failText = resp.ok ? '' : providerErrorText((await resp.text().catch(() => '')).slice(0, 2_000));
    const body: any = resp.ok ? await resp.json() : null;
    // A range cap is thrown at once in the provider's words, whatever status carried it:
    // the log scanners split the range on this message.
    const said = resp.ok ? rpcErrorText(body?.error) : failText;
    if (isBlockRangeCapMessage(said)) throw new Error(`${method}: ${said.slice(0, PROVIDER_ERROR_MAX_CHARS)}`);
    const rateLimited = resp.status === 429 || body?.error?.code === 429;
    if (rateLimited && attempt < RPC_RATE_LIMIT_RETRIES) {
      await new Promise((r) => setTimeout(r, RPC_RATE_LIMIT_BACKOFF_MS * (attempt + 1)));
      continue;
    }
    // Still rate-limited after the retries: one fixed message, whatever the provider's wording,
    // so callers can tell "source busy" (not charged, retry) from a real failure.
    if (rateLimited) throw new Error(`${method}: 429`);
    if (!resp.ok) throw new Error(`${method}: ${resp.status}`);
    if (body?.error) throw new Error(`${method}: ${said || 'rpc error'}`);
    return body.result as T;
  }
}

/**
 * A JSON-RPC error's message, with its `data` when that is words: Tenderly's Base node
 * says only "invalid params" and puts the cap ("Query returned more than 20000 results.
 * Try with this block range …") in `data`. Revert data is hex, and left out.
 */
function rpcErrorText(error: any): string {
  const message = String(error?.message ?? '');
  const data = typeof error?.data === 'string' && !error.data.startsWith('0x') ? error.data.slice(0, PROVIDER_ERROR_MAX_CHARS) : '';
  return [message, data].filter(Boolean).join(': ');
}

const RPC_RATE_LIMIT_RETRIES = 2;
const RPC_RATE_LIMIT_BACKOFF_MS = 600;

/**
 * Maps raw eth_getLogs Transfer logs to the minimal transfer shape computeActivity
 * consumes ({from,to,timestamp,token}). PURE + exported for unit tests. Keeps only
 * fungible ERC-20 transfers (exactly 3 topics; ERC-721 has 4), dedupes by
 * txHash:logIndex, sorts newest-first, and caps at `cap` so the kept set is the
 * most-recent — what the activity windows care about — flagging truncation.
 * Timestamps are approximated from block number (`blockSeconds` per block;
 * Base follows its block time schedule by default — BSC callers pass the rate they measured).
 */
export function mapLogsToTransfers(
  logs: RpcLog[],
  headBlockNumber: number,
  headTimestampSec: number,
  cap: number = MAX_SENTINEL_TRANSFERS,
  blockSeconds?: number,
): { items: NodeTransfer[]; truncated: boolean } {
  const valid = logs.filter(
    (lg) =>
      Array.isArray(lg.topics) &&
      lg.topics.length === 3 &&
      lg.topics[0]?.toLowerCase() === TRANSFER_TOPIC,
  );
  valid.sort((a, b) => {
    const byBlock = parseInt(b.blockNumber, 16) - parseInt(a.blockNumber, 16);
    if (byBlock !== 0) return byBlock;
    return parseInt(b.logIndex, 16) - parseInt(a.logIndex, 16);
  });

  const seen = new Set<string>();
  const items: NodeTransfer[] = [];
  let truncated = false;
  for (const lg of valid) {
    const key = `${lg.transactionHash}:${lg.logIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (items.length >= cap) {
      truncated = true;
      break;
    }
    const fromTopic = lg.topics[1];
    const toTopic = lg.topics[2];
    if (!fromTopic || !toTopic) continue;
    const blockNum = parseInt(lg.blockNumber, 16);
    const tsSec = Math.round(headTimestampSec - secondsBehindHead(headBlockNumber, blockNum, blockSeconds));
    items.push({
      from: { hash: '0x' + fromTopic.slice(-40) },
      to: { hash: '0x' + toTopic.slice(-40) },
      timestamp: new Date(tsSec * 1000).toISOString(),
      token: { address: lg.address },
    });
  }
  return { items, truncated };
}

async function fetchSentinelTransfers(
  walletAddress: string,
  rpcUrl: string,
  timeoutMs: number,
): Promise<{ items: NodeTransfer[]; truncated: boolean }> {
  const head = await jsonRpcResult<{ number: string; timestamp: string } | null>(
    rpcUrl,
    'eth_getBlockByNumber',
    ['latest', false],
    timeoutMs,
  );
  if (!head?.number || !head?.timestamp) {
    throw new Error('eth_getBlockByNumber: missing head block');
  }
  const headNum = parseInt(head.number, 16);
  const headTs = parseInt(head.timestamp, 16);
  const fromBlock = sentinelWindowFromBlock(headNum);
  const topic = addressTopic(walletAddress);

  const logs: RpcLog[] = [];
  let scannedAny = false;
  let truncated = false;
  const deadline = Date.now() + SENTINEL_SCAN_BUDGET_MS;
  // Newest chunk first, and stop at the first slow/failed deep chunk: reth is fast on
  // recent ranges, slow on cold historical ones. We capture recent activity from the
  // node and let deep history truncate gracefully rather than abort the whole fetch.
  for (let end = headNum; end >= fromBlock; end -= SENTINEL_CHUNK_BLOCKS) {
    const start = Math.max(fromBlock, end - SENTINEL_CHUNK_BLOCKS + 1);
    const range = { fromBlock: '0x' + start.toString(16), toBlock: '0x' + end.toString(16) };
    try {
      const [fromLogs, toLogs] = await Promise.all([
        jsonRpcResult<RpcLog[]>(
          rpcUrl,
          'eth_getLogs',
          [{ ...range, topics: [TRANSFER_TOPIC, topic] }],
          timeoutMs,
        ),
        jsonRpcResult<RpcLog[]>(
          rpcUrl,
          'eth_getLogs',
          [{ ...range, topics: [TRANSFER_TOPIC, null, topic] }],
          timeoutMs,
        ),
      ]);
      if (Array.isArray(fromLogs)) logs.push(...fromLogs);
      if (Array.isArray(toLogs)) logs.push(...toLogs);
      scannedAny = true;
    } catch (err) {
      // Most-recent chunk failing => node unusable => let the caller fall back to
      // Blockscout. A deeper chunk failing once we already have recent data just
      // truncates the historical window — keep what we have.
      if (!scannedAny) throw err;
      truncated = true;
      break;
    }
    // Enough raw logs to fill the cap several times over → stop scanning further back.
    if (logs.length > MAX_SENTINEL_TRANSFERS * 3) {
      truncated = true;
      break;
    }
    // Budget hit → stop before the slow cold chunks; recent activity is captured.
    if (Date.now() >= deadline) {
      truncated = true;
      break;
    }
  }

  const mapped = mapLogsToTransfers(logs, headNum, headTs, MAX_SENTINEL_TRANSFERS);
  return { items: mapped.items, truncated: truncated || mapped.truncated };
}

// ── Alchemy transfer index ───────────────────────────────────────────────────
// Alchemy's free tier caps eth_getLogs at a 10-block range, so a 30-day log scan
// on an Alchemy URL fails on its first chunk. alchemy_getAssetTransfers reads the
// same ERC-20 transfers from Alchemy's index, with real block timestamps.

/** True for an Alchemy RPC URL (by host; the URL itself is never logged). */
export function isAlchemyRpc(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    return host === 'alchemy.com' || host.endsWith('.alchemy.com');
  } catch {
    return false;
  }
}

/** `0x…:log:0x1f` → 31; -1 when the id carries no log index. */
function alchemyLogIndex(uniqueId: string | undefined): number {
  const m = uniqueId?.match(/:log:(0x[0-9a-f]+|\d+)$/i);
  return m?.[1] ? Number(m[1]) : -1;
}

/**
 * Maps alchemy_getAssetTransfers rows (both directions) to the transfer shape
 * computeActivity consumes. PURE + exported for unit tests. Dedupes by uniqueId
 * (a self-transfer comes back in both directions), sorts newest-first, and caps at
 * `cap`, flagging truncation, exactly like {@link mapLogsToTransfers}. Rows without
 * a block timestamp are dated from their block number against the head.
 */
export function mapAlchemyTransfers(
  rows: AlchemyTransfer[],
  headBlockNumber: number,
  headTimestampSec: number,
  cap: number = MAX_SENTINEL_TRANSFERS,
): { items: NodeTransfer[]; truncated: boolean } {
  const block = (r: AlchemyTransfer) => (r.blockNum ? parseInt(r.blockNum, 16) : 0);
  const sorted = rows
    .filter((r) => r.from && r.to)
    .sort((a, b) => block(b) - block(a) || alchemyLogIndex(b.uniqueId) - alchemyLogIndex(a.uniqueId));

  const seen = new Set<string>();
  const items: NodeTransfer[] = [];
  let truncated = false;
  for (const r of sorted) {
    const key = r.uniqueId ?? `${r.hash}:${r.from}:${r.to}:${r.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (items.length >= cap) {
      truncated = true;
      break;
    }
    const approxSec = headTimestampSec - secondsBehindHead(headBlockNumber, block(r));
    items.push({
      from: { hash: r.from.toLowerCase() },
      to: { hash: r.to!.toLowerCase() },
      timestamp: r.metadata?.blockTimestamp ?? new Date(Math.round(approxSec) * 1000).toISOString(),
      token: { address: (r.rawContract?.address ?? '').toLowerCase() },
    });
  }
  return { items, truncated };
}

async function fetchAlchemyTransfers(
  walletAddress: string,
  rpcUrl: string,
  head: NodeDataSource,
  log?: FetchLogger,
): Promise<{ items: NodeTransfer[]; truncated: boolean }> {
  const params = {
    category: ['erc20'],
    fromBlock: '0x' + sentinelWindowFromBlock(head.head_number).toString(16),
    toBlock: 'latest',
    order: 'desc',
    maxCount: '0x3e8',
    withMetadata: true,
    // Zero-value transfers are activity too, as they are in the log scan.
    excludeZeroValue: false,
  };
  const warn = { warn: (msg: string) => log?.warn({}, msg) };
  const read = async (direction: 'fromAddress' | 'toAddress') => {
    const rows: AlchemyTransfer[] = [];
    let pageKey: string | undefined;
    do {
      const page = await alchemyAssetTransfers(
        rpcUrl,
        { ...params, [direction]: walletAddress, ...(pageKey ? { pageKey } : {}) },
        warn,
      );
      rows.push(...page.transfers);
      pageKey = page.pageKey;
    } while (pageKey && rows.length < MAX_SENTINEL_TRANSFERS);
    return { rows, more: Boolean(pageKey) };
  };
  const [sent, received] = await Promise.all([read('fromAddress'), read('toAddress')]);
  const headTs = Math.floor(Date.now() / 1000) - head.head_age_seconds;
  const mapped = mapAlchemyTransfers([...sent.rows, ...received.rows], head.head_number, headTs);
  return { items: mapped.items, truncated: mapped.truncated || sent.more || received.more };
}

/** How each transfer source is named in a public failure reason. */
const TRANSFER_SOURCE_NAME: Record<TransferListSource, string> = {
  node_logs: 'our own Base node',
  rpc_logs: 'public Base RPC logs',
  alchemy: 'Alchemy transfer index',
  blockscout: 'Blockscout',
  explorer_api: 'explorer API',
};

/** An error message safe to persist on a public report: URLs (RPC keys live in them) removed, length bounded. */
function publicError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>').slice(0, 160);
}

/**
 * The transfer list, from the first source that answers:
 *   1. eth_getLogs on the RPC that passed the freshness gate (our own node when
 *      fresh), or Alchemy's transfer index when that RPC is Alchemy;
 *   2. Alchemy's transfer index on `opts.alchemyRpc`, when configured;
 *   3. Blockscout.
 * A successful answer is authoritative, including an empty one (genuinely no
 * transfers in the window). When every source fails the result is marked
 * `unavailable`: the list is unknown, and it must never read as "no transfers".
 */
async function fetchTransfers(
  walletAddress: string,
  opts: FetchOptions,
  rpcUrl: string,
  head: NodeDataSource,
): Promise<TransferRead> {
  const alchemy = (url: string) => ({
    source: 'alchemy' as const,
    run: () => fetchAlchemyTransfers(walletAddress, url, head, opts.logger),
  });
  const attempts: Array<{ source: TransferListSource; run: () => Promise<{ items: any[]; truncated: boolean }> }> = [
    isAlchemyRpc(rpcUrl)
      ? alchemy(rpcUrl)
      : {
          source: head.rpc_role === 'sentinel' ? 'node_logs' : 'rpc_logs',
          run: () => fetchSentinelTransfers(walletAddress, rpcUrl, opts.fetchTimeoutMs),
        },
  ];
  if (opts.alchemyRpc && opts.alchemyRpc !== rpcUrl && isAlchemyRpc(opts.alchemyRpc)) {
    attempts.push(alchemy(opts.alchemyRpc));
  }
  attempts.push({ source: 'blockscout', run: () => fetchBlockscoutTransfers(walletAddress, opts.fetchTimeoutMs) });

  const failures: string[] = [];
  for (const { source, run } of attempts) {
    try {
      return { ...(await run()), source };
    } catch (err) {
      const reason = publicError(err);
      failures.push(`${TRANSFER_SOURCE_NAME[source]} (${reason})`);
      opts.logger?.warn({ err: reason, source }, 'data-fetch: transfer source failed');
    }
  }
  return {
    items: [],
    truncated: false,
    unavailable: `Every transfer source failed: ${failures.join('; ')}.`,
  };
}

async function jsonRpcCall(
  rpcUrl: string,
  method: string,
  params: unknown[],
  timeoutMs: number,
): Promise<{ result: string }> {
  const resp = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
  });
  if (!resp.ok) throw new Error(`${method}: ${resp.status}`);
  return (await resp.json()) as { result: string };
}

async function fetchSentinelCode(walletAddress: string, rpcUrl: string, timeoutMs: number) {
  return jsonRpcCall(rpcUrl, 'eth_getCode', [walletAddress, 'latest'], timeoutMs);
}

async function fetchSentinelNonce(walletAddress: string, rpcUrl: string, timeoutMs: number) {
  return jsonRpcCall(rpcUrl, 'eth_getTransactionCount', [walletAddress, 'latest'], timeoutMs);
}

async function fetchSentinelEthBalance(walletAddress: string, rpcUrl: string, timeoutMs: number) {
  return jsonRpcCall(rpcUrl, 'eth_getBalance', [walletAddress, 'latest'], timeoutMs);
}

// Reads USDC balance via eth_call(balanceOf, address). Returns the raw uint256 hex result.
async function fetchSentinelUsdcBalance(walletAddress: string, rpcUrl: string, timeoutMs: number) {
  const data = BALANCE_OF_SELECTOR + walletAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  return jsonRpcCall(
    rpcUrl,
    'eth_call',
    [{ to: USDC_BASE, data }, 'latest'],
    timeoutMs,
  );
}

async function fetchGeckoterminal(tokenAddress: string, timeoutMs: number): Promise<any> {
  const resp = await fetch(
    `https://api.geckoterminal.com/api/v2/networks/base/tokens/${tokenAddress}`,
    { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } },
  );
  if (!resp.ok) throw new Error(`geckoterminal: ${resp.status}`);
  return await resp.json();
}
