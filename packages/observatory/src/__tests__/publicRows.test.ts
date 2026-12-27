import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, count, eq, sql } from 'drizzle-orm';
import type IORedis from 'ioredis';
import { createDb, transactions, type Database } from '@chainward/db';
import { ObservatoryService } from '../observatoryService.js';
import { AIRDROP_DUST_MIN_WALLETS, notAirdropDust, publicRowsSql, spamFilter, walletPublicRows } from '../spamFilter.js';

// Every public observatory number and list counts the same rows: no spam (a
// listed contract, a non-ASCII symbol, or an ASCII lookalike of a major asset)
// and no airdrop dust (an unpriced token that arrived, in transactions the
// wallets sent nothing in, at AIRDROP_DUST_MIN_WALLETS or more wallets).

const TEST_DB_URL = process.env.TEST_DB_URL;

const w = (n: number) => `0x${String(n).repeat(40).slice(0, 40)}`;
const A1 = w(1);
const A2 = w(2);
const A3 = w(3);
const A4 = w(4);
const A5 = w(5); // received only dust and a poisoning row
const A6 = w(6); // swapped into the dust token itself
const POISONED = w(7); // lookalike "USDC" rows sent in its name, plus one real USDC payment
const A8 = w(8); // received ETH while no ETH price was known
const UNNAMED = w(9); // unnamed, received only dust
const OUTSIDER = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'; // busy, but not an observatory agent

const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const LOOKALIKE_USDC = '0x7ea583f9201326a86154f23aece12b8a2cce83a8';
const DUST = '0xd000000000000000000000000000000000000001'; // unpriced, dropped on 5 wallets
const FEW = '0xf000000000000000000000000000000000000001'; // unpriced, dropped on 4 wallets
const DISTRIBUTOR = '0xdddddddddddddddddddddddddddddddddddddddd';

const noCache = { get: async () => null, setex: async () => 'OK' } as unknown as IORedis;

let n = 0;
const hash = () => `0x${(++n).toString(16).padStart(64, '0')}`;
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

interface Row {
  wallet: string;
  tx: string;
  direction: 'in' | 'out' | 'self';
  token?: string | null;
  symbol?: string | null;
  amountUsd?: string | null;
  gasUsd?: string | null;
  minutes?: number;
}

describe.skipIf(!TEST_DB_URL)('public observatory numbers leave spam and airdrop dust out', () => {
  const dbName = `obs_public_rows_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;
  let service: ObservatoryService;

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE "${dbName}"`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${dbName}`;
    db = createDb(url.toString());
    service = new ObservatoryService(db, noCache);

    // Plain Postgres in CI: a stand-in for TimescaleDB's time_bucket.
    await db.execute(sql.raw(`
      CREATE FUNCTION time_bucket(bucket interval, ts timestamptz) RETURNS timestamptz
        LANGUAGE sql IMMUTABLE AS $$ SELECT date_bin(bucket, ts, TIMESTAMPTZ '2000-01-01 00:00:00+00') $$;
      CREATE TABLE agent_registry (
        id serial PRIMARY KEY, chain text NOT NULL DEFAULT 'base', wallet_address text NOT NULL,
        registry_source text, agent_name text, agent_framework text, slug text, twitter_handle text,
        project_url text, acp_agent_id integer, first_seen_at timestamptz DEFAULT now(),
        is_observatory boolean NOT NULL, is_public boolean NOT NULL
      );
      CREATE TABLE transactions (
        timestamp timestamptz NOT NULL, wallet_address text NOT NULL, tx_hash text NOT NULL,
        direction text NOT NULL, token_address text, token_symbol text, amount_raw numeric(78, 0),
        amount_usd numeric(20, 6), gas_cost_native numeric(30, 18), gas_cost_usd numeric(20, 6),
        tx_type text, status text NOT NULL
      );
      CREATE TABLE balance_snapshots (
        timestamp timestamptz NOT NULL, wallet_address text NOT NULL, token_address text, balance_usd numeric
      );
      CREATE TABLE daily_agent_health (
        agent_id integer, date date, score integer, uptime_pct numeric, gas_efficiency numeric,
        failure_rate numeric, consistency numeric
      );
      CREATE TABLE acp_agent_data (
        name text, wallet_address text, revenue numeric, successful_job_count integer, success_rate numeric
      );
      CREATE TABLE acp_ecosystem_metrics (
        total_agdp numeric, total_revenue numeric, total_jobs integer, total_unique_wallets integer, captured_at timestamptz
      );
    `));

    const named = [A1, A2, A3, A4, A5, A6, POISONED, A8];
    for (const [i, wallet] of named.entries()) {
      await db.execute(sql`
        INSERT INTO agent_registry (wallet_address, registry_source, agent_name, slug, is_observatory, is_public)
        VALUES (${wallet}, 'virtuals', ${`Agent ${i + 1}`}, ${`agent-${i + 1}`}, true, true)
      `);
    }
    await db.execute(sql`
      INSERT INTO agent_registry (wallet_address, registry_source, agent_name, slug, is_observatory, is_public) VALUES
        (${UNNAMED}, 'erc8004', NULL, 'agent-9999aaaa', true, true),
        (${OUTSIDER}, 'user', 'Outsider', 'outsider', false, true)
    `);

    const dustTo = (wallet: string, tx = hash()): Row =>
      ({ wallet, tx, direction: 'in', token: DUST, symbol: 'CAM', amountUsd: null });
    const fewTo = (wallet: string, tx = hash()): Row =>
      ({ wallet, tx, direction: 'in', token: FEW, symbol: 'MEPR', amountUsd: null });
    const usdcOut = (wallet: string, tx: string, gasUsd: string): Row =>
      ({ wallet, tx, direction: 'out', token: USDC, symbol: 'USDC', amountUsd: '12.500000', gasUsd });
    const poisonTx = hash();
    const swapIntoDust = hash();
    const swapIntoFew = hash();

    const rows: Row[] = [
      // DUST lands unsolicited on five wallets: A2-A5 and the unnamed one. A5's
      // copy shares a transaction with a lookalike "USDC" Transfer in A5's
      // name; a spam row is not something A5 sent.
      dustTo(A2), dustTo(A3), dustTo(A4), dustTo(A5, poisonTx), dustTo(UNNAMED),
      { wallet: A5, tx: poisonTx, direction: 'out', token: LOOKALIKE_USDC, symbol: 'USDC', amountUsd: null, gasUsd: '0.010000' },
      // FEW lands unsolicited on four wallets only: below the threshold, it counts.
      fewTo(A1), fewTo(A2), fewTo(A3), fewTo(A4),
      // A6 swapped USDC into DUST, and into FEW: rows of transactions it sent.
      usdcOut(A6, swapIntoDust, '0.003000'), dustTo(A6, swapIntoDust),
      usdcOut(A6, swapIntoFew, '0.003000'), fewTo(A6, swapIntoFew),
      // Address poisoning in POISONED's name: ASCII lookalikes and a homoglyph, each with gas, then a real payment.
      { wallet: POISONED, tx: hash(), direction: 'out', token: LOOKALIKE_USDC, symbol: 'USDC', amountUsd: null, gasUsd: '0.010000' },
      { wallet: POISONED, tx: hash(), direction: 'out', token: '0xe000000000000000000000000000000000000001', symbol: 'U S DC', amountUsd: null, gasUsd: '0.010000' },
      { wallet: POISONED, tx: hash(), direction: 'out', token: '0xe000000000000000000000000000000000000002', symbol: 'ꓴՏᎠⅭ', amountUsd: null, gasUsd: '0.010000' },
      usdcOut(POISONED, hash(), '0.002000'),
      // ETH that came in while no ETH price was known: native, so never dust.
      { wallet: A8, tx: hash(), direction: 'in', token: null, symbol: 'ETH', amountUsd: null },
      // Busy wallet outside the observatory.
      usdcOut(OUTSIDER, hash(), '0.001000'), usdcOut(OUTSIDER, hash(), '0.001000'),
      usdcOut(OUTSIDER, hash(), '0.001000'), usdcOut(OUTSIDER, hash(), '0.001000'),
      usdcOut(OUTSIDER, hash(), '0.001000'),
    ];
    for (const [i, r] of rows.entries()) {
      await db.execute(sql`
        INSERT INTO transactions (timestamp, wallet_address, tx_hash, direction, token_address, token_symbol,
          amount_raw, amount_usd, gas_cost_usd, tx_type, status)
        VALUES (${minutesAgo(r.minutes ?? 100 - i)}, ${r.wallet}, ${r.tx}, ${r.direction}, ${r.token ?? null},
          ${r.symbol ?? null}, ${'1000'}, ${r.amountUsd ?? null}, ${r.gasUsd ?? null}, 'transfer', 'confirmed')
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

  it('uses a threshold of 5 wallets', () => {
    expect(AIRDROP_DUST_MIN_WALLETS).toBe(5);
  });

  it('does not list a wallet whose only rows are someone else’s dust', async () => {
    const roster = await service['getRoster']();
    expect(roster.wallets).not.toContain(UNNAMED);
    expect(roster.wallets).toEqual(expect.arrayContaining([A1, A2, A3, A4, A5, A6, POISONED, A8]));
  });

  it('counts active wallets, transfers and gas without spam or dust', async () => {
    const o = await service.getOverview();
    // A1-A4 (FEW), A6 (swaps), POISONED (its real payment), A8 (ETH in). Not A5.
    expect(o.activeAgents24h).toBe(7);
    expect(o.activeAgents7d).toBe(7);
    // A1-A4: one FEW row each; A6: four swap legs; POISONED: one payment; A8: one.
    expect(o.transactions7d).toBe(10);
    // A6's two swaps and POISONED's payment; the $0.04 on spam rows is not counted.
    expect(o.gasBurned7d.usd).toBeCloseTo(0.008, 6);
  });

  it('charts the same active wallets per day', async () => {
    const t = await service.getTrends();
    expect(t.dailyActiveAgents.reduce((max, d) => Math.max(max, d.count), 0)).toBe(7);
  });

  it('ranks Most Active by public rows, poisoning rows left out', async () => {
    const { mostActive, highestGas } = await service.getLeaderboard();
    expect(mostActive[0]).toMatchObject({ walletAddress: A6, txCount: 4, gasUsd: 0.006 });
    expect(mostActive.find((r) => r.walletAddress === POISONED)).toMatchObject({ txCount: 1, gasUsd: 0.002 });
    expect(mostActive.map((r) => r.walletAddress)).not.toContain(A5);
    expect(highestGas.map((r) => r.walletAddress)).not.toContain(A5);
    expect(highestGas.find((r) => r.walletAddress === POISONED)?.gasSpendUsd).toBeCloseTo(0.002, 6);
  });

  it('shows no spam or dust on the wire', async () => {
    const feed = await service.getFeed();
    expect(new Set(feed.map((f) => f.walletAddress))).toEqual(new Set([A1, A2, A3, A4, A6, POISONED, A8]));
    // A2-A4 show the FEW token they got, not the dust; POISONED shows its real payment.
    expect(feed.filter((f) => f.tokenSymbol === 'CAM')).toEqual([]);
    expect(feed.filter((f) => f.walletAddress === POISONED).map((f) => [f.tokenSymbol, f.amountUsd])).toEqual([['USDC', 12.5]]);
  });

  it('lists an agent page’s transactions with the same rule', async () => {
    const poisoned = await service.getAgentDetail('agent-7');
    expect(poisoned?.transactions.map((t) => [t.tokenSymbol, t.amountUsd])).toEqual([['USDC', 12.5]]);

    const dusted = await service.getAgentDetail('agent-5');
    expect(dusted?.transactions).toEqual([]);

    const swapper = await service.getAgentDetail('agent-6');
    expect(swapper?.transactions.map((t) => t.tokenSymbol).sort()).toEqual(['CAM', 'MEPR', 'USDC', 'USDC']);

    const ethIn = await service.getAgentDetail('agent-8');
    expect(ethIn?.transactions.map((t) => t.tokenSymbol)).toEqual(['ETH']);
  });

  it('reports the numbers /base shows, and only observatory agents as most active', async () => {
    const [report, overview, leaderboard] = [await service.getReport(), await service.getOverview(), await service.getLeaderboard()];
    expect(report.observatory).toEqual({
      activeAgents7d: overview.activeAgents7d,
      transactions7d: overview.transactions7d,
      gasBurned7d: overview.gasBurned7d.usd,
    });
    expect(report.mostActive.map((r) => r.walletAddress)).toEqual(leaderboard.mostActive.map((r) => r.walletAddress));
    expect(report.mostActive.map((r) => r.walletAddress)).not.toContain(OUTSIDER);
  });

  it('drops the same rows through the query builder (the public agent profile)', async () => {
    const rowsOf = async (wallet: string) =>
      (await db.select({ n: count() }).from(transactions)
        .where(and(eq(transactions.walletAddress, wallet), spamFilter(), notAirdropDust('transactions'))))[0]?.n;
    expect(await rowsOf(A5)).toBe(0);
    expect(await rowsOf(A2)).toBe(1);
    expect(await rowsOf(POISONED)).toBe(1);
    expect(await rowsOf(A6)).toBe(4);
  });

  it('gives one wallet’s page the same rows as the rule over all wallets', async () => {
    const dustTokens = await service.getDustTokens();
    expect(dustTokens).toEqual([DUST]);
    for (const wallet of [A1, A2, A3, A4, A5, A6, POISONED, A8, UNNAMED, OUTSIDER]) {
      const hashes = async (q: ReturnType<typeof sql>) =>
        ((await db.execute(q)) as unknown as Array<{ tx_hash: string; token_address: string | null }>).map((r) => [r.tx_hash, r.token_address]);
      const order = sql`ORDER BY timestamp, tx_hash, token_address`;
      expect(await hashes(sql`WITH ${walletPublicRows(wallet, dustTokens, { columns: ['status'] })} SELECT tx_hash, token_address FROM shown ${order}`))
        .toEqual(await hashes(sql`SELECT tx_hash, token_address FROM transactions WHERE wallet_address = ${wallet} ${publicRowsSql('transactions')} ${order}`));
    }
  });

  it('keeps the dust a wallet got when the token is not on the list, and rows before `since` out', async () => {
    const rows = async (tokens: string[], since?: string) =>
      (await db.execute(sql`WITH ${walletPublicRows(A2, tokens, { columns: [], since })} SELECT 1 FROM shown`)).length;
    expect(await rows([DUST])).toBe(1);
    expect(await rows([])).toBe(2);
    expect(await rows([], minutesAgo(0))).toBe(0);
  });

  it('leaves an agent with nothing public out of the sitemap', async () => {
    const slugs = (await service.getSitemapAgents()).map((s) => s.slug);
    expect(slugs).toContain('agent-1');
    expect(slugs).not.toContain('agent-5');
  });
});
