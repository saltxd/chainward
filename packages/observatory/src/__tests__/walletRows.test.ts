import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { transactions } from '@chainward/db';
import { walletRows } from '../walletRows.js';

const CHECKSUMMED = '0xa35Ad5122e51d7827b531908a089F8BA2C8C7709';
const LOWER = CHECKSUMMED.toLowerCase();
const render = (q: ReturnType<typeof walletRows>) => new PgDialect().sqlToQuery(q);

describe('walletRows', () => {
  it('asks for both stored spellings, whichever one it is given', () => {
    for (const given of [LOWER, CHECKSUMMED, `0x${LOWER.slice(2).toUpperCase()}`]) {
      const { sql: text, params } = render(walletRows(given));
      expect(text).toBe('wallet_address IN ($1, $2)');
      expect(params).toEqual([LOWER, CHECKSUMMED]);
    }
  });

  it('leaves the column bare, so its index can be used', () => {
    expect(render(walletRows(LOWER, transactions.walletAddress)).sql).toBe('"transactions"."wallet_address" IN ($1, $2)');
    expect(render(walletRows(LOWER, sql`t.wallet_address`)).sql).not.toMatch(/lower\(/i);
  });

  it('matches nothing for an empty wallet and does not throw on a non-address', () => {
    expect(render(walletRows('')).params).toEqual(['', '']);
    expect(render(walletRows('not-an-address')).params).toEqual(['not-an-address', 'not-an-address']);
  });
});
