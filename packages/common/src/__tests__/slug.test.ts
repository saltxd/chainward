import { describe, it, expect } from 'vitest';
import { agentSlug, walletSuffixedSlug } from '../slug.js';

describe('agentSlug', () => {
  it('lowercases and dasherizes a clean name', () => {
    expect(agentSlug('AIXBT', '0xabc')).toBe('aixbt');
  });

  it('strips diacritics and special chars', () => {
    expect(agentSlug('Étoile! @Agent v2', '0xabc')).toBe('etoile-agent-v2');
  });

  it('collapses whitespace and runs of dashes', () => {
    expect(agentSlug('  Wasa   bot  --  v1 ', '0xabc')).toBe('wasa-bot-v1');
  });

  it('falls back to short wallet hash when name is empty/null', () => {
    expect(agentSlug(null, '0x4F9Fd6Be4a90f2620860d680c0d4d5Fb53d1A825')).toBe('agent-4f9fd6be');
    expect(agentSlug('', '0x4F9Fd6Be4a90f2620860d680c0d4d5Fb53d1A825')).toBe('agent-4f9fd6be');
  });

  it('appends short wallet hash when name slug would be empty (only special chars)', () => {
    expect(agentSlug('!!!', '0x4F9Fd6Be4a90f2620860d680c0d4d5Fb53d1A825')).toBe('agent-4f9fd6be');
  });

  it('truncates very long names to 60 chars max', () => {
    const long = 'a'.repeat(120);
    expect(agentSlug(long, '0xabc')).toBe('a'.repeat(60));
  });

  it('does not produce a trailing dash when slice(60) cuts mid-dash-run', () => {
    // 'a'×59 + '!' + 'a' → after lower+replace: 'a'×59 + '-' + 'a'
    // slice(60) gives 'a'×59 + '-' (ends in dash). Old code returns this.
    // New code trims after slice, returning 'a'×59.
    const input = 'a'.repeat(59) + '!a';
    expect(agentSlug(input, '0xabc')).toBe('a'.repeat(59));
  });
});

describe('walletSuffixedSlug', () => {
  const DEGENAI = '0xDf15aF9E38d713E5eF207D1b54b91b1dBBE6cC29';

  it('appends a dash and the first 8 hex chars of the wallet, lowercased', () => {
    expect(walletSuffixedSlug('degenai', DEGENAI)).toBe('degenai-df15af9e');
  });

  it('matches what migration 0013 produces for a short slug', () => {
    // LEFT(slug || '-' || lower(substring(wallet without 0x, 1, 8)), 60)
    expect(walletSuffixedSlug('luna', '0x134cB62033120baf7E6993204f182e98caf7da8D')).toBe('luna-134cb620');
  });

  it('accepts a wallet without the 0x prefix', () => {
    expect(walletSuffixedSlug('degenai', 'Df15aF9E38d713E5eF207D1b54b91b1dBBE6cC29')).toBe('degenai-df15af9e');
  });

  it('keeps the whole suffix when the slug is already 60 chars, and stays within 60', () => {
    const out = walletSuffixedSlug('a'.repeat(60), DEGENAI);
    expect(out).toBe(`${'a'.repeat(51)}-df15af9e`);
    expect(out).toHaveLength(60);
  });

  it('does not leave a double dash where the slug is cut', () => {
    const slug = `${'a'.repeat(50)}-bbbbbbbbb`; // cut at 51 chars ends on the dash
    expect(walletSuffixedSlug(slug, DEGENAI)).toBe(`${'a'.repeat(50)}-df15af9e`);
  });

  it('differs from the slug it disambiguates', () => {
    for (const slug of ['x', 'agent-df15af9e', 'a'.repeat(60)]) {
      expect(walletSuffixedSlug(slug, DEGENAI)).not.toBe(slug);
    }
  });
});
