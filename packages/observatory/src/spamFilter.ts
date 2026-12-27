import { sql, or, isNull, notInArray, and, type SQL } from 'drizzle-orm';
import { transactions } from '@chainward/db';
import { CANONICAL_BASE_TOKENS, SPAM_TOKENS, isLookalikeToken } from '@chainward/common';
import { walletRows } from './walletRows.js';

const spamList = [...SPAM_TOKENS];
const lookalikeKeys = Object.keys(CANONICAL_BASE_TOKENS);
const canonicalPairs = Object.entries(CANONICAL_BASE_TOKENS).filter(
  (pair): pair is [string, string] => pair[1] !== null,
);

/**
 * Keeps a row unless its token is a lookalike: named like a major asset
 * (CANONICAL_BASE_TOKENS, compared without spaces and case) at a contract that
 * is not that asset's. Same rule as isLookalikeToken in @chainward/common.
 */
function notLookalike(tokenAddress: SQL, tokenSymbol: SQL): SQL {
  const key = sql`upper(replace(${tokenSymbol}, ' ', ''))`;
  return sql`(${tokenAddress} IS NULL OR ${tokenSymbol} IS NULL
    OR ${key} NOT IN (${sql.join(lookalikeKeys.map((k) => sql`${k}::text`), sql`, `)})
    OR (${key}, lower(${tokenAddress})) IN (VALUES ${sql.join(
      canonicalPairs.map(([k, a]) => sql`(${k}::text, ${a}::text)`),
      sql`, `,
    )}))`;
}

/**
 * Drizzle expression that excludes transactions whose token is on the
 * spam-contract list, whose token_symbol contains non-ASCII characters
 * (homoglyph dust like ÚSDС, ỤSDC, ՍЅⅮС), or whose token is an ASCII lookalike
 * of a major asset ("USDC" at a contract that is not USDC's).
 *
 * Use in query-builder paths:
 *   .where(and(<your conditions>, spamFilter()))
 */
export function spamFilter(): SQL | undefined {
  const symbolFilter = sql`(${transactions.tokenSymbol} IS NULL OR ${transactions.tokenSymbol} ~ '^[ -~]+$')`;
  const lookalikeFilter = notLookalike(sql`${transactions.tokenAddress}`, sql`${transactions.tokenSymbol}`);
  if (spamList.length === 0) return and(symbolFilter, lookalikeFilter);
  return and(
    or(isNull(transactions.tokenAddress), notInArray(transactions.tokenAddress, spamList)),
    symbolFilter,
    lookalikeFilter,
  );
}

/**
 * Raw SQL fragment for use inside `db.execute(sql\`SELECT ... WHERE ... ${spamExclusionSql}\`)`.
 * Assumes `token_address` and `token_symbol` columns are unambiguous in the FROM clause.
 */
export const spamExclusionSql = sql`${
  spamList.length > 0
    ? sql`AND (token_address IS NULL OR token_address NOT IN (${sql.join(
        spamList.map((s) => sql`${s}`),
        sql`, `,
      )})) `
    : sql``
}AND (token_symbol IS NULL OR token_symbol ~ '^[ -~]+$') AND ${notLookalike(sql.raw('token_address'), sql.raw('token_symbol'))}`;

/**
 * The same rule as `spamExclusionSql`, for a row that is not stored yet: true when
 * the spam-filtered totals would leave this row out.
 */
export function isSpamExcluded(row: { tokenAddress?: string | null; tokenSymbol?: string | null }): boolean {
  if (row.tokenAddress != null && SPAM_TOKENS.has(row.tokenAddress)) return true;
  if (row.tokenSymbol != null && !/^[ -~]+$/.test(row.tokenSymbol)) return true;
  return isLookalikeToken(row.tokenAddress, row.tokenSymbol);
}

// ── Airdrop dust ─────────────────────────────────────────────────────────

/**
 * How many monitored wallets an unpriced token must reach unsolicited, within
 * AIRDROP_DUST_WINDOW, before its unsolicited arrivals stop counting.
 *
 * Measured 2026-12-11 over the 30 days before: every token that reached 5 or
 * more wallets this way (28 of them) came from 1 to 3 senders and was never
 * received by any wallet in a transaction that wallet sent. At 3 or 4 wallets,
 * 2 of 34 tokens were (REPPO, INFI: traded, not just dropped), so 5 is the
 * lowest threshold that caught no traded token. Below it a token is kept: one
 * agent paid in its own token, or a handful sharing a project, stay visible.
 */
export const AIRDROP_DUST_MIN_WALLETS = 5;
/** The window the breadth is measured over: the longest window a public number covers. */
export const AIRDROP_DUST_WINDOW = '30 days';

/**
 * True for a row of `rows` (a table alias) when its wallet also sent something
 * in the same transaction: an outbound or self row that is not spam. Such a row
 * is part of something the wallet did (a swap, a claim it sent), so it is never dust.
 *
 * `since`: the start of the window `rows` are read from, when it has one. The rows of a
 * transaction share its time, so this drops none, and Postgres then opens only that window's
 * daily chunks (31 of 91): the dust-token query took 90 MB without it and takes 35 MB with it.
 */
function walletSentInTx(rows: SQL, since?: SQL): SQL {
  // spamExclusionSql inside this subquery resolves to sent.*, its nearest FROM.
  return sql`EXISTS (
    SELECT 1 FROM transactions sent
    WHERE sent.tx_hash = ${rows}.tx_hash
      AND sent.wallet_address = ${rows}.wallet_address
      AND sent.direction <> 'in'
      ${since ? sql`AND sent.timestamp >= ${since}` : sql``}
      ${spamExclusionSql}
  )`;
}

const dustWindowStart = sql`NOW() - ${sql.raw(`INTERVAL '${AIRDROP_DUST_WINDOW}'`)}`;

/** Tokens that arrived unpriced and unsolicited at AIRDROP_DUST_MIN_WALLETS or more wallets in the window. */
export const airdropDustTokensSql = sql`
  SELECT dust.token_address
  FROM transactions dust
  WHERE dust.timestamp >= ${dustWindowStart}
    AND dust.direction = 'in'
    AND dust.amount_usd IS NULL
    AND dust.token_address IS NOT NULL
    AND NOT ${walletSentInTx(sql.raw('dust'), dustWindowStart)}
  GROUP BY dust.token_address
  HAVING COUNT(DISTINCT lower(dust.wallet_address)) >= ${sql.raw(String(AIRDROP_DUST_MIN_WALLETS))}
`;

/**
 * Raw SQL fragment that leaves out airdrop dust: an incoming transfer of an
 * unpriced token, in a transaction the wallet sent nothing in, of a token that
 * reached many wallets that way (AIRDROP_DUST_MIN_WALLETS). Someone else's
 * broadcast does not make a wallet one that moved money.
 *
 * It cannot hide what a wallet did: outbound and self rows, priced rows, native
 * ETH, and every row of a transaction the wallet sent something in are kept.
 *
 * `rows` is the alias (or table name) of `transactions` in the outer FROM.
 */
export function airdropDustExclusionSql(rows: string): SQL {
  return sql`AND ${notAirdropDust(rows)}`;
}

/**
 * The airdrop-dust rule as a condition, for query-builder paths: `.where(and(..., notAirdropDust('transactions')))`.
 *
 * The token list is an ARRAY(...) and not an IN (...) on purpose. Postgres then builds it once per query. As
 * IN, TimescaleDB rebuilt it for every chunk of the outer scan: 30 times over 30 days, 11 s against 0.6 s.
 */
export function notAirdropDust(rows: string): SQL {
  const r = sql.raw(rows);
  return sql`NOT (
    ${r}.direction = 'in'
    AND ${r}.amount_usd IS NULL
    AND ${r}.token_address IS NOT NULL
    AND ${r}.token_address = ANY(ARRAY(${airdropDustTokensSql}))
    AND NOT ${walletSentInTx(r)}
  )`;
}

/**
 * The rows every public observatory number and list counts: not spam
 * (spamExclusionSql) and not airdrop dust (airdropDustExclusionSql).
 * `rows` is the alias (or table name) of `transactions` in the outer FROM; its
 * token_address and token_symbol must be unambiguous there.
 */
export function publicRowsSql(rows: string): SQL {
  return sql`${spamExclusionSql} ${airdropDustExclusionSql(rows)}`;
}

/** Columns the public-row rule itself reads. */
const RULE_COLUMNS = ['timestamp', 'tx_hash', 'direction', 'token_address', 'amount_usd'] as const;

/**
 * One wallet's public rows (the publicRowsSql rule) for `WITH ${walletPublicRows(…)} SELECT … FROM shown`.
 *
 * publicRowsSql searches `transactions` again for the token list and for what the wallet sent.
 * That is fine for one query over all wallets, but on a page about one wallet it was nearly the
 * whole cost: 132 MB and 1.5 s to list 50 rows. Here the wallet's rows are read once and
 * compared with each other, and the token list is passed in (ObservatoryService.getDustTokens).
 *
 * `columns` are the ones the query needs besides RULE_COLUMNS: constants, never user input.
 */
export function walletPublicRows(
  wallet: string,
  dustTokens: readonly string[],
  opts: { columns: readonly string[]; since?: string },
): SQL {
  const columns = sql.raw([...new Set([...RULE_COLUMNS, ...opts.columns])].join(', '));
  return sql`mine AS MATERIALIZED (
      SELECT ${columns}
      FROM transactions
      WHERE ${walletRows(wallet)}
        ${opts.since ? sql`AND timestamp >= ${opts.since}::timestamptz` : sql``}
        ${spamExclusionSql}
    ),
    shown AS (
      SELECT * FROM mine
      WHERE NOT (
        direction = 'in'
        AND amount_usd IS NULL
        AND token_address IS NOT NULL
        AND token_address = ANY(${`{${dustTokens.join(',')}}`}::text[])
        AND NOT EXISTS (
          SELECT 1 FROM mine sent WHERE sent.tx_hash = mine.tx_hash AND sent.direction <> 'in'
        )
      )
    )`;
}
