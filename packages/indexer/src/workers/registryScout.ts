import { Worker, type Job } from 'bullmq';
import { createQueue, syncSchedules } from '../lib/queue.js';
import { sql } from 'drizzle-orm';
import { type Database } from '@chainward/db';
import { baseSecondsBetween } from '@chainward/common';
import type Redis from 'ioredis';
import { getRedis } from '../lib/redis.js';
import { getDb } from '../lib/db.js';
import { getBaseClient } from '../lib/viem.js';
import { logger } from '../lib/logger.js';
import { SYSTEM_USER_ID, freeObservatorySlug, pageRowFor } from '../lib/acpLinks.js';
import { rpcErrorSummary } from '../lib/rpcError.js';
import { REGISTRY_SCOUT_MAX_LAG_DAYS, registryScoutChunks, registryScoutStart } from '../lib/baseWindow.js';
import { type Abi, type Address, type PublicClient, parseAbiItem, formatEther, withRetry, zeroAddress } from 'viem';

// ═══════════════════════════════════════════════════════════════════════════════
// Constants
// ═══════════════════════════════════════════════════════════════════════════════

const ERC8004_IDENTITY_REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432' as Address;
const MIN_TX_COUNT = 5;
const REDIS_LAST_BLOCK_KEY = 'registry-scout:last-block';
/** Block ranges skipped when the cursor fell too far behind, newest first, for a later backfill. */
export const REDIS_GAPS_KEY = 'registry-scout:gaps';
const GAPS_KEPT = 50;
/**
 * Agent wallets read per eth_call (one multicall), not one call per registration: the registry took
 * ~1M registrations between 2026-10-05 and 11-05, up to ~50,000 a day.
 */
export const WALLET_READS_PER_CALL = 200;
/**
 * Retries after a failed RPC read, 5 s, 20 s, then 80 s apart. viem's own retries are sub-second, shorter
 * than a public RPC's rate-limit window; a read that still fails fails the chunk, whose cursor is then not saved.
 */
const RPC_RETRIES = 3;
const RPC_RETRY_BASE_MS = 5_000;
const PROMOTE_TX_THRESHOLD = 100;

// ERC-8004 event & function signatures
const REGISTERED_EVENT = parseAbiItem(
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
);

const GET_AGENT_WALLET_ABI = [
  {
    name: 'getAgentWallet',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
] as const satisfies Abi;

// ═══════════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════════

interface RegistryScoutJobData {
  type: 'scan-registrations';
}

// ═══════════════════════════════════════════════════════════════════════════════
// Worker
// ═══════════════════════════════════════════════════════════════════════════════

export function createRegistryScoutWorker() {
  const worker = new Worker<RegistryScoutJobData>(
    'registry-scout',
    async (job: Job<RegistryScoutJobData>) => {
      if (job.data.type === 'scan-registrations') {
        await scanRegistrations();
      }
    },
    {
      connection: getRedis(),
      concurrency: 1,
    },
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Registry scout scan completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Registry scout scan failed');
  });

  logger.info('Registry scout worker started');
  return worker;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Schedule
// ═══════════════════════════════════════════════════════════════════════════════

export async function setupRegistryScoutSchedule(redis: import('ioredis').default) {
  const queue = createQueue('registry-scout', redis);

  // Every 6 hours — low priority background scan
  await syncSchedules(queue, [
    { id: 'registry-scout-scan', name: 'scan-registrations', data: { type: 'scan-registrations' }, repeat: { pattern: '0 */6 * * *' } },
  ]);

  logger.info('Registry scout schedule configured (every 6h)');
  await queue.close();
}

// ═══════════════════════════════════════════════════════════════════════════════
// Core logic
// ═══════════════════════════════════════════════════════════════════════════════

export async function scanRegistrations() {
  const client = getBaseClient();
  const redis = getRedis();
  const db = getDb();

  // Determine block range to scan: from the cursor, from a day back on the first run, or from
  // REGISTRY_SCOUT_MAX_LAG_DAYS back when the cursor is older than that (the skipped blocks are recorded)
  const currentBlock = await withRpcRetry(() => client.getBlockNumber());
  const lastScannedRaw = await redis.get(REDIS_LAST_BLOCK_KEY);
  const { from: fromBlock0, gap } = registryScoutStart(lastScannedRaw ? BigInt(lastScannedRaw) : null, currentBlock);

  if (gap) await skipGap(redis, gap, currentBlock);

  if (fromBlock0 > currentBlock) {
    logger.debug('Registry scout: no new blocks to scan');
    return;
  }

  // Up to a run's worth of the chain (at least the run interval in time), in chunks a public RPC accepts.
  for (const { from: fromBlock, to: toBlock } of registryScoutChunks(fromBlock0, currentBlock)) {
    logger.info(
      { fromBlock: fromBlock.toString(), toBlock: toBlock.toString(), range: (toBlock - fromBlock).toString() },
      'Scanning ERC-8004 Registered events',
    );

    // Fetch Registered events
    const logs = await withRpcRetry(() =>
      client.getLogs({
        address: ERC8004_IDENTITY_REGISTRY,
        event: REGISTERED_EVENT,
        fromBlock,
        toBlock,
      }),
    );

    logger.info({ eventCount: logs.length }, 'ERC-8004 events found');

    const registrations = logs.flatMap(({ args: { agentId, owner, agentURI } }) =>
      agentId === undefined || owner === undefined ? [] : [{ agentId, owner, agentURI }],
    );

    // 1. The wallet each agent has set, WALLET_READS_PER_CALL agents per eth_call
    const wallets = await readAgentWallets(client, registrations.map((r) => r.agentId));

    let candidates = 0;
    let skippedNoWallet = 0;
    let skippedLowTx = 0;
    let skippedExisting = 0;
    let failedInserts = 0;

    // RPC reads below retry with backoff, then fail the chunk (its cursor is not saved, the next run reads it
    // again), so a rate limit no longer drops a registration. Only a failed insert skips one.
    for (const [i, { agentId, owner, agentURI }] of registrations.entries()) {
      const agentWallet = wallets[i]!;
      if (!agentWallet || agentWallet === zeroAddress) {
        skippedNoWallet++;
        continue;
      }

      // 2. Check if wallet has >5 transactions
      const txCount = await withRpcRetry(() => client.getTransactionCount({ address: agentWallet }));

      if (txCount <= MIN_TX_COUNT) {
        skippedLowTx++;
        continue;
      }

      // 3. Check if already in candidates or observatory
      if (await isKnownAgent(db, agentId, agentWallet)) {
        skippedExisting++;
        continue;
      }

      // 4. Get balance for context
      const balanceWei = await withRpcRetry(() => client.getBalance({ address: agentWallet }));
      const balanceEth = formatEther(balanceWei);

      // 5. Parse agent name from URI if base64 data URI
      const agentName = parseAgentName(agentURI);

      // 6. Insert candidate
      try {
        await db.execute(sql`
          INSERT INTO observatory_candidates
            (chain, wallet_address, agent_name, registry_token_id, registry_owner, token_uri, tx_count, balance_eth)
          VALUES
            ('base', ${agentWallet.toLowerCase()}, ${agentName}, ${Number(agentId)}, ${owner.toLowerCase()}, ${agentURI ?? null}, ${txCount}, ${balanceEth})
          ON CONFLICT (chain, registry_token_id) DO UPDATE SET
            tx_count = EXCLUDED.tx_count,
            balance_eth = EXCLUDED.balance_eth,
            wallet_address = EXCLUDED.wallet_address
        `);
      } catch (err) {
        failedInserts++;
        logger.warn({ tokenId: agentId.toString(), err }, 'Error saving ERC-8004 registration');
        continue;
      }

      candidates++;
      logger.info(
        {
          tokenId: agentId.toString(),
          wallet: agentWallet,
          txCount,
          balanceEth,
          name: agentName,
        },
        'Observatory candidate found',
      );
    }

    // Save progress after every chunk, so a failure later in the run keeps what was scanned
    await redis.set(REDIS_LAST_BLOCK_KEY, toBlock.toString());

    logger.info(
      {
        scanned: logs.length,
        candidates,
        skippedNoWallet,
        skippedLowTx,
        skippedExisting,
        failedInserts,
        toBlock: toBlock.toString(),
      },
      'Registry scout scan complete',
    );
  }

  // Auto-promote high-activity candidates to observatory
  const { promoted, failed } = await autoPromoteCandidates(db);
  logger.info({ promoted, failed }, 'registryScout: auto-promote complete');
}

// ═══════════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════════

/** An RPC read, retried RPC_RETRIES times with backoff before its error propagates. */
function withRpcRetry<T>(read: () => Promise<T>): Promise<T> {
  return withRetry(read, {
    retryCount: RPC_RETRIES,
    delay: ({ count }) => RPC_RETRY_BASE_MS * 4 ** count,
    shouldRetry: ({ count, error }) => {
      logger.warn(
        { attempt: count + 1, of: RPC_RETRIES + 1, error: rpcErrorSummary(error) },
        'Registry scout: RPC read failed, retrying',
      );
      return true;
    },
  });
}

/**
 * The cursor is more than REGISTRY_SCOUT_MAX_LAG_DAYS behind: past that the keyless RPC no longer serves the logs,
 * and a backlog this deep is a backfill job, not a 6-hourly scan. Log and record the skipped blocks, and move the
 * cursor to the end of the gap at once so a failed run does not record it twice.
 */
async function skipGap(redis: Redis, gap: { from: bigint; to: bigint }, head: bigint): Promise<void> {
  const blocks = gap.to - gap.from + 1n;
  const days = baseSecondsBetween(Number(gap.from), Number(gap.to) + 1) / 86_400;
  logger.warn(
    {
      gapFrom: gap.from.toString(),
      gapTo: gap.to.toString(),
      gapBlocks: blocks.toString(),
      gapDays: Number(days.toFixed(1)),
      maxLagDays: REGISTRY_SCOUT_MAX_LAG_DAYS,
      recordedIn: REDIS_GAPS_KEY,
    },
    'Registry scout: cursor too far behind the head, skipping ahead; registrations in the gap are not scanned',
  );
  const record = { from: gap.from.toString(), to: gap.to.toString(), head: head.toString(), recordedAt: new Date().toISOString() };
  await redis.lpush(REDIS_GAPS_KEY, JSON.stringify(record));
  await redis.ltrim(REDIS_GAPS_KEY, 0, GAPS_KEPT - 1);
  await redis.set(REDIS_LAST_BLOCK_KEY, gap.to.toString());
}

/** getAgentWallet for each agent, in order, WALLET_READS_PER_CALL agents per eth_call. */
async function readAgentWallets(client: PublicClient, agentIds: bigint[]): Promise<Address[]> {
  const wallets: Address[] = [];
  for (let i = 0; i < agentIds.length; i += WALLET_READS_PER_CALL) {
    const slice = agentIds.slice(i, i + WALLET_READS_PER_CALL);
    const read = await withRpcRetry(() =>
      client.multicall({
        contracts: slice.map((agentId) => ({
          address: ERC8004_IDENTITY_REGISTRY,
          abi: GET_AGENT_WALLET_ABI,
          functionName: 'getAgentWallet' as const,
          args: [agentId] as const,
        })),
        allowFailure: false,
        batchSize: 0, // the slice is the batch: one aggregate3 eth_call
      }),
    );
    wallets.push(...read);
  }
  return wallets;
}

/** Whether the agent is already a candidate (by token id) or a registry agent (by wallet). */
async function isKnownAgent(db: Database, agentId: bigint, wallet: Address): Promise<boolean> {
  const existingCandidate = await db.execute(sql`
    SELECT 1 FROM observatory_candidates
    WHERE chain = 'base' AND registry_token_id = ${Number(agentId)}
    LIMIT 1
  `);
  if ((existingCandidate as unknown[]).length > 0) return true;

  // Any letter case: agent_registry keeps some wallets mixed-case (EIP-55).
  const existingAgent = await db.execute(sql`
    SELECT 1 FROM agent_registry
    WHERE chain = 'base' AND LOWER(wallet_address) = ${wallet.toLowerCase()}
    LIMIT 1
  `);
  return (existingAgent as unknown[]).length > 0;
}

/**
 * Candidates with more than PROMOTE_TX_THRESHOLD transactions become public
 * observatory pages. A wallet that already has a system row, in any letter
 * case, has that row (pageRowFor) published: inserting a lowercase row next to
 * a mixed-case one made a second page. A new page gets a slug no other
 * wallet's page has (freeObservatorySlug), so a shared name does not fail the
 * insert on every run. Candidates come from the Base registry only.
 */
export async function autoPromoteCandidates(db: Database): Promise<{ promoted: number; failed: number }> {
  const rows = await db.execute(sql`
    SELECT id, wallet_address, agent_name, registry_token_id
    FROM observatory_candidates
    WHERE chain = 'base' AND status = 'pending' AND tx_count > ${PROMOTE_TX_THRESHOLD}
    LIMIT 100
  `);

  const typed = rows as unknown as Array<{
    id: number;
    wallet_address: string;
    agent_name: string | null;
    registry_token_id: number | null;
  }>;

  let promoted = 0;
  let failed = 0;

  for (const r of typed) {
    try {
      const published = await db.execute(sql`
        UPDATE agent_registry
        SET is_observatory = true, is_public = true, updated_at = NOW()
        WHERE id = ${pageRowFor(r.wallet_address)}
        RETURNING id
      `);
      if ((published as unknown[]).length === 0) {
        const slug = await freeObservatorySlug(db, r.agent_name, r.wallet_address);
        await db.execute(sql`
          INSERT INTO agent_registry
            (chain, wallet_address, slug, agent_name, agent_framework,
             registry_source, registry_id, is_public, is_observatory, user_id)
          VALUES
            ('base', LOWER(${r.wallet_address}), ${slug}, ${r.agent_name},
             'erc8004', 'erc8004', ${r.registry_token_id !== null ? String(r.registry_token_id) : null},
             true, true, ${SYSTEM_USER_ID})
        `);
      }

      await db.execute(sql`
        UPDATE observatory_candidates
        SET status = 'approved', reviewed_at = NOW(),
            notes = COALESCE(notes, '') || ${` [auto-promoted: tx_count > ${PROMOTE_TX_THRESHOLD}]`}
        WHERE id = ${r.id}
      `);

      promoted++;
    } catch (err) {
      failed++;
      logger.error(
        { walletAddress: r.wallet_address, candidateId: r.id, err: err instanceof Error ? err.message : String(err) },
        'registryScout: failed to promote candidate',
      );
    }
  }

  if (failed > 0) {
    logger.warn({ failed, total: typed.length }, 'registryScout: auto-promote completed with row-level failures');
  }

  return { promoted, failed };
}

function parseAgentName(uri: string | undefined): string | null {
  if (!uri) return null;

  try {
    if (uri.startsWith('data:application/json;base64,')) {
      const json = JSON.parse(
        Buffer.from(uri.split(',', 2)[1]!, 'base64').toString('utf-8'),
      );
      return typeof json.name === 'string' ? json.name : null;
    }
  } catch {
    // Ignore parse errors — URI may be a URL, IPFS, or gzip-encoded
  }

  return null;
}
