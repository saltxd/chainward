import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '@chainward/db';
import type { TransactionInsert } from '../../lib/transactionStore.js';

// A wallet stored in agent_registry under two spellings (mixed case and
// lowercase) had every transaction and balance snapshot written twice, once
// per spelling, and its page (read by LOWER(wallet)) listed each transaction
// twice and showed twice the balance. Migration 0028 retires the second row
// (hidden, duplicate_of = the page); the webhook and the balance poller must
// then leave it out. agent_registry is real Postgres; the chain is faked.

const state = vi.hoisted(() => ({
  db: null as unknown,
  legs: [] as TransactionInsert[],
  processors: {} as Record<string, (job: { data: Record<string, unknown> }) => Promise<unknown>>,
}));

const client = {
  getTransactionReceipt: vi.fn(),
  getTransaction: vi.fn(),
  getBlock: vi.fn(),
  multicall: vi.fn(async ({ contracts }: { contracts: unknown[] }) =>
    contracts.map(() => ({ status: 'success', result: 10n ** 18n }))),
};

vi.mock('bullmq', () => ({
  Queue: class {},
  Worker: class {
    constructor(name: string, processor: (job: { data: Record<string, unknown> }) => Promise<unknown>) {
      state.processors[name] = processor;
    }
    on() {
      return this;
    }
  },
}));
vi.mock('../../lib/queue.js', () => ({
  createQueue: () => ({ add: async () => undefined, close: async () => undefined }),
  syncSchedules: vi.fn(),
}));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => ({ get: async () => null, setex: async () => 'OK' }) }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../../lib/db.js', () => ({ getDb: () => state.db }));
vi.mock('../../lib/transactionStore.js', () => ({
  storeTransaction: vi.fn(async (_db: unknown, tx: TransactionInsert) => {
    state.legs.push(tx);
    return { inserted: true, ingestedAt: new Date() };
  }),
}));
vi.mock('../../lib/rateLimiter.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/rateLimiter.js')>()),
  isAddressPaused: vi.fn(async () => false),
  recordAndCheck: vi.fn(async () => false),
}));
vi.mock('../../lib/viem.js', () => ({ getBaseClient: () => client }));
vi.mock('../../processors/tokenResolver.js', () => ({ resolveToken: vi.fn(async () => ({ symbol: 'USDC' })) }));
vi.mock('../../processors/protocolResolver.js', () => ({ resolveProtocol: vi.fn(async () => null) }));
vi.mock('../../processors/priceResolver.js', () => ({
  getEthPrice: vi.fn(async () => 3000),
  getTokenUsdPrice: vi.fn(async () => 1),
  getUsdPrices: vi.fn(async () => new Map([['ETH', 3000]])),
}));
vi.mock('../../processors/agentResolver.js', () => ({ resolveAgentByAddress: vi.fn(async () => null) }));
vi.mock('../backfill.js', () => ({ backfillAgent: vi.fn() }));
vi.mock('../transferBackfill.js', () => ({ alchemyBackfillAvailable: () => false, backfillWalletViaTransfers: vi.fn() }));

import { handleWebhookTx } from '../baseIndexer.js';
import { createBalancePollerWorker } from '../balancePoller.js';

const TEST_DB_URL = process.env.TEST_DB_URL;

const SYSTEM = '00000000-0000-0000-0000-000000000000';
const AXELROD = '0x999A1B6033998A05F7e37e4BD471038dF46624E1';
const USER_WALLET = '0x7777777777777777777777777777777777777777';
const STRANGER = '0x5555555555555555555555555555555555555555';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

describe.skipIf(!TEST_DB_URL)('a row retired as a duplicate page is not indexed', () => {
  const dbName = `retired_ingest_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;

  const snapshotWallets = async () =>
    ((await db.execute(sql`SELECT DISTINCT wallet_address FROM balance_snapshots ORDER BY 1`)) as unknown as Array<{
      wallet_address: string;
    }>).map((r) => r.wallet_address);

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());
    state.db = db;

    // Every column of the Drizzle schema: the balance poller selects them all.
    await db.execute(sql`
      CREATE TABLE agent_registry (
        id bigserial PRIMARY KEY,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        slug text NOT NULL,
        agent_name text,
        agent_framework text,
        registry_source text NOT NULL DEFAULT 'manual',
        registry_id text,
        is_safe boolean NOT NULL DEFAULT false,
        safe_modules text[],
        confidence real NOT NULL DEFAULT 1.0,
        tags text[],
        project_url text,
        twitter_handle text,
        agent_type text,
        classification_source text DEFAULT 'auto',
        is_public boolean NOT NULL DEFAULT false,
        is_observatory boolean NOT NULL DEFAULT false,
        acp_agent_id integer,
        duplicate_of bigint REFERENCES agent_registry(id) ON DELETE SET NULL,
        user_id text NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`
      CREATE TABLE balance_snapshots (
        timestamp timestamptz NOT NULL,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        token_address text,
        token_symbol text,
        balance_raw numeric(78, 0),
        balance_usd numeric(20, 6),
        snapshot_type text NOT NULL DEFAULT 'periodic',
        ingested_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    // Axelrod after migration 0028: the lowercase page, the mixed-case row retired.
    await db.execute(sql`
      INSERT INTO agent_registry (chain, wallet_address, slug, user_id, is_public, is_observatory, duplicate_of) VALUES
        ('base', ${AXELROD.toLowerCase()}, 'axelrod', ${SYSTEM}, true, true, NULL),
        ('base', ${AXELROD}, 'axelrod-999a1b60', ${SYSTEM}, false, false, 1),
        ('base', ${USER_WALLET}, 'my-agent', 'user-1', false, false, NULL)
    `);

    createBalancePollerWorker();
  });

  afterAll(async () => {
    if (db) await db.$client.end();
    if (admin) {
      await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
      await admin.$client.end();
    }
  });

  beforeEach(async () => {
    state.legs.length = 0;
    await db.execute(sql`TRUNCATE balance_snapshots`);
    client.getTransaction.mockResolvedValue({ input: '0x', to: USDC });
    client.getTransactionReceipt.mockResolvedValue({
      blockNumber: 100n, from: STRANGER, gasUsed: 46_000n, effectiveGasPrice: 5_000_000n, status: 'success', logs: [],
    });
    client.getBlock.mockResolvedValue({ timestamp: 1_700_000_000n });
  });

  it('stores a payment to the wallet once, under the page spelling', async () => {
    await handleWebhookTx({
      data: {
        type: 'webhook',
        txHash: `0x${'ab'.repeat(32)}`,
        blockNumber: 100,
        fromAddress: STRANGER,
        toAddress: AXELROD,
        value: 12.5,
        asset: 'USDC',
        category: 'token',
        rawContract: { rawValue: '0xbebc20', address: USDC, decimals: 6 },
      } as Parameters<typeof handleWebhookTx>[0]['data'],
      attemptsStarted: 1,
      timestamp: Date.now(),
    });

    expect(state.legs.map((l) => [l.walletAddress, l.direction])).toEqual([[AXELROD.toLowerCase(), 'in']]);
  });

  it("polls a user's agent but not the retired row in the user balance poll", async () => {
    await state.processors['balance-poll']!({ data: { type: 'poll' } });

    expect(await snapshotWallets()).toEqual([USER_WALLET]);
  });

  it('polls the page once in the observatory balance poll', async () => {
    await state.processors['balance-poll']!({ data: { type: 'poll-observatory' } });

    expect(await snapshotWallets()).toEqual([AXELROD.toLowerCase()]);
  });
});
