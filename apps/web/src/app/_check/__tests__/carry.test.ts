import { afterEach, describe, expect, it, vi } from 'vitest';
import { carryAddress, takeAddress } from '../carry';

const WALLET = `0x${'ab'.repeat(20)}`;

function tab() {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', {
    sessionStorage: {
      setItem: (k: string, v: string) => kept.set(k, v),
      getItem: (k: string) => kept.get(k) ?? null,
      removeItem: (k: string) => kept.delete(k),
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

// A wallet typed into the payout form is handed to the wallet check, once.
describe('the address carried to the wallet check', () => {
  it('arrives once and is gone after that', () => {
    tab();
    carryAddress(WALLET);
    expect(takeAddress()).toBe(WALLET);
    expect(takeAddress()).toBeNull();
  });

  it('is dropped when it is not an address', () => {
    tab();
    carryAddress('<script>');
    expect(takeAddress()).toBeNull();
  });

  it('never fails when storage is off', () => {
    vi.stubGlobal('window', {});
    expect(() => carryAddress(WALLET)).not.toThrow();
    expect(takeAddress()).toBeNull();
  });
});
