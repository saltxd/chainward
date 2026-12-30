import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import data from '@/cases/termix-on-chain.data.json';
import { SamplePage } from '../sample-page';
import { SAMPLE_PDF } from '../sample-pdf-link';

const decode = readFileSync(join(process.cwd(), '../../deliverables/termix-on-chain/decode.md'), 'utf8');
const html = renderToStaticMarkup(<SamplePage />);
const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

// The sample is only worth showing if a reader can check it: nothing on it may be made up.
describe('sample page', () => {
  it('takes the totals from the published decode', () => {
    for (const n of ['18,862', '19,900', '5,384', '13,417', '488', '27.02%', '71.82%', '0.39%', '99.11%', '3,726', '720', '680', '$2,988.90', '98 seconds', '$28.68', '$26.94']) {
      expect(text, n).toContain(n);
      expect(decode, n).toContain(n);
    }
  });

  it('adds up to the whole list, with the three small rows of the decode in one', () => {
    expect(5384 + 13417 + 611 + 488).toBe(19900);
    expect(61 + 418 + 132).toBe(611);
    expect(5384 + 13417 + 61).toBe(18862);
    expect(0.27 + 0.31 + 0.19).toBeCloseTo(0.77);
  });

  // "Paid or funded each other" on one row read as if the other rows had not.
  it('says how the 18,862 paid each other, and what the table adds', () => {
    expect(text).toContain('18,862 of 19,900 wallets bought jobs from each other');
    expect(text).toContain('What we found, besides hiring each other');
    expect(text).toContain('5,384 Also linked by a direct transfer');
    expect(decode).toContain('18,862 wallets that hire each other');
  });

  it('links only transactions the decode cites or the case was built from', () => {
    const txs = [...html.matchAll(/\/tx\/(0x[0-9a-f]{64})/g)].map((m) => m[1]!);
    const known = decode + JSON.stringify(data);
    expect(txs.length).toBeGreaterThan(3);
    for (const tx of txs) expect(known).toContain(tx);
  });

  // The free page has to be worth having, and show plainly what is not on it.
  it('shows a part of the full check and says how much is missing', () => {
    expect(text).toContain('All 19,900 wallets, one row each');
    expect(text).toContain('19,897 more rows in the file.');
    expect(text).toContain('6 of 64 groups.');
  });

  it('ends with the two things to do next, both leading to the form', () => {
    const offers = html.slice(html.indexOf('class="offers"'));
    expect(offers).toMatch(/href="#ask">Ask for the full check</);
    expect(offers).toMatch(/href="#ask">Ask about monitoring</);
    expect(offers).toContain('Sep 22, 21:39 UTC');
  });

  // Nothing watches a payout list yet, so the page may only offer to talk about it.
  it('does not sell monitoring as a service that is running', () => {
    expect(text).toContain("We don't watch lists automatically yet.");
    expect(text).not.toMatch(/turn on monitoring|we watch|paid monthly|you would have been sent/i);
  });

  it('says what it cannot tell, and uses no em dashes', () => {
    expect(text).toContain("What we can't tell you");
    expect(html).not.toContain('—');
  });

  it('offers the sheet as a file that is there', () => {
    expect(html).toContain(`href="${SAMPLE_PDF}"`);
    const file = readFileSync(join(process.cwd(), 'public', SAMPLE_PDF));
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.length).toBeLessThan(400_000);
  });
});
