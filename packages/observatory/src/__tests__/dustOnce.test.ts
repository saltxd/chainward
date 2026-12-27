import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { airdropDustTokensSql, notAirdropDust, publicRowsSql, walletPublicRows } from '../spamFilter.js';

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

// `transactions` is cut into 91 daily chunks. Each unbounded read of it opens them all, which is
// what one query's memory goes to (see walletPublicRows and walletSentInTx).
describe('a page about one wallet', () => {
  const text = (q: Parameters<PgDialect['sqlToQuery']>[0]) => new PgDialect().sqlToQuery(q).sql.replace(/\s+/g, ' ');

  it('reads transactions once', () => {
    const q = text(walletPublicRows(`0x${'1'.repeat(40)}`, ['0xaa'], { columns: ['status'] }));
    expect(q.match(/FROM transactions/g)).toHaveLength(1);
  });

  it('looks for dust tokens in the window only, both times it reads transactions', () => {
    const q = text(airdropDustTokensSql);
    expect(q.match(/FROM transactions/g)).toHaveLength(2);
    expect(q.match(/timestamp >= NOW\(\) - INTERVAL '30 days'/g)).toHaveLength(2);
  });
});
