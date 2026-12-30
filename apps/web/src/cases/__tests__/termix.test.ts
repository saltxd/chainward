import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { getCase } from '..';
import { confidenceOf, operatorId } from '../confidence';
import data from '../termix-on-chain.data.json';
import { termix } from '../termix-on-chain';
import type { Ties } from '../types';

const decode = readFileSync(join(process.cwd(), '../../deliverables/termix-on-chain/decode.md'), 'utf8');
const { group, funding, cashOut, elsewhere, threads, shown } = data;

// Everything drawn on the page comes from this file, so it has to agree with itself and with the article.
describe('the TermiX case', () => {
  it('counts the same wallets in the drawing as in the words', () => {
    expect(threads).toHaveLength(group.threads);
    expect(threads.reduce((n, t) => n + t.wallets, 0)).toBe(group.wallets);
    expect(threads.reduce((n, t) => n + t.cashed.length, 0)).toBe(cashOut.wallets);
    expect(group.pairs * 2).toBe(group.wallets);
    // Twins stand next to each other and are equally long, or the drawing's rungs would hang in the air.
    for (let i = 0; i < threads.length; i += 2) expect(threads[i]!.wallets).toBe(threads[i + 1]!.wallets);
    for (const t of threads) for (const k of t.cashed) expect(k).toBeLessThan(t.wallets);
  });

  it('accounts for every dollar of the $10,000', () => {
    expect(funding.usd).toBe(10_000);
    expect(group.jobsUsd - group.paidOutUsd).toBeCloseTo(group.feesUsd, 2);
    const left = funding.usd - group.feesUsd - cashOut.usd - elsewhere.usd;
    expect(left).toBeGreaterThan(0);
    expect(termix.flow.rest).toContain(`$${left.toFixed(2)}`);
  });

  it('agrees with the published article', () => {
    for (const n of ['$503,066', '$507,564', '18,862', '19,900', '51,968,526', '124,808,836', '$2,988.90', '98 seconds']) expect(decode, n).toContain(n);
    expect(decode).toContain(termix.flow.contract.address);
    expect(decode).toContain('a custodial smart-contract account');
    // The article cites one of the 79 payments to the collecting wallet.
    expect(shown.some(({ left }) => left.sent && decode.includes(left.sent.tx))).toBe(true);
  });

  // "Same funder" through a custodian proves little, so the page may not rest on it.
  it('says how much of the group holds without the custodial account', () => {
    expect(group.tiedWithoutFunder).toBeGreaterThan(group.wallets * 0.95);
    expect(termix.caveat).toContain(`${group.tiedWithoutFunder} of the ${group.wallets}`);
  });

  it('names whole, valid addresses and transactions', () => {
    for (const a of [termix.flow.from, termix.flow.contract]) expect(getAddress(a.address)).toBe(a.address);
    for (const w of shown.flatMap((r) => [r.left, r.right])) {
      expect(w.address).toMatch(/^0x[0-9a-f]{40}$/);
      for (const p of [...w.got, ...(w.sent ? [w.sent] : [])]) expect(p.tx).toMatch(/^0x[0-9a-f]{64}$/);
    }
  });

  // The article says the public version leaves the wallet list out.
  it('publishes only the wallets it shows, not the group', () => {
    const wallets = new Set(JSON.stringify(data).match(/0x[0-9a-f]{40}(?![0-9a-f])/g));
    expect(wallets.size).toBe(shown.length * 2 + 2);
  });

  it('has a picture to share, in both shapes', () => {
    for (const [name, width, height] of [['linked-wallets', 1200, 675], ['linked-wallets-tall', 1080, 1350]] as const) {
      const path = join(process.cwd(), `public/decodes/${termix.slug}/${name}.png`);
      expect(existsSync(path), name).toBe(true);
      const png = readFileSync(path);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    }
  });

  it('is found by its article, and no other article has one', () => {
    expect(getCase('termix-on-chain')).toBe(termix);
    expect(getCase('venice-on-chain')).toBeNull();
  });
});

describe('confidence', () => {
  const ties = (t: Partial<Ties>): Ties => ({ wallets: 10, byTransfer: 0, inBurst: 0, atSignup: 0, sameCashOut: 0, ...t });

  it('is high only when a payment ties in every wallet and something else agrees', () => {
    expect(confidenceOf(ties({ byTransfer: 10, sameCashOut: 3 }))).toBe('High');
    expect(confidenceOf(ties({ byTransfer: 10 }))).toBe('Medium');
    expect(confidenceOf(ties({ byTransfer: 9, sameCashOut: 9 }))).toBe('Medium');
  });

  it('never calls timing alone high', () => {
    expect(confidenceOf(ties({ inBurst: 10, atSignup: 10 }))).toBe('Medium');
    expect(confidenceOf(ties({ atSignup: 4 }))).toBe('Low');
  });

  it('gives an operator the same ID however the address is written', () => {
    const id = operatorId(termix.operatorAnchor);
    expect(id).toMatch(/^OP-[0-9A-F]{6}$/);
    expect(operatorId(termix.operatorAnchor.toUpperCase().replace('0X', '0x'))).toBe(id);
  });
});
