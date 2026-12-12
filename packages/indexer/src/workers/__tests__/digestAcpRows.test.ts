import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '@chainward/db';

// An ACP agent that moved wallet keeps a stale acp_agent_data row at the old
// one (same acp_id, last synced months ago). The weekly digest listed Luna
// first and second under Top Revenue, once per row. It also linked agents to
// observatory pages by registry_id, which on erc8004 pages is a token id.

const TEST_DB_URL = process.env.TEST_DB_URL;
const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => ({}) }));
vi.mock('../../lib/db.js', () => ({ getDb: () => state.db }));
vi.mock('bullmq', () => ({ Queue: vi.fn(), Worker: vi.fn() }));

import { buildLeaderboards } from '../digestGenerator.js';

const LUNA_NOW = '0xE7f4fF72122B0040eB31d6470D75cb2bFe4c32c5';
const LUNA_OLD = '0x134cB62033120baf7E6993204f182e98caf7da8D';
const ETHY = '0xfc9f1fF5eC524759c1Dc8E0a6EBA6c22805b9d8B';
const ERC_DECOY = '0x4444444444444444444444444444444444444444';
const WEEK = { start: '2026-11-30', end: '2026-12-07', prior: '2026-11-23' };

describe.skipIf(!TEST_DB_URL)('weekly digest leaderboards read one ACP row per agent', () => {
  const dbName = `digest_acp_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());
    state.db = db;

    await db.execute(sql`
      CREATE TABLE acp_agent_data (
        id serial PRIMARY KEY, acp_id integer NOT NULL, wallet_address text NOT NULL UNIQUE, name text,
        virtual_agent_id integer, revenue numeric, last_synced_at timestamptz NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE agent_registry (
        id serial PRIMARY KEY, wallet_address text NOT NULL, slug text NOT NULL, registry_source text NOT NULL,
        registry_id text, acp_agent_id integer, is_observatory boolean NOT NULL, is_public boolean NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE transactions (timestamp timestamptz NOT NULL, wallet_address text NOT NULL, gas_cost_usd numeric(20, 6))
    `);
    await db.execute(sql`
      CREATE TABLE acp_agent_snapshots (wallet_address text NOT NULL, week_start date NOT NULL, revenue numeric)
    `);

    await db.execute(sql`
      INSERT INTO acp_agent_data (acp_id, wallet_address, name, virtual_agent_id, revenue, last_synced_at) VALUES
        (74, ${LUNA_NOW}, 'Luna', 68, 700385.34, '2026-12-11T18:00:00Z'),
        (74, ${LUNA_OLD}, 'Luna', 68, 700385.34, '2026-05-20T12:00:00Z'),
        (84, ${ETHY}, 'Ethy AI', 19520, 572787.33, '2026-12-11T18:00:00Z')
    `);
    await db.execute(sql`
      INSERT INTO agent_registry (wallet_address, slug, registry_source, registry_id, acp_agent_id, is_observatory, is_public) VALUES
        (${LUNA_OLD}, 'luna-134cb620', 'virtuals', '74', 74, true, true),
        (${LUNA_NOW.toLowerCase()}, 'luna', 'virtuals', '68', 74, true, true),
        (${ERC_DECOY}, 'agent-44444444', 'erc8004', '19520', NULL, true, true),
        (${ETHY}, 'ethy-ai', 'virtuals', '19520', 84, true, true)
    `);
    // gas in the digest week: Ethy's own page, and an erc8004 page whose token id equals Ethy's launchpad id
    await db.execute(sql`
      INSERT INTO transactions (timestamp, wallet_address, gas_cost_usd) VALUES
        ('2026-12-01T00:00:00Z', ${ETHY}, 2), ('2026-12-01T00:00:00Z', ${ERC_DECOY}, 500)
    `);
  });

  afterAll(async () => {
    if (db) await db.$client.end();
    if (admin) {
      await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
      await admin.$client.end();
    }
  });

  it('lists Luna once under Top Revenue, with the page at her current wallet', async () => {
    const { mostProfitable } = await buildLeaderboards(WEEK.start, WEEK.end, WEEK.prior);

    expect(mostProfitable.map((e) => [e.name, e.walletAddress, e.slug])).toEqual([
      ['Luna', LUNA_NOW, 'luna'],
      ['Ethy AI', ETHY, 'ethy-ai'],
    ]);
  });

  it("takes an agent's gas from its own page, not from an erc8004 page sharing its launchpad id", async () => {
    const { mostProfitable, mostEfficient } = await buildLeaderboards(WEEK.start, WEEK.end, WEEK.prior);

    expect(mostProfitable.find((e) => e.name === 'Ethy AI')?.gasCost).toBe(2);
    expect(mostEfficient.map((e) => [e.name, e.gasCost])).toEqual([['Ethy AI', 2]]);
  });
});
