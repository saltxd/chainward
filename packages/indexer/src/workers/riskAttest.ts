import { Worker, type Job } from 'bullmq';
import { createQueue, syncSchedules } from '../lib/queue.js';
import { eq, sql } from 'drizzle-orm';
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  parseEventLogs,
  zeroAddress,
  zeroHash,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import {
  ATTEST_MAX_REPORT_AGE_MS,
  ATTEST_SCHEMA,
  ATTEST_SCHEMA_UID,
  EAS_ABI,
  EAS_ADDRESS,
  SCHEMA_REGISTRY_ABI,
  SCHEMA_REGISTRY_ADDRESS,
  encodeAttestationData,
  isAttestable,
  loadAllowlist,
  type RiskAssessment,
} from '@chainward/decode';
import { riskReports } from '@chainward/db';
import { getDb } from '../lib/db.js';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { clearOpsAlert, sendOpsAlert } from '../lib/opsAlert.js';

// ─── ChainWard Attest ─────────────────────────────────────────────────────────
//
// Publishes the latest public risk report per address as an EAS attestation on
// Base, so agents and contracts can read ChainWard's flags for a counterparty
// from the chain itself. Off unless ATTEST_SIGNER_PRIVATE_KEY is set.
// Design: docs/ATTEST.md

const QUEUE = 'risk-attest';
const BATCH = parseInt(process.env.ATTEST_BATCH ?? '5', 10);
const DAILY_CAP = parseInt(process.env.ATTEST_DAILY_CAP ?? '50', 10);
// 0.0002 ETH — below this the run is skipped rather than failing mid-batch.
const MIN_BALANCE_WEI = BigInt(process.env.ATTEST_MIN_BALANCE_WEI ?? '200000000000000');
// 0.0005 ETH: about 60 attestations (0.000005 ETH each) before the run stops. Ask for a top-up here.
const WARN_BALANCE_WEI = BigInt(process.env.ATTEST_WARN_BALANCE_WEI ?? '500000000000000');
const DAY = 86_400;
const RECEIPT_TIMEOUT_MS = 120_000;
// A pending tx with no receipt after this long is assumed dropped and retried.
const PENDING_RETRY_MS = 30 * 60_000;
// Writes + receipts need an RPC that serves eth_getTransactionReceipt without a
// token — the indexer's BASE_RPC_URL (publicnode) refuses them (403).
const ATTEST_RPC_URL = process.env.ATTEST_RPC_URL ?? 'https://mainnet.base.org';

interface PendingReport {
  id: string;
  wallet_address: string;
  chain: string;
  as_of_block: string | number;
  classifier_version: string;
  band: string;
  flag_count: number;
  risk_assessment: RiskAssessment;
  generated_at: string;
  head_stale: boolean | null;
}

function clients(key: Hex) {
  const account = privateKeyToAccount(key);
  const transport = http(ATTEST_RPC_URL, { timeout: 20_000 });
  return {
    account,
    pub: createPublicClient({ chain: base, transport }),
    wallet: createWalletClient({ account, chain: base, transport }),
  };
}

let schemaReady = false;

/** Register the schema on first use; the UID is deterministic, so this is idempotent. */
async function ensureSchema(c: ReturnType<typeof clients>): Promise<void> {
  if (schemaReady) return;
  const record = await c.pub.readContract({
    address: SCHEMA_REGISTRY_ADDRESS,
    abi: SCHEMA_REGISTRY_ABI,
    functionName: 'getSchema',
    args: [ATTEST_SCHEMA_UID],
  });
  if (record.uid === zeroHash) {
    const { request } = await c.pub.simulateContract({
      account: c.account,
      address: SCHEMA_REGISTRY_ADDRESS,
      abi: SCHEMA_REGISTRY_ABI,
      functionName: 'register',
      args: [ATTEST_SCHEMA, zeroAddress, true],
    });
    const hash = await c.wallet.writeContract(request);
    await c.pub.waitForTransactionReceipt({ hash, timeout: RECEIPT_TIMEOUT_MS });
    logger.info({ schemaUid: ATTEST_SCHEMA_UID, tx: hash }, 'riskAttest: schema registered on Base');
  }
  schemaReady = true;
}

async function previousUid(address: string): Promise<Hex> {
  const rows = await getDb().execute(sql`
    SELECT attestation_uid FROM risk_reports
    WHERE lower(wallet_address) = lower(${address}) AND attestation_uid IS NOT NULL
    ORDER BY attested_at DESC LIMIT 1
  `);
  const uid = (rows as unknown as Array<{ attestation_uid: string }>)[0]?.attestation_uid;
  return (uid as Hex | undefined) ?? zeroHash;
}

/**
 * `seq.nonce` is counted here instead of asked for on every send: the public RPC
 * can still answer with the old count right after a transaction, which failed the
 * next one with "nonce too low".
 */
async function attestOne(c: ReturnType<typeof clients>, r: PendingReport, seq: { nonce: number }): Promise<Hex> {
  const data = encodeAttestationData({
    address: r.wallet_address,
    chain: r.chain,
    asOfBlock: Number(r.as_of_block),
    classifierVersion: r.classifier_version,
    assessment: r.risk_assessment,
  });
  const { request } = await c.pub.simulateContract({
    account: c.account,
    address: EAS_ADDRESS,
    abi: EAS_ABI,
    functionName: 'attest',
    args: [
      {
        schema: ATTEST_SCHEMA_UID,
        data: {
          recipient: r.wallet_address.toLowerCase() as Hex,
          expirationTime: 0n,
          revocable: true,
          refUID: await previousUid(r.wallet_address),
          data,
          value: 0n,
        },
      },
    ],
  });
  const hash = await c.wallet.writeContract({ ...request, nonce: seq.nonce });
  seq.nonce++;
  // Persist the pending tx before waiting: if the receipt wait fails, the next
  // sweep reconciles this hash instead of sending a second attestation.
  await getDb()
    .update(riskReports)
    .set({ attestationTx: hash, attestedAt: new Date() })
    .where(eq(riskReports.id, r.id));
  const receipt = await c.pub.waitForTransactionReceipt({ hash, timeout: RECEIPT_TIMEOUT_MS });
  return finalize(r.id, hash, receipt);
}

async function finalize(
  reportId: string,
  hash: Hex,
  receipt: Awaited<ReturnType<ReturnType<typeof clients>['pub']['getTransactionReceipt']>>,
): Promise<Hex> {
  if (receipt.status !== 'success') {
    // Reverted: clear the pending hash so the report is retried.
    await getDb().update(riskReports).set({ attestationTx: null, attestedAt: null }).where(eq(riskReports.id, reportId));
    throw new Error(`attest tx reverted: ${hash}`);
  }
  const [event] = parseEventLogs({ abi: EAS_ABI, eventName: 'Attested', logs: receipt.logs });
  if (!event) throw new Error(`no Attested event in ${hash}`);
  await getDb()
    .update(riskReports)
    .set({ attestationUid: event.args.uid, attestationTx: hash, attestedAt: new Date() })
    .where(eq(riskReports.id, reportId));
  return event.args.uid;
}

/** Finish attestations whose tx was sent but whose receipt we never saw. */
async function reconcilePending(c: ReturnType<typeof clients>): Promise<number> {
  const rows = await getDb().execute(sql`
    SELECT id, attestation_tx, attested_at FROM risk_reports
    WHERE attestation_uid IS NULL AND attestation_tx IS NOT NULL
  `);
  let done = 0;
  for (const row of rows as unknown as Array<{ id: string; attestation_tx: Hex; attested_at: string | null }>) {
    try {
      const receipt = await c.pub.getTransactionReceipt({ hash: row.attestation_tx });
      await finalize(row.id, row.attestation_tx, receipt);
      done++;
    } catch (err) {
      const age = row.attested_at ? Date.now() - new Date(row.attested_at).getTime() : Infinity;
      const notFound = /could not be found|not found/i.test((err as Error).message ?? '');
      if (notFound && age > PENDING_RETRY_MS) {
        await getDb().update(riskReports).set({ attestationTx: null, attestedAt: null }).where(eq(riskReports.id, row.id));
        logger.warn({ id: row.id, tx: row.attestation_tx }, 'riskAttest: pending tx never mined, will retry');
      } else if (!notFound) {
        logger.warn({ id: row.id, err: (err as Error).message?.slice(0, 200) }, 'riskAttest: reconcile failed');
      }
    }
  }
  return done;
}

export async function runAttestSweep(): Promise<Record<string, unknown>> {
  const key = process.env.ATTEST_SIGNER_PRIVATE_KEY as Hex | undefined;
  if (!key) return { skipped: 'no_signer' };

  const redis = getRedis();
  const dayKey = `attest:count:${new Date().toISOString().slice(0, 10)}`;
  const used = Number((await redis.get(dayKey)) ?? 0);
  if (used >= DAILY_CAP) return { skipped: 'daily_cap', used };

  const c = clients(key);
  const balance = await c.pub.getBalance({ address: c.account.address });
  if (balance < MIN_BALANCE_WEI) {
    logger.warn({ signer: c.account.address, balance: balance.toString() }, 'riskAttest: signer balance too low, skipping');
    await sendOpsAlert(
      'attest-empty',
      `🚨 **ChainWard stopped posting findings on Base.** The wallet that pays the fees has ${formatEther(balance)} ETH left and needs at least ${formatEther(MIN_BALANCE_WEI)}. Send it a few dollars of ETH on Base: \`${c.account.address}\``,
      3 * DAY,
    );
    return { skipped: 'low_balance', signer: c.account.address };
  }
  await clearOpsAlert('attest-empty');
  if (balance < WARN_BALANCE_WEI) {
    await sendOpsAlert(
      'attest-low',
      `⚠️ **ChainWard's fee wallet is running low.** ${formatEther(balance)} ETH left; posting findings on Base stops at ${formatEther(MIN_BALANCE_WEI)}. Send it a few dollars of ETH on Base: \`${c.account.address}\``,
      7 * DAY,
    );
  } else {
    await clearOpsAlert('attest-low');
  }

  await ensureSchema(c);
  const reconciled = await reconcilePending(c);

  // Newest public report per address, still unattested, with flags, inside the
  // attest window. isAttestable applies the full gate.
  const rows = await getDb().execute(sql`
    SELECT * FROM (
      SELECT DISTINCT ON (lower(wallet_address))
        id, wallet_address, chain, as_of_block, classifier_version, band, flag_count,
        risk_assessment, attestation_uid, attestation_tx, generated_at,
        (report_data->'fetch_meta'->>'head_stale')::boolean AS head_stale
      FROM risk_reports
      -- EAS attestation is Base-only; BSC filings are never swept here.
      WHERE is_public = true AND chain = 'base'
      ORDER BY lower(wallet_address), generated_at DESC
    ) latest
    WHERE attestation_uid IS NULL AND attestation_tx IS NULL AND flag_count > 0
      AND generated_at > now() - make_interval(secs => ${ATTEST_MAX_REPORT_AGE_MS / 1000})
    ORDER BY generated_at DESC
    LIMIT ${BATCH * 4}
  `);

  const allowlist = loadAllowlist();
  const pending = (rows as unknown as PendingReport[])
    .filter((r) =>
      isAttestable(
        {
          address: r.wallet_address,
          flagIds: r.risk_assessment.flags.map((f) => f.id),
          generatedAt: r.generated_at,
          headStale: r.head_stale,
        },
        allowlist,
      ),
    )
    .slice(0, Math.min(BATCH, DAILY_CAP - used));

  let attested = 0;
  const seq = { nonce: 0 };
  if (pending.length > 0) {
    seq.nonce = await c.pub.getTransactionCount({ address: c.account.address, blockTag: 'pending' });
  }
  for (const r of pending) {
    try {
      const uid = await attestOne(c, r, seq);
      attested++;
      await redis.incr(dayKey);
      await redis.expire(dayKey, 2 * 86_400);
      logger.info({ address: r.wallet_address, uid }, 'riskAttest: report attested on Base');
    } catch (err) {
      // Left unattested; the next sweep retries it.
      logger.error({ address: r.wallet_address, err: (err as Error).message?.slice(0, 300) }, 'riskAttest: attestation failed');
    }
  }
  return { attested, reconciled, candidates: pending.length };
}

// ─── Worker ───────────────────────────────────────────────────────────────────

export function createRiskAttestWorker() {
  return new Worker(QUEUE, async (_job: Job) => runAttestSweep(), {
    connection: getRedis(),
    // One sender, one nonce at a time.
    concurrency: 1,
  });
}

// ─── Schedule setup ───────────────────────────────────────────────────────────

export async function setupRiskAttestSchedule(redis: import('ioredis').default) {
  const queue = createQueue(QUEUE, redis);
  await syncSchedules(queue, [{ id: 'risk-attest-sweep', name: 'risk-attest-sweep', data: {}, repeat: { every: 10 * 60 * 1000 } }]);
  logger.info('Risk attest schedule configured (every 10 minutes)');
  await queue.close();
}
