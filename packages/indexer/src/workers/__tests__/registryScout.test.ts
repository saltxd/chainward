import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseSecondsBetween } from '@chainward/common';
import type { SQL } from 'drizzle-orm';
import { baseLookbackStart } from '../../lib/baseWindow.js';

// The registry scout runs every 6 hours. Each run must cover at least the 6 hours since the last
// one, in chunks small enough for a public RPC, and move its cursor chunk by chunk.
const HEAD = 60_000_000n; // 200 ms blocks: 6 hours is 108,000 blocks
const ZERO = '0x0000000000000000000000000000000000000000';
type Log = { args: { agentId?: bigint; owner?: string; agentURI?: string } };

const state = vi.hoisted(() => ({
  cursor: null as string | null,
  ranges: [] as Array<[bigint, bigint]>,
  saves: [] as string[],
  gaps: [] as string[],
  logsFor: (() => []) as (from: bigint, to: bigint) => Log[],
  getLogsFailures: 0,
  multicalls: [] as number[],
  walletOf: (() => '0x0000000000000000000000000000000000000000') as (agentId: bigint) => string,
  txCountFailures: 0,
  txCount: 10,
  inserts: [] as string[],
}));

vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../../lib/redis.js', () => ({
  getRedis: () => ({
    get: async () => state.cursor,
    set: async (_k: string, v: string) => {
      state.saves.push(v);
      state.cursor = v;
      return 'OK';
    },
    lpush: async (_k: string, v: string) => state.gaps.unshift(v),
    ltrim: async () => 'OK',
  }),
}));
vi.mock('../../lib/db.js', () => ({
  getDb: () => ({
    execute: async (q: SQL) => {
      const text = q.queryChunks.map((c) => (c && typeof c === 'object' && 'value' in c ? (c.value as string[]).join('') : '?')).join('');
      if (text.includes('INSERT INTO observatory_candidates')) state.inserts.push(text);
      return [];
    },
  }),
}));
vi.mock('../../lib/viem.js', () => ({
  getBaseClient: () => ({
    getBlockNumber: async () => 60_000_000n,
    getLogs: async (p: { fromBlock: bigint; toBlock: bigint }) => {
      if (state.getLogsFailures > 0) {
        state.getLogsFailures--;
        throw new Error('RPC Request failed.\n\nStatus: 429');
      }
      state.ranges.push([p.fromBlock, p.toBlock]);
      return state.logsFor(p.fromBlock, p.toBlock);
    },
    multicall: async (p: { contracts: Array<{ args: [bigint] }>; allowFailure: boolean; batchSize: number }) => {
      expect(p.allowFailure).toBe(false);
      expect(p.batchSize).toBe(0);
      state.multicalls.push(p.contracts.length);
      return p.contracts.map((c) => state.walletOf(c.args[0]));
    },
    getTransactionCount: async () => {
      if (state.txCountFailures > 0) {
        state.txCountFailures--;
        throw new Error('RPC Request failed.\n\nStatus: 429');
      }
      return state.txCount;
    },
    getBalance: async () => 10n ** 17n,
  }),
}));
vi.mock('bullmq', () => ({ Queue: vi.fn(), Worker: vi.fn() }));

import { REDIS_GAPS_KEY, WALLET_READS_PER_CALL, scanRegistrations } from '../registryScout.js';

/** Runs a scan to the end with fake timers, so the RPC retry backoff takes no real time. */
async function scan(): Promise<unknown> {
  const run = scanRegistrations().then(
    () => undefined,
    (err: unknown) => err,
  );
  await vi.runAllTimersAsync();
  return run;
}

function registrations(firstId: number, count: number): Log[] {
  return Array.from({ length: count }, (_, i) => ({
    args: { agentId: BigInt(firstId + i), owner: '0x00000000000000000000000000000000000000aa', agentURI: 'https://example.com/agent.json' },
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  state.ranges.length = 0;
  state.saves.length = 0;
  state.gaps.length = 0;
  state.multicalls.length = 0;
  state.inserts.length = 0;
  state.logsFor = () => [];
  state.getLogsFailures = 0;
  state.walletOf = () => ZERO;
  state.txCountFailures = 0;
  state.txCount = 10;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('registry scout run size', () => {
  it('covers at least the 6-hour run interval in chunks of at most 10,000 blocks, saving the cursor per chunk', async () => {
    state.cursor = (HEAD - 1_000_000n).toString(); // far behind, but inside the 3-day lag limit
    expect(await scan()).toBeUndefined();
    expect(state.gaps).toEqual([]);
    expect(state.ranges.length).toBeGreaterThan(1);
    for (const [from, to] of state.ranges) expect(to - from + 1n).toBeLessThanOrEqual(10_000n);
    for (let i = 1; i < state.ranges.length; i++) expect(state.ranges[i]![0]).toBe(state.ranges[i - 1]![1] + 1n);
    const first = state.ranges[0]![0];
    const last = state.ranges[state.ranges.length - 1]![1];
    expect(baseSecondsBetween(Number(first), Number(last))).toBeGreaterThanOrEqual(6 * 3_600);
    expect(state.saves).toEqual(state.ranges.map(([, to]) => to.toString()));
  });

  it('stops at the head when it is close behind', async () => {
    state.cursor = (HEAD - 25_000n).toString();
    expect(await scan()).toBeUndefined();
    expect(state.ranges[state.ranges.length - 1]![1]).toBe(HEAD);
    expect(state.cursor).toBe(HEAD.toString());
  });
});

describe('registry scout far behind', () => {
  // Production on 2026-12-11: cursor 50,892,809, head ~69.2M. publicnode refuses logs that old, so every run
  // failed on its first chunk and the cursor never moved.
  it('skips a cursor more than 3 days behind to 3 days back, records the gap once, and scans from there', async () => {
    const cursor = HEAD - 18_000_000n;
    const floor = baseLookbackStart(HEAD, 3);
    state.cursor = cursor.toString();
    expect(await scan()).toBeUndefined();

    expect(state.gaps).toHaveLength(1);
    expect(JSON.parse(state.gaps[0]!)).toMatchObject({ from: (cursor + 1n).toString(), to: (floor - 1n).toString(), head: HEAD.toString() });
    expect(REDIS_GAPS_KEY).toBe('registry-scout:gaps');
    // The skip is saved before any chunk, so a run that fails next does not record the gap again
    expect(state.saves[0]).toBe((floor - 1n).toString());
    expect(state.ranges[0]![0]).toBe(floor);
    expect(state.saves.slice(1)).toEqual(state.ranges.map(([, to]) => to.toString()));

    // The next run starts where this one stopped: no second gap
    state.ranges.length = 0;
    await scan();
    expect(state.gaps).toHaveLength(1);
  });
});

describe('registry scout RPC failures', () => {
  it('retries a rate-limited eth_getLogs and scans the chunk', async () => {
    state.cursor = (HEAD - 5_000n).toString();
    state.getLogsFailures = 2;
    expect(await scan()).toBeUndefined();
    expect(state.ranges).toEqual([[HEAD - 4_999n, HEAD]]);
    expect(state.cursor).toBe(HEAD.toString());
  });

  it('fails the run after the retries without moving the cursor past the chunk it could not read', async () => {
    const cursor = HEAD - 25_000n;
    state.cursor = cursor.toString();
    state.logsFor = () => {
      state.getLogsFailures = 99; // the first chunk reads; the second and every retry of it fails
      return [];
    };
    const err = await scan();
    expect(err).toBeInstanceOf(Error);
    expect(state.ranges).toHaveLength(1);
    expect(state.cursor).toBe((cursor + 10_000n).toString()); // the first chunk is kept
  });

  it('does not drop a registration on a rate-limited read: the chunk fails and its cursor is not saved', async () => {
    const cursor = HEAD - 5_000n;
    state.cursor = cursor.toString();
    state.logsFor = () => registrations(1_000, 1);
    state.walletOf = () => '0x00000000000000000000000000000000000000bb';
    state.txCountFailures = 99;
    expect(await scan()).toBeInstanceOf(Error);
    expect(state.cursor).toBe(cursor.toString());
    expect(state.inserts).toHaveLength(0);

    // The next run reads the same chunk again and saves the candidate
    state.txCountFailures = 0;
    expect(await scan()).toBeUndefined();
    expect(state.inserts).toHaveLength(1);
    expect(state.cursor).toBe(HEAD.toString());
  });
});

describe('registry scout wallet reads', () => {
  it(`reads agent wallets ${WALLET_READS_PER_CALL} per eth_call and keeps only agents with a wallet and more than 5 txs`, async () => {
    state.cursor = (HEAD - 5_000n).toString();
    state.logsFor = () => registrations(1_000, 450);
    // Every 10th agent has a wallet set
    state.walletOf = (id) => (id % 10n === 0n ? `0x${id.toString(16).padStart(40, '0')}` : ZERO);
    expect(await scan()).toBeUndefined();
    expect(state.multicalls).toEqual([200, 200, 50]);
    expect(state.inserts).toHaveLength(45);
  });

  it('skips wallets with 5 transactions or fewer', async () => {
    state.cursor = (HEAD - 5_000n).toString();
    state.logsFor = () => registrations(1_000, 3);
    state.walletOf = () => '0x00000000000000000000000000000000000000bb';
    state.txCount = 5;
    expect(await scan()).toBeUndefined();
    expect(state.inserts).toHaveLength(0);
  });
});
