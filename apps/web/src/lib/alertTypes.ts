/** What each alert type means to the reader. Keys are the API's alert types. */
export const ALERT_TYPES: Record<
  string,
  { label: string; hasThreshold: boolean; defaultUnit: string; thresholdLabel?: string }
> = {
  failed_tx: { label: 'A transaction fails', hasThreshold: false, defaultUnit: 'usd' },
  large_transfer: { label: 'A large transfer', hasThreshold: true, defaultUnit: 'usd' },
  balance_drop: { label: 'The balance drops', hasThreshold: true, defaultUnit: 'percentage' },
  gas_spike: { label: 'Gas costs spike', hasThreshold: true, defaultUnit: 'usd' },
  inactivity: { label: 'It goes quiet', hasThreshold: false, defaultUnit: 'usd' },
  new_contract: { label: 'It uses a new contract', hasThreshold: false, defaultUnit: 'usd' },
  idle_balance: { label: 'Money sits idle', hasThreshold: true, defaultUnit: 'usd', thresholdLabel: 'At least, in dollars' },
};

export function alertTypeLabel(alertType: string): string {
  return ALERT_TYPES[alertType]?.label ?? alertType.replace(/_/g, ' ');
}

/** "$500", "20%", "0.5 ETH" */
export function formatThreshold(value: string | null, unit: string | null): string | null {
  if (!value) return null;
  const num = parseFloat(value);
  const clean = num % 1 === 0 ? num.toString() : num.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  if (unit === 'usd') return `$${clean}`;
  if (unit === 'percentage') return `${clean}%`;
  if (unit === 'native') return `${clean} ETH`;
  return clean;
}
