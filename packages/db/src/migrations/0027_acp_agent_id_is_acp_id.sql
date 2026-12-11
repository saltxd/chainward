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
--
-- Virtuals rows linked by launchpad id or by owner keep their links. Wallets
-- with two rows (mixed case and lowercase) are not merged here.
--
-- Same rules as matchWallets() in packages/indexer/src/lib/acpLinks.ts, which
-- keeps them on every sync. Idempotent: a rerun changes nothing. One
-- transaction, so a failure leaves nothing half-done.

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

COMMIT;
