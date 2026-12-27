import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

// GET /api/public/agents/:wallet: the numbers are read by one pass over the wallet's rows per
// query (walletPublicRows). Which rows count is tested in packages/observatory (publicRows.test.ts).

const WALLET = '0x8DFb37AaE4f8fCbD1f90015A9e75b48F50Fd9f59';
const AGENT = { walletAddress: WALLET, agentName: 'aixbt', agentFramework: 'virtuals', chain: 'base', createdAt: '2026-03-02' };
const TX = { tx_hash: '0x01', token_symbol: 'USDC' };

const state = vi.hoisted(() => ({ agents: [] as unknown[], stats: [] as unknown[], queries: [] as string[] }));

vi.mock('../lib/redis.js', () => ({ getRedis: () => ({ get: async () => null, setex: async () => 'OK' }) }));
vi.mock('../middleware/rateLimit.js', () => ({ rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../lib/db.js', () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => state.agents }) }) }),
    execute: async (q: SQL) => {
      const { sql, params } = new PgDialect().sqlToQuery(q);
      state.queries.push(sql.replace(/\$(\d+)/g, (_, n) => `'${String(params[Number(n) - 1])}'`));
      if (sql.includes('dust.token_address')) return [{ token_address: '0xd1' }];
      if (sql.includes('tx_24h')) return state.stats;
      if (sql.includes('balance_snapshots')) return [{ bucket: 'b', balance_usd: '1' }];
      if (sql.includes('avg_gas_usd')) return [{ bucket: 'g', tx_count: '3' }];
      return [TX];
    },
  }),
}));

const { publicAgents } = await import('../routes/publicAgents.js');
const app = new Hono().route('/', publicAgents);
const get = async () => (await app.request(`/${WALLET}`)).json() as Promise<{ data: Record<string, unknown> }>;

describe('public agent profile', () => {
  beforeEach(() => {
    state.agents = [AGENT];
    state.stats = [{ tx_24h: '2', gas_24h: '0.004000', volume_24h: '12.500000', tx_7d: '9', gas_7d: '0.030000' }];
    state.queries = [];
  });

  it('answers with numbers, the histories and the recent transactions', async () => {
    const { data } = await get();
    expect(data.agent).toEqual(AGENT);
    expect(data.stats).toEqual({ txCount24h: 2, gasSpend24h: 0.004, volume24h: 12.5, txCount7d: 9, gasSpend7d: 0.03 });
    expect(data.balanceHistory).toEqual([{ bucket: 'b', balance_usd: '1' }]);
    expect(data.gasHistory).toEqual([{ bucket: 'g', tx_count: '3' }]);
    expect(data.recentTxs).toEqual([TX]);
  });

  it('shows zeros for a wallet with no transactions', async () => {
    state.stats = [{ tx_24h: '0', gas_24h: null, volume_24h: null, tx_7d: '0', gas_7d: null }];
    expect((await get()).data.stats).toEqual({ txCount24h: 0, gasSpend24h: 0, volume24h: 0, txCount7d: 0, gasSpend7d: 0 });
  });

  it('reads transactions once per query, and the dust tokens once per page', async () => {
    await get();
    const reads = state.queries.filter((q) => /FROM transactions/.test(q));
    const dust = reads.filter((q) => q.includes('dust.token_address'));
    expect(dust).toHaveLength(1);
    expect(reads).toHaveLength(4);
    for (const q of reads.filter((r) => !dust.includes(r))) expect(q.match(/FROM transactions/g)).toHaveLength(1);
  });
});
