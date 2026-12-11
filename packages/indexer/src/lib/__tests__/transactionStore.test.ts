import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '@chainward/db';
import { SPAM_TOKENS } from '@chainward/common';
import { isSpamExcluded, spamExclusionSql } from '@chainward/observatory';
import { insertTransactionIfNew, storeTransaction, type TransactionInsert } from '../transactionStore.js';

const TEST_DB_URL = process.env.TEST_DB_URL;

const WALLET = '0x1111111111111111111111111111111111111111';
const OTHER_WALLET = '0x3333333333333333333333333333333333333333';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
// Left out of gas totals because of the look-alike symbol it is stored with, not its address.
const DUST_TOKEN = '0x4444444444444444444444444444444444444444';
const DUST_SYMBOL = 'ÚSDС';
const LISTED_SPAM_TOKEN = [...SPAM_TOKENS][0]!;
const LOOKALIKE_USDC = '0x7ea583f9201326a86154f23aece12b8a2cce83a8';
const WETH = '0x4200000000000000000000000000000000000006';
const GAS = {
  gasUsed: 21_000,
  gasPriceGwei: '0.005000000',
  gasCostNative: '0.000000105000000000',
  gasCostUsd: '0.000300',
};
const NO_GAS = { gasUsed: null, gasPriceGwei: null, gasCostNative: null, gasCostUsd: null };

let n = 0;
/** A fresh transaction hash per test, so tests do not see each other's rows. */
const newTxHash = () => `0x${(++n).toString(16).padStart(8, '0')}${Date.now().toString(16).padStart(56, '0')}`;

const leg = (txHash: string, over: Partial<TransactionInsert> = {}): TransactionInsert => ({
  timestamp: new Date('2026-11-09T12:00:00.000Z'),
  chain: 'base',
  txHash,
  blockNumber: 55_000_000,
  walletAddress: WALLET,
  direction: 'out',
  counterparty: '0x2222222222222222222222222222222222222222',
  tokenAddress: null,
  tokenSymbol: 'ETH',
  tokenDecimals: 18,
  amountRaw: '250000000000000000',
  amountUsd: '800.000000',
  ...GAS,
  txType: 'transfer',
  status: 'confirmed',
  rawData: null,
  ...over,
});

const tokenLeg = (txHash: string, over: Partial<TransactionInsert> = {}) =>
  leg(txHash, {
    tokenAddress: USDC,
    tokenSymbol: 'USDC',
    tokenDecimals: 6,
    amountRaw: '12500000',
    amountUsd: '12.500000',
    txType: 'erc20_transfer',
    ...over,
  });

// Needs a real Postgres: the behaviour under test is SQL. Skipped unless TEST_DB_URL is
// set (CI sets it; locally, any throwaway Postgres 15+ works).
describe.skipIf(!TEST_DB_URL)('insertTransactionIfNew', () => {
  let db: Database;

  const gasRows = async (txHash: string, wallet = WALLET) => {
    const rows = await db.execute(sql`
      SELECT token_symbol, direction, gas_used, gas_price_gwei, gas_cost_native, gas_cost_usd
      FROM transactions
      WHERE tx_hash = ${txHash} AND wallet_address = ${wallet}
      ORDER BY ingested_at, token_symbol
    `);
    return rows as unknown as Array<{
      token_symbol: string;
      direction: string;
      gas_used: string | null;
      gas_price_gwei: string | null;
      gas_cost_native: string | null;
      gas_cost_usd: string | null;
    }>;
  };

  beforeAll(async () => {
    db = createDb(TEST_DB_URL!);
    // The production table is a TimescaleDB hypertable built by the migrations. This is
    // the same shape on plain Postgres, with the unique constraint from migration 0006.
    await db.transaction(async (trx) => {
      // CREATE TABLE IF NOT EXISTS prints a notice when the table is there already.
      await trx.execute(sql`SET LOCAL client_min_messages = warning`);
      await trx.execute(sql`
      CREATE TABLE IF NOT EXISTS transactions (
        timestamp timestamptz NOT NULL,
        chain text NOT NULL,
        tx_hash text NOT NULL,
        block_number bigint NOT NULL,
        wallet_address text NOT NULL,
        direction text NOT NULL,
        counterparty text,
        token_address text,
        token_symbol text,
        token_decimals smallint,
        amount_raw numeric(78, 0),
        amount_usd numeric(20, 6),
        gas_used bigint,
        gas_price_gwei numeric(20, 9),
        gas_cost_native numeric(30, 18),
        gas_cost_usd numeric(20, 6),
        tx_type text,
        method_id text,
        method_name text,
        contract_address text,
        protocol_name text,
        status text NOT NULL DEFAULT 'confirmed',
        is_agent_interaction boolean DEFAULT false,
        counterparty_agent_id bigint,
        raw_data jsonb,
        ingested_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT transactions_ingest_unique UNIQUE NULLS NOT DISTINCT (
          timestamp, chain, tx_hash, block_number, wallet_address, direction, status,
          counterparty, token_address, amount_raw, contract_address, method_id
        )
      )
    `);
    });
  });

  afterAll(async () => {
    if (db) await db.$client.end();
  });

  it('stores the first outbound leg of a transaction with its gas', async () => {
    const txHash = newTxHash();

    expect(await insertTransactionIfNew(db, leg(txHash))).toBe(true);

    const rows = await gasRows(txHash);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      gas_used: '21000',
      gas_cost_native: '0.000000105000000000',
      gas_cost_usd: '0.000300',
    });
  });

  it('counts the gas of a transaction once when the wallet sent ETH and a token in it', async () => {
    const txHash = newTxHash();

    expect(await insertTransactionIfNew(db, leg(txHash))).toBe(true);
    expect(await insertTransactionIfNew(db, tokenLeg(txHash))).toBe(true);

    const rows = await gasRows(txHash);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.gas_cost_native !== null)).toHaveLength(1);
    const second = rows.find((r) => r.token_symbol === 'USDC');
    expect(second).toMatchObject({
      gas_used: null,
      gas_price_gwei: null,
      gas_cost_native: null,
      gas_cost_usd: null,
    });
  });

  it('gives the gas to the outbound leg when an inbound leg of the same transaction came first', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, tokenLeg(txHash, { direction: 'in', ...NO_GAS }));
    await insertTransactionIfNew(db, leg(txHash));

    const rows = await gasRows(txHash);
    expect(rows.find((r) => r.direction === 'out')?.gas_cost_native).toBe('0.000000105000000000');
    expect(rows.find((r) => r.direction === 'in')?.gas_cost_native).toBeNull();
  });

  it('keeps the gas on each wallet when two tracked wallets sent in the same transaction', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, leg(txHash));
    await insertTransactionIfNew(db, leg(txHash, { walletAddress: OTHER_WALLET }));

    expect((await gasRows(txHash))[0]?.gas_cost_native).toBe('0.000000105000000000');
    expect((await gasRows(txHash, OTHER_WALLET))[0]?.gas_cost_native).toBe('0.000000105000000000');
  });

  it('keeps the gas on a later leg when the first outbound leg was stored without any', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, tokenLeg(txHash, NO_GAS));
    await insertTransactionIfNew(db, leg(txHash));

    const rows = await gasRows(txHash);
    expect(rows.find((r) => r.token_symbol === 'ETH')).toMatchObject({
      gas_used: '21000',
      gas_cost_native: '0.000000105000000000',
      gas_cost_usd: '0.000300',
    });
  });

  // The first leg can be stored while the ETH price is unavailable: gas in ETH, no USD.
  // Every gas total sums the USD column, so a later leg has to keep the USD figure.
  it('keeps the USD gas on a later leg when the first leg has the gas without a USD price', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, leg(txHash, { gasCostUsd: null }));
    await insertTransactionIfNew(db, tokenLeg(txHash));

    const rows = await gasRows(txHash);
    expect(rows.filter((r) => r.gas_cost_usd !== null)).toHaveLength(1);
    expect(rows.filter((r) => r.gas_cost_native !== null)).toHaveLength(1);
    expect(rows.find((r) => r.token_symbol === 'USDC')).toMatchObject({
      gas_used: null,
      gas_cost_native: null,
      gas_cost_usd: '0.000300',
    });
  });

  // Gas totals leave spam-token rows out. If a spam leg held the only copy of the gas,
  // the transaction's gas would vanish from every total.
  it('keeps the gas on a real leg when the leg stored before it is a spam token', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, tokenLeg(txHash, { tokenAddress: DUST_TOKEN, tokenSymbol: DUST_SYMBOL }));
    await insertTransactionIfNew(db, leg(txHash));

    const rows = await gasRows(txHash);
    expect(rows.find((r) => r.token_symbol === 'ETH')?.gas_cost_usd).toBe('0.000300');
  });

  it('gives the gas to one spam leg only, however many are stored before the real leg', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, tokenLeg(txHash, { tokenAddress: DUST_TOKEN, tokenSymbol: DUST_SYMBOL }));
    await insertTransactionIfNew(
      db,
      tokenLeg(txHash, { tokenAddress: LISTED_SPAM_TOKEN, tokenSymbol: 'SDO', amountRaw: '1' }),
    );
    await insertTransactionIfNew(db, leg(txHash));

    const rows = await gasRows(txHash);
    expect(rows).toHaveLength(3);
    const withGas = rows.filter((r) => r.gas_cost_usd !== null).map((r) => r.token_symbol);
    expect(withGas.sort()).toEqual(['ETH', DUST_SYMBOL].sort());
  });

  it('gives a spam leg no gas when a real leg already holds it', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, leg(txHash));
    await insertTransactionIfNew(db, tokenLeg(txHash, { tokenAddress: DUST_TOKEN, tokenSymbol: DUST_SYMBOL }));

    const rows = await gasRows(txHash);
    expect(rows.filter((r) => r.gas_cost_usd !== null).map((r) => r.token_symbol)).toEqual(['ETH']);
  });

  it('judges a row not stored yet by the same rule the gas totals use', async () => {
    const samples: Array<{ tokenAddress: string | null; tokenSymbol: string | null }> = [
      { tokenAddress: null, tokenSymbol: 'ETH' },
      { tokenAddress: null, tokenSymbol: null },
      { tokenAddress: USDC, tokenSymbol: 'USDC' },
      { tokenAddress: USDC, tokenSymbol: null },
      { tokenAddress: USDC, tokenSymbol: '' },
      { tokenAddress: USDC, tokenSymbol: 'US DC ~!' },
      { tokenAddress: USDC, tokenSymbol: 'USDC\n' },
      { tokenAddress: DUST_TOKEN, tokenSymbol: DUST_SYMBOL },
      { tokenAddress: LISTED_SPAM_TOKEN, tokenSymbol: 'SDO' },
      { tokenAddress: LISTED_SPAM_TOKEN, tokenSymbol: null },
      { tokenAddress: LISTED_SPAM_TOKEN.toUpperCase(), tokenSymbol: 'SDO' },
      // ASCII lookalikes of a major asset at a contract that is not that asset's
      { tokenAddress: LOOKALIKE_USDC, tokenSymbol: 'USDC' },
      { tokenAddress: LOOKALIKE_USDC, tokenSymbol: 'U S DC' },
      { tokenAddress: LOOKALIKE_USDC, tokenSymbol: 'usdc' },
      { tokenAddress: LOOKALIKE_USDC, tokenSymbol: 'USDC.e' },
      { tokenAddress: LOOKALIKE_USDC, tokenSymbol: 'aBasUSDC' },
      { tokenAddress: '0x115d43a7eb9f962e213cca42d6f9c658ca93adcf', tokenSymbol: 'ETH' },
      { tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', tokenSymbol: 'USDC' },
      { tokenAddress: WETH, tokenSymbol: 'WETH' },
      { tokenAddress: WETH, tokenSymbol: 'USDC' },
      { tokenAddress: null, tokenSymbol: 'USDC' },
    ];

    for (const sample of samples) {
      const kept = await db.execute(sql`
        SELECT 1
        FROM (VALUES (${sample.tokenAddress}::text, ${sample.tokenSymbol}::text)) AS v(token_address, token_symbol)
        WHERE true ${spamExclusionSql}
      `);
      expect(isSpamExcluded(sample), JSON.stringify(sample)).toBe(kept.length === 0);
    }
  });

  it('does not store the same leg twice', async () => {
    const txHash = newTxHash();

    expect(await insertTransactionIfNew(db, leg(txHash))).toBe(true);
    expect(await insertTransactionIfNew(db, leg(txHash))).toBe(false);

    expect(await gasRows(txHash)).toHaveLength(1);
  });

  // A webhook job rerun queues the alert only for legs it stored itself, which
  // it tells by when the row was written.
  it('says when the stored row was written, on the insert and on a repeat', async () => {
    const txHash = newTxHash();
    const before = Date.now();

    const first = await storeTransaction(db, leg(txHash));
    expect(first.inserted).toBe(true);
    expect(first.ingestedAt).toBeInstanceOf(Date);
    expect(Math.abs(first.ingestedAt!.getTime() - before)).toBeLessThan(60_000);

    const repeat = await storeTransaction(db, leg(txHash));
    expect(repeat).toEqual({ inserted: false, ingestedAt: first.ingestedAt });
  });

  // A contract call the wallet sent that moved nothing out of it: zero ETH to
  // the called contract, with the gas.
  const callRow = (txHash: string, over: Partial<TransactionInsert> = {}) =>
    leg(txHash, {
      counterparty: USDC,
      contractAddress: USDC,
      amountRaw: '0',
      amountUsd: '0.000000',
      txType: 'approval',
      methodId: '0x095ea7b3',
      methodName: 'approve',
      ...over,
    });

  it('stores a reverted contract call as failed, with its gas', async () => {
    const txHash = newTxHash();

    expect(await insertTransactionIfNew(db, callRow(txHash, { status: 'failed' }))).toBe(true);
    expect(await insertTransactionIfNew(db, callRow(txHash, { status: 'failed' }))).toBe(false);

    const rows = await gasRows(txHash);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.gas_cost_native).toBe('0.000000105000000000');
  });

  it('counts the gas of a claim once: on the call row, not on the tokens that came in', async () => {
    for (const order of ['call first', 'token first']) {
      const txHash = newTxHash();
      const call = callRow(txHash, { txType: 'contract_call', methodName: 'claim', methodId: '0x4e71d92d' });
      const tokenIn = tokenLeg(txHash, { direction: 'in', counterparty: USDC, ...NO_GAS });

      for (const row of order === 'call first' ? [call, tokenIn] : [tokenIn, call]) {
        expect(await insertTransactionIfNew(db, row)).toBe(true);
      }

      const rows = await gasRows(txHash);
      expect(rows, order).toHaveLength(2);
      expect(rows.filter((r) => r.gas_cost_native !== null).map((r) => r.direction), order).toEqual(['out']);
    }
  });

  // Should a call row ever share a transaction with an outbound leg (an EIP-7702
  // wallet sending ETH from its own code), the gas is still held once.
  it('counts the gas once when a call row and an outbound leg share a transaction', async () => {
    const txHash = newTxHash();

    await insertTransactionIfNew(db, callRow(txHash));
    await insertTransactionIfNew(db, leg(txHash));

    const rows = await gasRows(txHash);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.gas_cost_native !== null)).toHaveLength(1);
  });
});
