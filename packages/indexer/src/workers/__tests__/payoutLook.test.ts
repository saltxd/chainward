import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookState } from '@chainward/decode';

// The worker against a fake Alchemy and a fake Base node, with an in-memory Redis:
// what a caller sees while it reads and after, what is spent, and what stays behind.
type Handler = (job: unknown, err?: Error) => void;
const bull = vi.hoisted(() => ({ handlers: {} as Record<string, Handler>, options: [] as unknown[] }));
vi.mock('bullmq', () => ({
  Worker: class {
    constructor(_queue: string, _run: unknown, options: unknown) {
      bull.options.push(options);
    }
    on(event: string, handler: Handler) {
      bull.handlers[event] = handler;
    }
  },
}));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../lib/logger.js', () => ({ logger: log }));
const redis = vi.hoisted(() => ({ writes: [] as Array<{ key: string; value: string; ttl: number }>, counters: new Map<string, number>() }));
vi.mock('../../lib/redis.js', () => ({
  getRedis: () => ({
    get: async (key: string) => redis.writes.filter((w) => w.key === key).at(-1)?.value ?? null,
    set: async (key: string, value: string, _ex: string, ttl: number) => {
      redis.writes.push({ key, value, ttl });
      return 'OK';
    },
    incrby: async (key: string, by: number) => {
      redis.counters.set(key, (redis.counters.get(key) ?? 0) + by);
    },
  }),
}));

import { createPayoutLookWorker, runPayoutLook } from '../payoutLook.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const FUNDER = a(0xf0);
const DAY = '2026-12-31';
const ID = '3f0f2f4e-0000-4000-8000-000000000001';

const states = () => redis.writes.filter((w) => w.key === `payout-look:${ID}`).map((w) => JSON.parse(w.value) as LookState);

/** Wallets 1 to 3 got their first ETH from FUNDER, the others from strangers. */
function stubChain(alchemy: (params: Record<string, unknown>) => unknown = answer) {
  let lookups = 0;
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const { method, params } = JSON.parse(init.body) as { method: string; params: Array<Record<string, unknown>> };
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
    if (url.includes('alchemy.com')) {
      lookups += 1;
      return reply(alchemy(params[0]!));
    }
    return reply({ eth_blockNumber: '0x3000000', eth_getCode: '0x', eth_getTransactionCount: '0x5' }[method]);
  });
  return () => lookups;
}
function answer(p: Record<string, unknown>) {
  if (p.fromAddress) return { transfers: [1, 2, 3].map((n) => ({ category: 'external', from: FUNDER, to: a(n), value: 1 })) };
  const n = Number(BigInt(String(p.toAddress)));
  if (n >= 0xf0) return { transfers: [] };
  return { transfers: [{ category: 'external', from: n <= 3 ? FUNDER : a(0x100 + n), value: 0.1, hash: `0x${n}`, blockNum: '0x1' }] };
}

const job = (n: number) => ({ chain: 'base' as const, day: DAY, list: { entries: Array.from({ length: n }, (_, i) => ({ address: a(i + 1), amount: 10 })), invalid: [], duplicates: [] } });

/** Runs a job to its end on a fake clock, so the pace costs no time here. */
async function run(n: number) {
  const done = runPayoutLook(ID, job(n)).then(
    () => null,
    (err: Error) => err,
  );
  await vi.runAllTimersAsync();
  return done;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-31T04:00:00Z') });
  vi.stubEnv('SELLER_DEMAND_RPC_URL', 'https://base-mainnet.g.alchemy.com/v2/key');
  redis.writes.length = 0;
  redis.counters.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the payout look worker', () => {
  it('says how far it is, then leaves the answer for a day', async () => {
    const lookups = stubChain();
    expect(await run(6)).toBeNull();

    const seen = states();
    expect(seen[0]).toMatchObject({ status: 'running', wallets: 6, wallets_read: 0 });
    expect(seen.slice(1, -1).map((s) => s.status === 'running' && s.wallets_read)).toEqual([1, 2, 3, 4, 5, 6]);
    const last = seen.at(-1)!;
    expect(last.status === 'ready' && last.look.result).toBe('3 of the 6 wallets look linked, in one group. They would get 30 of the 60 on the list (50.0%).');
    expect(redis.writes.every((w) => w.ttl === 86_400)).toBe(true);
    // Six wallets, and two for the one funder three of them share.
    expect(lookups()).toBe(8);
  });

  it('puts the lookups it made where the API had reserved one a wallet', async () => {
    redis.counters.set(`payout-look:lookups:${DAY}`, 6);
    stubChain();
    await run(6);
    expect(redis.counters.get(`payout-look:lookups:${DAY}`)).toBe(8);
  });

  it('makes one lookup a second', async () => {
    const at: number[] = [];
    stubChain((p) => {
      at.push(Date.now());
      return answer(p);
    });
    await run(6);
    expect(at.slice(1).every((t, i) => t - at[i]! >= 1000)).toBe(true);
  });

  it('stops at its cap and says how many wallets are missing', async () => {
    // The wallets after the 60th are buried in dust: each takes page after page, and gives nothing.
    const dust = { transfers: [{ category: 'erc20', from: a(0xd0), value: 0.001, hash: '0x1', blockNum: '0x1' }], pageKey: 'more' };
    const buried = (p: Record<string, unknown>) => Number(BigInt(String(p.toAddress ?? 0))) > 60 && Number(BigInt(String(p.toAddress))) <= 100;
    const lookups = stubChain((p) => (buried(p) ? dust : answer(p)));
    expect(await run(100)).toBeNull();
    expect(lookups()).toBe(240);
    const last = states().at(-1)!;
    // The 40, and the three whose shared funder could no longer be looked up: no group is made on a guess.
    expect(last.status === 'ready' && last.look.notes?.join(' ')).toMatch(/43 wallets couldn't be read to the end, so a link may be missing/);
  });

  it('fails, and spends what it spent, when nothing could be read', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('alchemy.com')) return new Response(JSON.stringify({ error: { code: -32000, message: 'down' } }));
      return new Response(JSON.stringify({ result: '0x3000000' }));
    });
    redis.counters.set(`payout-look:lookups:${DAY}`, 4);
    expect((await run(4))?.message).toMatch(/no wallet could be read/);
    expect(redis.counters.get(`payout-look:lookups:${DAY}`)).toBe(4);
    expect(states().some((s) => s.status === 'ready')).toBe(false);
  });

  it('tells the caller that it failed, without the reason or the list', async () => {
    createPayoutLookWorker();
    bull.handlers.failed!({ id: ID, data: job(3) }, new Error('https://base-mainnet.g.alchemy.com/v2/key is down'));
    expect(states()).toEqual([{ status: 'failed', error: "ChainWard couldn't read the chain just now. Try again in a few minutes." }]);
    expect(JSON.stringify(log.error.mock.calls)).not.toContain(a(1));
  });

  // A deploy replaces the indexer in the middle of a list, and the next one may be busy with another.
  it('says that a list waits again when its indexer went away, and leaves a finished one alone', async () => {
    createPayoutLookWorker();
    const put = (state: LookState) => redis.writes.push({ key: `payout-look:${ID}`, value: JSON.stringify(state), ttl: 1 });
    put({ status: 'running', wallets: 20, wallets_read: 7, updated_at: '2026-12-31T03:58:00Z' });
    bull.handlers.stalled!(ID);
    await vi.runAllTimersAsync();
    expect(states().at(-1)).toEqual({ status: 'waiting', wallets: 20 });

    put({ status: 'failed', error: 'x' });
    bull.handlers.stalled!(ID);
    await vi.runAllTimersAsync();
    expect(states().at(-1)).toEqual({ status: 'failed', error: 'x' });
  });

  it('reads one list at a time and never logs a wallet', async () => {
    createPayoutLookWorker();
    expect(bull.options.at(-1)).toMatchObject({ concurrency: 1 });
    stubChain();
    await run(6);
    expect(JSON.stringify([log.info, log.warn, log.error, log.debug].map((f) => f.mock.calls))).not.toContain(a(1));
  });
});
