import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

// The wallet lookups behind the free answers have one allowance a day for everybody: a script
// asking about address after address used up the provider plan the site runs on. One caller gets
// a share of it, or that script would use up everybody's day. Paid checks never touch it. Redis
// is an in-memory fake; the chain data provider is faked and counted.
const store = vi.hoisted(() => ({ sets: new Map<string, Set<string>>(), strings: new Map<string, string>() }));
const redis = vi.hoisted(() => {
  const bucket = (key: string) => store.sets.get(key) ?? store.sets.set(key, new Set()).get(key)!;
  return {
    get: async (key: string) => store.strings.get(key) ?? null,
    set: async (key: string, value: string) => (store.strings.set(key, value), 'OK'),
    zrem: async (key: string, member: string) => bucket(key).delete(member),
    pipeline: () => {
      const queued: Array<() => unknown> = [];
      const p = {
        zremrangebyscore: () => (queued.push(() => 0), p),
        zcard: (key: string) => (queued.push(() => bucket(key).size), p),
        zadd: (key: string, _score: number, member: string) => (queued.push(() => bucket(key).add(member)), p),
        expire: () => (queued.push(() => 1), p),
        exec: async () => queued.map((q) => [null, q()]),
      };
      return p;
    },
  };
});
const chain = vi.hoisted(() => ({ getTransferHistory: vi.fn(), getTokenBalances: vi.fn(), getNativeBalance: vi.fn() }));
const riskCheck = vi.hoisted(() => ({ add: vi.fn(async (_n: string, _d: unknown, o: { jobId: string }) => ({ id: o.jobId })) }));

vi.mock('../lib/redis.js', () => ({ getRedis: () => redis }));
vi.mock('../lib/queue.js', () => ({ getQueues: () => ({ riskCheck }) }));
vi.mock('../providers/index.js', () => ({ getChainDataProvider: () => chain, getFallbackChainDataProvider: () => chain }));
vi.mock('../lib/db.js', () => ({
  getDb: () => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'orderBy', 'where']) q[m] = () => q;
    q.limit = async () => [];
    return q;
  },
}));

const { FREE_LOOKUPS_PER_CALLER, FREE_LOOKUPS_PER_DAY } = await import('../lib/freeWalletLookup.js');
const { risk } = await import('../routes/risk.js');
const { wallets } = await import('../routes/wallets.js');
const { handleError } = await import('../middleware/errorHandler.js');

const app = new Hono();
app.onError(handleError);
app.route('/api/risk', risk);
app.route('/api/wallets', wallets);

const addr = (i: number) => `0x5${i.toString(16).padStart(39, '0')}`;
let caller = 0;
/** Every request from another address unless a test names one, so that only the limits for everybody count. */
const headers = (ip = `203.0.113.${(caller += 1)}`) => ({ 'content-type': 'application/json', 'cf-connecting-ip': ip });
const check = async (address: string, ip?: string) => {
  const res = await app.request('/api/risk/check', { method: 'POST', headers: headers(ip), body: JSON.stringify({ target: address }) });
  return { status: res.status, body: (await res.json()) as { data: { status: string; check_id?: string } } };
};
const wallet = (address: string, ip?: string) => app.request(`/api/wallets/${address}`, { headers: headers(ip) });

const DAY_KEY = 'bud:wallet-lookup-day:global';
const spent = () => store.sets.get(DAY_KEY)?.size ?? 0;
const useUp = () => store.sets.set(DAY_KEY, new Set(Array.from({ length: FREE_LOOKUPS_PER_DAY }, (_, i) => String(i))));
/** What Blockscout says every address has. */
const history = (transactions: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ transactions_count: transactions, token_transfers_count: '0', data: [] }))));

beforeEach(() => {
  caller = 0;
  store.sets.clear();
  store.strings.clear();
  riskCheck.add.mockClear();
  vi.stubEnv('BASE_RPC_URL', '');
  chain.getTransferHistory.mockReset().mockResolvedValue([]);
  chain.getTokenBalances.mockReset().mockResolvedValue([]);
  chain.getNativeBalance.mockReset().mockResolvedValue('0x0');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the free lookups of a day', () => {
  it('are spent on an address nobody asked about yet, and not on one that is cached', async () => {
    history('0');
    expect((await check(addr(1))).body.data.status).toBe('no_history');
    expect((await check(addr(1))).body.data.status).toBe('no_history');
    expect((await wallet(addr(1))).status).toBe(200);
    expect(spent()).toBe(1);
    expect(chain.getTransferHistory).toHaveBeenCalledTimes(2);
  });

  it('leave the provider alone once they are used up', async () => {
    history('0');
    useUp();
    for (let i = 1; i <= 20; i++) await check(addr(i));
    expect((await wallet(addr(30))).status).toBe(429);
    expect(chain.getTransferHistory).not.toHaveBeenCalled();
    expect(spent()).toBe(FREE_LOOKUPS_PER_DAY);
  });

  // Somebody who checks an address before paying it still gets a verdict, only no preview.
  it.each([['5'], ['0']])('refuse nobody a check when they are used up (%s transactions known)', async (transactions) => {
    history(transactions);
    useUp();
    const res = await check(addr(1));
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ status: 'queued', check_id: `risk-${addr(1)}` });
    expect(riskCheck.add).toHaveBeenCalledTimes(1);
  });

  it('are not all for one caller: past its share it gets what everybody gets on a day without lookups', async () => {
    history('0');
    const one = '198.51.100.7';
    for (let i = 1; i <= FREE_LOOKUPS_PER_CALLER; i++) {
      expect((await check(addr(i), one)).body.data.status).toBe('no_history');
      store.sets.delete(`rl:risk-check:ip:${one}`); // as if a minute went by
    }
    const provider = chain.getTransferHistory.mock.calls.length;
    for (let i = 201; i <= 205; i++) expect((await check(addr(i), one)).body.data.status).toBe('queued');
    expect((await wallet(addr(206), one)).status).toBe(429);
    expect(chain.getTransferHistory).toHaveBeenCalledTimes(provider);
    expect(spent()).toBe(FREE_LOOKUPS_PER_CALLER);

    expect((await wallet(addr(301))).status).toBe(200);
    expect((await check(addr(302))).body.data.status).toBe('no_history');
  });

  it('cost a caller nothing of its share when the day is used up', async () => {
    const one = '198.51.100.7';
    useUp();
    expect((await wallet(addr(1), one)).status).toBe(429);
    store.sets.delete(DAY_KEY);
    expect((await wallet(addr(1), one)).status).toBe(200);
    expect(store.sets.get(`bud:wallet-lookup:ip:${one}`)?.size).toBe(1);
  });

  it('give the preview as long as there are some', async () => {
    history('5');
    expect((await check(addr(1))).body.data.status).toBe('teaser');
    expect(spent()).toBe(1);
  });

  it('never pass on what the provider said', async () => {
    chain.getNativeBalance.mockRejectedValue(new Error('Alchemy: monthly capacity limit exceeded for key abc'));
    const res = await wallet(addr(1));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toMatch(/Alchemy|key/);
  });
});
