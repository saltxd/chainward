import { describe, it, expect } from 'vitest';
import { CANONICAL_BASE_TOKENS, isLookalikeToken, isSpamToken } from '../constants/spam.js';
import { TRACKED_TOKENS } from '../constants/contracts.js';

const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const SPAM = '0x1b7a3aadd3a0007986e3ff1f07005e6b4e1dbe50';
const UNLISTED = '0x000000000000000000000000000000000000dead';

describe('isSpamToken', () => {
  it('never flags known-legit tokens, even with spammy metadata', () => {
    expect(isSpamToken(USDC, 'claim free at scam', 'USDC')).toBe(false);
  });

  it('flags addresses on the spam list', () => {
    expect(isSpamToken(SPAM, 'Whatever', 'X')).toBe(true);
  });

  it('flags telegram-handle name patterns', () => {
    expect(isSpamToken(UNLISTED, 'Join t.me/pool now')).toBe(true);
  });

  it('flags non-ASCII (lookalike) symbols', () => {
    expect(isSpamToken(UNLISTED, 'Normal Name', 'ꓴꓢꓓС')).toBe(true);
  });

  it('passes a clean unlisted token', () => {
    expect(isSpamToken(UNLISTED, 'Cool Token', 'COOL')).toBe(false);
  });

  it('(known limitation) flags symbols ending in a TLD', () => {
    expect(isSpamToken(UNLISTED, '', 'TKN.io')).toBe(true);
  });
});

describe('isLookalikeToken (a major asset’s name at a contract that is not that asset’s)', () => {
  const POISON_USDC = '0x7ea583f9201326a86154f23aece12b8a2cce83a8';
  const FAKE_AERO = '0x3f5bf3edac59d650d8fdf9657a71f2f904a3a4ee';
  const WETH = '0x4200000000000000000000000000000000000006';

  it('flags an ASCII "USDC", "ETH", "WETH" or "AERO" at another contract, whatever its case or spacing', () => {
    expect(isLookalikeToken(POISON_USDC, 'USDC')).toBe(true);
    expect(isLookalikeToken(POISON_USDC, 'usdc')).toBe(true);
    expect(isLookalikeToken(POISON_USDC, 'U S DC')).toBe(true);
    expect(isLookalikeToken(UNLISTED, 'ETH')).toBe(true);
    expect(isLookalikeToken(UNLISTED, 'WETH')).toBe(true);
    expect(isLookalikeToken(FAKE_AERO, 'AERO')).toBe(true);
    expect(isLookalikeToken(WETH, 'USDC')).toBe(true);
  });

  it('keeps the real contracts, checksummed or not', () => {
    expect(isLookalikeToken('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'USDC')).toBe(false);
    expect(isLookalikeToken(WETH, 'WETH')).toBe(false);
    for (const t of TRACKED_TOKENS.base) expect(isLookalikeToken(t.address, t.symbol), t.symbol).toBe(false);
    for (const [symbol, address] of Object.entries(CANONICAL_BASE_TOKENS)) {
      if (address) expect(isLookalikeToken(address, symbol), symbol).toBe(false);
    }
  });

  it('keeps tokens that only contain a major asset’s name, and native ETH rows', () => {
    expect(isLookalikeToken(UNLISTED, 'aBasUSDC')).toBe(false);
    expect(isLookalikeToken(UNLISTED, 'steakUSDC')).toBe(false);
    expect(isLookalikeToken(UNLISTED, 'USDC.e')).toBe(false);
    expect(isLookalikeToken(UNLISTED, 'ETHY')).toBe(false);
    expect(isLookalikeToken(null, 'ETH')).toBe(false);
    expect(isLookalikeToken(UNLISTED, null)).toBe(false);
  });

  it('makes isSpamToken flag lookalikes too', () => {
    expect(isSpamToken(POISON_USDC, 'USD Coin', 'USDC')).toBe(true);
    expect(isSpamToken(USDC, 'USD Coin', 'USDC')).toBe(false);
  });
});
