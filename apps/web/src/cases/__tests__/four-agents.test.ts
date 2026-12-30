import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { dollars } from '@/lib/money';
import { getCase } from '..';
import { confidenceOf } from '../confidence';
import data from '../four-agents-one-wallet.data.json';
import { fourAgents } from '../four-agents-one-wallet';

const decode = readFileSync(join(process.cwd(), '../../deliverables/four-agents-one-wallet/decode.md'), 'utf8').replace(/\*\*/g, '');
const { totals, crowd, agents } = data;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Everything drawn on the page comes from this file, so it has to agree with itself and with the article.
describe('the Four Agents case', () => {
  it('accounts for every dollar, agent by agent and in all', () => {
    for (const a of agents) {
      expect(a.paidUsd + a.prizesUsd, a.name).toBeCloseTo(a.ownerUsd + a.jobsUsd + a.backUsd, 1);
      // The last prize went on to the owner, all of it.
      expect(a.lastSweep.usd, a.name).toBe(a.lastPrize.usd);
      expect(Date.parse(a.lastSweep.at) - Date.parse(a.lastPrize.at)).toBeLessThanOrEqual(totals.lastPrize.longestHeldSeconds * 1000);
    }
    expect(sum(fourAgents.agents.map((a) => a.to[0]!))).toBeCloseTo(totals.ownerUsd, 1);
    expect(totals.paidUsd + totals.prizesUsd).toBeCloseTo(totals.inUsd, 1);
    expect(sum(agents.map((a) => a.sweeps))).toBe(totals.sweeps);
  });

  it('agrees with the published article', () => {
    for (const usd of [totals.inUsd, totals.paidUsd, totals.prizesUsd, totals.ownerUsd, totals.jobsUsd, totals.backUsd]) expect(decode).toContain(dollars(usd));
    for (const a of agents) for (const usd of [a.paidUsd, a.prizesUsd, a.ownerUsd, a.jobsUsd]) expect(decode, a.name).toContain(dollars(usd));
    for (const n of ['1,152', '1,101', '5,076', '2,053 / 1,007 / 999 / 1,017', '77 seconds apart', '43,890,127']) expect(decode, n).toContain(n);
    for (const { name } of agents) expect(decode).toContain(name);
    expect(crowd).toEqual({ wallets: 1152, paidAll: 1101 });
  });

  it('is high confidence by the same rule as every case', () => {
    expect(confidenceOf(fourAgents.linked.ties)).toBe('High');
  });

  // The article is about who owns the agents, and says so about the crowd too.
  it('does not blame the owner for the buyers', () => {
    expect(fourAgents.caveat).toContain("also hires agents with a different owner address");
    expect(JSON.stringify(fourAgents)).not.toMatch(/fake|fraud|wash|self-?purchas/i);
  });

  it('names whole, valid addresses and transactions', () => {
    for (const { node } of [...fourAgents.flow.from, ...fourAgents.flow.to]) expect(getAddress(node.address)).toBe(node.address);
    for (const a of agents) {
      expect(a.address).toMatch(/^0x[0-9a-f]{40}$/);
      for (const tx of [a.launch.tx, a.lastPrize.tx, a.lastSweep.tx, a.largestSweep.tx]) expect(tx).toMatch(/^0x[0-9a-f]{64}$/);
    }
  });

  // "Buyer wallet addresses are third-party data and are not published."
  it('publishes no buyer', () => {
    expect(new Set(JSON.stringify(data).match(/0x[0-9a-f]{40}(?![0-9a-f])/g))).toEqual(new Set(agents.map((a) => a.address)));
  });

  it('has a picture to share, in both shapes', () => {
    for (const [name, width, height] of [['linked-wallets', 1200, 675], ['linked-wallets-tall', 1080, 1350]] as const) {
      const path = join(process.cwd(), `public/decodes/${fourAgents.slug}/${name}.png`);
      expect(existsSync(path), name).toBe(true);
      const png = readFileSync(path);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    }
  });

  it('is found by its article', () => {
    expect(getCase('four-agents-one-wallet')).toBe(fourAgents);
  });
});
