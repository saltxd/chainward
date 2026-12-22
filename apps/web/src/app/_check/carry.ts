// One address, carried from the payout form to the wallet check inside this tab. It stays out of
// the URL, so neither analytics nor the browser history ever holds it.
const KEY = 'cw-check-address';

export const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function carryAddress(address: string): void {
  try {
    window.sessionStorage.setItem(KEY, address);
  } catch {
    // Storage is off: the visitor pastes the address again.
  }
}

/** The carried address, once; null when there is none. */
export function takeAddress(): string | null {
  try {
    const address = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return address && ADDRESS_RE.test(address) ? address : null;
  } catch {
    return null;
  }
}
