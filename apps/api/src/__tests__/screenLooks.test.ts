import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { LookState } from '@chainward/decode';

// An in-memory Redis with what the route, its allowances and the ops message use.
const redis = vi.hoisted(() => {
  const strings = new Map<string, string>();
  const ttl = new Map<string, number>();
  const sets = new Map<string, Map<string, number>>();
  const bucket = (key: string) => sets.get(key) ?? sets.set(key, new Map()).get(key)!;
  const add = (key: string, by: number) => {
    const n = Number(strings.get(key) ?? 0) + by;
    strings.set(key, String(n));
    return n;
  };
  const client = {
    get: async (key: string) => strings.get(key) ?? null,
    set: async (key: string, value: string, _ex?: string, sec?: number, nx?: string) => {
      if (nx === 'NX' && strings.has(key)) return null;
      strings.set(key, value);
      if (sec) ttl.set(key, sec);
      return 'OK';
    },
    del: async (key: string) => strings.delete(key),
    incr: async (key: string) => add(key, 1),
    incrby: async (key: string, by: number) => add(key, by),
    decrby: async (key: string, by: number) => add(key, -by),
    expire: async (key: string, sec: number) => ttl.set(key, sec),
    zrem: async (key: string, member: string) => bucket(key).delete(member),
    zrange: async (key: string) => [...bucket(key)].sort((x, y) => x[1] - y[1])[0]?.map(String) ?? [],
    pipeline: () => {
      const queued: Array<() => unknown> = [];
      const p = {
        zremrangebyscore: () => (queued.push(() => 0), p),
        zcard: (key: string) => (queued.push(() => bucket(key).size), p),
        zadd: (key: string, score: number, member: string) => (queued.push(() => bucket(key).set(member, score)), p),
        expire: () => (queued.push(() => 1), p),
        exec: async () => queued.map((q) => [null, q()]),
      };
      return p;
    },
  };
  return { strings, ttl, sets, client };
});
vi.mock('../lib/redis.js', () => ({ getRedis: () => redis.client }));

const queue = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock('../lib/queue.js', () => ({ getQueues: () => ({ payoutLook: queue }) }));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../lib/logger.js', () => ({ logger: log }));

const { LOOKS_PER_DAY, LOOKUPS_PER_DAY, screenLooks } = await import('../routes/screenLooks.js');
const { handleError } = await import('../middleware/errorHandler.js');

const app = new Hono();
app.onError(handleError);
app.route('/api/screen/looks', screenLooks);

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const listOf = (n: number) => Array.from({ length: n }, (_, i) => `${a(i + 1)}, 10`).join('\n');
const DAY = '2026-12-31';
const PERSON = '123456789012345678';
const lookups = () => Number(redis.strings.get(`payout-look:lookups:${DAY}`) ?? 0);
/** The most a list of n may take. */
const aside = (n: number) => 2 * n + 40;

type Answer = { status: number; retryAfter: string | null; data: Record<string, unknown>; error: { code: string; message: string } };
const answer = async (res: Response): Promise<Answer> => ({ status: res.status, retryAfter: res.headers.get('retry-after'), ...((await res.json()) as Pick<Answer, 'data' | 'error'>) });
const ask = async (body: unknown, ip = '203.0.113.7') =>
  answer(await app.request('/api/screen/looks', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const follow = async (id: unknown) => answer(await app.request(`/api/screen/looks/${String(id)}`, { headers: { 'cf-connecting-ip': '203.0.113.7' } }));

const discord = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const told = () => discord.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as { content: string; allowed_mentions: unknown });

beforeEach(() => {
  redis.strings.clear();
  redis.sets.clear();
  redis.ttl.clear();
  queue.add.mockReset().mockResolvedValue(undefined);
  discord.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  vi.clearAllMocks();
  vi.useFakeTimers({ now: Date.parse(`${DAY}T04:00:00Z`), toFake: ['Date'] });
  vi.stubGlobal('fetch', discord);
  vi.stubEnv('DIGEST_DISCORD_WEBHOOK', 'https://discord.test/hook');
  vi.stubEnv('LEAD_DISCORD_USER_ID', PERSON);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('asking for a look', () => {
  it('hands the wallets and amounts to the indexer and gives back an id to follow', async () => {
    const res = await ask({ list: `Alice Example, ${a(1)}, 100\n${a(2)}`, chain: 'bsc' });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ status: 'waiting', wallets: 2, wallets_read: 0 });

    const [, job, opts] = queue.add.mock.calls[0]!;
    expect(job).toEqual({ chain: 'bsc', day: DAY, wallets: 2 });
    expect(opts).toEqual({ jobId: res.data.check_id });
    const waits = `payout-look:list:${res.data.check_id}`;
    expect(JSON.parse(redis.strings.get(waits)!)).toEqual({ entries: [{ address: a(1), amount: 100 }, { address: a(2), amount: null }], invalid: [], duplicates: [] });
    expect(redis.ttl.get(waits)).toBe(86_400);
    expect(lookups()).toBe(aside(2));
    // What waits to be asked for holds no wallet, and goes away.
    expect(redis.strings.get(`payout-look:${res.data.check_id}`)).toBe('{"status":"waiting","wallets":2}');
    expect(redis.ttl.get(`payout-look:${res.data.check_id}`)).toBe(86_400);
  });

  it.each([
    ['a body that is not JSON', 'nope', 'INVALID_REQUEST', /one wallet on each line/],
    ['no list', { chain: 'base' }, 'INVALID_REQUEST', /one wallet on each line/],
    ['a chain it cannot read', { list: listOf(3), chain: 'solana' }, 'INVALID_REQUEST', /"base" or "bsc"/],
    ['an address that was copied wrong', { list: `${a(1)}\n${a(2).slice(0, -1)}` }, 'INVALID_LIST', /copied wrong/],
    ['a list that is too long', { list: listOf(101) }, 'INVALID_LIST', /up to 100.*Don't cut it into pieces.*the user can ask ChainWard.*chainward\.ai\/#ask/],
  ])('refuses %s, and it costs the caller nothing', async (_name, body, code, message) => {
    for (let i = 0; i < LOOKS_PER_DAY + 1; i++) {
      const res = await ask(body);
      expect(res.status).toBe(400);
      expect(res.error.code).toBe(code);
      expect(res.error.message).toMatch(message);
    }
    expect(queue.add).not.toHaveBeenCalled();
    expect(lookups()).toBe(0);
    expect((await ask({ list: listOf(3) })).status).toBe(200);
  });

  it('stops one caller after five in a day, says when it goes on, and lets others through', async () => {
    for (let i = 0; i < LOOKS_PER_DAY; i++) expect((await ask({ list: listOf(3) })).status).toBe(200);
    const res = await ask({ list: listOf(3) });
    expect(res.status).toBe(429);
    expect(res.error.message).toMatch(/Today's 5 free quick looks for this internet address are used up.*the user can send us the list/);
    expect(Number(res.retryAfter)).toBeGreaterThan(80_000);
    expect(lookups()).toBe(LOOKS_PER_DAY * aside(3));
    expect((await ask({ list: listOf(3) }, '203.0.113.8')).status).toBe(200);
  });

  it('stops everybody when the day has no lookups left, without using up the caller', async () => {
    redis.strings.set(`payout-look:lookups:${DAY}`, String(LOOKUPS_PER_DAY - aside(50)));
    for (let i = 0; i < LOOKS_PER_DAY + 1; i++) {
      const res = await ask({ list: listOf(51) });
      expect(res.status).toBe(429);
      expect(res.error.message).toMatch(/no room for another free quick look.*send us the list/);
    }
    expect(lookups()).toBe(LOOKUPS_PER_DAY - aside(50));
    expect((await ask({ list: listOf(50) })).status).toBe(200);
  });

  // Many small lists from many addresses got past the day's allowance when only their wallets counted.
  it('never takes more lists than the day has lookups for, however small they are', async () => {
    let taken = 0;
    for (let i = 0; i < 200; i++) if ((await ask({ list: listOf(2) }, `203.0.113.${i}`)).status === 200) taken += 1;
    expect(taken * aside(2)).toBeLessThanOrEqual(LOOKUPS_PER_DAY);
    expect(taken).toBe(Math.floor(LOOKUPS_PER_DAY / aside(2)));
  });

  it('gives both allowances back when the list could not be queued', async () => {
    queue.add.mockRejectedValue(new Error('redis is full'));
    for (let i = 0; i < LOOKS_PER_DAY + 1; i++) expect((await ask({ list: listOf(3) })).status).toBe(500);
    expect(lookups()).toBe(0);
    expect([...redis.strings.keys()].filter((k) => k.startsWith('payout-look:list:'))).toEqual([]);
  });

  it('never logs a wallet', async () => {
    await ask({ list: listOf(3) });
    await ask({ list: `${a(1)}\n${a(2).slice(0, -1)}` });
    expect(JSON.stringify([log.info, log.warn, log.error].map((f) => f.mock.calls))).not.toContain(a(1));
  });
});

describe('following a look', () => {
  const ID = '3f0f2f4e-0000-4000-8000-000000000001';
  const put = (state: LookState) => redis.strings.set(`payout-look:${ID}`, JSON.stringify(state));
  const now = () => new Date().toISOString();

  it('says how far it is and about how long the rest takes', async () => {
    put({ status: 'running', wallets: 100, wallets_read: 40, updated_at: now() });
    expect((await follow(ID)).data).toEqual({ status: 'running', check_id: ID, wallets: 100, wallets_read: 40, seconds_left: 65 });
    // The senders are checked after the last wallet, and how long that takes isn't known.
    put({ status: 'running', wallets: 100, wallets_read: 100, updated_at: now() });
    expect((await follow(ID)).data).toEqual({ status: 'running', check_id: ID, wallets: 100, wallets_read: 100 });
  });

  it('gives the answer, more than once', async () => {
    const look = { result: '3 of the 40 wallets look linked, in one group.' } as Extract<LookState, { status: 'ready' }>['look'];
    put({ status: 'ready', look });
    for (let i = 0; i < 2; i++) expect((await follow(ID)).data).toEqual({ status: 'ready', look });
  });

  it('says so when a look failed, or fell silent half way', async () => {
    put({ status: 'failed', error: 'no luck' });
    expect((await follow(ID)).data).toEqual({ status: 'failed', error: 'no luck' });
    put({ status: 'running', wallets: 100, wallets_read: 40, updated_at: '2026-12-31T03:56:00Z' });
    expect((await follow(ID)).data).toMatchObject({ status: 'failed', error: expect.stringMatching(/stopped half way/) });
  });

  it.each([ID, 'told', 'untold', `lookups:${DAY}`, 'not-an-id'])('knows nothing under %s', async (id) => {
    redis.strings.set('payout-look:told', '1');
    redis.strings.set('payout-look:untold', '1');
    redis.strings.set(`payout-look:lookups:${DAY}`, '1');
    expect((await follow(id)).status).toBe(404);
  });
});

describe('the message to the ops channel', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('says that a list was looked at, with numbers only', async () => {
    await ask({ list: listOf(48) });
    await settle();
    expect(told()).toEqual([
      { content: `<@${PERSON}> 🧵 **Somebody had a payout list looked at through our MCP server:** 48 wallets on Base.`, allowed_mentions: { parse: [], users: [PERSON] } },
    ]);
  });

  it('writes once an hour, and counts the ones in between', async () => {
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) await ask({ list: listOf(3) }, ip);
    await settle();
    expect(told()).toHaveLength(1);
    redis.strings.delete('payout-look:told'); // the hour is over
    await ask({ list: listOf(4) }, '198.51.100.4');
    await settle();
    expect(told()[1]!.content).toMatch(/4 wallets on Base\. 2 more since the last message\.$/);
  });

  it('tries again with the next look when Discord did not take it, and the look goes on', async () => {
    discord.mockRejectedValueOnce(new Error('timeout'));
    expect((await ask({ list: listOf(3) })).status).toBe(200);
    await settle();
    await ask({ list: listOf(5) });
    await settle();
    expect(told()[1]!.content).toMatch(/5 wallets on Base\. 1 more since the last message\.$/);
  });
});
