import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '@chainward/db';
import { SYSTEM_USER_ID, bridgeAcpToObservatory, matchWallets } from '../acpLinks.js';

// agent_registry.acp_agent_id holds acp_agent_data.acp_id. The observatory
// bridge used to write the Virtuals launchpad id there, the matcher linked
// erc8004 rows by ERC-8004 token id, and the bridge looked up wallets by exact
// case, so a mixed-case row made every sync fail or insert a duplicate page.

const TEST_DB_URL = process.env.TEST_DB_URL;

const MIGRATION = readFileSync(
  new URL('../../../../db/src/migrations/0027_acp_agent_id_is_acp_id.sql', import.meta.url),
  'utf8',
);

const w = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;

// Mixed-case wallets, as Virtuals reports them.
const LUNA = '0xAbCdEf0000000000000000000000000000000074';
const LUNA_NOW = '0xE7f4fF0000000000000000000000000000000074';
const OTHER_LUNA = '0x0D17710000000000000000000000000000000001';
const DEGEN = '0xDf15aF9E00000000000000000000000000000928';
const OTHER_DEGEN = '0xCd1bAf2B00000000000000000000000000000001';
const ETHY = '0xFc9f1fF500000000000000000000000000000084';
const FRESH = '0x5000000000000000000000000000000000000500';
const ERC_PLAIN = '0x8004000000000000000000000000000000000001';
const ERC_STALE = '0x8004000000000000000000000000000000000002';
const ERC_AT_ACP = '0x8004000000000000000000000000000000000300';
const ERC_OWNER = '0x8004000000000000000000000000000000000301';
const VIRT_OPS = '0x1952000000000000000000000000000000000001';
const MAY = '2026-05-20T00:00:00Z';
const NOW = '2026-12-11T00:00:00Z';

interface RegistryRow {
  wallet: string;
  slug: string;
  source: string;
  registryId?: string | null;
  acpAgentId?: number | null;
  name?: string | null;
  observatory?: boolean;
}

interface AcpRow {
  acpId: number;
  wallet: string;
  name: string;
  virtualAgentId?: number | null;
  owner?: string | null;
  graduated?: boolean;
  syncedAt?: string;
}

describe.skipIf(!TEST_DB_URL)('ACP links: one meaning for acp_agent_id', () => {
  const dbName = `acp_links_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;

  const addRegistry = async (r: RegistryRow) => {
    await db.execute(sql`
      INSERT INTO agent_registry (chain, wallet_address, slug, agent_name, registry_source, registry_id,
        acp_agent_id, user_id, is_public, is_observatory)
      VALUES ('base', ${r.wallet}, ${r.slug}, ${r.name ?? null}, ${r.source}, ${r.registryId ?? null},
        ${r.acpAgentId ?? null}, ${SYSTEM_USER_ID}, true, ${r.observatory ?? true})
    `);
  };
  const addAcp = async (a: AcpRow) => {
    await db.execute(sql`
      INSERT INTO acp_agent_data (acp_id, wallet_address, owner_address, name, virtual_agent_id, has_graduated, last_synced_at)
      VALUES (${a.acpId}, ${a.wallet}, ${a.owner ?? null}, ${a.name}, ${a.virtualAgentId ?? null},
        ${a.graduated ?? false}, ${a.syncedAt ?? NOW})
    `);
  };
  const rowsAt = async (wallet: string) =>
    (await db.execute(sql`
      SELECT wallet_address, slug, acp_agent_id, registry_source, agent_name
      FROM agent_registry WHERE LOWER(wallet_address) = LOWER(${wallet}) ORDER BY id
    `)) as unknown as Array<{ wallet_address: string; slug: string; acp_agent_id: number | null; registry_source: string; agent_name: string | null }>;
  const linkOf = async (wallet: string) => (await rowsAt(wallet)).map((r) => r.acp_agent_id);
  const registryCount = async () =>
    Number(((await db.execute(sql`SELECT COUNT(*)::int AS n FROM agent_registry`)) as unknown as Array<{ n: number }>)[0]!.n);

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());

    // The production columns these paths touch, with its two unique indexes.
    await db.execute(sql`
      CREATE TABLE agent_registry (
        id bigserial PRIMARY KEY,
        chain text NOT NULL,
        wallet_address text NOT NULL,
        agent_name text,
        agent_framework text,
        registry_source text NOT NULL DEFAULT 'manual',
        registry_id text,
        user_id text NOT NULL,
        twitter_handle text,
        is_public boolean NOT NULL DEFAULT false,
        is_observatory boolean NOT NULL DEFAULT false,
        acp_agent_id integer,
        slug text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE UNIQUE INDEX idx_agent_registry_unique ON agent_registry (chain, wallet_address, user_id)`);
    await db.execute(sql`
      CREATE UNIQUE INDEX idx_agent_registry_chain_slug ON agent_registry (chain, slug)
      WHERE is_observatory = true AND is_public = true
    `);
    await db.execute(sql`
      CREATE TABLE acp_agent_data (
        id bigserial PRIMARY KEY,
        acp_id integer NOT NULL,
        wallet_address text NOT NULL UNIQUE,
        owner_address text,
        name text,
        virtual_agent_id integer,
        twitter_handle text,
        has_graduated boolean,
        last_synced_at timestamptz NOT NULL DEFAULT now()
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
    await db.execute(sql`TRUNCATE agent_registry, acp_agent_data RESTART IDENTITY`);
  });

  describe('observatory bridge', () => {
    it('updates a mixed-case row for the wallet instead of failing on its slug', async () => {
      // Like Luna: 'luna' belongs to another wallet, this wallet's row is stored mixed-case.
      await addRegistry({ wallet: OTHER_LUNA, slug: 'luna', source: 'virtuals', name: 'Luna' });
      await addRegistry({ wallet: LUNA, slug: 'luna-abcdef00', source: 'virtuals', registryId: '68', acpAgentId: 68, name: 'Luna' });
      await addAcp({ acpId: 74, wallet: LUNA, name: 'Luna', virtualAgentId: 68, graduated: true, syncedAt: MAY });

      const result = await bridgeAcpToObservatory(db);

      expect(result).toMatchObject({ inserted: 0, updated: 1, failed: 0 });
      expect(await rowsAt(LUNA)).toEqual([
        { wallet_address: LUNA, slug: 'luna-abcdef00', acp_agent_id: 74, registry_source: 'virtuals', agent_name: 'Luna' },
      ]);
    });

    it('updates both rows of a wallet stored in two letter cases and adds none', async () => {
      await addRegistry({ wallet: ETHY, slug: 'ethy-ai-fc9f1ff5', source: 'virtuals', registryId: '84', acpAgentId: 84 });
      await addRegistry({ wallet: ETHY.toLowerCase(), slug: 'ethy-ai', source: 'virtuals', registryId: '19520', acpAgentId: 19520 });
      await addAcp({ acpId: 84, wallet: ETHY, name: 'Ethy AI', virtualAgentId: 19520, graduated: true });

      const result = await bridgeAcpToObservatory(db);

      expect(result).toMatchObject({ inserted: 0, updated: 1, failed: 0 });
      expect(await linkOf(ETHY)).toEqual([84, 84]);
      expect(await registryCount()).toBe(2);
    });

    it('writes the acp_id, not the launchpad id, on an existing lowercase row', async () => {
      await addRegistry({ wallet: FRESH, slug: 'fresh-agent', source: 'virtuals', registryId: '4242', acpAgentId: 4242 });
      await addAcp({ acpId: 500, wallet: FRESH, name: 'Fresh Agent', virtualAgentId: 4242, graduated: true });

      await bridgeAcpToObservatory(db);

      expect(await linkOf(FRESH)).toEqual([500]);
    });

    it('inserts a new page with the wallet-suffixed slug when another wallet has the plain one', async () => {
      // Like DegenAI: no row for its wallet, and 'degenai' belongs to another wallet.
      await addRegistry({ wallet: OTHER_DEGEN, slug: 'degenai', source: 'virtuals', name: 'DegenAI' });
      await addAcp({ acpId: 928, wallet: DEGEN, name: 'DegenAI', virtualAgentId: 9280, graduated: true });

      const result = await bridgeAcpToObservatory(db);

      expect(result).toMatchObject({ inserted: 1, updated: 0, failed: 0 });
      expect(await rowsAt(DEGEN)).toEqual([
        { wallet_address: DEGEN.toLowerCase(), slug: 'degenai-df15af9e', acp_agent_id: 928, registry_source: 'virtuals', agent_name: 'DegenAI' },
      ]);
    });

    it('inserts a new page with the plain slug when it is free, and leaves non-graduates out', async () => {
      await addAcp({ acpId: 500, wallet: FRESH, name: 'Fresh Agent', graduated: true });
      await addAcp({ acpId: 501, wallet: w(501), name: 'Not Graduated', graduated: false });

      const result = await bridgeAcpToObservatory(db);

      expect(result).toMatchObject({ inserted: 1, failed: 0 });
      expect(await rowsAt(FRESH)).toEqual([
        { wallet_address: FRESH, slug: 'fresh-agent', acp_agent_id: 500, registry_source: 'virtuals', agent_name: 'Fresh Agent' },
      ]);
      expect(await rowsAt(w(501))).toEqual([]);
    });

    it('adds nothing on a second run', async () => {
      await addRegistry({ wallet: OTHER_DEGEN, slug: 'degenai', source: 'virtuals' });
      await addRegistry({ wallet: LUNA, slug: 'luna-abcdef00', source: 'virtuals' });
      await addAcp({ acpId: 928, wallet: DEGEN, name: 'DegenAI', graduated: true });
      await addAcp({ acpId: 74, wallet: LUNA, name: 'Luna', graduated: true });

      await bridgeAcpToObservatory(db);
      const before = await registryCount();
      const again = await bridgeAcpToObservatory(db);

      expect(again).toMatchObject({ inserted: 0, updated: 2, failed: 0 });
      expect(await registryCount()).toBe(before);
    });
  });

  describe('wallet matcher', () => {
    beforeEach(async () => {
      await addAcp({ acpId: 84, wallet: ETHY, name: 'Ethy AI', virtualAgentId: 19520 });
      await addAcp({ acpId: 300, wallet: ERC_AT_ACP.toUpperCase().replace('0X', '0x'), name: 'At Its Wallet' });
      await addAcp({ acpId: 301, wallet: w(301), name: 'Owned', owner: ERC_OWNER });
    });

    it('does not link an erc8004 row whose token id equals a launchpad id', async () => {
      await addRegistry({ wallet: ERC_PLAIN, slug: 'agent-80040000', source: 'erc8004', registryId: '19520' });

      await matchWallets(db);

      expect(await linkOf(ERC_PLAIN)).toEqual([null]);
    });

    it('clears an erc8004 link that neither its wallet nor its owner backs', async () => {
      await addRegistry({ wallet: ERC_STALE, slug: 'agent-80040001', source: 'erc8004', registryId: '19520', acpAgentId: 84 });

      const result = await matchWallets(db);

      expect(result.pruned).toBe(1);
      expect(await linkOf(ERC_STALE)).toEqual([null]);
    });

    it('links any row to the ACP agent at its wallet, whatever the case', async () => {
      await addRegistry({ wallet: ERC_AT_ACP, slug: 'agent-80040003', source: 'erc8004', registryId: '300', acpAgentId: 999 });

      await matchWallets(db);

      expect(await linkOf(ERC_AT_ACP)).toEqual([300]);
    });

    it('links an erc8004 row to the ACP agent its wallet owns, and keeps that link', async () => {
      await addRegistry({ wallet: ERC_OWNER, slug: 'agent-80040004', source: 'erc8004' });

      await matchWallets(db);
      await matchWallets(db);

      expect(await linkOf(ERC_OWNER)).toEqual([301]);
    });

    it('links a virtuals row by launchpad id to the acp_id', async () => {
      await addRegistry({ wallet: VIRT_OPS, slug: 'ethy-ops', source: 'virtuals', registryId: '19520' });

      await matchWallets(db);

      expect(await linkOf(VIRT_OPS)).toEqual([84]);
    });

    it('takes the latest synced ACP row when a wallet has two', async () => {
      await addAcp({ acpId: 74, wallet: LUNA, name: 'Luna', syncedAt: MAY });
      await addAcp({ acpId: 75, wallet: LUNA.toLowerCase(), name: 'Later', syncedAt: NOW });
      await addRegistry({ wallet: LUNA, slug: 'luna', source: 'virtuals' });

      await matchWallets(db);

      expect(await linkOf(LUNA)).toEqual([75]);
    });
  });

  describe('migration 0027', () => {
    const seedBefore = async () => {
      // A bridged row holding the launchpad id, as the bridge wrote it.
      await addAcp({ acpId: 74, wallet: LUNA_NOW, name: 'Luna', virtualAgentId: 68, graduated: true });
      await addRegistry({ wallet: LUNA_NOW.toLowerCase(), slug: 'luna', source: 'virtuals', registryId: '68', acpAgentId: 68 });
      // The same agent's old wallet: its stale ACP row is still there.
      await addAcp({ acpId: 74, wallet: LUNA, name: 'Luna', virtualAgentId: 68, graduated: true, syncedAt: MAY });
      await addRegistry({ wallet: LUNA, slug: 'luna-abcdef00', source: 'virtuals', registryId: '74', acpAgentId: 74 });
      // A virtuals page linked by launchpad id from another wallet.
      await addAcp({ acpId: 84, wallet: ETHY, name: 'Ethy AI', virtualAgentId: 19520 });
      await addRegistry({ wallet: VIRT_OPS, slug: 'ethy-ops', source: 'virtuals', registryId: '19520', acpAgentId: 84 });
      // erc8004: a false link by token id, a link at its own ACP wallet holding
      // the wrong number, and an owner link.
      await addRegistry({ wallet: ERC_STALE, slug: 'agent-80040001', source: 'erc8004', registryId: '19520', acpAgentId: 84 });
      await addAcp({ acpId: 300, wallet: ERC_AT_ACP, name: 'At Its Wallet', virtualAgentId: 3000 });
      await addRegistry({ wallet: ERC_AT_ACP, slug: 'agent-80040003', source: 'erc8004', registryId: '3000', acpAgentId: 3000 });
      await addAcp({ acpId: 301, wallet: w(301), name: 'Owned', owner: ERC_OWNER });
      await addRegistry({ wallet: ERC_OWNER, slug: 'agent-80040004', source: 'erc8004', acpAgentId: 301 });
      // A manual page with no ACP link stays as it is.
      await addRegistry({ wallet: FRESH, slug: 'fresh-agent', source: 'manual' });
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

    const links = async () =>
      (await db.execute(sql`SELECT slug, acp_agent_id FROM agent_registry ORDER BY id`)) as unknown as Array<{
        slug: string;
        acp_agent_id: number | null;
      }>;

    it('sets acp_id on wallet matches and clears unbacked erc8004 links', async () => {
      await seedBefore();

      await migrate();

      expect(await links()).toEqual([
        { slug: 'luna', acp_agent_id: 74 },
        { slug: 'luna-abcdef00', acp_agent_id: 74 },
        { slug: 'ethy-ops', acp_agent_id: 84 },
        { slug: 'agent-80040001', acp_agent_id: null },
        { slug: 'agent-80040003', acp_agent_id: 300 },
        { slug: 'agent-80040004', acp_agent_id: 301 },
        { slug: 'fresh-agent', acp_agent_id: null },
      ]);
    });

    it('changes nothing when run again, and agrees with the matcher', async () => {
      await seedBefore();
      await migrate();
      const once = await links();

      await migrate();
      expect(await links()).toEqual(once);

      await matchWallets(db);
      expect(await links()).toEqual(once);
    });
  });
});
