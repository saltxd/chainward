-- 0027: agent_registry.acp_agent_id holds acp_agent_data.acp_id, everywhere.
--
-- acpSync's wallet matcher wrote acp_id into this column, its observatory
-- bridge wrote the Virtuals launchpad id (virtual_agent_id), and the agent page
-- read it as a launchpad id, so /base/<slug> pages showed another agent's ACP
-- block or none at all. The matcher also linked erc8004 rows where registry_id
-- = virtual_agent_id, but an erc8004 registry_id is an ERC-8004 token id, a
-- different number space, so those links point at unrelated ACP agents.
--
-- (a) A row whose wallet is an ACP wallet (any letter case) links to that ACP
--     agent's acp_id; a wallet with two ACP rows takes the latest synced one.
-- (b) A row that is not a Virtuals agent keeps its link only when the ACP agent
--     is at its wallet or owned by it. acp-trace rows link a traced operations
--     wallet and are left alone (there are none today).
-- (c) A row whose wallet is not an ACP wallet links to an ACP agent with its
--     Virtuals launchpad id (virtuals rows: the page's own identity), else to
--     one its wallet owns that is named like the page (without " (operator)",
--     punctuation, spaces or case); with neither, its link is cleared. When
--     several qualify the pick is ranked, never arbitrary: launchpad before
--     owner, then the one named like the page, most successful jobs, highest
--     revenue, latest synced, lowest acp_id. The old matcher took any match,
--     so /base/mafia-ai-operator, whose wallet owns "MAFIA AI" (19 jobs) and
--     "Test" (0 jobs), showed "Test", and /base/bewbie showed "d", another
--     agent its wallet owns. acp-trace links are kept.
--
-- Wallets with two rows (mixed case and lowercase) are not merged here.
--
-- Same statements as matchWallets() in packages/indexer/src/lib/acpLinks.ts
-- ((c) is PICK_LINKS_SQL verbatim), which keeps them on every sync, so the
-- first deploy already shows what later syncs keep. Idempotent: a rerun
-- changes nothing. One transaction, so a failure leaves nothing half-done.

BEGIN;

-- (a)
WITH own AS (
  SELECT DISTINCT ON (LOWER(wallet_address)) LOWER(wallet_address) AS wallet, acp_id
  FROM acp_agent_data
  ORDER BY LOWER(wallet_address), last_synced_at DESC, id DESC
)
UPDATE agent_registry ar
SET acp_agent_id = own.acp_id
FROM own
WHERE LOWER(ar.wallet_address) = own.wallet
  AND ar.acp_agent_id IS DISTINCT FROM own.acp_id;

-- (b)
UPDATE agent_registry ar
SET acp_agent_id = NULL
WHERE ar.acp_agent_id IS NOT NULL
  AND ar.registry_source NOT IN ('virtuals', 'acp-trace')
  AND NOT EXISTS (
    SELECT 1 FROM acp_agent_data acp
    WHERE acp.acp_id = ar.acp_agent_id
      AND (LOWER(acp.wallet_address) = LOWER(ar.wallet_address)
           OR LOWER(acp.owner_address) = LOWER(ar.wallet_address))
  );

-- (c)
WITH cur AS (
  SELECT DISTINCT ON (acp_id) acp_id, LOWER(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(name, ''), '[[:space:]]*[(]operator[)][[:space:]]*$', '', 'i'), '[^a-zA-Z0-9]', '', 'g')) AS acp_key, virtual_agent_id, owner_address,
         successful_job_count, revenue, last_synced_at
  FROM acp_agent_data
  ORDER BY acp_id, last_synced_at DESC, id DESC
),
unmatched AS (
  SELECT r.id, r.registry_source, r.registry_id, r.wallet_address, LOWER(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(r.agent_name, ''), '[[:space:]]*[(]operator[)][[:space:]]*$', '', 'i'), '[^a-zA-Z0-9]', '', 'g')) AS page_key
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
  AND ar.acp_agent_id IS DISTINCT FROM pick.acp_id;

COMMIT;
