import { sql, type SQL } from 'drizzle-orm';

// How an observatory page (agent_registry) and an ACP agent (acp_agent_data)
// are tied together. agent_registry.acp_agent_id holds acp_agent_data.acp_id,
// written by acpSync's wallet matcher and observatory bridge. It is not the
// Virtuals launchpad id (acp_agent_data.virtual_agent_id), and registry_id is
// no join key: on erc8004 rows it is an ERC-8004 token id, and on some
// virtuals rows it is an acp_id.
//
// acp_id is not unique in acp_agent_data: an agent that moved wallet keeps
// its old row, which the sync stops refreshing.

type Alias = 'acp' | 'curr';

/** True when the acp_agent_data row aliased `alias` is the latest synced row of its acp_id. */
export function isCurrentAcpRow(alias: Alias = 'acp'): SQL {
  const a = sql.raw(alias);
  return sql`NOT EXISTS (
    SELECT 1 FROM acp_agent_data newer
    WHERE newer.acp_id = ${a}.acp_id
      AND (newer.last_synced_at, newer.id) > (${a}.last_synced_at, ${a}.id)
  )`;
}

/**
 * `LEFT JOIN LATERAL (...) ar`: the observatory page of the ACP agent in the
 * acp_agent_data row aliased `alias`, giving ar.id, ar.slug and
 * ar.wallet_address, or NULLs when it has none. At most one row: a virtuals
 * page linked to that acp_id, the one at the ACP wallet first, then the oldest.
 */
export function joinAcpObservatoryPage(alias: Alias = 'acp'): SQL {
  const a = sql.raw(alias);
  return sql`LEFT JOIN LATERAL (
    SELECT r.id, r.slug, r.wallet_address
    FROM agent_registry r
    WHERE r.acp_agent_id = ${a}.acp_id
      AND r.registry_source = 'virtuals'
      AND r.is_observatory = true
    ORDER BY (LOWER(r.wallet_address) = LOWER(${a}.wallet_address)) DESC, r.is_public DESC, r.id
    LIMIT 1
  ) ar ON true`;
}
