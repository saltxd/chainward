import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { formatEther, formatUnits } from 'viem';
import { riskReports } from '@chainward/db';
import {
  ATTEST_SCHEMA_UID,
  CLASSIFIER_VERSION,
  canonicalReportJson,
  easScanUrl,
  reportHash,
  reportUri,
  alchemyTransferSource,
  analyzeSellerDemand,
  DEMAND_WINDOW_DAYS,
  sellerWindowStartBlock,
  SELLER_STABLECOINS,
  sellerDemandOptions,
  sellerDemandRpcUrl,
  HireCheckError,
  runHireCheck,
  hireIndexInputs,
  HireIndexNotReadyError,
  isSanctioned,
  LIST_MATCH_FLAG_IDS,
  withListFlags,
  withLabelFlags,
  type WalletLabel,
  type RiskAssessment,
} from '@chainward/decode';
import {
  KNOWN_CONTRACTS,
  PLACEHOLDER_ADDRESS_PATTERN,
  RISK_CHAINS,
  RISK_CHAIN_IDS,
  isPlaceholderAddress,
  type RiskChainId,
} from '@chainward/common';
import { counterpartyVerdict, rpcFixturesHaveHistory, type CounterpartyVerdictLabel, type RpcFixtures, type Verdict } from '@chainward/decode';
import { fetchChainFixtures, teaserStatsFromFixtures } from '../lib/riskChainFixtures.js';
import { budget, rateLimit } from '../middleware/rateLimit.js';
import { AppError } from '../middleware/errorHandler.js';
import { getDb } from '../lib/db.js';
import { getRedis } from '../lib/redis.js';
import { getQueues } from '../lib/queue.js';
import { logger } from '../lib/logger.js';
import { freeWalletLookup } from '../lib/freeWalletLookup.js';
import { WalletLookupService, type WalletLookupResult } from '../services/walletLookupService.js';
import { extractProvenance, type ReportProvenance } from '../lib/reportProvenance.js';
import { buildCoverage, sourcesUnavailable, type ReportCoverage } from '../lib/reportCoverage.js';
import { reportVerdict } from '../lib/reportVerdict.js';
import { labelsFor, publicLabelsForRows } from '../lib/labels.js';
import { parseCounterpartyInput, parseHireInput, parseSanctionsAddress, parseSellerInput } from '../lib/paidInput.js';
import { sanctionsAnswer } from '../lib/sanctionsCheck.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// The original (and default) chain. Paid checks + attestation stay Base-only.
const CHAIN: RiskChainId = 'base';
const USDC_ADDRESS = KNOWN_CONTRACTS.base.USDC.toLowerCase();
const chainSchema = z.enum(RISK_CHAIN_IDS);

// A report is stale once it is older than this OR its classifier_version no
// longer matches the current engine. Stale reports are served free + flagged.
const REPORT_TTL_MS = parseInt(process.env.RISK_REPORT_TTL_MS ?? String(24 * 60 * 60 * 1000), 10);

// Bounded Blockscout history check — fail-open semantics mirror the acp-decoder
// (a Blockscout 5xx during a check shouldn't hard-reject a real wallet).
const HISTORY_TIMEOUT_MS = parseInt(process.env.FETCH_TIMEOUT_MS ?? '15000', 10);

// In-flight marker TTL — long enough to cover a full background decode.
const PENDING_TTL_SEC = parseInt(process.env.RISK_PENDING_TTL_SEC ?? '180', 10);

const DISCLAIMER =
  'Risk flags from on-chain behavior only. ChainWard cannot see social engineering, ' +
  'off-chain agreements, or intent. Absence of flags is not a guarantee of safety.';

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const PLACEHOLDER_MESSAGE = 'That is a placeholder address (0x000…), not a wallet to check';
const HANDLE_RE = /^@?[A-Za-z0-9_]{1,15}$/;

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const addressSchema = z.string().regex(ADDRESS_RE, 'Invalid Ethereum address');

const checkBodySchema = z.object({
  target: z.string().min(1),
  force_recheck: z.boolean().optional(),
  /** Chain to check on. Defaults to base. */
  chain: chainSchema.optional(),
});

const librarySchema = z.object({
  sort: z.enum(['recent']).default('recent'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  // distinct=address → one card per address (its latest filing). Re-checks of
  // the same wallet otherwise surface as near-duplicate rows.
  distinct: z.enum(['address']).optional(),
  /** Restrict to one chain; default is every chain. */
  chain: chainSchema.optional(),
});

// ---------------------------------------------------------------------------
// Types (row → payload)
// ---------------------------------------------------------------------------

type RiskReportRow = typeof riskReports.$inferSelect;

interface FreshnessInfo {
  as_of_block: number;
  generated_at: string;
  ttl_state: 'fresh' | 'stale';
}

export interface ReportPayload {
  address: string;
  chain: string;
  /** Pay / Hold / Unknown with the one reason; the flags are the evidence, `not_assessed` the limits. */
  verdict: Verdict<CounterpartyVerdictLabel>;
  band: string;
  flags: RiskAssessment['flags'];
  not_assessed: string[];
  freshness: FreshnessInfo;
  /** Which RPC served the decode. Omitted for reports filed before it was recorded. */
  provenance?: ReportProvenance;
  /** Every check that ran (raised or not) + the window it saw. */
  coverage?: ReportCoverage;
  classifier_version: string;
  view_count: number;
  disclaimer: string;
  /** Present once the report is published on Base as an EAS attestation. */
  attestation?: AttestationInfo;
}

interface AttestationInfo {
  uid: string;
  tx: string | null;
  attested_at: string | null;
  schema_uid: string;
  explorer_url: string;
  /** Set when this attestation belongs to the previous report for the address (a re-check is pending attestation). */
  from_previous_report?: boolean;
}

interface TeaserPayload {
  address: string;
  chain: RiskChainId;
  /** Native asset of `chain` — the eth_balance figure is denominated in it. */
  native_symbol: string;
  public_stats: {
    tx_count: number;
    eth_balance: number;
    usdc_balance: number;
    token_count: number;
    unique_counterparties_30d: number;
    latest_transfer_at: string | null;
    is_acp_agent: boolean;
  };
  history_present: true;
}

interface TopFlagPreview {
  id: string;
  severity: string;
  title: string;
}

interface ReportCard {
  address: string;
  chain: string;
  agent_name?: string;
  /** The answer the report opens with, from the stored row (as GET /report computes it). */
  verdict: Pick<Verdict<CounterpartyVerdictLabel>, 'label' | 'text'>;
  band: string;
  flag_count: number;
  top_severity: string | null;
  /** Up to 3 flags (severity-ranked) denormalized at decode time — the card preview. */
  top_flags: TopFlagPreview[];
  as_of_date: string;
  view_count: number;
  report_url: string;
  /** Total public filings for this address. Only set in distinct=address mode. */
  report_count?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function computeTtlState(row: RiskReportRow): 'fresh' | 'stale' {
  const ageMs = Date.now() - new Date(row.generatedAt).getTime();
  if (ageMs > REPORT_TTL_MS) return 'stale';
  if (row.classifierVersion !== CLASSIFIER_VERSION) return 'stale';
  return 'fresh';
}

/** A paid check on an address with no history on the chain: nothing to judge. */
const NO_HISTORY_VERDICT: Verdict<CounterpartyVerdictLabel> = counterpartyVerdict({ band: 'low-signal', flags: [] }, null);

/** The same answer on a public-RPC chain, naming the window its scan read (14 days on BNB Chain). */
function noHistoryVerdict(windowDays: number): Verdict<CounterpartyVerdictLabel> {
  return counterpartyVerdict(
    { band: 'low-signal', flags: [] },
    { transfers_30d: 0, unique_counterparties_30d: 0, latest_transfer_age_hours: null, window_days: windowDays },
  );
}

/**
 * The list matches applied on read: the sanctions list, the px402 relays, and the
 * address's public labels, so a report filed before a match still carries it.
 */
function onRead(row: RiskReportRow, labels: readonly WalletLabel[]): RiskAssessment {
  return withLabelFlags(withListFlags(row.riskAssessment as RiskAssessment, row.walletAddress, row.chain), labels);
}

/** True when the answer is Hold from a list alone (OFAC, or a strong public label): no chain read needed. */
async function listHold(address: string, chain: string): Promise<boolean> {
  return isSanctioned(address) || (await labelsFor(address, chain)).some((l) => l.strength === 'strong');
}

/** A stored report as served, with today's list matches and labels. */
async function servedReport(row: RiskReportRow): Promise<ReportPayload> {
  return rowToReport(row, await labelsFor(row.walletAddress, row.chain));
}

function rowToReport(row: RiskReportRow, labels: readonly WalletLabel[] = []): ReportPayload {
  // The sanctions list, the px402 relay list and the labels are checked on read too,
  // so a report filed before the address was listed still carries the flag and the
  // Hold (or Payer hidden).
  const assessment = onRead(row, labels);
  return {
    address: row.walletAddress,
    chain: row.chain,
    verdict: reportVerdict(assessment, row.reportData),
    band: assessment.band,
    flags: assessment.flags,
    not_assessed: assessment.not_assessed,
    freshness: {
      as_of_block: row.asOfBlock,
      generated_at: new Date(row.generatedAt).toISOString(),
      ttl_state: computeTtlState(row),
    },
    provenance: extractProvenance(row.reportData),
    coverage: buildCoverage(row.reportData, assessment.flags),
    classifier_version: row.classifierVersion,
    view_count: row.viewCount,
    disclaimer: DISCLAIMER,
    ...(row.attestationUid ? { attestation: attestationInfo(row) } : {}),
  };
}

function attestationInfo(row: RiskReportRow): AttestationInfo {
  return {
    uid: row.attestationUid!,
    tx: row.attestationTx,
    attested_at: row.attestedAt ? new Date(row.attestedAt).toISOString() : null,
    schema_uid: ATTEST_SCHEMA_UID,
    explorer_url: easScanUrl(row.attestationUid!),
  };
}

const SEVERITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1, info: 0 };

function topSeverity(flags: Array<{ severity: string }>): string | null {
  let top: string | null = null;
  for (const f of flags) {
    if (top === null || (SEVERITY_RANK[f.severity] ?? 0) > (SEVERITY_RANK[top] ?? 0)) {
      top = f.severity;
    }
  }
  return top;
}

/** The web report route for a filing — base stays bare so existing links hold. */
function reportPath(address: string, chain: string): string {
  return chain === CHAIN ? `/report/${address}` : `/report/${address}?chain=${chain}`;
}

function rowToCard(row: RiskReportRow, labels: readonly WalletLabel[] = []): ReportCard {
  // Same reading as rowToReport: the list matches are applied on read, so a card
  // filed before the address was listed still gives the answer and names why.
  const assessment = onRead(row, labels);
  const { label, text } = reportVerdict(assessment, row.reportData);
  const stored = (row.topFlags as TopFlagPreview[] | null) ?? [];
  const added = assessment.flags
    .filter((f) => LIST_MATCH_FLAG_IDS.has(f.id) && !stored.some((s) => s.id === f.id))
    .map((f) => ({ id: f.id, severity: f.severity, title: f.title }));
  const topFlags = added.length ? [...added, ...stored].slice(0, 3) : stored;
  return {
    address: row.walletAddress,
    chain: row.chain,
    agent_name: row.agentName ?? undefined,
    verdict: { label, text },
    band: row.band,
    flag_count: row.flagCount + added.length,
    top_severity: topSeverity(topFlags),
    top_flags: topFlags,
    as_of_date: new Date(row.generatedAt).toISOString(),
    view_count: row.viewCount,
    report_url: reportPath(row.walletAddress, row.chain),
  };
}

/** Most recent report for an address+chain, or undefined. */
async function latestReport(address: string, chain: RiskChainId = CHAIN): Promise<RiskReportRow | undefined> {
  const db = getDb();
  const rows = await db
    .select()
    .from(riskReports)
    .where(and(sql`lower(${riskReports.walletAddress}) = ${address.toLowerCase()}`, eq(riskReports.chain, chain)))
    .orderBy(desc(riskReports.generatedAt))
    .limit(1);
  return rows[0];
}

/**
 * Bounded Blockscout history pre-check. Fail-open: a Blockscout error returns a
 * non-zero count so a real wallet is never wrongly rejected as no_history.
 * Mirrors checkHistoryViaBlockscout in apps/acp-decoder/src/index.ts.
 */
async function checkHistory(address: string): Promise<{ transactions_count: number; token_transfers_count: number }> {
  try {
    const resp = await fetch(`https://base.blockscout.com/api/v2/addresses/${address}/counters`, {
      signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
    });
    if (!resp.ok) {
      logger.warn({ address, status: resp.status }, 'risk history check non-2xx; failing open');
      return { transactions_count: 1, token_transfers_count: 0 };
    }
    const body: any = await resp.json();
    return {
      transactions_count: parseInt(body.transactions_count ?? '0', 10),
      token_transfers_count: parseInt(body.token_transfers_count ?? '0', 10),
    };
  } catch (err: any) {
    logger.warn({ address, err: err.message }, 'risk history check threw; failing open');
    return { transactions_count: 1, token_transfers_count: 0 };
  }
}

/** One cheap ACP presence fetch — sets teaser.is_acp_agent without running the decode. */
async function isAcpAgent(address: string): Promise<boolean> {
  try {
    const resp = await fetch(
      `https://acpx.virtuals.io/api/agents?filters[walletAddress][$eqi]=${address}&pagination[pageSize]=1`,
      { signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    if (!resp.ok) return false;
    const body: any = await resp.json();
    return Boolean(body?.data?.[0]?.id);
  } catch {
    return false;
  }
}

function hexToNumber(hex: string | null | undefined): bigint {
  if (!hex || hex === '0x') return 0n;
  try {
    return BigInt(hex);
  } catch {
    return 0n;
  }
}

/**
 * Cheap public_stats for a novel address from the wallet-lookup service (+ the
 * history counter we already fetched + one ACP presence check). NO flags — the
 * teaser never runs the risk classifier.
 */
function buildTeaser(
  address: string,
  txCount: number,
  acpAgent: boolean,
  lookup: WalletLookupResult,
): TeaserPayload {
  const native = lookup.balances.find((b) => b.contractAddress === 'native');
  const usdc = lookup.balances.find((b) => b.contractAddress.toLowerCase() === USDC_ADDRESS);

  const ethBalance = native ? Number(formatEther(hexToNumber(native.tokenBalance))) : 0;
  const usdcBalance = usdc ? Number(formatUnits(hexToNumber(usdc.tokenBalance), 6)) : 0;

  // Non-native token balances that are present (lookup returns hex; > 0).
  const tokenCount = lookup.balances.filter(
    (b) => b.contractAddress !== 'native' && hexToNumber(b.tokenBalance) > 0n,
  ).length;

  // Counterparties from the (capped) merged tx window — a lower bound, fine for a teaser.
  const counterparties = new Set<string>();
  for (const tx of lookup.transactions) {
    const other = tx.direction === 'inbound' ? tx.from : tx.to;
    if (other) counterparties.add(other.toLowerCase());
  }

  return {
    address: address.toLowerCase(),
    chain: CHAIN,
    native_symbol: RISK_CHAINS[CHAIN].nativeSymbol,
    public_stats: {
      tx_count: txCount,
      eth_balance: ethBalance,
      usdc_balance: usdcBalance,
      token_count: tokenCount,
      unique_counterparties_30d: counterparties.size,
      // Lookup carries no timestamps; the full decode fills this in.
      latest_transfer_at: null,
      is_acp_agent: acpAgent,
    },
    history_present: true,
  };
}

/** Base keeps its historical key/id shapes; other chains are namespaced. */
function pendingKey(address: string, chain: RiskChainId): string {
  const addr = address.toLowerCase();
  return chain === CHAIN ? `risk:pending:${addr}` : `risk:pending:${chain}:${addr}`;
}

function jobIdFor(address: string, chain: RiskChainId, suffix?: string): string {
  const addr = address.toLowerCase();
  const head = chain === CHAIN ? `risk-${addr}` : `risk-${chain}-${addr}`;
  return suffix ? `${head}-${suffix}` : head;
}

/** Recover (address, chain) from our jobId convention `risk-[<chain>-]<addr>[-recheck-...]`. */
function parseJobId(id: string): { address: string; chain: RiskChainId } | null {
  const m = id.match(/^risk-(?:([a-z0-9]+)-)?(0x[a-fA-F0-9]{40})/);
  if (!m?.[2]) return null;
  const chain = m[1] ?? CHAIN;
  if (!(RISK_CHAIN_IDS as readonly string[]).includes(chain)) return null;
  return { address: m[2], chain: chain as RiskChainId };
}

/**
 * Chain-aware pre-check for chains read through public RPC only (no Blockscout,
 * no wallet-lookup provider): one cached fixture fetch answers both the
 * history gate and the teaser, and the worker reuses it from Redis.
 */
async function rpcChainPrecheck(
  chain: RiskChainId,
  address: string,
): Promise<{ history: boolean; fixtures: RpcFixtures }> {
  const fixtures = await fetchChainFixtures(chain, address, getRedis());
  return { history: rpcFixturesHaveHistory(fixtures), fixtures };
}

function rpcTeaser(address: string, fixtures: RpcFixtures): TeaserPayload {
  return {
    address: address.toLowerCase(),
    chain: fixtures.chain,
    native_symbol: RISK_CHAINS[fixtures.chain].nativeSymbol,
    public_stats: teaserStatsFromFixtures(address, fixtures),
    history_present: true,
  };
}

/** Resolve a @handle to a wallet address via the ACP API. null on miss. */
async function resolveHandle(handle: string): Promise<string | null> {
  try {
    const resp = await fetch(
      `https://acpx.virtuals.io/api/agents?filters[twitterHandle][$eqi]=${encodeURIComponent(handle)}&pagination[pageSize]=1`,
      { signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    if (!resp.ok) return null;
    const body: any = await resp.json();
    const wallet = body?.data?.[0]?.walletAddress ?? body?.data?.[0]?.wallet_address ?? null;
    return typeof wallet === 'string' && ADDRESS_RE.test(wallet) ? wallet : null;
  } catch {
    return null;
  }
}

interface ResolvedTarget {
  address: string;
  handle?: string;
  input: string;
}

/** Parse + resolve the POST target into a wallet address. Throws INVALID_TARGET on bad input. */
async function resolveTarget(rawTarget: string, chain: RiskChainId): Promise<ResolvedTarget> {
  const target = rawTarget.trim();
  if (target.startsWith('@')) {
    const handle = target.slice(1);
    if (!HANDLE_RE.test(handle)) throw new AppError(400, 'INVALID_TARGET', 'Invalid agent handle');
    if (!RISK_CHAINS[chain].sources.acp) {
      throw new AppError(
        400,
        'INVALID_TARGET',
        `Handles resolve through Virtuals ACP, which is Base-only — paste a 0x address to check on ${RISK_CHAINS[chain].name}`,
      );
    }
    const resolved = await resolveHandle(handle);
    if (!resolved) throw new AppError(400, 'INVALID_TARGET', 'Handle could not be resolved to a wallet');
    return { address: resolved, handle, input: target };
  }
  if (!ADDRESS_RE.test(target)) {
    throw new AppError(400, 'INVALID_TARGET', 'Target must be a 0x address or @handle');
  }
  return { address: target, input: target };
}

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------

const risk = new Hono();

// A full decode costs node + Blockscout calls, so fresh decodes get a tight per-IP
// budget. Only a request that enqueues one spends it: cached reports, decodes
// already queued, no_history answers and rejected input are free.
const decodeBudget = budget({ max: 8, windowSec: 3600, prefix: 'rl:risk-decode' });
// Per-client budgets don't bound the total: this caps free decodes across everyone.
const globalDecodeBudget = budget({
  max: parseInt(process.env.FREE_DECODES_PER_HOUR_GLOBAL ?? '', 10) || 300,
  windowSec: 3600,
  prefix: 'rl:risk-decode',
  scope: 'global',
});

/**
 * Spends one free decode from the caller's allowance and from the global one, or answers
 * 429 and spends neither. Shared by the free check and the free NEAR authorize route.
 */
export async function spendFreeDecode(c: Context): Promise<void> {
  const refundClient = await decodeBudget.spend(c);
  try {
    await globalDecodeBudget.spend(c);
  } catch (err) {
    await refundClient();
    throw err;
  }
}

// POST /api/risk/check — submit a target for a (free) risk check.
risk.post(
  '/check',
  rateLimit({ max: 30, windowSec: 60, prefix: 'rl:risk-check' }),
  async (c) => {
    const json = await c.req.json().catch(() => ({}));
    const parsed = checkBodySchema.safeParse(json);
    if (!parsed.success) {
      if (parsed.error.issues.some((i) => i.path[0] === 'chain')) {
        throw new AppError(400, 'INVALID_CHAIN', `chain must be one of: ${chainSchema.options.join(', ')}`);
      }
      throw new AppError(400, 'INVALID_TARGET', 'Missing or invalid target');
    }
    const { target: rawTarget } = parsed.data;
    const chain: RiskChainId = parsed.data.chain ?? CHAIN;
    let force_recheck = parsed.data.force_recheck ?? false;

    const resolved = await resolveTarget(rawTarget, chain);
    const address = resolved.address.toLowerCase();
    if (isPlaceholderAddress(address)) throw new AppError(400, 'INVALID_TARGET', PLACEHOLDER_MESSAGE);
    const redis = getRedis();

    // One forced re-check per address per 10 minutes, whoever asks: each one is
    // a full decode, uniquely keyed so it can't coalesce. Inside the window a
    // forced request is served like a normal one (cached report or pending job).
    if (force_recheck) {
      const first = await redis.set(`risk:recheck:${chain}:${address}`, '1', 'EX', 600, 'NX');
      if (first !== 'OK') force_recheck = false;
    }

    // 1. Cache check — a usable cached report short-circuits the decode.
    if (!force_recheck) {
      const cached = await latestReport(address, chain);
      if (cached) {
        const report = await servedReport(cached);
        if (report.freshness.ttl_state === 'fresh') {
          return c.json({ success: true, data: { status: 'ready', report } });
        }
        // Stale: serve free + flagged, with a FREE re-check option.
        return c.json({
          success: true,
          data: { status: 'stale', report, recheck_offer: true },
        });
      }

      // Already-enqueued decode for this novel address → tell the client to poll.
      const pendingId = await redis.get(pendingKey(address, chain));
      if (pendingId) {
        return c.json({ success: true, data: { status: 'queued', check_id: pendingId } }, 202);
      }
    }

    // 2. No usable cached report (or a forced re-check): this one needs a decode.
    // Refuse early if the budget is gone, before spending calls on the history gate.
    await decodeBudget.ensureAvailable(c);
    await globalDecodeBudget.ensureAvailable(c);

    // Gate on history BEFORE enqueue.
    // Chains without Blockscout / a lookup provider (BSC) gate on one cached RPC
    // fixture fetch — nonce, balances, code, and the bounded transfer window.
    // A sanctioned or strongly labeled address is checked even with no history: the answer is Hold either way.
    const sanctioned = await listHold(address, chain);
    let rpcFixtures: RpcFixtures | undefined;
    if (chain !== CHAIN) {
      const pre = await rpcChainPrecheck(chain, address);
      if (!pre.history && !sanctioned) {
        return c.json({ success: true, data: { status: 'no_history' } });
      }
      rpcFixtures = pre.fixtures;
    }
    // Blockscout's /counters endpoint is eventually-consistent and intermittently
    // returns 0 for active addresses — especially ERC-4337 smart accounts whose
    // activity is token-transfer / UserOp based (e.g. an agent with 90k+ ACP jobs but
    // few top-level txns). So we declare no_history ONLY when Blockscout AND our own
    // node both show nothing — the node-backed wallet lookup (balances / token
    // holdings / tx list, independent of Blockscout) is the reliable tiebreaker.
    const history = rpcFixtures
      ? { transactions_count: parseInt(rpcFixtures.sentinel_nonce.result, 16) || 0, token_transfers_count: 1 }
      : await checkHistory(address);
    let lookup: WalletLookupResult | null = null;
    if (!rpcFixtures && !sanctioned && history.transactions_count === 0 && history.token_transfers_count === 0) {
      // Without a lookup nobody knows that the address is empty: it gets the full check.
      lookup = await freeWalletLookup(c, address);
      if (lookup && lookup.transactions.length === 0 && !lookup.balances.some((b) => hexToNumber(b.tokenBalance) > 0n)) {
        return c.json({ success: true, data: { status: 'no_history' } });
      }
    }

    // 3. Enqueue the full (free) decode. The worker caches a public report.
    await spendFreeDecode(c);
    const { riskCheck } = getQueues();
    const job = await riskCheck.add(
      'risk-check',
      {
        input: resolved.input,
        walletAddress: resolved.address,
        agentHandle: resolved.handle,
        chain,
        forceRecheck: force_recheck,
      },
      // jobId == check_id the client polls. Coalesce concurrent novel-address
      // submissions onto one job; a forced re-check is uniquely keyed so it always runs.
      {
        jobId: force_recheck ? jobIdFor(address, chain, `recheck-${Date.now()}`) : jobIdFor(address, chain),
      },
    );
    const checkId = job.id ?? jobIdFor(address, chain);
    await redis.set(pendingKey(address, chain), checkId, 'EX', PENDING_TTL_SEC);

    // 4a. Forced re-check, or a re-check of an existing (stale) report → client polls.
    if (force_recheck) {
      return c.json({ success: true, data: { status: 'queued', check_id: checkId } }, 202);
    }

    // 4b. Truly novel address: return a cheap synchronous teaser (NO flags) while
    //     the background decode runs. The teaser is what the user sees immediately.
    if (rpcFixtures) {
      return c.json({ success: true, data: { status: 'teaser', teaser: rpcTeaser(address, rpcFixtures) } });
    }
    lookup ??= await freeWalletLookup(c, address);
    // No preview then: the caller follows the check itself.
    if (!lookup) return c.json({ success: true, data: { status: 'queued', check_id: checkId } }, 202);
    const teaser = buildTeaser(address, history.transactions_count, await isAcpAgent(address), lookup);
    return c.json({ success: true, data: { status: 'teaser', teaser } });
  },
);

// GET /api/risk/check/:id — poll a queued decode by job id.
risk.get(
  '/check/:id',
  rateLimit({ max: 60, windowSec: 60, prefix: 'rl:risk-poll' }),
  async (c) => {
    const id = c.req.param('id');
    if (!id) {
      throw new AppError(400, 'INVALID_TARGET', 'Missing check id');
    }
    const { riskCheck } = getQueues();
    const job = await riskCheck.getJob(id);

    if (!job) {
      // Job removed (completed + reaped) — fall back to the cached report.
      // Recover the address + chain from our jobId convention.
      const parsedId = parseJobId(id);
      if (parsedId) {
        const cached = await latestReport(parsedId.address, parsedId.chain);
        if (cached) {
          return c.json({ success: true, data: { status: 'ready', report: await servedReport(cached) } });
        }
      }
      throw new AppError(404, 'NOT_FOUND', 'No such risk check');
    }

    const state = await job.getState();
    const jobChain = chainSchema.safeParse(job.data.chain);
    if (state === 'completed') {
      const cached = await latestReport(job.data.walletAddress, jobChain.success ? jobChain.data : CHAIN);
      if (cached) {
        return c.json({ success: true, data: { status: 'ready', report: await servedReport(cached) } });
      }
      // Completed but the row was suppressed (e.g. lock-held no-op) — treat as ready-less pending.
      return c.json({ success: true, data: { status: 'pending' } });
    }
    if (state === 'failed') {
      return c.json({
        success: true,
        data: { status: 'failed', error: job.failedReason ?? 'decode failed' },
      });
    }
    return c.json({ success: true, data: { status: 'pending' } });
  },
);

// GET /api/risk/report/:address — public report page. Counts unique daily views. 404 if none.
risk.get(
  '/report/:address',
  rateLimit({ max: 60, windowSec: 60, prefix: 'rl:risk-report' }),
  async (c) => {
    const parsed = addressSchema.safeParse(c.req.param('address'));
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_TARGET', 'Invalid wallet address format');
    }
    const address = parsed.data.toLowerCase();
    if (isPlaceholderAddress(address)) throw new AppError(400, 'INVALID_TARGET', PLACEHOLDER_MESSAGE);
    const chainParam = chainSchema.optional().safeParse(c.req.query('chain') || undefined);
    if (!chainParam.success) {
      throw new AppError(400, 'INVALID_QUERY', `Unknown chain; expected one of ${RISK_CHAIN_IDS.join(', ')}`);
    }
    const chain: RiskChainId = chainParam.data ?? CHAIN;
    const cached = await latestReport(address, chain);
    if (!cached) {
      throw new AppError(404, 'NOT_FOUND', 'No risk report for this address');
    }

    // Count a view once per visitor IP per address per day, and only for
    // requests that came through Cloudflare: the web server's own SSR/OG fetches
    // carry no CF-Connecting-IP and used to bump the public count on every render.
    // Best-effort; a failed bump never blocks the read.
    let counted = false;
    const visitorIp = c.req.header('cf-connecting-ip');
    if (visitorIp) {
      const firstView = await getRedis()
        .set(`risk:view:${chain}:${address}:${visitorIp}`, '1', 'EX', 86_400, 'NX')
        .catch(() => null);
      if (firstView === 'OK') {
        counted = await getDb()
          .update(riskReports)
          .set({ viewCount: sql`${riskReports.viewCount} + 1` })
          .where(eq(riskReports.id, cached.id))
          .then(() => true)
          .catch((err) => {
            logger.warn({ err, id: cached.id }, 'view_count bump failed');
            return false;
          });
      }
    }

    // A re-check files a new row, so the newest report starts at 0 views and
    // without an attestation until the sweep re-attests it. Show the address's
    // total views, and carry the previous report's attestation forward, labelled.
    const db = getDb();
    const [agg] = (await db.execute(sql`
      SELECT COALESCE(SUM(view_count), 0)::int AS views
      FROM risk_reports
      WHERE lower(wallet_address) = ${address} AND chain = ${chain}
    `)) as unknown as Array<{ views: number }>;
    const totalViews = (agg?.views ?? cached.viewCount) + (counted ? 1 : 0);
    const report = await servedReport({ ...cached, viewCount: totalViews });
    // Attestation is Base-only (EAS); off-base there is nothing to carry forward.
    if (!report.attestation && RISK_CHAINS[chain].sources.attestation) {
      const [prev] = await db
        .select()
        .from(riskReports)
        .where(
          and(
            sql`lower(${riskReports.walletAddress}) = ${address}`,
            eq(riskReports.chain, chain),
            sql`${riskReports.attestationUid} IS NOT NULL`,
          ),
        )
        .orderBy(desc(riskReports.generatedAt))
        .limit(1);
      if (prev) report.attestation = { ...attestationInfo(prev), from_previous_report: true };
    }
    return c.json({ success: true, data: { report } });
  },
);

// GET /api/risk/attestation/:address — the latest EAS attestation ChainWard has
// published on Base for this address, with the exact canonical JSON so anyone
// can recompute reportHash. 404 if the address has never been attested.
risk.get(
  '/attestation/:address',
  rateLimit({ max: 60, windowSec: 60, prefix: 'rl:risk-attestation' }),
  async (c) => {
    const parsed = addressSchema.safeParse(c.req.param('address'));
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_TARGET', 'Invalid wallet address format');
    }
    const address = parsed.data.toLowerCase();
    const rows = await getDb()
      .select()
      .from(riskReports)
      .where(
        and(
          sql`lower(${riskReports.walletAddress}) = ${address}`,
          eq(riskReports.chain, CHAIN),
          sql`${riskReports.attestationUid} IS NOT NULL`,
        ),
      )
      .orderBy(desc(riskReports.attestedAt))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'No ChainWard attestation for this address');
    }

    const assessment = row.riskAssessment as RiskAssessment;
    const attestable = {
      address: row.walletAddress,
      chain: row.chain,
      asOfBlock: row.asOfBlock,
      classifierVersion: row.classifierVersion,
      assessment,
    };
    return c.json({
      success: true,
      data: {
        address,
        // The verdict follows today's sanctions and px402 relay lists; the attested fields below stay as published.
        verdict: reportVerdict(withLabelFlags(withListFlags(assessment, address, row.chain), await labelsFor(address, row.chain)), row.reportData),
        band: assessment.band,
        flag_ids: assessment.flags.map((f) => f.id),
        as_of_block: row.asOfBlock,
        ...attestationInfo(row),
        report_uri: reportUri(address),
        report_hash: reportHash(attestable),
        canonical_json: canonicalReportJson(attestable),
        disclaimer: DISCLAIMER,
      },
    });
  },
);

// GET /api/risk/x402?address= (or /x402/:address) — the paid check (x402, USDC on Base; the payment
// middleware in lib/x402.ts runs first). Answers with a report no older than the
// TTL, running a fresh decode when needed. Any >= 400 response cancels
// settlement, so a check that fails or times out is never charged.
const PAID_WAIT_MS = parseInt(process.env.X402_CHECK_WAIT_MS ?? '55000', 10);

async function paidCheck(c: Context, rawAddress: string | undefined) {
  // The budget covers the whole request, prechecks included: the web proxy waits
  // 65 s on paid paths, and a 2xx after the caller gave up would still settle.
  const started = Date.now();
  // ?chain=bsc checks a BNB Chain address; payment is still USDC on Base.
  const { address, chain } = parseCounterpartyInput(rawAddress, c.req.query('chain'));
  return c.json({ success: true, data: await runCounterpartyCheck(address, chain, { started }) });
}

/** The counterparty check's answer: a report no older than the TTL, or no history to judge. */
export type CounterpartyCheckAnswer =
  | { status: 'ready'; report: ReportPayload }
  | { status: 'no_history'; address: string; chain?: RiskChainId; verdict: Verdict<CounterpartyVerdictLabel>; disclaimer: string };

/**
 * The counterparty check, sold over x402 as GET /api/risk/x402 (and /counterparty) and run
 * free by POST /api/near/authorize. Answers from a fresh report, or runs a decode and waits
 * for it. `beforeDecode` runs only when a decode is about to be queued: a free caller spends
 * its decode allowance there. Throws 503 SOURCES_UNAVAILABLE or 504 CHECK_TIMEOUT when no
 * report could be built, so a paid caller is never charged for one.
 */
export async function runCounterpartyCheck(
  address: string,
  chain: RiskChainId,
  opts: { started?: number; beforeDecode?: () => Promise<void> } = {},
): Promise<CounterpartyCheckAnswer> {
  const started = opts.started ?? Date.now();

  // A sanctioned or strongly labeled address is answered Hold from the list alone:
  // unread sources or no history on the chain never turn that into "not charged" or no_history.
  // The labels are read once and used for the answer too: a second read that failed must
  // not turn this Hold into a charged Pay.
  const labels = await labelsFor(address, chain);
  const sanctioned = isSanctioned(address) || labels.some((l) => l.strength === 'strong');

  const cached = await latestReport(address, chain);
  // A cached report whose transfer list could not be read is never resold; the
  // sources may be back, so it gets a fresh decode like a stale one.
  if (cached && computeTtlState(cached) === 'fresh' && (sanctioned || !sourcesUnavailable(cached.reportData))) {
    return { status: 'ready', report: rowToReport(cached, labels) };
  }

  if (chain !== CHAIN) {
    const pre = await rpcChainPrecheck(chain, address);
    if (!pre.history && !sanctioned) {
      return { status: 'no_history', address, chain, verdict: noHistoryVerdict(pre.fixtures.window.days), disclaimer: DISCLAIMER };
    }
  } else if (!sanctioned) {
    const history = await checkHistory(address);
    if (history.transactions_count === 0 && history.token_transfers_count === 0) {
      const lookup = await new WalletLookupService(getRedis()).lookup(address);
      const active =
        lookup.transactions.length > 0 || lookup.balances.some((b) => hexToNumber(b.tokenBalance) > 0n);
      if (!active) {
        return { status: 'no_history', address, verdict: NO_HISTORY_VERDICT, disclaimer: DISCLAIMER };
      }
    }
  }

  await opts.beforeDecode?.();
  const { riskCheck } = getQueues();
  const job = await riskCheck.add(
    'risk-check',
    { input: address, walletAddress: address, chain, forceRecheck: true },
    { jobId: jobIdFor(address, chain, `x402-${started}`) },
  );

  while (Date.now() - started < PAID_WAIT_MS) {
    await new Promise((r) => setTimeout(r, 1500));
    const state = await job.getState();
    if (state === 'failed') break;
    if (state === 'completed') {
      const fresh = await latestReport(address, chain);
      if (fresh && new Date(fresh.generatedAt).getTime() >= started - 5_000) {
        const unread = sourcesUnavailable(fresh.reportData);
        if (unread && !sanctioned) {
          // Activity, survival and the absence checks were not assessed. x402 settles
          // on any 2xx, so answer 503: the buyer is not charged for a report that could
          // not read the chain. The free route still shows it, with its coverage block.
          logger.warn({ address, chain, jobId: job.id, reason: unread }, 'x402 check: transfer sources unavailable; not charged');
          throw new AppError(
            503,
            'SOURCES_UNAVAILABLE',
            'The on-chain sources this check reads were unavailable, so the report could not be built. You were not charged; retry shortly.',
          );
        }
        return { status: 'ready', report: rowToReport(fresh, labels) };
      }
      break;
    }
  }
  logger.warn({ address, chain, jobId: job.id }, 'x402 check did not finish in time; not charged');
  throw new AppError(504, 'CHECK_TIMEOUT', 'The check did not finish in time. You were not charged; retry shortly.');
}

// GET /api/risk/seller-demand?address= — the paid x402 seller check (services/
// sellerDemandService.ts). Where the address's buyers get their USDC. Cached an
// hour; a check that runs out of time returns 504, which cancels settlement.
const DEMAND_CACHE_SEC = 3600;
const DEMAND_BUDGET_MS = 50_000;

/** eth_blockNumber on an Alchemy RPC; a JSON-RPC error (e.g. network not enabled) becomes a thrown Error. */
export async function rpcHead(rpcUrl: string): Promise<bigint> {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
    signal: AbortSignal.timeout(10_000),
  });
  // A rate limit (HTTP 429, or JSON-RPC error code 429) gets the same message jsonRpcResult
  // uses, so the route answers 503 "not charged, retry" instead of a 500.
  if (res.status === 429) {
    await res.body?.cancel();
    throw new Error('eth_blockNumber: 429');
  }
  const body = (await res.json()) as { result?: string; error?: { code?: number; message?: string } };
  if (body.error?.code === 429) throw new Error('eth_blockNumber: 429');
  if (body.error || typeof body.result !== 'string') {
    throw new Error(`eth_blockNumber: ${body.error?.message ?? 'no result'}`);
  }
  return BigInt(body.result);
}

// The Alchemy RPC for a chain's seller check; shared with the indexer's boards.
export { sellerDemandRpcUrl };

/** The transfer index refused every retry: the check could not read its sources. Nobody is charged. */
// "transfer source throttled" comes from the Alchemy transfer reader after its own retries;
// "<method>: 429" is what jsonRpcResult (and rpcHead) throw once a plain RPC call is still rate-limited.
// Both mean no report was built, so the buyer gets a 503 and is not charged, never a 500.
export function isSourceThrottled(err: unknown): boolean {
  return err instanceof Error && /throttl|^[a-z_]+: 429$/i.test(err.message);
}

const SOURCES_THROTTLED = () =>
  new AppError(503, 'SOURCES_UNAVAILABLE', 'The on-chain sources this check reads are rate-limited right now, so no report was built. You were not charged; retry in a minute.');

/** Alchemy answers this when the network isn't switched on for the app in its dashboard. */
export function isAlchemyNetworkDisabled(err: unknown): boolean {
  return err instanceof Error && /is not enabled for this app/i.test(err.message);
}

async function sellerDemandCheck(c: Context) {
  const { address, chain } = parseSellerInput(c.req.query('address'), c.req.query('chain'));
  const redis = getRedis();
  const cacheKey = chain === 'base' ? `seller-demand:${address}` : `seller-demand:${chain}:${address}`;
  const cached = await redis.get(cacheKey);
  if (cached) return c.json({ success: true, data: JSON.parse(cached) });

  // alchemy_getAssetTransfers is Alchemy-only; self-hosters point this at an Alchemy URL.
  const rpcUrl = sellerDemandRpcUrl(chain, process.env);
  if (!rpcUrl) {
    throw new AppError(503, 'UNAVAILABLE', 'Seller check needs an Alchemy RPC');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AppError(504, 'CHECK_TIMEOUT', 'The check did not finish in time. You were not charged; retry shortly.')), DEMAND_BUDGET_MS);
  });
  try {
    const head = await rpcHead(rpcUrl);
    const fromBlock = sellerWindowStartBlock(chain, head, DEMAND_WINDOW_DAYS);
    const source = alchemyTransferSource(rpcUrl, fromBlock, logger, SELLER_STABLECOINS[chain]);
    // On Base, payers behind facilitator proxies (Meridian, Fluxa) come from x402scan, verified on receipts.
    const report = await Promise.race([analyzeSellerDemand(address, source, sellerDemandOptions(chain, rpcUrl)), timeout]);
    const data = { ...report, chain };
    await redis.set(cacheKey, JSON.stringify(data), 'EX', DEMAND_CACHE_SEC);
    return c.json({ success: true, data });
  } catch (err) {
    if (isAlchemyNetworkDisabled(err)) {
      logger.warn({ err, chain }, 'seller check: Alchemy network not enabled for this app');
      throw new AppError(503, 'UNAVAILABLE', `Seller check is not available on ${chain} yet`);
    }
    if (isSourceThrottled(err)) {
      logger.warn({ chain }, 'seller check: transfer source throttled, answered 503');
      throw SOURCES_THROTTLED();
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

risk.get('/seller-demand', rateLimit({ max: 30, windowSec: 60, prefix: 'rl:risk-seller-demand' }), sellerDemandCheck);

// GET /api/risk/hires?agent=<ERC-8004 id | 0x owner>&chain=bsc — the paid Set and Earn
// hire check (packages/decode/src/hire-sources.ts): who hired the agent in the last
// 30 days, and whether each hirer is the owner, funded by it, shares a funder with it,
// or none of those within the check's limits. Same cache and "not charged on failure"
// rules as the seller check.
//
// Hires come from the index the indexer's Set and Earn board keeps in Redis, as of
// its last refresh (hire-index.ts): the 30-day window is 5.76M blocks and public BSC
// RPCs cap eth_getLogs at 1,000 to 5,000, so a scan inside the request never
// finished. The budget stays under the ~20 s a buyer waits: one who gave up and
// retried the same payment met the in-flight lock (409 PAYMENT_IN_USE). Funding
// traces land in the shared cache as they are found, so a retry after a 504 goes on
// from there.
const HIRES_CACHE_SEC = 3600;
const HIRES_BUDGET_MS = 15_000;

async function hiresCheck(c: Context) {
  const agent = parseHireInput(c.req.query('agent'), c.req.query('chain'));
  const redis = getRedis();
  const cacheKey = `hires:bsc:${agent.kind === 'id' ? agent.id : agent.address}`;
  const cached = await redis.get(cacheKey);
  if (cached) return c.json({ success: true, data: JSON.parse(cached) });

  const rpcUrl = sellerDemandRpcUrl('bsc', process.env);
  if (!rpcUrl) {
    throw new AppError(503, 'UNAVAILABLE', 'Hire check needs an Alchemy RPC');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AppError(504, 'CHECK_TIMEOUT', 'The check did not finish in time. You were not charged; retry shortly.')), HIRES_BUDGET_MS);
  });
  // The head read and the index read run inside the budget too: Redis retries without limit.
  const check = async () => {
    const head = Number(await rpcHead(rpcUrl));
    const fromIndex = await hireIndexInputs(redis, head);
    return runHireCheck({ agent, head, alchemyUrl: rpcUrl, ...fromIndex, log: logger });
  };
  try {
    const data = await Promise.race([check(), timeout]);
    await redis.set(cacheKey, JSON.stringify(data), 'EX', HIRES_CACHE_SEC);
    return c.json({ success: true, data });
  } catch (err) {
    if (err instanceof HireIndexNotReadyError) {
      logger.warn({ reason: err.message }, 'hire check: hire index not ready, answered 503');
      throw new AppError(503, 'INDEX_NOT_READY', 'The hire index is being refreshed. You were not charged; retry later.');
    }
    if (err instanceof HireCheckError) {
      throw err.code === 'AGENT_NOT_FOUND'
        ? new AppError(404, 'NOT_FOUND', err.message)
        : new AppError(400, 'INVALID_TARGET', err.message);
    }
    if (isAlchemyNetworkDisabled(err)) {
      logger.warn({ err }, 'hire check: Alchemy BNB network not enabled for this app');
      throw new AppError(503, 'UNAVAILABLE', 'Hire check is not available on bsc yet');
    }
    if (isSourceThrottled(err)) {
      logger.warn('hire check: transfer source throttled, answered 503');
      throw SOURCES_THROTTLED();
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

risk.get('/hires', rateLimit({ max: 30, windowSec: 60, prefix: 'rl:risk-hires' }), hiresCheck);

const paidRateLimit = rateLimit({ max: 60, windowSec: 60, prefix: 'rl:risk-x402' });
risk.get('/x402', paidRateLimit, (c) => paidCheck(c, c.req.query('address')));
risk.get('/x402/:address', paidRateLimit, (c) => paidCheck(c, c.req.param('address')));
// OFAC sanctions screen, $0.01 over x402 (app.ts mounts the payment middleware).
// A bare request ends here in a 400, which the middleware never settles.
risk.get('/sanctions', paidRateLimit, (c) => c.json({ success: true, data: sanctionsAnswer(parseSanctionsAddress(c.req.query('address'))) }));
// Plainly named aliases (lib/x402.ts): the same handlers, so catalog search finds them.
risk.get('/counterparty', paidRateLimit, (c) => paidCheck(c, c.req.query('address')));
risk.get('/ofac', paidRateLimit, (c) => c.json({ success: true, data: sanctionsAnswer(parseSanctionsAddress(c.req.query('address'))) }));

// GET /api/risk/library?sort=recent&limit=&offset= — the public, SEO-indexed library.
risk.get(
  '/library',
  rateLimit({ max: 60, windowSec: 60, prefix: 'rl:risk-library' }),
  async (c) => {
    const parsed = librarySchema.safeParse({
      sort: c.req.query('sort'),
      limit: c.req.query('limit'),
      offset: c.req.query('offset'),
      distinct: c.req.query('distinct'),
      chain: c.req.query('chain') || undefined,
    });
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_QUERY', 'Invalid library query');
    }
    const { limit, offset, distinct, chain } = parsed.data;
    const db = getDb();
    // Public filings, minus placeholder addresses (0x…0001 test checks): this
    // listing feeds the sitemap, /reports and the recently-checked list.
    const publicFilter = and(
      eq(riskReports.isPublic, true),
      sql`${riskReports.walletAddress} !~* ${PLACEHOLDER_ADDRESS_PATTERN}`,
      chain ? eq(riskReports.chain, chain) : undefined,
    );

    if (distinct === 'address') {
      // One card per (address, chain) — its latest filing. DISTINCT ON requires
      // the leading ORDER BY to match the distinct key, so the recency sort
      // happens on the outer select. (walletAddress is canonical-lowercase at
      // insert.) The same address checked on two chains is two filings.
      const latest = db
        .selectDistinctOn([riskReports.walletAddress, riskReports.chain])
        .from(riskReports)
        .where(publicFilter)
        .orderBy(riskReports.walletAddress, riskReports.chain, desc(riskReports.generatedAt))
        .as('latest');
      const rows = await db
        .select()
        .from(latest)
        .orderBy(desc(latest.generatedAt))
        .limit(limit)
        .offset(offset);

      // "Filed N×" — total public filings per returned (address, chain).
      const addresses = rows.map((r) => r.walletAddress);
      const filingCounts = new Map<string, number>();
      if (addresses.length > 0) {
        const countRows = await db
          .select({
            addr: riskReports.walletAddress,
            chain: riskReports.chain,
            n: sql<number>`count(*)::int`,
          })
          .from(riskReports)
          .where(and(publicFilter, inArray(riskReports.walletAddress, addresses)))
          .groupBy(riskReports.walletAddress, riskReports.chain);
        for (const r of countRows) filingCounts.set(`${r.chain}:${r.addr}`, r.n);
      }

      const totalRows = await db
        .select({ total: sql<number>`count(distinct (${riskReports.walletAddress}, ${riskReports.chain}))::int` })
        .from(riskReports)
        .where(publicFilter);
      const total = totalRows[0]?.total ?? 0;

      const cardLabels = await publicLabelsForRows(rows);
      return c.json({
        success: true,
        data: {
          reports: rows.map((row) => ({
            ...rowToCard(row, cardLabels.get(`${row.chain}:${row.walletAddress.toLowerCase()}`) ?? []),
            report_count: filingCounts.get(`${row.chain}:${row.walletAddress}`) ?? 1,
          })),
          pagination: { limit, offset, total },
        },
      });
    }

    const rows = await db
      .select()
      .from(riskReports)
      .where(publicFilter)
      .orderBy(desc(riskReports.generatedAt))
      .limit(limit)
      .offset(offset);

    const countRows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(riskReports)
      .where(publicFilter);
    const total = countRows[0]?.total ?? 0;

    const cardLabels = await publicLabelsForRows(rows);
    return c.json({
      success: true,
      data: {
        reports: rows.map((row) => rowToCard(row, cardLabels.get(`${row.chain}:${row.walletAddress.toLowerCase()}`) ?? [])),
        pagination: { limit, offset, total },
      },
    });
  },
);

export { risk };
