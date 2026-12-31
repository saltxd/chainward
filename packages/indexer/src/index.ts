import { getEnv } from './config.js';
import { logger } from './lib/logger.js';
import { getDb } from './lib/db.js';
import { getRedis } from './lib/redis.js';
import { startObservatoryCacheWarmer } from '@chainward/observatory';
import { startOfacRefresh } from '@chainward/decode';
import { createBaseIndexerWorker } from './workers/baseIndexer.js';
import { createBalancePollerWorker, setupBalancePolling } from './workers/balancePoller.js';
import { createAlertEvaluatorWorker, setupAlertSchedule } from './workers/alertEvaluator.js';
import { createAlertDeliveryWorker } from './workers/alertDelivery.js';
import { createIntelligenceWorker, setupIntelligenceSchedule } from './workers/intelligence.js';
import { createRegistryScoutWorker, setupRegistryScoutSchedule } from './workers/registryScout.js';
import { createAcpSyncWorker, setupAcpSyncSchedule } from './workers/acpSync.js';
import { createDigestWorker, setupDigestSchedule } from './workers/digestGenerator.js';
import { createAcpWalletTracerWorker, setupAcpWalletTracerSchedule } from './workers/acpWalletTracer.js';
import { createHealthScoreWorker, setupHealthScoreSchedule } from './workers/healthScore.js';
import { createWebhookHealthWorker, setupWebhookHealthSchedule } from './workers/webhookHealth.js';
import { createRiskCheckWorker } from './workers/riskCheck.js';
import { createPayoutLookWorker } from './workers/payoutLook.js';
import { createRiskAttestWorker, setupRiskAttestSchedule } from './workers/riskAttest.js';
import { createX402BoardWorker, setupX402BoardSchedule } from './workers/x402Board.js';
import { createSetAndEarnBoardWorker, ensureHireIndex, setupSetAndEarnBoardSchedule } from './workers/setAndEarnBoard.js';
import { createTermixProviderWorker, setupTermixProviderSchedule } from './workers/termixProvider.js';

// Validate env on startup
getEnv();

// Risk checks and payout looks run here and flag sanctioned addresses: keep the OFAC list fresh.
const ofacRefresh = startOfacRefresh({ log: logger });

logger.info('Starting ChainWard indexer workers');

// Start workers
const baseIndexer = createBaseIndexerWorker();
const balancePoller = createBalancePollerWorker();
const alertEvaluator = createAlertEvaluatorWorker();
const alertDelivery = createAlertDeliveryWorker();
const intelligence = createIntelligenceWorker();
const registryScout = createRegistryScoutWorker();
const acpSync = createAcpSyncWorker();
const digest = createDigestWorker();
const acpTracer = createAcpWalletTracerWorker();
const healthScore = createHealthScoreWorker();
const webhookHealth = createWebhookHealthWorker();
const riskCheck = createRiskCheckWorker();
const payoutLook = createPayoutLookWorker();
const riskAttest = createRiskAttestWorker();
const x402Board = createX402BoardWorker();
const setAndEarnBoard = createSetAndEarnBoardWorker();
// Null unless TERMIX_PROVIDER_ENABLED=true with TERMIX_PROVIDER_PRIVATE_KEY set.
const termixProvider = createTermixProviderWorker();

// Set up repeatable jobs
const redis = getRedis();
await setupBalancePolling(redis);
await setupAlertSchedule(redis);
await setupIntelligenceSchedule(redis);
await setupRegistryScoutSchedule(redis);
await setupAcpSyncSchedule(redis);
await setupDigestSchedule(redis);
await setupAcpWalletTracerSchedule(redis);
await setupHealthScoreSchedule(redis);
await setupWebhookHealthSchedule(redis);
await setupRiskAttestSchedule(redis);
await setupX402BoardSchedule(redis);
await setupSetAndEarnBoardSchedule(redis);
// The paid hire check reads stored hires per agent. Build those lists once from
// what an earlier release stored; every board run keeps them current after that.
void ensureHireIndex(redis)
  .then((r) => {
    if (r.built) logger.info({ hires: r.hires }, 'Hire index: per-agent lists built');
  })
  .catch((err: unknown) => {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Hire index: build failed; the next board run retries');
  });
await setupTermixProviderSchedule(redis);

// Observatory cache warmer — was previously in the api process but moved here
// to keep the api event loop request-only. Runs every 5min and force-refreshes
// all observatory Redis cache keys; api routes still read from those keys.
// Lives in the indexer pod because (1) the indexer already has DB + Redis
// connections, (2) the indexer is a separate pod so the warmer's DB pool
// pressure can never interfere with /api/livez or other api probes.
// See: https://chainward.ai docs — "ChainWard API DOWN" flap post-mortem.
const observatoryWarmer = startObservatoryCacheWarmer({
  db: getDb(),
  redis,
  logger,
});

// Heartbeat — telemetry reads this key to know the indexer process is alive.
// TTL expires the key if the process dies so "key missing" == "indexer down".
const HEARTBEAT_KEY = 'chainward:indexer:heartbeat';
const writeHeartbeat = () =>
  redis
    .set(HEARTBEAT_KEY, Date.now().toString(), 'EX', 60)
    .catch((err) => logger.warn({ err }, 'indexer heartbeat write failed'));
void writeHeartbeat();
const heartbeatInterval = setInterval(() => void writeHeartbeat(), 15_000);

// Graceful shutdown
async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down workers');
  clearInterval(heartbeatInterval);
  observatoryWarmer.stop();
  ofacRefresh.stop();
  await redis.del(HEARTBEAT_KEY).catch(() => {});
  await Promise.all([
    baseIndexer.close(),
    balancePoller.close(),
    alertEvaluator.close(),
    alertDelivery.close(),
    intelligence.close(),
    registryScout.close(),
    acpSync.close(),
    digest.close(),
    acpTracer.close(),
    healthScore.close(),
    webhookHealth.close(),
    riskCheck.close(),
    // Doesn't wait: a look takes minutes, and the next indexer starts it again.
    payoutLook.close(true),
    riskAttest.close(),
    x402Board.close(),
    setAndEarnBoard.close(),
    termixProvider?.close(),
  ]);
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Catch unhandled errors so workers don't die silently
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection in indexer');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception in indexer — shutting down');
  process.exit(1);
});

logger.info('All indexer workers running');
