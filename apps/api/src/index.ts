import 'dotenv/config';
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { getEnv } from './config.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';
import { drain } from './lib/drain.js';
import { startTracing } from './lib/tracing.js';
import { getWebhookProvider } from './providers/index.js';
import { x402CheckMiddleware } from './lib/x402.js';
import { startOfacRefresh } from '@chainward/decode';
// Observatory cache warming has been removed from the API process to keep the
// /api/livez event loop unconditionally responsive. The warmer ran every 5min
// and did periodic CPU work (drizzle row materialization, JSON serialization)
// that, even at small payload sizes, kept this process from being a true
// "request-only" handler — a class of cause for external prober flaps that we
// kept chasing through partial fixes. Future warming should live in a
// separate K8s CronJob or in the indexer pod. See memory:
// chainward-flap-root-cause.

// Validate env on startup
const env = getEnv();
getWebhookProvider().init();

// Before the app, the database and Redis are made: they look at whether it is on.
if (startTracing({ endpoint: env.TRACING_ENDPOINT, sample: env.TRACING_SAMPLE, version: process.env.GIT_SHA })) {
  logger.info({ sample: env.TRACING_SAMPLE }, 'Tracing requests');
}

const app = createApp({ corsOrigins: env.CORS_ORIGINS.split(','), x402Check: x402CheckMiddleware() });

// The sanctions screen is sold per call: keep its list fresh without a redeploy.
startOfacRefresh({ log: logger });

// Catch unhandled errors so the process doesn't die silently
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception — shutting down');
  process.exit(1);
});

// Start server
const port = env.PORT;
logger.info({ port, env: env.NODE_ENV }, 'Starting ChainWard API');

const server = serve({ fetch: app.fetch, port }, (info) => {
  logger.info(`ChainWard API running on http://localhost:${info.port}`);
}) as Server;

// The pod gets 30 s to stop and spends the first 5 in preStop, so leave a margin.
const DRAIN_LIMIT_MS = 20_000;
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Finishing open requests');
  const clean = await drain(server, DRAIN_LIMIT_MS);
  logger.info({ clean }, 'ChainWard API stopped');
  process.exit(0);
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

export default app;
