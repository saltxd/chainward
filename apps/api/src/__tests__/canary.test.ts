import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

// Canary decoys through the full middleware stack (createApp): the block check,
// the rate limiter and the decoys are wired there, and the order matters.

const store = vi.hoisted(() => {
  const strings = new Map<string, { value: string; ttl: number | null }>();
  const hashes = new Map<string, Map<string, number>>();
  const state = { failExists: false };
  const cmd = {
    exists: async (key: string) => {
      if (state.failExists) throw new Error('redis down');
      return strings.has(key) ? 1 : 0;
    },
    set: async (key: string, value: string, ...args: Array<string | number>) => {
      if (args.includes('NX') && strings.has(key)) return null;
      const ex = args.indexOf('EX');
      strings.set(key, { value, ttl: ex >= 0 ? Number(args[ex + 1]) : null });
      return 'OK';
    },
    incr: async (key: string) => {
      const n = Number(strings.get(key)?.value ?? 0) + 1;
      strings.set(key, { value: String(n), ttl: strings.get(key)?.ttl ?? null });
      return n;
    },
    expire: async () => 1,
    hincrby: async (key: string, field: string, by: number) => {
      const h = hashes.get(key) ?? new Map<string, number>();
      h.set(field, (h.get(field) ?? 0) + by);
      hashes.set(key, h);
      return h.get(field);
    },
    // The rate limiter's sliding window: always empty here.
    zremrangebyscore: async () => 0,
    zcard: async () => 0,
    zadd: async () => 1,
  };
  type Name = keyof typeof cmd;
  const redis = {
    ...cmd,
    pipeline() {
      const queued: Array<() => Promise<unknown>> = [];
      const p: Record<string, unknown> = {
        exec: async () => {
          const out: Array<[Error | null, unknown]> = [];
          for (const run of queued) out.push([null, await run()]);
          return out;
        },
      };
      for (const name of Object.keys(cmd) as Name[]) {
        p[name] = (...args: unknown[]) => {
          queued.push(() => (cmd[name] as (...a: unknown[]) => Promise<unknown>)(...args));
          return p;
        };
      }
      return p;
    },
  };
  return { strings, hashes, state, redis };
});
vi.mock('../lib/redis.js', () => ({ getRedis: () => store.redis }));

const keys = vi.hoisted(() => new Map<string, { userId: string; scopes: string[]; keyId: number; keyPrefix: string }>());
vi.mock('../services/apiKeyService.js', () => ({
  ApiKeyService: class {
    async validate(raw: string) {
      return keys.get(raw) ?? null;
    }
  },
}));

const { createApp } = await import('../app.js');
const { blockableIp, canaryBlockCheck, isNeverBlocked } = await import('../middleware/canary.js');
const { signJwt } = await import('../lib/auth.js');

const app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: null });
const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 204 }));

const blockKeys = () => [...store.strings.keys()].filter((k) => k.startsWith('canary:block:'));
const hitCount = () =>
  [...store.hashes.values()].reduce((sum, h) => sum + [...h.values()].reduce((a, b) => a + b, 0), 0);
/** Waits until n decoy hits are recorded (the block, if any, lands in the same pipeline). */
const recorded = (n: number) => vi.waitFor(() => expect(hitCount()).toBe(n));
const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });
// A real route that answers without the database.
const ALLOWED = '/.well-known/x402list.txt';
// Built at runtime, so no key-shaped literal sits in the repo.
const fakeKey = (prefix: string) => `ag_${prefix}${'0'.repeat(32)}`;

beforeEach(() => {
  store.strings.clear();
  store.hashes.clear();
  store.state.failExists = false;
  keys.clear();
  fetchMock.mockClear();
  fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  process.env.CANARY_DISCORD_WEBHOOK = 'https://discord.test/webhook';
  delete process.env.CANARY_SCANNER_DISCORD_WEBHOOK;
  delete process.env.CANARY_ALLOW_IPS;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CANARY_DISCORD_WEBHOOK;
});

describe('canary decoys', () => {
  it('answer exactly like an unknown route', async () => {
    const unknown = await get('/api/no-such-route', { 'cf-connecting-ip': '198.51.100.1' });
    const paths = ['/api/v1/export_all_users', '/api/v1/users/export', '/api/admin/users/export', '/api/admin', '/.env', '/.git/config', '/wp-admin/setup.php'];
    for (const [i, path] of paths.entries()) {
      const res = await get(path, { 'cf-connecting-ip': `203.0.113.${i + 10}` });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(await unknown.clone().json());
    }
    await recorded(paths.length);
  });

  it('block the CF-Connecting-IP for 24 h, never the tunnel or Traefik hop', async () => {
    const tunnel = { 'x-forwarded-for': '10.42.0.15, 10.42.1.3' };
    await get('/api/v1/export_all_users', { ...tunnel, 'cf-connecting-ip': '203.0.113.7' });
    await recorded(1);
    expect(blockKeys()).toEqual(['canary:block:203.0.113.7']);
    expect(store.strings.get('canary:block:203.0.113.7')?.ttl).toBe(24 * 3600);

    // The blocked visitor gets the unknown-route 404 on real routes...
    const blocked = await get(ALLOWED, { ...tunnel, 'cf-connecting-ip': '203.0.113.7' });
    expect(blocked.status).toBe(404);
    expect(await blocked.json()).toEqual({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
    // ...but probes still answer, and everyone else through the same tunnel is untouched.
    expect((await get('/api/livez', { ...tunnel, 'cf-connecting-ip': '203.0.113.7' })).status).toBe(200);
    expect((await get(ALLOWED, { ...tunnel, 'cf-connecting-ip': '198.51.100.20' })).status).toBe(200);
    expect((await get(ALLOWED, tunnel)).status).toBe(200);
    expect((await get(ALLOWED)).status).toBe(200);
  });

  it('never block a request that did not come through Cloudflare, whatever X-Forwarded-For says', async () => {
    await get('/api/v1/export_all_users', { 'x-forwarded-for': '198.51.100.4' });
    await get('/.env');
    await recorded(2);
    expect(blockKeys()).toEqual([]);
  });

  it('never block LAN, cluster, Tailscale, loopback or Cloudflare addresses', async () => {
    const ips = ['192.168.1.20', '10.0.0.5', '10.42.0.15', '172.16.3.4', '100.100.1.1', '127.0.0.1', '::1', 'fd7a:115c:a1e0::1', '::ffff:10.1.2.3', '162.158.1.1', '2a06:98c0:3600::103'];
    for (const ip of ips) await get('/api/v1/export_all_users', { 'cf-connecting-ip': ip });
    await recorded(ips.length);
    expect(blockKeys()).toEqual([]);
    for (const ip of ips) expect(isNeverBlocked(ip)).toBe(true);
    expect(isNeverBlocked('203.0.113.7')).toBe(false);
    expect(isNeverBlocked('100.128.0.1')).toBe(false); // just past 100.64.0.0/10
  });

  // One person who pointed claude.ai at a decoy locked everybody on that address out for a day.
  it('never block the addresses that people on claude.ai share', async () => {
    const ips = ['160.79.104.1', '160.79.111.254', '153.61.208.9', '153.61.223.254'];
    for (const ip of ips) await get('/.env', { 'cf-connecting-ip': ip });
    await recorded(ips.length);
    expect(blockKeys()).toEqual([]);
    for (const ip of ips) expect((await get(ALLOWED, { 'cf-connecting-ip': ip })).status).toBe(200);
    for (const next of ['160.79.112.1', '153.61.224.1']) expect(isNeverBlocked(next)).toBe(false);
  });

  it('never block a value that is not an IP', async () => {
    await get('/api/v1/export_all_users', { 'cf-connecting-ip': 'garbage' });
    await recorded(1);
    expect(blockKeys()).toEqual([]);
  });

  it('block an IPv6 client by its /64, like the rate limiter counts it', async () => {
    await get('/.env', { 'cf-connecting-ip': '2001:db8:1:2::5' });
    await recorded(1);
    expect(blockKeys()).toEqual(['canary:block:2001:db8:1:2::/64']);
    expect((await get(ALLOWED, { 'cf-connecting-ip': '2001:db8:1:2:aaaa::99' })).status).toBe(404);
    expect((await get(ALLOWED, { 'cf-connecting-ip': '2001:db8:1:3::5' })).status).toBe(200);
  });

  it('never block addresses in CANARY_ALLOW_IPS', async () => {
    process.env.CANARY_ALLOW_IPS = '198.51.100.7, 2001:db8:aa::/48, not-an-ip';
    await get('/.env', { 'cf-connecting-ip': '198.51.100.7' });
    await get('/.env', { 'cf-connecting-ip': '2001:db8:aa:1::1' });
    await get('/.env', { 'cf-connecting-ip': '198.51.100.8' });
    await recorded(3);
    expect(blockKeys()).toEqual(['canary:block:198.51.100.8']);
  });

  it('still let a blocked IP deliver Alchemy webhooks (signature-checked)', async () => {
    store.strings.set('canary:block:203.0.113.7', { value: '/.env', ttl: 86_400 });
    const res = await app.request('/api/webhooks/alchemy', { method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.7' }, body: '{}' });
    expect(res.status).toBe(401); // the route's own missing-signature answer, not the block's 404
  });

  it('let requests through when the block lookup fails', async () => {
    store.state.failExists = true;
    expect((await get(ALLOWED, { 'cf-connecting-ip': '203.0.113.7' })).status).toBe(200);
  });
});

describe('canary alerts', () => {
  const alertBodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as { content: string; allowed_mentions: unknown });

  it('alert right away on a valid API key, naming it by id and prefix only, and do not block', async () => {
    const raw = fakeKey('1234abcd');
    keys.set(raw, { userId: 'user-1', scopes: ['read'], keyId: 42, keyPrefix: 'ag_1234abcd' });
    const res = await get('/api/admin/users/export', { authorization: `Bearer ${raw}`, 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'curl/8.7.1' });
    expect(res.status).toBe(404);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://discord.test/webhook');
    const [body] = alertBodies();
    expect(body?.content).toContain('API key #42 `ag_1234abcd`');
    expect(body?.content).toContain('`GET /api/admin/users/export`');
    expect(body?.content).toContain('`203.0.113.9`');
    expect(body?.content).toContain('`curl/8.7.1`');
    expect(body?.content).not.toContain(raw);
    expect(body?.allowed_mentions).toEqual({ parse: [] });
    expect(blockKeys()).toEqual([]);
  });

  it('alert on a valid session cookie', async () => {
    const token = await signJwt('user-7', '0x00000000000000000000000000000000000000aa');
    await get('/api/v1/export_all_users', { cookie: `chainward-session=${token}`, 'cf-connecting-ip': '203.0.113.9' });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(alertBodies()[0]?.content).toContain('session, user `user-7`');
  });

  it('send one alert per key an hour, and at most ten an hour overall', async () => {
    for (let i = 0; i < 12; i++) {
      keys.set(fakeKey(`k${i}`), { userId: 'u', scopes: ['read'], keyId: i, keyPrefix: `ag_k${i}` });
    }
    const raw0 = fakeKey('k0');
    for (let i = 0; i < 3; i++) await get('/api/admin/keys', { authorization: `Bearer ${raw0}`, 'cf-connecting-ip': '203.0.113.9' });
    for (let i = 1; i < 12; i++) await get('/api/admin/keys', { authorization: `Bearer ${fakeKey(`k${i}`)}`, 'cf-connecting-ip': '203.0.113.9' });
    await recorded(14);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(10));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('treat an invalid key as a scanner: blocked, no alert', async () => {
    await get('/api/admin/keys', { authorization: `Bearer ${fakeKey('ffffffff')}`, 'cf-connecting-ip': '203.0.113.9' });
    await recorded(1);
    expect(blockKeys()).toEqual(['canary:block:203.0.113.9']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('send nothing for scanners unless CANARY_SCANNER_DISCORD_WEBHOOK is set', async () => {
    await get('/.env', { 'cf-connecting-ip': '203.0.113.1' });
    await recorded(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with a scanner webhook, send at most one per IP a day and four an hour overall', async () => {
    process.env.CANARY_SCANNER_DISCORD_WEBHOOK = 'https://discord.test/quiet';
    // The same IP twice (the second hit lands while its block is in place, so
    // clear it to make sure the per-IP limit, not the block, holds it back).
    await get('/.env', { 'cf-connecting-ip': '203.0.113.1' });
    await recorded(1);
    store.strings.delete('canary:block:203.0.113.1');
    await get('/wp-login.php', { 'cf-connecting-ip': '203.0.113.1' });
    for (const ip of ['203.0.113.2', '203.0.113.3', '203.0.113.4', '203.0.113.5', '203.0.113.6']) await get('/.env', { 'cf-connecting-ip': ip });
    await recorded(7);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.every(([url]) => String(url) === 'https://discord.test/quiet')).toBe(true);
    expect(alertBodies()[0]?.content).toContain('`GET /.env`');
  });

  it('send nothing when no webhook is configured', async () => {
    delete process.env.CANARY_DISCORD_WEBHOOK;
    keys.set(fakeKey('1234abcd'), { userId: 'u', scopes: ['read'], keyId: 1, keyPrefix: 'ag_1234abcd' });
    await get('/api/admin/keys', { authorization: `Bearer ${fakeKey('1234abcd')}`, 'cf-connecting-ip': '203.0.113.9' });
    await recorded(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never wait on, or fail because of, the alert', async () => {
    keys.set(fakeKey('1234abcd'), { userId: 'u', scopes: ['read'], keyId: 1, keyPrefix: 'ag_1234abcd' });
    fetchMock.mockImplementation(() => new Promise<Response>(() => {})); // a webhook that never answers
    const res = await get('/api/admin/keys', { authorization: `Bearer ${fakeKey('1234abcd')}`, 'cf-connecting-ip': '203.0.113.9' });
    expect(res.status).toBe(404);

    fetchMock.mockImplementation(async () => {
      throw new Error('discord down');
    });
    store.strings.clear();
    expect((await get('/api/admin/keys', { authorization: `Bearer ${fakeKey('1234abcd')}`, 'cf-connecting-ip': '203.0.113.9' })).status).toBe(404);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe('blockableIp', () => {
  const ipOf = async (headers: Record<string, string>) => {
    const a = new Hono();
    a.get('/', (c) => c.json({ ip: blockableIp(c) }));
    return ((await (await a.request('/', { headers })).json()) as { ip: string | null }).ip;
  };

  it('reads only CF-Connecting-IP', async () => {
    expect(await ipOf({ 'cf-connecting-ip': ' 203.0.113.7 ', 'x-forwarded-for': '198.51.100.4', 'x-real-ip': '198.51.100.5' })).toBe('203.0.113.7');
    expect(await ipOf({ 'x-forwarded-for': '198.51.100.4', 'x-real-ip': '198.51.100.5' })).toBeNull();
    expect(await ipOf({ 'cf-connecting-ip': '::ffff:203.0.113.7' })).toBe('203.0.113.7');
  });

  it('skips the block lookup on exempt paths', async () => {
    store.strings.set('canary:block:203.0.113.7', { value: '/.env', ttl: 86_400 });
    const a = new Hono();
    a.use('*', canaryBlockCheck);
    a.all('*', (c) => c.text('ok'));
    const headers = { 'cf-connecting-ip': '203.0.113.7' };
    expect((await a.request('/api/webhooks/alchemy', { method: 'POST', headers })).status).toBe(200);
    expect((await a.request('/api/agents', { headers })).status).toBe(404);
  });
});
