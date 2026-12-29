import { beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({
  balance: 0n,
  reports: [] as Array<Record<string, unknown>>,
  nonces: [] as Array<number | undefined>,
  countReads: 0,
  failSend: new Set<number>(),
  sends: 0,
  alerts: [] as Array<[string, string]>,
  cleared: [] as string[],
}));

vi.mock('viem', async (original) => ({
  ...(await original<typeof import('viem')>()),
  createPublicClient: () => ({
    getBalance: async () => s.balance,
    readContract: async () => ({ uid: `0x${'1'.repeat(64)}` }),
    simulateContract: async () => ({ request: {} }),
    // A public RPC that never catches up during the run.
    getTransactionCount: async () => (s.countReads++, 7),
    waitForTransactionReceipt: async () => ({ status: 'success', logs: [] }),
  }),
  createWalletClient: () => ({
    writeContract: async (r: { nonce?: number }) => {
      if (s.failSend.has(++s.sends)) throw new Error('refused');
      s.nonces.push(r.nonce);
      return `0x${String(s.sends).repeat(64)}`;
    },
  }),
  parseEventLogs: () => [{ args: { uid: `0x${'2'.repeat(64)}` } }],
}));
vi.mock('@chainward/decode', async (original) => ({
  ...(await original<typeof import('@chainward/decode')>()),
  isAttestable: () => true,
  encodeAttestationData: () => '0x',
}));
vi.mock('../../lib/logger.js', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => ({ get: async () => null, incr: async () => 1, expire: async () => 1 }) }));
vi.mock('../../lib/opsAlert.js', () => ({
  sendOpsAlert: async (name: string, content: string) => void s.alerts.push([name, content]),
  clearOpsAlert: async (name: string) => void s.cleared.push(name),
}));
vi.mock('../../lib/db.js', async () => {
  const { PgDialect } = await import('drizzle-orm/pg-core');
  const d = new PgDialect();
  return {
    getDb: () => ({
      execute: async (q: Parameters<typeof d.sqlToQuery>[0]) => (d.sqlToQuery(q).sql.includes('DISTINCT ON') ? s.reports : []),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    }),
  };
});

import { runAttestSweep } from '../riskAttest.js';

const report = (n: number) => ({
  id: String(n),
  wallet_address: `0x${String(n).repeat(40)}`,
  chain: 'base',
  as_of_block: 1,
  classifier_version: 'v',
  risk_assessment: { flags: [{ id: 'x' }] },
  generated_at: new Date().toISOString(),
  head_stale: false,
});

beforeEach(() => {
  vi.stubEnv('ATTEST_SIGNER_PRIVATE_KEY', `0x${'11'.repeat(32)}`);
  Object.assign(s, { balance: 3_000_000_000_000_000n, reports: [], nonces: [], countReads: 0, failSend: new Set(), sends: 0, alerts: [], cleared: [] });
});

describe('the fee wallet', () => {
  it('says nothing with money in it, and closes an earlier warning', async () => {
    await runAttestSweep();
    expect(s.alerts).toEqual([]);
    expect(s.cleared).toEqual(['attest-empty', 'attest-low']);
  });

  it('asks for a top-up while it can still pay, and keeps posting', async () => {
    s.balance = 400_000_000_000_000n;
    s.reports = [report(1)];
    expect(await runAttestSweep()).toMatchObject({ attested: 1 });
    expect(s.alerts.map((a) => a[0])).toEqual(['attest-low']);
    expect(s.alerts[0]![1]).toContain('0.0004 ETH left');
    expect(s.alerts[0]![1]).toContain('0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A');
  });

  it('says it has stopped when it cannot pay', async () => {
    s.balance = 199_909_849_359_568n;
    s.reports = [report(1)];
    expect(await runAttestSweep()).toMatchObject({ skipped: 'low_balance' });
    expect(s.alerts.map((a) => a[0])).toEqual(['attest-empty']);
    expect(s.nonces).toEqual([]);
  });
});

describe('several reports in one run', () => {
  it('counts the nonce itself, so a lagging RPC cannot repeat one', async () => {
    s.reports = [report(1), report(2), report(3)];
    expect(await runAttestSweep()).toMatchObject({ attested: 3 });
    expect(s.nonces).toEqual([7, 8, 9]);
    expect(s.countReads).toBe(1);
  });

  it('leaves no gap when a send is refused', async () => {
    s.reports = [report(1), report(2), report(3)];
    s.failSend = new Set([2]);
    expect(await runAttestSweep()).toMatchObject({ attested: 2 });
    expect(s.nonces).toEqual([7, 8]);
  });
});
