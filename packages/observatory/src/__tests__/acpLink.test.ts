import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type IORedis from 'ioredis';
import { createDb, type Database } from '@chainward/db';
import { ObservatoryService } from '../observatoryService.js';

// agent_registry.acp_agent_id holds acp_agent_data.acp_id. The agent page used
// to look it up as a Virtuals launchpad id (virtual_agent_id), so a page could
// show another agent's ACP revenue and jobs, and the economics list joined
// pages by registry_id, listing an agent once per matching page and once per
// stale ACP row.

const TEST_DB_URL = process.env.TEST_DB_URL;

const OWN = '0x1111111111111111111111111111111111111111';
const ARVOS = '0x2222222222222222222222222222222222222222';
const LUNA_NOW = '0xE7f4fF72122B0040eB31d6470D75cb2bFe4c32c5';
const LUNA_OLD = '0x134cB62033120baf7E6993204f182e98caf7da8D';
const LUNA_OPS = '0x3333333333333333333333333333333333333333';
const ETHY = '0xfc9f1fF5eC524759c1Dc8E0a6EBA6c22805b9d8B';
const ERC_DECOY = '0x4444444444444444444444444444444444444444';
const STALE_84 = '0x5555555555555555555555555555555555555555';
const MAY = '2026-05-20T00:00:00Z';

const noCache = { get: async () => null, setex: async () => 'OK' } as unknown as IORedis;

describe.skipIf(!TEST_DB_URL)('observatory ACP block and economics list', () => {
  const dbName = `obs_acp_link_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;
  let service: ObservatoryService;

  const page = async (wallet: string, slug: string, source: string, acpAgentId: number | null, registryId: string | null = null) => {
    await db.execute(sql`
      INSERT INTO agent_registry (chain, wallet_address, slug, agent_name, registry_source, registry_id, acp_agent_id,
        is_observatory, is_public)
      VALUES ('base', ${wallet}, ${slug}, ${slug}, ${source}, ${registryId}, ${acpAgentId}, true, true)
    `);
  };
  const acp = async (acpId: number, wallet: string, name: string, over: { vid?: number; jobs?: number; revenue?: number; synced?: string } = {}) => {
    await db.execute(sql`
      INSERT INTO acp_agent_data (acp_id, wallet_address, name, virtual_agent_id, successful_job_count, revenue, last_synced_at)
      VALUES (${acpId}, ${wallet}, ${name}, ${over.vid ?? null}, ${over.jobs ?? 0}, ${over.revenue ?? 0},
        ${over.synced ?? new Date().toISOString()})
    `);
  };

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());
    service = new ObservatoryService(db, noCache);

    // TimescaleDB's time_bucket, which the detail page's balance series uses.
    await db.execute(sql`
      CREATE FUNCTION time_bucket(bucket interval, ts timestamptz) RETURNS timestamptz
      LANGUAGE sql IMMUTABLE AS $$ SELECT date_bin(bucket, ts, TIMESTAMPTZ '2000-01-03') $$
    `);
    await db.execute(sql`
      CREATE TABLE agent_registry (
        id serial PRIMARY KEY,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        slug text NOT NULL,
        agent_name text,
        agent_framework text,
        twitter_handle text,
        project_url text,
        registry_source text NOT NULL,
        registry_id text,
        acp_agent_id integer,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        is_observatory boolean NOT NULL,
        is_public boolean NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE acp_agent_data (
        id serial PRIMARY KEY,
        acp_id integer NOT NULL,
        wallet_address text NOT NULL UNIQUE,
        name text,
        symbol text,
        role text,
        profile_pic text,
        has_graduated boolean,
        is_online boolean,
        virtual_agent_id integer,
        revenue numeric,
        gross_agentic_amount numeric,
        successful_job_count integer,
        success_rate numeric,
        unique_buyer_count integer,
        last_synced_at timestamptz NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE transactions (
        timestamp timestamptz NOT NULL,
        wallet_address text NOT NULL,
        tx_hash text NOT NULL,
        direction text NOT NULL,
        token_address text,
        token_symbol text,
        amount_usd numeric(20, 6),
        gas_cost_usd numeric(20, 6),
        tx_type text,
        status text NOT NULL
      )
    `);
    await db.execute(sql`
      CREATE TABLE daily_agent_health (
        agent_id integer, score integer, uptime_pct numeric, gas_efficiency numeric,
        failure_rate numeric, consistency numeric, date date
      )
    `);
    await db.execute(sql`
      CREATE TABLE balance_snapshots (
        timestamp timestamptz NOT NULL, wallet_address text NOT NULL, token_address text, balance_usd numeric
      )
    `);
    await db.execute(sql`
      CREATE TABLE acp_ecosystem_metrics (
        total_agdp numeric, total_revenue numeric, total_jobs integer, total_unique_wallets integer, captured_at timestamptz
      )
    `);

    // An erc8004 page (like agent-5dfd7e45) whose own ACP agent is acp_id
    // 35033; another agent, Arvos AI, has launchpad id 35033.
    await acp(35033, OWN, 'Own Agent', { jobs: 3, revenue: 10 });
    await acp(1130, ARVOS, 'Arvos AI', { vid: 35033, jobs: 9, revenue: 20 });
    await page(OWN, 'agent-11111111', 'erc8004', 35033, '62828');

    // Luna (acp_id 74) moved wallet; its row at the old wallet stopped syncing.
    await acp(74, LUNA_NOW, 'Luna', { vid: 68, jobs: 40160, revenue: 700385 });
    await acp(74, LUNA_OLD, 'Luna (May)', { vid: 68, jobs: 40160, revenue: 700385, synced: MAY });
    await page(LUNA_OLD, 'luna-134cb620', 'virtuals', 74, '74');
    await page(LUNA_NOW.toLowerCase(), 'luna', 'virtuals', 74, '68');
    await page(LUNA_OPS, 'luna-ops', 'virtuals', 74, '68');

    // Ethy AI (acp_id 84): two pages for one wallet (mixed case and lowercase),
    // stale rows that once had acp_id 84, and an erc8004 page whose token id
    // equals Ethy's launchpad id.
    await acp(84, ETHY, 'Ethy AI', { vid: 19520, jobs: 1139030, revenue: 572787 });
    await acp(84, STALE_84, 'TradeSafetyEngine', { vid: 48341, jobs: 5, revenue: 1, synced: MAY });
    await page(ETHY, 'ethy-ai-fc9f1ff5', 'virtuals', 84, '84');
    await page(ETHY.toLowerCase(), 'ethy-ai', 'virtuals', 84, '19520');
    await page(ERC_DECOY, 'agent-44444444', 'erc8004', 84, '19520');

    const recent = new Date(Date.now() - 86_400_000).toISOString();
    for (const [wallet, gas] of [[ETHY, '2.000000'], [ERC_DECOY, '500.000000']] as const) {
      await db.execute(sql`
        INSERT INTO transactions (timestamp, wallet_address, tx_hash, direction, token_symbol, amount_usd, gas_cost_usd, tx_type, status)
        VALUES (${recent}, ${wallet}, ${`0x${wallet.slice(2, 10)}`}, 'out', 'ETH', '0', ${gas}, 'transfer', 'confirmed')
      `);
    }
  });

  afterAll(async () => {
    if (db) await db.$client.end();
    if (admin) {
      await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
      await admin.$client.end();
    }
  });

  const acpName = async (slug: string) => (await service.getAgentDetail(slug))?.acp?.name ?? null;

  it("shows the page's own ACP agent, not the one whose launchpad id equals its acp_id", async () => {
    expect(await acpName('agent-11111111')).toBe('Own Agent');
  });

  it('shows the ACP row at the page wallet when the agent has rows at two wallets', async () => {
    expect(await acpName('luna-134cb620')).toBe('Luna (May)');
    expect(await acpName('luna')).toBe('Luna');
  });

  it('shows the latest synced ACP row on a page linked from another wallet', async () => {
    expect(await acpName('luna-ops')).toBe('Luna');
  });

  it('lists each ACP agent once, with one virtuals page at its ACP wallet', async () => {
    const { topAgents } = await service.getEconomics();

    expect(topAgents.map((a) => [a.name, a.obsWalletAddress])).toEqual([
      ['Luna', LUNA_NOW.toLowerCase()],
      ['Ethy AI', ETHY],
      ['Arvos AI', null],
      ['Own Agent', null],
    ]);
    // gas from Ethy's own page, not from the erc8004 page sharing its launchpad id
    expect(topAgents.find((a) => a.name === 'Ethy AI')?.gasCost30d).toBe(2);
  });
});
