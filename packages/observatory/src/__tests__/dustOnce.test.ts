import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { notAirdropDust, publicRowsSql } from '../spamFilter.js';

// What the rule keeps and drops is tested against a database in publicRows.test.ts.
// This holds the shape that makes it cheap, which no result would show.
describe('airdrop dust token list', () => {
  it('is built once per query, not once per chunk', () => {
    for (const q of [notAirdropDust('t'), publicRowsSql('t')]) {
      const text = new PgDialect().sqlToQuery(q).sql.replace(/\s+/g, ' ');
      expect(text).toContain('t.token_address = ANY(ARRAY( SELECT dust.token_address FROM transactions dust');
      expect(text).not.toMatch(/token_address IN \( ?SELECT/);
    }
  });
});
