import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  BASE_RPC_URL: z.string().url(),
  BASE_RPC_FALLBACK_URL: z.string().url().optional(),
  BASE_RPC_TERTIARY_URL: z.string().url().default('https://mainnet.base.org'),
  // Our own Base node (cw-sentinel). BASE_RPC_URL is a commercial provider;
  // this is the node we may truthfully call "ours" in public telemetry.
  SENTINEL_RPC: z.string().url().optional(),
  ALCHEMY_API_KEY: z.string().optional(),
  // Webhook signing key still required — webhooks stay on Alchemy regardless of CHAIN_PROVIDER
  ALCHEMY_WEBHOOK_SIGNING_KEY: z.string().min(1),
  ALCHEMY_AUTH_TOKEN: z.string().optional(),
  ALCHEMY_WEBHOOK_ID: z.string().optional(),
  CHAIN_PROVIDER: z.enum(['alchemy', 'standard']).default('alchemy'),
  SOLANA_RPC_URL: z.string().url().optional(),
  HELIUS_API_KEY: z.string().optional(),
  COINGECKO_API_KEY: z.string().optional(),
  // Where to send traces (OTLP over HTTP, .../v1/traces). Empty: no tracing at all (lib/tracing.ts).
  TRACING_ENDPOINT: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  TRACING_SAMPLE: z.coerce.number().min(0).max(1).default(0.2),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
});

export type Env = z.infer<typeof envSchema>;

let _env: Env | null = null;

export function getEnv(): Env {
  if (!_env) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error('Invalid environment variables:', JSON.stringify(result.error.flatten().fieldErrors, null, 2));
      process.exit(1);
    }
    _env = result.data;
  }
  return _env;
}
