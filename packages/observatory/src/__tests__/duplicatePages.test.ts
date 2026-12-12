import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type IORedis from 'ioredis';
import { createDb, type Database } from '@chainward/db';
import { ObservatoryService } from '../observatoryService.js';

// Five wallets had two public /base pages each: a mixed-case row with the
// wallet-suffixed slug (araistotle-0b6a786e) and a lowercase row with the
// plain one (araistotle). The indexer wrote each transaction and balance
// snapshot once per spelling, and both pages read by LOWER(wallet), so each
// listed every transaction twice and showed twice the balance. Migration 0028
// keeps the lowercase page, retires the other (hidden, duplicate_of, its slugs
// redirected) and deletes the exact copies.

const TEST_DB_URL = process.env.TEST_DB_URL;
// Production keeps transactions and balance_snapshots in TimescaleDB
// hypertables, most chunks compressed, and DML on compressed chunks behaves
// differently (a subquery on the same hypertable inside a DELETE does not see
// compressed rows). CI's postgres:16 has no TimescaleDB: point TEST_TSDB_URL at
// a timescale/timescaledb server to run the suite on compressed chunks too.
const TEST_TSDB_URL = process.env.TEST_TSDB_URL;

const MODES = [
  { name: 'plain Postgres', url: TEST_DB_URL, timescale: false },
  { name: 'TimescaleDB, compressed chunks', url: TEST_TSDB_URL, timescale: true },
];

const MIGRATION = readFileSync(
  new URL('../../../db/src/migrations/0028_one_page_per_wallet.sql', import.meta.url),
  'utf8',
);

const SYSTEM = '00000000-0000-0000-0000-000000000000';
const ARAI = '0x0B6a786ECB21a4f668548b09CaCf8deC4c0956fD';
const GLORIA = '0x1e895E004049CCc630956163391ED4fcF89Eeb0D';
const LUNA = '0xE7f4fF72122B0040eB31d6470D75cb2bFe4c32c5';
const STRANGER = '0x5555555555555555555555555555555555555555';
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;

const noCache = { get: async () => null, setex: async () => 'OK' } as unknown as IORedis;

for (const mode of MODES) describe.skipIf(!mode.url)(`migration 0028: one observatory page per wallet (${mode.name})`, () => {
  const dbName = `obs_dup_pages_${mode.timescale ? 'tsdb_' : ''}${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;
  let service: ObservatoryService;

  const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as T[];

  const page = async (id: number, wallet: string, slug: string, over: { user?: string; pub?: boolean } = {}) => {
    await db.execute(sql`
      INSERT INTO agent_registry (id, chain, wallet_address, slug, agent_name, registry_source, user_id, is_public, is_observatory)
      VALUES (${id}, 'base', ${wallet}, ${slug}, ${slug}, 'virtuals', ${over.user ?? SYSTEM}, ${over.pub ?? true}, ${over.pub ?? true})
    `);
  };
  const tx = async (wallet: string, n: number, daysAgo: number) => {
    await db.execute(sql`
      INSERT INTO transactions (timestamp, chain, tx_hash, block_number, wallet_address, direction, counterparty,
        token_address, token_symbol, amount_raw, amount_usd, gas_cost_usd, tx_type, status)
      VALUES (date_trunc('second', NOW()) - make_interval(days => ${daysAgo}), 'base', ${hash(n)}, ${1000 + n},
        ${wallet}, 'in', ${STRANGER}, NULL, 'ETH', 1000, 3, 0, 'transfer', 'confirmed')
    `);
  };
  /** A $10 ETH snapshot at this hour (UTC) of yesterday, so a day's snapshots share one bucket. */
  const snapshot = async (wallet: string, hour: number) => {
    const now = new Date();
    const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, hour)).toISOString();
    await db.execute(sql`
      INSERT INTO balance_snapshots (timestamp, chain, wallet_address, token_address, token_symbol, balance_raw, balance_usd)
      VALUES (${at}, 'base', ${wallet}, NULL, 'ETH', 5, 10)
    `);
  };

  // As the runner does it (psql -f): the file's own BEGIN/COMMIT on one connection.
  const migrate = async () => {
    const conn = await db.$client.reserve();
    try {
      await conn.unsafe(MIGRATION);
    } finally {
      conn.release();
    }
  };

  const state = async () => ({
    registry: await rows(sql`
      SELECT id, wallet_address, slug, is_public, is_observatory, duplicate_of FROM agent_registry ORDER BY id`),
    redirects: await rows(sql`SELECT old_slug, agent_id FROM agent_slug_redirects ORDER BY old_slug`),
    txs: await rows(sql`SELECT wallet_address, tx_hash FROM transactions ORDER BY wallet_address, tx_hash`),
    snapshots: await rows(sql`SELECT wallet_address, timestamp FROM balance_snapshots ORDER BY wallet_address, timestamp`),
    health: await rows(sql`SELECT agent_id, COUNT(*)::int AS days FROM daily_agent_health GROUP BY 1 ORDER BY 1`),
  });

  beforeAll(async () => {
    admin = createDb(mode.url!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(mode.url!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());
    service = new ObservatoryService(db, noCache);

    if (mode.timescale) {
      await db.execute(sql`CREATE EXTENSION IF NOT EXISTS timescaledb`);
    } else {
      // TimescaleDB's time_bucket, which the detail page's balance series uses.
      await db.execute(sql`
        CREATE FUNCTION time_bucket(bucket interval, ts timestamptz) RETURNS timestamptz
        LANGUAGE sql IMMUTABLE AS $$ SELECT date_bin(bucket, ts, TIMESTAMPTZ '2000-01-03') $$
      `);
    }
  });

  beforeEach(async () => {
    // The production tables the migration and the page touch, as they are before 0028.
    await db.execute(sql`DROP TABLE IF EXISTS daily_agent_health, agent_slug_redirects, agent_registry, transactions, balance_snapshots`);
    await db.execute(sql`
      CREATE TABLE agent_registry (
        id bigserial PRIMARY KEY,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        slug text NOT NULL,
        agent_name text,
        agent_framework text,
        twitter_handle text,
        project_url text,
        registry_source text NOT NULL DEFAULT 'manual',
        registry_id text,
        acp_agent_id integer,
        user_id text NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        is_public boolean NOT NULL DEFAULT false,
        is_observatory boolean NOT NULL DEFAULT false
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX idx_agent_registry_unique ON agent_registry (chain, wallet_address, user_id)`);
    await db.execute(sql`
      CREATE UNIQUE INDEX idx_agent_registry_chain_slug ON agent_registry (chain, slug)
      WHERE is_observatory = true AND is_public = true
    `);
    await db.execute(sql`
      CREATE TABLE agent_slug_redirects (
        chain text NOT NULL,
        old_slug text NOT NULL,
        agent_id bigint NOT NULL REFERENCES agent_registry(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (chain, old_slug)
      )
    `);
    await db.execute(sql`
      CREATE TABLE daily_agent_health (
        agent_id bigint NOT NULL REFERENCES agent_registry(id) ON DELETE CASCADE,
        date date NOT NULL,
        score smallint NOT NULL,
        uptime_pct numeric(5, 2) NOT NULL DEFAULT 0,
        gas_efficiency numeric(5, 2) NOT NULL DEFAULT 0,
        failure_rate numeric(5, 2) NOT NULL DEFAULT 0,
        consistency numeric(5, 2) NOT NULL DEFAULT 0,
        PRIMARY KEY (agent_id, date)
      )
    `);
    await db.execute(sql`
      CREATE TABLE transactions (
        timestamp timestamptz NOT NULL,
        chain text NOT NULL,
        tx_hash text NOT NULL,
        block_number bigint NOT NULL,
        wallet_address text NOT NULL,
        direction text NOT NULL,
        counterparty text,
        token_address text,
        token_symbol text,
        amount_raw numeric(78, 0),
        amount_usd numeric(20, 6),
        gas_cost_usd numeric(20, 6),
        tx_type text,
        method_id text,
        contract_address text,
        status text NOT NULL DEFAULT 'confirmed'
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
        balance_usd numeric(20, 6)
      )
    `);
    if (mode.timescale) {
      // As production: one-day chunks, segmented by wallet (05_schema of the proof).
      await db.execute(sql`SELECT create_hypertable('transactions', 'timestamp', chunk_time_interval => INTERVAL '1 day')`);
      await db.execute(sql`
        ALTER TABLE transactions SET (timescaledb.compress,
          timescaledb.compress_segmentby = 'wallet_address, chain', timescaledb.compress_orderby = 'timestamp DESC')
      `);
      await db.execute(sql`SELECT create_hypertable('balance_snapshots', 'timestamp', chunk_time_interval => INTERVAL '1 day')`);
      await db.execute(sql`
        ALTER TABLE balance_snapshots SET (timescaledb.compress,
          timescaledb.compress_segmentby = 'wallet_address, chain, token_address', timescaledb.compress_orderby = 'timestamp DESC')
      `);
    }

    // ArAIstotle as on production: the mixed-case row (older, suffixed slug,
    // the redirect from its 0025 slug) and the lowercase one (plain slug).
    await page(1, ARAI, 'araistotle-0b6a786e');
    await page(2, ARAI.toLowerCase(), 'araistotle');
    await db.execute(sql`INSERT INTO agent_slug_redirects (chain, old_slug, agent_id) VALUES ('base', 'r-stotle', 1)`);
    // Gloria likewise, and a user's private agent at Gloria's mixed-case spelling.
    await page(3, GLORIA, 'gloria-1e895e00');
    await page(4, GLORIA.toLowerCase(), 'gloria');
    await page(5, GLORIA, 'my-gloria', { user: 'user-1', pub: false });
    await db.execute(sql`INSERT INTO agent_slug_redirects (chain, old_slug, agent_id) VALUES ('base', 'loria', 3)`);
    // A wallet with one mixed-case page and nothing else.
    await page(6, LUNA, 'luna');
    await db.execute(sql`SELECT setval('agent_registry_id_seq', 6)`);

    for (const id of [1, 2, 3, 4]) {
      await db.execute(sql`
        INSERT INTO daily_agent_health (agent_id, date, score)
        VALUES (${id}, CURRENT_DATE - 1, 38), (${id}, CURRENT_DATE - 2, 38)
      `);
    }

    // Each transaction and snapshot stored once per spelling; tx 3 only under
    // the mixed case (it predates the second page).
    for (const wallet of [ARAI, ARAI.toLowerCase()]) {
      await tx(wallet, 1, 2);
      await tx(wallet, 2, 3);
      await snapshot(wallet, 6);
      await snapshot(wallet, 7);
    }
    await tx(ARAI, 3, 40);
    for (const wallet of [GLORIA, GLORIA.toLowerCase()]) await tx(wallet, 4, 2);
    await tx(LUNA, 5, 2);

    if (mode.timescale) {
      // Every row is at least a day old: compress every chunk, as the policies have on production.
      await db.execute(sql`SELECT compress_chunk(c) FROM show_chunks('transactions') c`);
      await db.execute(sql`SELECT compress_chunk(c) FROM show_chunks('balance_snapshots') c`);
    }
  });

  afterAll(async () => {
    if (db) await db.$client.end();
    if (admin) {
      await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
      await admin.$client.end();
    }
  });

  const pageTxHashes = async (slug: string) => (await service.getAgentDetail(slug, { force: true }))?.transactions.map((t) => t.txHash);

  it('starts as production does: the plain page lists each transaction twice and shows twice the balance', async () => {
    if (mode.timescale) {
      expect(await rows(sql`
        SELECT hypertable_name, COUNT(*)::int AS chunks, COUNT(*) FILTER (WHERE is_compressed)::int AS compressed
        FROM timescaledb_information.chunks GROUP BY 1 ORDER BY 1`)).toEqual([
        { hypertable_name: 'balance_snapshots', chunks: 1, compressed: 1 },
        { hypertable_name: 'transactions', chunks: 3, compressed: 3 },
      ]);
    }
    expect(await pageTxHashes('araistotle')).toEqual([hash(1), hash(1), hash(2), hash(2), hash(3)]);
    const before = await service.getAgentDetail('araistotle', { force: true });
    expect(before?.balanceSeries.map((p) => p.balanceUsd)).toEqual([20]);
  });

  it('keeps the lowercase page and retires the other: hidden, marked, nothing deleted from agent_registry', async () => {
    await migrate();

    expect((await state()).registry).toEqual([
      { id: '1', wallet_address: ARAI, slug: 'araistotle-0b6a786e', is_public: false, is_observatory: false, duplicate_of: '2' },
      { id: '2', wallet_address: ARAI.toLowerCase(), slug: 'araistotle', is_public: true, is_observatory: true, duplicate_of: null },
      { id: '3', wallet_address: GLORIA, slug: 'gloria-1e895e00', is_public: false, is_observatory: false, duplicate_of: '4' },
      { id: '4', wallet_address: GLORIA.toLowerCase(), slug: 'gloria', is_public: true, is_observatory: true, duplicate_of: null },
      { id: '5', wallet_address: GLORIA, slug: 'my-gloria', is_public: false, is_observatory: false, duplicate_of: null },
      { id: '6', wallet_address: LUNA, slug: 'luna', is_public: true, is_observatory: true, duplicate_of: null },
    ]);
    // Health history stays with both rows.
    expect((await state()).health).toEqual([
      { agent_id: '1', days: 2 }, { agent_id: '2', days: 2 }, { agent_id: '3', days: 2 }, { agent_id: '4', days: 2 },
    ]);
  });

  it('sends the retired slug and the old slug that pointed at it to the kept page', async () => {
    await migrate();

    expect((await state()).redirects).toEqual([
      { old_slug: 'araistotle-0b6a786e', agent_id: '2' },
      { old_slug: 'gloria-1e895e00', agent_id: '4' },
      { old_slug: 'loria', agent_id: '4' },
      { old_slug: 'r-stotle', agent_id: '2' },
    ]);
    expect(await service.getAgentDetail('araistotle-0b6a786e', { force: true })).toBeNull();
    expect(await service.getSlugRedirect('araistotle-0b6a786e')).toBe('araistotle');
    expect(await service.getSlugRedirect('r-stotle')).toBe('araistotle');
    expect(await service.getSlugRedirect('gloria-1e895e00')).toBe('gloria');
    expect(await service.getSlugRedirect('araistotle')).toBeNull();
  });

  it('deletes the copies, so the page lists each transaction once and shows the balance once', async () => {
    await migrate();

    expect(await pageTxHashes('araistotle')).toEqual([hash(1), hash(2), hash(3)]);
    const after = await service.getAgentDetail('araistotle', { force: true });
    expect(after?.balanceSeries.map((p) => p.balanceUsd)).toEqual([10]);
    // The row with no twin stays under the mixed case; the copies are gone.
    const txs = (await state()).txs as Array<{ wallet_address: string; tx_hash: string }>;
    expect(txs.filter((t) => t.wallet_address === ARAI).map((t) => t.tx_hash)).toEqual([hash(3)]);
  });

  it("keeps rows under a spelling a user's own agent still uses", async () => {
    await migrate();

    const txs = (await state()).txs as Array<{ wallet_address: string; tx_hash: string }>;
    expect(txs.filter((t) => t.wallet_address === GLORIA)).toEqual([{ wallet_address: GLORIA, tx_hash: hash(4) }]);
  });

  it('changes nothing when run again', async () => {
    await migrate();
    const once = await state();

    await migrate();

    expect(await state()).toEqual(once);
  });

  it('refuses a second public page for a wallet in another letter case', async () => {
    await migrate();

    await expect(
      db.$client`
        INSERT INTO agent_registry (chain, wallet_address, slug, registry_source, user_id, is_public, is_observatory)
        VALUES ('base', ${LUNA.toLowerCase()}, 'luna-again', 'virtuals', ${SYSTEM}, true, true)
      `,
    ).rejects.toThrow(/idx_agent_registry_page_wallet/);
  });
});
