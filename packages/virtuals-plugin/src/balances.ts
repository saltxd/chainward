/** GET /api/balances/latest: the newest snapshot, one row per wallet and token. */
export interface BalanceRow {
  wallet_address: string;
  token_symbol: string | null;
  balance_usd: string | null;
}

/** A wallet's total and what each token is worth, or a note that nothing was read yet. */
export function balanceText(rows: BalanceRow[], wallet: string): string {
  const own = rows.filter((row) => row.wallet_address.toLowerCase() === wallet.toLowerCase());
  if (own.length === 0) return "not read yet";
  const usd = (row: BalanceRow) => parseFloat(row.balance_usd ?? "0") || 0;
  const total = own.reduce((sum, row) => sum + usd(row), 0);
  return `$${total.toFixed(2)} (${own.map((row) => `${row.token_symbol ?? "token"} $${usd(row).toFixed(2)}`).join(", ")})`;
}
