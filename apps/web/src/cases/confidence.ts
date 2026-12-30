import { createHash } from 'node:crypto';
import type { Confidence, Ties } from './types';

/**
 * How sure we are that a group belongs together. One rule for every group, so two reports can be compared:
 * High needs a payment behind every wallet and a second kind of link; timing alone never gets there.
 */
export function confidenceOf(t: Ties): Confidence {
  const others = [t.inBurst, t.atSignup, t.sameCashOut].filter((n) => n > 0).length;
  if (t.byTransfer === t.wallets && others > 0) return 'High';
  return t.byTransfer > 0 || t.inBurst + t.atSignup >= t.wallets ? 'Medium' : 'Low';
}

export const CONFIDENCE_TEXT: Record<Confidence, string> = {
  High: 'A payment ties in every wallet, and other kinds of link agree.',
  Medium: 'Tied by timing, or by payments that reach only some of the wallets.',
  Low: 'One weak link. Worth a look, nothing more.',
};

/** What we may call a group. Below high confidence it is only ever suspected. */
export const OPERATOR_TEXT: Record<Confidence, string> = {
  High: 'likely one operator',
  Medium: 'suspected single operator',
  Low: 'possibly linked',
};

/** The same address always gives the same ID, so an operator can be recognised in a later case. */
export function operatorId(anchor: string): string {
  return `OP-${createHash('sha256').update(anchor.toLowerCase()).digest('hex').slice(0, 6).toUpperCase()}`;
}
