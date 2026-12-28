import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { privateKeyToAccount } from 'viem/accounts';
import { paidFileClaimMessage } from '@chainward/common';

// Payments to the treasury are public, so POST /api/paid/:slug/claim needs the
// paying wallet's signature as well as the transaction hash, and a transaction
// that already bought anything can't be used again.
const TREASURY = '0x000000000000000000000000000000000000dead';
const buyer = privateKeyToAccount(`0x${'11'.repeat(32)}`);
const thief = privateKeyToAccount(`0x${'22'.repeat(32)}`);
const SMART = '0x3333333333333333333333333333333333333333';
const TX = `0x${'ab'.repeat(32)}`;
const SLUG = 'termix-wallets';

const state = vi.hoisted(() => ({
  used: {} as Record<string, string[]>,
  claims: [] as Array<Record<string, unknown>>,
  raceLost: false,
  payer: '',
  onChainValid: false,
}));

vi.mock('../middleware/rateLimit.js', () => ({ rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../config.js', () => ({ getEnv: () => ({ JWT_SECRET: 'x'.repeat(40) }) }));
vi.mock('../lib/verifyUsdcPayment.js', () => ({
  verifyUsdcPayment: vi.fn(async () => ({ ok: true as const, value: 10_000_000n, from: state.payer })),
}));
vi.mock('../lib/viem.js', () => ({ getBaseClient: () => ({ verifyMessage: async () => state.onChainValid }) }));
vi.mock('../lib/db.js', async () => {
  const { paidFiles } = await import('@chainward/db');
  const { getTableName } = await import('drizzle-orm');
  const { PgDialect } = await import('drizzle-orm/pg-core');
  const dialect = new PgDialect();
  type Table = Parameters<typeof getTableName>[0];
  const db = {
    select: () => {
      let table: Table;
      let params: unknown[] = [];
      const q: Record<string, unknown> = {
        from: (t: Table) => ((table = t), q),
        where: (cond: Parameters<typeof dialect.sqlToQuery>[0]) => ((params = dialect.sqlToQuery(cond).params), q),
        limit: async () => {
          if (table === paidFiles) {
            return [{ slug: 'termix-wallets', priceUsdc: 10_000_000, createdAt: new Date('2026-10-01T00:00:00Z') }];
          }
          return (state.used[getTableName(table)] ?? []).some((h) => params.includes(h)) ? [{ id: 'x' }] : [];
        },
      };
      return q;
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        onConflictDoNothing: () => ({
          returning: async () => (state.raceLost ? [] : (state.claims.push(v), [{ id: 'new' }])),
        }),
      }),
    }),
  };
  return { getDb: () => db };
});

import { paid } from '../routes/paid.js';
import { handleError } from '../middleware/errorHandler.js';

async function claim(body: Record<string, unknown>): Promise<{ status: number; code?: string; url?: string }> {
  const app = new Hono();
  app.onError(handleError);
  app.route('/api/paid', paid);
  const res = await app.request(`/api/paid/${SLUG}/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { error?: { code: string }; data?: { downloadUrl: string } };
  return { status: res.status, code: json.error?.code, url: json.data?.downloadUrl };
}
const signedBy = (who: typeof buyer, slug = SLUG, wallet: string = buyer.address) =>
  who.signMessage({ message: paidFileClaimMessage(slug, wallet) });

beforeEach(() => {
  vi.stubEnv('TREASURY_WALLET_ADDRESS', TREASURY);
  Object.assign(state, { used: {}, claims: [], raceLost: false, payer: buyer.address.toLowerCase(), onChainValid: false });
});

describe('POST /api/paid/:slug/claim', () => {
  it('gives the file to the wallet that paid', async () => {
    const res = await claim({ txHash: TX, signature: await signedBy(buyer) });
    expect(res.status).toBe(200);
    expect(res.url).toMatch(/^\/api\/paid\/termix-wallets\/download\?token=/);
    expect(state.claims).toEqual([{ slug: SLUG, txHash: TX, payerWallet: buyer.address.toLowerCase(), amountUsdc: 10_000_000 }]);
  });

  it('refuses a bare transaction hash', async () => {
    expect(await claim({ txHash: TX })).toMatchObject({ status: 400, code: 'SIGNATURE_REQUIRED' });
    expect(state.claims).toHaveLength(0);
  });

  it("refuses someone else's payment, whichever wallet the message names", async () => {
    for (const wallet of [buyer.address, thief.address]) {
      const signature = await signedBy(thief, SLUG, wallet);
      expect(await claim({ txHash: TX, signature })).toMatchObject({ status: 403, code: 'SIGNATURE_MISMATCH' });
    }
    expect(state.claims).toHaveLength(0);
  });

  it('refuses a signature given for another file', async () => {
    const signature = await signedBy(buyer, 'set-and-earn-week-one');
    expect(await claim({ txHash: TX, signature })).toMatchObject({ status: 403, code: 'SIGNATURE_MISMATCH' });
  });

  it.each(['x402_settlements', 'paid_file_claims', 'brief_orders', 'tier_payments'])(
    'refuses a payment already recorded in %s, even from the buyer, in any letter case',
    async (table) => {
      state.used[table] = [TX];
      const signature = await signedBy(buyer);
      expect(await claim({ txHash: TX, signature })).toMatchObject({ status: 409, code: 'PAYMENT_ALREADY_USED' });
      expect(await claim({ txHash: `0x${'AB'.repeat(32)}`, signature })).toMatchObject({ status: 409 });
      expect(state.claims).toHaveLength(0);
    },
  );

  it('answers 409, not 500, when a second claim of the same payment loses the race', async () => {
    state.raceLost = true;
    expect(await claim({ txHash: TX, signature: await signedBy(buyer) })).toMatchObject({ status: 409, code: 'PAYMENT_ALREADY_USED' });
  });

  it('never counts the treasury paying itself', async () => {
    state.payer = TREASURY;
    state.onChainValid = true;
    expect(await claim({ txHash: TX, signature: await signedBy(buyer) })).toMatchObject({ status: 400, code: 'INVALID_PAYMENT' });
  });

  it('accepts a smart account only when its contract vouches for the signature', async () => {
    state.payer = SMART;
    const signature = `0x${'cd'.repeat(200)}`;
    expect(await claim({ txHash: TX, signature })).toMatchObject({ status: 403 });
    state.onChainValid = true;
    expect((await claim({ txHash: TX, signature })).status).toBe(200);
  });
});
