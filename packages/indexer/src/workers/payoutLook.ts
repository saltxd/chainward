import { Worker } from 'bullmq';
import { riskChainRpcs } from '@chainward/common';
import {
  LOOKUPS_PER_SECOND,
  LOOK_KEPT_SEC,
  LOOK_QUEUE,
  jsonRpcResult,
  lookAtList,
  lookKey,
  lookListKey,
  lookupsFor,
  lookupsKey,
  pacedLookups,
  payoutLookSource,
  sellerDemandRpcUrl,
  withRpcFallback,
  type LookJob,
  type LookState,
  type PayoutList,
} from '@chainward/decode';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';

// ─── The quick look at a payout list (check_payout_list in the MCP server) ────
//
// The API puts a list on this queue (apps/api/src/routes/screenLooks.ts). One list is read
// at a time, slowly, because the site and its webhooks use the same Alchemy plan. The caller
// asks the API how far it is, so every step is written to Redis under the job's id.
// The list itself is private: it leaves Redis once it is read, and is never logged.

const RPC_TIMEOUT_MS = 15_000;
/** A list of 100 takes about two minutes. Past this the wallets left over are reported as not read. */
const TIME_LIMIT_MS = 6 * 60_000;
/** Lookups the wallets leave for the senders. Without checking those there is no group, however many wallets were read. */
const FOR_SENDERS = 30;

const FAILED = "ChainWard couldn't read the chain just now. Try again in a few minutes.";

const save = (id: string, state: LookState) => getRedis().set(lookKey(id), JSON.stringify(state), 'EX', LOOK_KEPT_SEC);
const load = async (id: string) => JSON.parse((await getRedis().get(lookKey(id))) ?? 'null') as LookState | null;

export async function runPayoutLook(id: string, { chain, wallets, day }: LookJob, attempt = 1): Promise<void> {
  // The indexer before this one can still have finished it on its way out.
  if ((await load(id))?.status === 'ready') return;
  // Or it was cut off and never said what it spent: that stays booked, and this attempt sets its own aside.
  if (attempt > 1) await getRedis().incrby(lookupsKey(day), lookupsFor(wallets));

  let read = 0;
  const running = () => save(id, { status: 'running', wallets, wallets_read: read, updated_at: new Date().toISOString() });
  const pace = pacedLookups({
    perSecond: LOOKUPS_PER_SECOND,
    max: () => lookupsFor(wallets) - (read < wallets ? FOR_SENDERS : 0),
    until: Date.now() + TIME_LIMIT_MS,
  });
  // Written with every lookup: the senders come after the last wallet, and take their time too.
  const beforeCall = async () => {
    await pace.beforeCall();
    void running().catch(() => {});
  };
  try {
    await running();
    const list = JSON.parse((await getRedis().get(lookListKey(id))) ?? 'null') as PayoutList | null;
    if (!list) throw new Error('payout look: the list is gone');
    const alchemyUrl = sellerDemandRpcUrl(chain, process.env);
    if (!alchemyUrl) throw new Error(`payout look: no Alchemy URL for ${chain}`);
    const rpcs = riskChainRpcs(chain, process.env);
    const rpcUrl = rpcs[0]!.url;
    const rpcCall = withRpcFallback((url, method, params, timeoutMs) => jsonRpcResult(url, method, params, timeoutMs), rpcs);
    const head = Number(BigInt(String(await rpcCall(rpcUrl, 'eth_blockNumber', [], RPC_TIMEOUT_MS))));
    const log = { warn: (msg: string) => logger.warn({ jobId: id }, msg), beforeCall };
    const look = await lookAtList({
      chain,
      list,
      source: payoutLookSource({ chain, alchemyUrl, rpcUrl, rpcCall, head, log }),
      generatedAt: new Date().toISOString(),
      onWallet: (n) => {
        read = n;
      },
    });
    await save(id, { status: 'ready', look });
    logger.info({ jobId: id, chain, wallets, lookups: pace.count() }, 'Payout look done');
  } finally {
    await getRedis().del(lookListKey(id));
    // The API had set the most it may take aside.
    await getRedis().incrby(lookupsKey(day), pace.count() - lookupsFor(wallets));
  }
}

/** An indexer that was replaced half way leaves its list to the next one, which may read another first. */
async function backToWaiting(id: string): Promise<void> {
  const state = await load(id);
  if (state?.status === 'running') await save(id, { status: 'waiting', wallets: state.wallets });
}

export function createPayoutLookWorker() {
  const worker = new Worker<LookJob>(LOOK_QUEUE, (job) => runPayoutLook(job.id!, job.data, job.attemptsStarted), { connection: getRedis(), concurrency: 1 });

  worker.on('stalled', (id) => void backToWaiting(id).catch((err: unknown) => logger.warn({ jobId: id, err }, 'Payout look: could not say that it waits')));

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Payout look failed');
    if (!job?.id) return;
    // Cut off twice by a restart, it ends here without having cleaned up.
    void Promise.all([save(job.id, { status: 'failed', error: FAILED }), getRedis().del(lookListKey(job.id))]).catch((e: unknown) =>
      logger.warn({ err: e }, 'Payout look: could not say that it failed'),
    );
  });

  logger.info('Payout look worker started');
  return worker;
}
