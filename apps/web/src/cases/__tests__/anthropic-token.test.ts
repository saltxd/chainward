import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { count, dollars, wholeDollars } from '@/lib/money';
import { getCase } from '..';
import data from '../anthropic-token-220k-pool.data.json';
import { anthropicToken } from '../anthropic-token-220k-pool';
import each from '../anthropic-token-220k-pool.trades.json';
import { confidenceOf } from '../confidence';

const decode = readFileSync(join(process.cwd(), '../../deliverables/anthropic-token-220k-pool/decode.md'), 'utf8').replace(/\*\*/g, '');
const { trades, totals, loop, crowd } = data;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const cents = (usd: number) => Math.round(usd * 100);
const bought = trades.filter(([, usd]) => usd! > 0);
const sold = trades.filter(([, usd]) => usd! < 0);
const equal = bought.filter(([, usd]) => usd === 189_000);

// Everything drawn on the page comes from this file, so it has to agree with itself and with the article.
describe('the "Anthropic" token case', () => {
  it('accounts for every trade and every dollar', () => {
    expect(totals.traderTrades + totals.ownerTrades + crowd.trades + crowd.outsideTrades).toBe(totals.trades);
    expect(cents(totals.traderUsd + totals.ownerUsd + crowd.usd + crowd.outsideUsd)).toBe(cents(totals.usd));
    expect(sum(trades.map(([, usd]) => Math.abs(usd!)))).toBeCloseTo(totals.largeUsd, 0);
    expect([bought.length, sold.length]).toEqual([332, 288]);
    // One purchase after the other at first, then in turn.
    expect(trades.slice(0, 44)).toEqual(equal);
    trades.slice(44).forEach(([, usd], i) => expect(usd! > 0).toBe(i % 2 === 0));
  });

  it('shows money that went out and came back', () => {
    expect(loop.in).toBe(bought.length);
    // One more payment back than purchases, and never away for long.
    expect(loop.back).toBe(loop.in + 1);
    expect(each).toHaveLength(trades.length);
    each.forEach(([tx, away], i) => {
      expect(tx).toMatch(/^0x[0-9a-f]{64}$/);
      if (trades[i]![1]! > 0) {
        // A payment that came back earlier in the same block was for the trade before.
        expect(away).toBeGreaterThan(0);
        expect(away).toBeLessThanOrEqual(loop.longestSeconds);
      } else expect(away).toBeNull();
    });
    expect(new Set(each.map(([tx]) => tx)).size).toBe(each.length);
    // Never more than it had been given and the little it had: the volume is this money again and again.
    expect(loop.most).toBeLessThan(loop.lent[0]!.usd + loop.had + 5);
    expect(totals.largeUsd / loop.most).toBeGreaterThan(290);
  });

  it('agrees with the article', () => {
    for (const usd of [loop.got.usd, ...loop.lent.map((p) => p.usd), ...loop.returned.map((p) => p.usd), loop.most, sum(equal.map(([, usd]) => usd!)), crowd.usd, crowd.outsideUsd]) {
      expect(decode).toContain(dollars(usd));
    }
    for (const usd of [totals.traderUsd, totals.usd, totals.ownerUsd, crowd.outsideUsd, crowd.outsideNet]) expect(decode).toContain(wholeDollars(usd));
    // The article has the second part with its exact cents, each trade here is rounded to one.
    expect(decode).toContain(dollars(totals.largeUsd - sum(equal.map(([, usd]) => usd!))));
    for (const words of [`${equal.length} purchases of $189,000 each`, `${bought.length - equal.length} purchases and ${sold.length} sales`, `within ${loop.longestSeconds} seconds`, `${count(crowd.trades)} are tiny`, `by ${crowd.wallets} wallets`, `other ${crowd.outsideTrades} trades`, `Behind them are ${crowd.outsiders} wallets`]) {
      expect(decode, words).toContain(words);
    }
    for (const p of [loop.got, ...loop.lent, ...loop.returned, { at: data.first }, { at: data.last }]) expect(decode, p.at).toContain(p.at.slice(11, 19));
  });

  it('is high confidence by the same rule as every case', () => {
    expect(confidenceOf(anthropicToken.linked.ties)).toBe('High');
  });

  it('counts every small trader once, and knows when each got its dollars', () => {
    expect(sum(anthropicToken.crowd.payers.map((p) => p.paid))).toBe(crowd.wallets);
    // A thousand of them on Oct 3, then twice exactly the ones that traded here, the last time the day before the pool opened.
    expect(crowd.mornings.map((m) => [m.at.slice(0, 10), m.wallets])).toEqual([['2026-10-03', crowd.ofPaid], ['2026-10-10', crowd.wallets], ['2026-10-30', crowd.wallets]]);
    expect(loop.got.at.slice(0, 10)).toBe('2026-10-31');
    for (const { wallets, filled } of crowd.mornings) {
      // The two were given enough for a dollar each, and the article links what they were given.
      expect(sum(filled.map((p) => p.usd))).toBeGreaterThanOrEqual(wallets);
      for (const p of filled) expect(decode).toContain(p.tx);
    }
  });

  // The 198 are counted, not listed. Nor are the buyers who lost their money.
  it('names only wallets the article names', () => {
    const named = new Set(JSON.stringify([anthropicToken, data]).match(/0x[0-9a-f]{40}(?![0-9a-f])/g));
    expect(named.size).toBe(5);
    // In full, so that every shortened one in the article opens too.
    for (const address of named) expect(decode).toContain(address);
  });

  it('says what is not known, and calls nobody anything', () => {
    expect(anthropicToken.caveat).toContain("We don't know who holds the two wallets.");
    expect(JSON.stringify(anthropicToken)).not.toMatch(/fake|fraud|wash|scam|rug|stole|criminal|—/i);
  });

  it('has a picture to share, in both shapes', () => {
    for (const [name, width, height] of [['linked-wallets', 1200, 675], ['linked-wallets-tall', 1080, 1350]] as const) {
      const path = join(process.cwd(), `public/decodes/${anthropicToken.slug}/${name}.png`);
      expect(existsSync(path), name).toBe(true);
      const png = readFileSync(path);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    }
  });

  it('is found by its article', () => {
    expect(getCase('anthropic-token-220k-pool')).toBe(anthropicToken);
  });
});
