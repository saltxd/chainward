import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ keys: new Map<string, number>(), down: false }));
vi.mock('../logger.js', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../redis.js', () => ({
  getRedis: () => ({
    set: async (k: string, _v: string, _ex: string, ttl: number, _nx: string) => {
      if (store.down) throw new Error('redis down');
      if (store.keys.has(k)) return null;
      store.keys.set(k, ttl);
      return 'OK';
    },
    del: async (k: string) => {
      if (store.down) throw new Error('redis down');
      return store.keys.delete(k) ? 1 : 0;
    },
  }),
}));

import { clearOpsAlert, sendOpsAlert } from '../opsAlert.js';

const post = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
const body = (call = 0) => JSON.parse(String(post.mock.calls[call]![1].body)) as { content: string; allowed_mentions: unknown };

beforeEach(() => {
  store.keys.clear();
  store.down = false;
  post.mockClear();
  vi.stubGlobal('fetch', post);
  vi.stubEnv('OPS_DISCORD_WEBHOOK', 'https://discord.test/hook');
  vi.stubEnv('LEAD_DISCORD_USER_ID', '42');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('sendOpsAlert', () => {
  it('pings the operator, and only them', async () => {
    expect(await sendOpsAlert('a', 'help', 60)).toBe(true);
    expect(body()).toEqual({ content: '<@42> help', allowed_mentions: { parse: [], users: ['42'] } });
  });

  it('says the same thing once until it is cleared', async () => {
    await sendOpsAlert('a', 'help', 60);
    expect(await sendOpsAlert('a', 'help', 60)).toBe(false);
    await sendOpsAlert('b', 'other', 60);
    expect(post).toHaveBeenCalledTimes(2);
    await clearOpsAlert('a');
    expect(await sendOpsAlert('a', 'help', 60)).toBe(true);
  });

  it('tries again next time when Discord did not take it', async () => {
    post.mockResolvedValueOnce(new Response(null, { status: 500 }));
    expect(await sendOpsAlert('a', 'help', 60)).toBe(false);
    post.mockRejectedValueOnce(new Error('offline'));
    expect(await sendOpsAlert('a', 'help', 60)).toBe(false);
    expect(await sendOpsAlert('a', 'help', 60)).toBe(true);
  });

  it('still sends when Redis is down, and never throws', async () => {
    store.down = true;
    expect(await sendOpsAlert('a', 'help', 60)).toBe(true);
    await expect(clearOpsAlert('a')).resolves.toBeUndefined();
  });

  it('does nothing without a webhook, and pings nobody without a user', async () => {
    vi.stubEnv('LEAD_DISCORD_USER_ID', '');
    await sendOpsAlert('a', 'help', 60);
    expect(body()).toEqual({ content: 'help', allowed_mentions: { parse: [] } });
    vi.stubEnv('OPS_DISCORD_WEBHOOK', '');
    expect(await sendOpsAlert('b', 'help', 60)).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
