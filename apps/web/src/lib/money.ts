/** "$1,210.50" */
export function dollars(value: number): string {
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "$303,070", for a headline. */
export function wholeDollars(value: number): string {
  return `$${Math.round(value).toLocaleString('en-US')}`;
}

/** "12,333" */
export function count(value: number): string {
  return value.toLocaleString('en-US');
}
