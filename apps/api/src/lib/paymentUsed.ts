import { sql } from 'drizzle-orm';
import { briefOrders, paidFileClaims, tierPayments, x402Settlements } from '@chainward/db';
import { getDb } from './db.js';

/**
 * Has this transaction already bought something? One treasury takes every kind
 * of payment (x402 calls, paid files, briefs, plans), each recorded in its own
 * table, so a check of one table lets the same transfer buy a second product.
 * `txHash` must be lowercase.
 */
export async function isPaymentUsed(txHash: string): Promise<boolean> {
  const db = getDb();
  const found = await Promise.all(
    [x402Settlements, paidFileClaims, briefOrders, tierPayments].map((table) =>
      db
        .select({ id: table.id })
        .from(table)
        .where(sql`lower(${table.txHash}) = ${txHash}`)
        .limit(1),
    ),
  );
  return found.some((rows) => rows.length > 0);
}
