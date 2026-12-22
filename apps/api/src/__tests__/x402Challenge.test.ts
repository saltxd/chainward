import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PaymentRequiredV2Schema } from '@x402/core/schemas';

// Every paid route's 402, read the way a strict buyer reads it. All of them once
// carried 6 to 14 tags, which x402's own schema rejects (5 at most), and the rug
// check and hire challenges were over 8,190 bytes, which Python's aiohttp refuses.
const redis = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => 'OK'),
  incr: vi.fn(async () => 1),
  decr: vi.fn(async () => 0),
  expire: vi.fn(async () => 1),
  pipeline: vi.fn(() => {
    const p = {
      zremrangebyscore: () => p,
      zcard: () => p,
      zadd: () => p,
      expire: () => p,
      exec: async () => [
        [null, 0],
        [null, 0],
        [null, 1],
        [null, 1],
      ],
    };
    return p;
  }),
}));
vi.mock('../lib/redis.js', () => ({ getRedis: () => redis }));
// The dataset routes look their file up before asking for money.
vi.mock('../lib/db.js', () => ({
  getDb: () => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'where', 'orderBy']) q[m] = () => q;
    q.limit = async () => [{ slug: 'any', title: 'Any', filename: 'any.csv', contentType: 'text/csv', priceUsdc: 10_000_000 }];
    return q;
  },
}));

import { createApp } from '../app.js';
import { PUBLISHED_DATASETS, x402CheckMiddleware, x402OpenApiDocument, x402PaidRoutes } from '../lib/x402.js';

const PAY_TO = '0x000000000000000000000000000000000000dEaD';

/** Every documented paid path, bare: the 402 answers before any input is read. */
const PATHS = Object.keys(x402OpenApiDocument().paths);

let app: ReturnType<typeof createApp>;
beforeAll(() => {
  vi.stubEnv('X402_PAY_TO', PAY_TO);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL | Request) => {
      const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (href.endsWith('/supported')) {
        return Response.json({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'eip155:8453' }], extensions: [], signers: {} });
      }
      throw new Error(`unexpected fetch in test: ${href}`);
    }),
  );
  app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: x402CheckMiddleware() });
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the 402 challenge of every documented paid path', () => {
  it('covers the checks and both files of every dataset', () => {
    expect(PATHS.length).toBe(9 + PUBLISHED_DATASETS.length * 2);
  });

  it.each(PATHS)('%s passes the official schema and fits a small header', async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(402);
    const header = res.headers.get('payment-required')!;
    expect(header.length).toBeLessThan(6_500);
    const parsed = PaymentRequiredV2Schema.safeParse(JSON.parse(Buffer.from(header, 'base64').toString('utf8')));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data!.resource.url).toBe(`https://api.chainward.ai${path}`);
  });

  it.each(PATHS)('%s sends readers to the docs, not to one feature', async (path) => {
    const body = (await (await app.request(path, { headers: { Accept: 'application/json' } })).json()) as { docs: string };
    expect(body.docs).toBe('https://chainward.ai/docs');
  });
});

describe('every paid route, templated ones included', () => {
  it.each(Object.entries(x402PaidRoutes(PAY_TO)))('%s keeps to 5 tags of 32 characters', (_route, config) => {
    expect(config.tags!.length).toBeLessThanOrEqual(5);
    for (const tag of config.tags!) expect(tag.length).toBeLessThanOrEqual(32);
    expect(config.serviceName!.length).toBeLessThanOrEqual(32);
  });
});
