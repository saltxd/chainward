import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const pipeline = {
  zremrangebyscore: vi.fn(),
  zcard: vi.fn(),
  zadd: vi.fn(),
  expire: vi.fn(),
  exec: vi.fn(async () => [[null, 0], [null, 3]]),
};
vi.mock('../lib/redis.js', () => ({ getRedis: () => ({ pipeline: () => pipeline }) }));

const { rateLimit } = await import('../middleware/rateLimit.js');
const { handleError } = await import('../middleware/errorHandler.js');

// A client that honors Retry-After backs off by itself; the 429 carried only X-RateLimit headers.
describe('rate limit refusal', () => {
  it('says how long to wait', async () => {
    const app = new Hono();
    app.onError(handleError);
    app.use('*', rateLimit({ max: 3, windowSec: 60 }));
    app.get('/', (c) => c.text('ok'));
    const res = await app.request('/', { headers: { 'cf-connecting-ip': '203.0.113.7' } });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.headers.get('x-ratelimit-remaining')).toBe('0');
  });
});
