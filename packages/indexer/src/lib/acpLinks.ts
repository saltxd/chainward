import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '@chainward/db';
import { agentSlug, walletSuffixedSlug } from '@chainward/common';

// Links between observatory pages (agent_registry) and ACP agents
// (acp_agent_data). agent_registry.acp_agent_id holds acp_agent_data.acp_id,
// never the Virtuals launchpad id (virtual_agent_id); the readers are in
// @chainward/observatory (acpLink.ts).

export const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

export interface MatchResult {
  directMatched: number;
  /** Links cleared: backed by nothing, or no longer qualifying for strategy 2 or 3. */
  pruned: number;
  bridgeMatched: number;
  ownerMatched: number;
}

/**
 * Page name and ACP name, compared without a trailing " (operator)",
 * punctuation, spaces or letter case: "MAFIA AI (operator)" -> "mafiaai".
 */
const normalizedName = (col: string) =>
  `LOWER(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(${col}, ''), '[[:space:]]*[(]operator[)][[:space:]]*$', '', 'i'), '[^a-zA-Z0-9]', '', 'g'))`;

/**
 * Strategies 2 and 3 of the matcher, for observatory rows whose wallet is not
 * an ACP wallet (strategy 1 owns those). Candidates are the current row of
 * each ACP agent (latest synced per acp_id):
 *   2. same Virtuals launchpad id (virtuals rows only: only their registry_id
 *      is a launchpad id, the page's own identity);
 *   3. owned by the row's wallet AND named like the page. An owner wallet's
 *      other agents ("Test", "d") are not the page's agent.
 * Several candidates are ranked, never picked arbitrarily: launchpad before
 * owner, then the one named like the page, most successful jobs, highest
 * revenue, latest synced, lowest acp_id. The row's link becomes the pick, or
 * is cleared when nothing qualifies, so a wrong earlier link is corrected. An
 * acp-trace row's link (a traced operations wallet) is kept.
 *
 * Migration 0027 (c) runs this exact statement, so the first deploy already
 * shows what every later sync keeps.
 */
export const PICK_LINKS_SQL = `
WITH cur AS (
  SELECT DISTINCT ON (acp_id) acp_id, ${normalizedName('name')} AS acp_key, virtual_agent_id, owner_address,
         successful_job_count, revenue, last_synced_at
  FROM acp_agent_data
  ORDER BY acp_id, last_synced_at DESC, id DESC
),
unmatched AS (
  SELECT r.id, r.registry_source, r.registry_id, r.wallet_address, ${normalizedName('r.agent_name')} AS page_key
  FROM agent_registry r
  WHERE r.is_observatory = true
    AND (r.registry_source <> 'acp-trace' OR r.acp_agent_id IS NULL)
    AND NOT EXISTS (SELECT 1 FROM acp_agent_data own WHERE LOWER(own.wallet_address) = LOWER(r.wallet_address))
),
cand AS (
  SELECT r.id, (c.acp_key <> '' AND c.acp_key = r.page_key) AS same_name, c.*, 2 AS via
  FROM unmatched r JOIN cur c ON r.registry_source = 'virtuals' AND r.registry_id = c.virtual_agent_id::text
  UNION ALL
  SELECT r.id, true, c.*, 3 AS via
  FROM unmatched r JOIN cur c ON LOWER(c.owner_address) = LOWER(r.wallet_address)
    AND c.acp_key <> '' AND c.acp_key = r.page_key
),
pick AS (
  SELECT DISTINCT ON (id) id, acp_id, via
  FROM cand
  ORDER BY id, via, same_name DESC,
    successful_job_count DESC NULLS LAST, revenue DESC NULLS LAST, last_synced_at DESC, acp_id
)
UPDATE agent_registry ar
SET acp_agent_id = pick.acp_id
FROM unmatched u LEFT JOIN pick ON pick.id = u.id
WHERE ar.id = u.id
  AND ar.acp_agent_id IS DISTINCT FROM pick.acp_id`;

/** Link agent_registry rows to the ACP agent at their wallet, behind them, or owned by them. */
export async function matchWallets(db: Database): Promise<MatchResult> {
  // Strategy 1: the ACP agent at the same wallet, whatever the letter case.
  // A wallet with two ACP rows takes the latest synced one.
  const direct = await db.execute(sql`
    UPDATE agent_registry ar
    SET acp_agent_id = own.acp_id
    FROM (
      SELECT DISTINCT ON (LOWER(wallet_address)) LOWER(wallet_address) AS wallet, acp_id
      FROM acp_agent_data
      ORDER BY LOWER(wallet_address), last_synced_at DESC, id DESC
    ) own
    WHERE LOWER(ar.wallet_address) = own.wallet
      AND ar.acp_agent_id IS DISTINCT FROM own.acp_id
    RETURNING ar.id
  `);

  // Drop links nothing backs: a row that is not a Virtuals agent is linked
  // only to the ACP agent at its wallet or owned by it. (Strategy 2 used to
  // link erc8004 rows by token id, a different number space.) acp-trace rows
  // link a traced operations wallet and are left alone.
  const pruned = await db.execute(sql`
    UPDATE agent_registry ar
    SET acp_agent_id = NULL
    WHERE ar.acp_agent_id IS NOT NULL
      AND ar.registry_source NOT IN ('virtuals', 'acp-trace')
      AND NOT EXISTS (
        SELECT 1 FROM acp_agent_data acp
        WHERE acp.acp_id = ar.acp_agent_id
          AND (LOWER(acp.wallet_address) = LOWER(ar.wallet_address)
               OR LOWER(acp.owner_address) = LOWER(ar.wallet_address))
      )
    RETURNING ar.id
  `);

  // Strategies 2 and 3 (PICK_LINKS_SQL): a row not at an ACP wallet links to
  // an ACP agent with its Virtuals launchpad id, else one its wallet owns that
  // has its name; with neither, its link is cleared (via is then null).
  const picked = (await db.execute(sql.raw(`${PICK_LINKS_SQL}\nRETURNING ar.id, pick.via`))) as unknown as Array<{
    via: number | null;
  }>;

  return {
    directMatched: rowCount(direct),
    pruned: rowCount(pruned) + picked.filter((r) => r.via === null).length,
    bridgeMatched: picked.filter((r) => r.via === 2).length,
    ownerMatched: picked.filter((r) => r.via === 3).length,
  };
}

/**
 * `(SELECT id ...)`: the system row that is a Base wallet's observatory page,
 * whatever letter case it is stored in. The public page if there is one, else
 * the row stored in lowercase, else the oldest; NULL when there is none. A row
 * retired as another page's duplicate (duplicate_of, migration 0028) is never
 * picked, so nothing publishes it again. Updating this one row, not every row
 * of the wallet, keeps a wallet to one page (idx_agent_registry_page_wallet
 * would refuse a second).
 */
export function pageRowFor(wallet: string): SQL {
  return sql`(
    SELECT id FROM agent_registry
    WHERE chain = 'base' AND user_id = ${SYSTEM_USER_ID}
      AND LOWER(wallet_address) = LOWER(${wallet})
      AND duplicate_of IS NULL
    ORDER BY (is_observatory AND is_public) DESC, (wallet_address = LOWER(wallet_address)) DESC, id
    LIMIT 1
  )`;
}

/**
 * The slug for a new public observatory page: agentSlug(), or its
 * wallet-suffixed form when another wallet's public observatory page already
 * has it (idx_agent_registry_chain_slug would refuse the insert).
 */
export async function freeObservatorySlug(db: Database, name: string | null, wallet: string): Promise<string> {
  const slug = agentSlug(name, wallet);
  const taken = await db.execute(sql`
    SELECT 1 FROM agent_registry
    WHERE chain = 'base' AND slug = ${slug}
      AND is_observatory = true AND is_public = true
      AND LOWER(wallet_address) <> LOWER(${wallet})
    LIMIT 1
  `);
  return rowCount(taken) > 0 ? walletSuffixedSlug(slug, wallet) : slug;
}

export interface BridgeFailure {
  wallet: string;
  name: string | null;
  slug: string | null;
  error: string;
}

export interface BridgeResult {
  inserted: number;
  updated: number;
  failed: number;
  failures: BridgeFailure[];
}

/**
 * Bridge graduated ACP agents into agent_registry as public observatory pages.
 * Only graduates: non-graduated rows are unverified noise. A wallet already in
 * agent_registry (base, system user) under any letter case has its page row
 * (pageRowFor) updated in place; a new page is inserted only when there is
 * none. Updating every row of the wallet republished a retired duplicate, and
 * an exact-case lookup inserted one.
 */
export async function bridgeAcpToObservatory(db: Database): Promise<BridgeResult> {
  const rows = await db.execute(sql`
    SELECT acp.acp_id, acp.wallet_address, acp.name, acp.virtual_agent_id, acp.twitter_handle
    FROM acp_agent_data acp
    WHERE acp.has_graduated = true
      AND acp.wallet_address IS NOT NULL
      AND LENGTH(acp.wallet_address) = 42
    ORDER BY acp.acp_id, acp.id
  `);

  const typed = rows as unknown as Array<{
    acp_id: number;
    wallet_address: string;
    name: string | null;
    virtual_agent_id: number | null;
    twitter_handle: string | null;
  }>;

  const result: BridgeResult = { inserted: 0, updated: 0, failed: 0, failures: [] };

  for (const r of typed) {
    let slug: string | null = null;
    try {
      const updated = await db.execute(sql`
        UPDATE agent_registry
        SET agent_name = ${r.name},
            twitter_handle = ${r.twitter_handle},
            acp_agent_id = ${r.acp_id},
            is_observatory = true,
            is_public = true,
            updated_at = NOW()
        WHERE id = ${pageRowFor(r.wallet_address)}
        RETURNING id
      `);
      if (rowCount(updated) > 0) {
        result.updated++;
        continue;
      }

      slug = await freeObservatorySlug(db, r.name, r.wallet_address);
      await db.execute(sql`
        INSERT INTO agent_registry
          (chain, wallet_address, slug, agent_name, agent_framework,
           registry_source, registry_id, twitter_handle, is_public, is_observatory,
           acp_agent_id, user_id)
        VALUES
          ('base', LOWER(${r.wallet_address}), ${slug}, ${r.name},
           'virtuals', 'virtuals', ${r.virtual_agent_id?.toString() ?? null},
           ${r.twitter_handle}, true, true,
           ${r.acp_id}, ${SYSTEM_USER_ID})
      `);
      result.inserted++;
    } catch (err) {
      result.failed++;
      result.failures.push({
        wallet: r.wallet_address,
        name: r.name,
        slug,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return result;
}

function rowCount(rows: unknown): number {
  return (rows as unknown[]).length;
}
