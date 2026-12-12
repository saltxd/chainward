-- 0028: one observatory page per wallet, whatever the letter case.
--
-- Five wallets have two public /base pages each (ArAIstotle, Gloria, Maya,
-- Axelrod, Ethy AI). A one-off batch on 2026-06-06 stored them with
-- mixed-case wallets; three hours later the observatory bridge inserted each
-- again in lowercase, because its ON CONFLICT (chain, wallet_address,
-- user_id) compares wallets by exact case. 0025 then gave the mixed-case rows
-- the wallet-suffixed slug (araistotle-0b6a786e), the lowercase rows holding
-- the plain one (araistotle). The indexer writes a wallet's transactions and
-- balance snapshots once per spelling in agent_registry, and the pages read
-- by LOWER(wallet), so both pages list every transaction twice and show
-- twice the balance.
--
-- For each (chain, lower(wallet)) with more than one public observatory row:
--   * the page kept is the row stored in lowercase (what every writer stores
--     now), else the oldest;
--   * every other row is retired, not deleted: hidden (is_public and
--     is_observatory false) and marked duplicate_of = the kept page, which the
--     indexer reads to stop publishing it and writing data under its
--     spelling. Its slug, and every old slug that pointed at it, redirects to
--     the kept page (agent_slug_redirects, so /base/<slug> answers 301). Its
--     daily_agent_health rows stay with it (the kept page has the same days).
--   * transactions and balance_snapshots rows stored under a retired row's
--     spelling are deleted when the same row is stored under the kept page's
--     spelling and no live row uses the retired spelling. Exact copies only:
--     a row with no twin (written before the second page existed) stays, and
--     the pages read it by LOWER(wallet) as before.
-- A unique index then allows one public observatory row per (chain,
-- lower(wallet)), so neither the indexer nor a stale image can publish a
-- second one.
--
-- Idempotent: a rerun finds no wallet with two public pages and deletes only
-- copies written since. One transaction, so a failure leaves nothing
-- half-done.

BEGIN;

ALTER TABLE agent_registry
  ADD COLUMN IF NOT EXISTS duplicate_of bigint REFERENCES agent_registry(id) ON DELETE SET NULL;

CREATE TEMP TABLE _retired_pages ON COMMIT DROP AS
WITH pages AS (
  SELECT id, chain, slug,
         FIRST_VALUE(id) OVER (
           PARTITION BY chain, LOWER(wallet_address)
           ORDER BY (wallet_address = LOWER(wallet_address)) DESC, id
         ) AS keep_id
  FROM agent_registry
  WHERE is_observatory = true AND is_public = true
)
SELECT id, chain, slug, keep_id
FROM pages
WHERE id <> keep_id;

-- Old slugs that redirected to a retired row now go to the kept page.
UPDATE agent_slug_redirects s
SET agent_id = r.keep_id
FROM _retired_pages r
WHERE s.agent_id = r.id;

-- The retired row's own slug goes to the kept page.
INSERT INTO agent_slug_redirects (chain, old_slug, agent_id)
SELECT chain, slug, keep_id
FROM _retired_pages
ON CONFLICT (chain, old_slug) DO UPDATE
  SET agent_id = EXCLUDED.agent_id,
      created_at = now();

UPDATE agent_registry ar
SET is_public = false,
    is_observatory = false,
    duplicate_of = r.keep_id,
    updated_at = now()
FROM _retired_pages r
WHERE ar.id = r.id;

-- Spellings whose rows are copies: a retired row's wallet, when its kept page
-- is stored in another spelling and no live row (another user's included)
-- uses it.
CREATE TEMP TABLE _copy_spellings ON COMMIT DROP AS
SELECT DISTINCT d.chain, d.wallet_address AS copy_wallet, k.wallet_address AS keep_wallet
FROM agent_registry d
JOIN agent_registry k ON k.id = d.duplicate_of
WHERE d.wallet_address <> k.wallet_address
  AND NOT EXISTS (
    SELECT 1 FROM agent_registry live
    WHERE live.chain = d.chain
      AND live.wallet_address = d.wallet_address
      AND live.duplicate_of IS NULL
  );

-- The copies are found first with plain SELECTs and deleted by key after.
-- Inside a DELETE on a compressed hypertable, a subquery on the same
-- hypertable sees only the rows of uncompressed chunks (TimescaleDB 2.32.1):
-- DELETE ... WHERE EXISTS (SELECT ... FROM transactions ...) left every copy
-- in a compressed chunk in place. A SELECT reads compressed chunks.
CREATE TEMP TABLE _tx_copies ON COMMIT DROP AS
SELECT chain, wallet_address, timestamp, tx_hash, block_number, direction, status,
       counterparty, token_address, amount_raw, contract_address, method_id
FROM transactions
WITH NO DATA;

CREATE TEMP TABLE _balance_copies ON COMMIT DROP AS
SELECT chain, wallet_address, timestamp, token_address, balance_raw
FROM balance_snapshots
WITH NO DATA;

-- One wallet at a time with literal values: transactions and balance_snapshots
-- are segmented by wallet_address and chain, and a literal lets TimescaleDB
-- decompress only that wallet's batches. Every row found must be deleted; if
-- not, the migration fails and changes nothing.
DO $$
DECLARE
  s record;
  found bigint;
  deleted bigint;
BEGIN
  FOR s IN SELECT * FROM _copy_spellings ORDER BY chain, copy_wallet LOOP
    EXECUTE format($q$
      INSERT INTO _tx_copies
      SELECT t.chain, t.wallet_address, t.timestamp, t.tx_hash, t.block_number, t.direction, t.status,
             t.counterparty, t.token_address, t.amount_raw, t.contract_address, t.method_id
      FROM transactions t
      WHERE t.chain = %1$L AND t.wallet_address = %2$L
        AND EXISTS (
          SELECT 1 FROM transactions k
          WHERE k.chain = %1$L AND k.wallet_address = %3$L
            AND k.timestamp = t.timestamp
            AND k.tx_hash = t.tx_hash
            AND k.block_number = t.block_number
            AND k.direction = t.direction
            AND k.status = t.status
            AND k.counterparty IS NOT DISTINCT FROM t.counterparty
            AND k.token_address IS NOT DISTINCT FROM t.token_address
            AND k.amount_raw IS NOT DISTINCT FROM t.amount_raw
            AND k.contract_address IS NOT DISTINCT FROM t.contract_address
            AND k.method_id IS NOT DISTINCT FROM t.method_id
        )
    $q$, s.chain, s.copy_wallet, s.keep_wallet);
    GET DIAGNOSTICS found = ROW_COUNT;
    EXECUTE format($q$
      DELETE FROM transactions t
      USING _tx_copies c
      WHERE t.chain = %1$L AND t.wallet_address = %2$L
        AND c.chain = %1$L AND c.wallet_address = %2$L
        AND c.timestamp = t.timestamp
        AND c.tx_hash = t.tx_hash
        AND c.block_number = t.block_number
        AND c.direction = t.direction
        AND c.status = t.status
        AND c.counterparty IS NOT DISTINCT FROM t.counterparty
        AND c.token_address IS NOT DISTINCT FROM t.token_address
        AND c.amount_raw IS NOT DISTINCT FROM t.amount_raw
        AND c.contract_address IS NOT DISTINCT FROM t.contract_address
        AND c.method_id IS NOT DISTINCT FROM t.method_id
    $q$, s.chain, s.copy_wallet);
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RAISE NOTICE '0028: % of % transactions copied under % deleted', deleted, found, s.copy_wallet;
    IF deleted <> found THEN
      RAISE EXCEPTION '0028: found % transactions copied under %, deleted %', found, s.copy_wallet, deleted;
    END IF;

    EXECUTE format($q$
      INSERT INTO _balance_copies
      SELECT b.chain, b.wallet_address, b.timestamp, b.token_address, b.balance_raw
      FROM balance_snapshots b
      WHERE b.chain = %1$L AND b.wallet_address = %2$L
        AND EXISTS (
          SELECT 1 FROM balance_snapshots k
          WHERE k.chain = %1$L AND k.wallet_address = %3$L
            AND k.timestamp = b.timestamp
            AND k.token_address IS NOT DISTINCT FROM b.token_address
            AND k.balance_raw IS NOT DISTINCT FROM b.balance_raw
        )
    $q$, s.chain, s.copy_wallet, s.keep_wallet);
    GET DIAGNOSTICS found = ROW_COUNT;
    EXECUTE format($q$
      DELETE FROM balance_snapshots b
      USING (SELECT DISTINCT timestamp, token_address, balance_raw FROM _balance_copies
             WHERE chain = %1$L AND wallet_address = %2$L) c
      WHERE b.chain = %1$L AND b.wallet_address = %2$L
        AND c.timestamp = b.timestamp
        AND c.token_address IS NOT DISTINCT FROM b.token_address
        AND c.balance_raw IS NOT DISTINCT FROM b.balance_raw
    $q$, s.chain, s.copy_wallet);
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RAISE NOTICE '0028: % of % balance snapshots copied under % deleted', deleted, found, s.copy_wallet;
    IF deleted <> found THEN
      RAISE EXCEPTION '0028: found % balance snapshots copied under %, deleted %', found, s.copy_wallet, deleted;
    END IF;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_registry_page_wallet
  ON agent_registry (chain, LOWER(wallet_address))
  WHERE is_observatory = true AND is_public = true;

COMMIT;
