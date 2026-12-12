import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '@chainward/db';

// The registry scout promotes busy ERC-8004 candidates to public observatory
// pages. It looked the wallet up by exact case and inserted a lowercase row
// with ON CONFLICT on the exact wallet, so a wallet already stored mixed-case
// got a second page; and it took agentSlug() as is, so a candidate named like
// another wallet's page failed its insert on every run.

vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => ({}) }));
vi.mock('../../lib/db.js', () => ({ getDb: () => { throw new Error('the test passes its own db'); } }));
vi.mock('../../lib/viem.js', () => ({ getBaseClient: () => ({}) }));
vi.mock('bullmq', () => ({ Queue: vi.fn(), Worker: vi.fn() }));

import { autoPromoteCandidates } from '../registryScout.js';
import { SYSTEM_USER_ID } from '../../lib/acpLinks.js';

const TEST_DB_URL = process.env.TEST_DB_URL;

const AXELROD = '0x999A1B6033998A05F7e37e4BD471038dF46624E1';
const OTHER_LUNA = '0x0D17710000000000000000000000000000000001';
const NEW_LUNA = '0xAbCdEf0000000000000000000000000000000074';

describe.skipIf(!TEST_DB_URL)('registry scout auto-promotion', () => {
  const dbName = `scout_promote_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;

  const page = async (wallet: string, slug: string, over: { pub?: boolean; obs?: boolean } = {}) => {
    await db.execute(sql`
      INSERT INTO agent_registry (chain, wallet_address, slug, agent_name, registry_source, user_id, is_public, is_observatory)
      VALUES ('base', ${wallet}, ${slug}, ${slug}, 'virtuals', ${SYSTEM_USER_ID}, ${over.pub ?? true}, ${over.obs ?? true})
    `);
  };
  const candidate = async (wallet: string, name: string, tokenId: number) => {
    await db.execute(sql`
      INSERT INTO observatory_candidates (chain, wallet_address, agent_name, registry_token_id, tx_count, status)
      VALUES ('base', ${wallet}, ${name}, ${tokenId}, 500, 'pending')
    `);
  };
  const rowsAt = async (wallet: string) =>
    (await db.execute(sql`
      SELECT wallet_address, slug, registry_source, is_public, is_observatory
      FROM agent_registry WHERE LOWER(wallet_address) = LOWER(${wallet}) ORDER BY id
    `)) as unknown as Array<{ wallet_address: string; slug: string; registry_source: string; is_public: boolean; is_observatory: boolean }>;
  const statuses = async () =>
    ((await db.execute(sql`SELECT status FROM observatory_candidates ORDER BY id`)) as unknown as Array<{ status: string }>).map(
      (r) => r.status,
    );

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());

    // agent_registry as production has it after migration 0028 (the columns these paths touch).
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
        user_id text NOT NULL,
        is_public boolean NOT NULL DEFAULT false,
        is_observatory boolean NOT NULL DEFAULT false,
        duplicate_of bigint REFERENCES agent_registry(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX idx_agent_registry_unique ON agent_registry (chain, wallet_address, user_id)`);
    await db.execute(sql`
      CREATE UNIQUE INDEX idx_agent_registry_chain_slug ON agent_registry (chain, slug)
      WHERE is_observatory = true AND is_public = true
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX idx_agent_registry_page_wallet ON agent_registry (chain, LOWER(wallet_address))
      WHERE is_observatory = true AND is_public = true
    `);
    await db.execute(sql`
      CREATE TABLE observatory_candidates (
        id bigserial PRIMARY KEY,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        agent_name text,
        registry_token_id integer,
        tx_count integer,
        status text NOT NULL,
        notes text,
        reviewed_at timestamptz
      )
    `);
  });

  afterAll(async () => {
    if (db) await db.$client.end();
    if (admin) {
      await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`));
      await admin.$client.end();
    }
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE agent_registry, observatory_candidates RESTART IDENTITY`);
  });

  it('publishes the existing mixed-case row of a wallet instead of adding a lowercase page', async () => {
    await page(AXELROD, 'axelrod', { pub: false, obs: false });
    await candidate(AXELROD.toLowerCase(), 'Axelrod', 8004);

    const result = await autoPromoteCandidates(db);

    expect(result).toEqual({ promoted: 1, failed: 0 });
    expect(await rowsAt(AXELROD)).toEqual([
      { wallet_address: AXELROD, slug: 'axelrod', registry_source: 'virtuals', is_public: true, is_observatory: true },
    ]);
    expect(await statuses()).toEqual(['approved']);
  });

  it('leaves a wallet whose page is stored mixed-case with that one page', async () => {
    await page(AXELROD, 'axelrod');
    await candidate(AXELROD.toLowerCase(), 'Axelrod', 8004);

    const result = await autoPromoteCandidates(db);

    expect(result).toEqual({ promoted: 1, failed: 0 });
    expect(await rowsAt(AXELROD)).toEqual([
      { wallet_address: AXELROD, slug: 'axelrod', registry_source: 'virtuals', is_public: true, is_observatory: true },
    ]);
  });

  it('gives a new page the wallet-suffixed slug when another wallet has the plain one', async () => {
    await page(OTHER_LUNA, 'luna');
    await candidate(NEW_LUNA, 'Luna', 74);

    const result = await autoPromoteCandidates(db);

    expect(result).toEqual({ promoted: 1, failed: 0 });
    expect(await rowsAt(NEW_LUNA)).toEqual([
      { wallet_address: NEW_LUNA.toLowerCase(), slug: 'luna-abcdef00', registry_source: 'erc8004', is_public: true, is_observatory: true },
    ]);
  });
});
