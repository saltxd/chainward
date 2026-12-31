import { Worker } from 'bullmq';
import { riskChainRpcs } from '@chainward/common';
import {
  LOOKUPS_PER_SECOND,
  LOOK_KEPT_SEC,
  LOOK_QUEUE,
  jsonRpcResult,
  lookAtList,
  lookKey,
  lookupsKey,
  pacedLookups,
  payoutLookSource,
  sellerDemandRpcUrl,
  withRpcFallback,
  type LookJob,
  type LookState,
} from '@chainward/decode';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';

// ─── The quick look at a payout list (check_payout_list in the MCP server) ────
//
// The API puts a list on this queue (apps/api/src/routes/screenLooks.ts). One list is read
// at a time, slowly, because the site and its webhooks use the same Alchemy plan. The caller
// asks the API how far it is, so every step is written to Redis under the job's id.
// The list itself is private: it leaves Redis with the job, and is never logged.

const RPC_TIMEOUT_MS = 15_000;
/** A list of 100 takes about two minutes. Past this the wallets left over are reported as not read. */
const TIME_LIMIT_MS = 6 * 60_000;
/** One lookup a wallet, two or more for each funder that several share, and a second page for a busy wallet. */
const maxLookups = (wallets: number) => 2 * wallets + 40;

const FAILED = "ChainWard couldn't read the chain just now. Try again in a few minutes.";

const save = (id: string, state: LookState) => getRedis().set(lookKey(id), JSON.stringify(state), 'EX', LOOK_KEPT_SEC);

export async function runPayoutLook(id: string, { chain, list, day }: LookJob): Promise<void> {
  const wallets = list.entries.length;
  const running = (read: number) => save(id, { status: 'running', wallets, wallets_read: read, updated_at: new Date().toISOString() });
  await running(0);

  const alchemyUrl = sellerDemandRpcUrl(chain, process.env);
  if (!alchemyUrl) throw new Error(`payout look: no Alchemy URL for ${chain}`);
  const pace = pacedLookups({ perSecond: LOOKUPS_PER_SECOND, max: maxLookups(wallets), until: Date.now() + TIME_LIMIT_MS });
  try {
    const rpcs = riskChainRpcs(chain, process.env);
    const rpcUrl = rpcs[0]!.url;
    const rpcCall = withRpcFallback((url, method, params, timeoutMs) => jsonRpcResult(url, method, params, timeoutMs), rpcs);
    const head = Number(BigInt(String(await rpcCall(rpcUrl, 'eth_blockNumber', [], RPC_TIMEOUT_MS))));
    const log = { warn: (msg: string) => logger.warn({ jobId: id }, msg), beforeCall: pace.beforeCall };
    const look = await lookAtList({
      chain,
      list,
      source: payoutLookSource({ chain, alchemyUrl, rpcUrl, rpcCall, head, log }),
      generatedAt: new Date().toISOString(),
      onWallet: (read) => void running(read).catch(() => {}),
    });
    await save(id, { status: 'ready', look });
    logger.info({ jobId: id, chain, wallets, lookups: pace.count() }, 'Payout look done');
  } finally {
    // The API reserved one a wallet.
    await getRedis().incrby(lookupsKey(day), pace.count() - wallets);
  }
}

/** An indexer that was replaced half way leaves its list to the next one, which may read another first. */
async function backToWaiting(id: string): Promise<void> {
  const state = JSON.parse((await getRedis().get(lookKey(id))) ?? 'null') as LookState | null;
  if (state?.status === 'running') await save(id, { status: 'waiting', wallets: state.wallets });
}

export function createPayoutLookWorker() {
  const worker = new Worker<LookJob>(LOOK_QUEUE, (job) => runPayoutLook(job.id!, job.data), { connection: getRedis(), concurrency: 1 });

  worker.on('stalled', (id) => void backToWaiting(id).catch((err: unknown) => logger.warn({ jobId: id, err }, 'Payout look: could not say that it waits')));

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Payout look failed');
    if (job?.id) void save(job.id, { status: 'failed', error: FAILED }).catch((e: unknown) => logger.warn({ err: e }, 'Payout look: could not say that it failed'));
  });

  logger.info('Payout look worker started');
  return worker;
}
