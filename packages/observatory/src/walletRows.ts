import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { validateEvmAddress } from '@chainward/common';

/**
 * The rows of one wallet in a large table (transactions, balance_snapshots),
 * by index. Rows are stored lowercase or EIP-55 checksummed, depending on what
 * the registry held when they were written, so both spellings are asked for.
 * `LOWER(wallet_address) = …` finds the same rows, but no index covers it on a
 * hypertable: it read every wallet's rows, 1.4 s against 16 ms for one agent page.
 */
export function walletRows(wallet: string, column: SQLWrapper = sql`wallet_address`): SQL {
  const lower = wallet.toLowerCase();
  return sql`${column} IN (${lower}, ${validateEvmAddress(lower) ?? wallet})`;
}
