import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { asideWallets, bankr, earned, hubWallets, paidFor, QUIET, quietBnkr, smallWallets, type TyingPayment } from '@/cases/bankr-season-2';
import data from '@/cases/bankr-season-2.data.json';
import termixData from '@/cases/termix-on-chain.data.json';
import { SamplePage } from '../sample-page';
import { SAMPLE_PDF } from '../sample-pdf-link';

const decode = readFileSync(join(process.cwd(), '../../deliverables/termix-on-chain/decode.md'), 'utf8');
const html = renderToStaticMarkup(<SamplePage />);
const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const [first, second] = bankr.groups;
const way = (w: { payments: TyingPayment[] }, ...ways: TyingPayment['way'][]) => w.payments.filter((p) => ways.includes(p.way));

// The sample is only worth showing if a reader can check it: nothing on it may be made up.
describe('sample page', () => {
  it('gives every winner one call, and every reward one place', () => {
    expect(bankr.linked.wallets + bankr.loose.wallets + QUIET).toBe(bankr.winners);
    expect(hubWallets + asideWallets + smallWallets).toBe(bankr.linked.wallets);
    expect(bankr.linked.bnkr + bankr.loose.bnkr + quietBnkr).toBe(bankr.bnkr);
    const { knots, beside, singles } = bankr.loose.drawn;
    expect(knots.reduce((sum, n) => sum + n, 0) + beside.length + singles).toBe(bankr.loose.wallets);
    expect(bankr.groups.length + bankr.small.length).toBe(27);
    expect(bankr.linked.beyond).toBeLessThan(bankr.linked.bnkr / 5);
    for (const n of ['88 of 916 winners look linked', 'Hold 88', 'Look 60', 'Pay 768', 'in 27 groups', 'Only a second check found 26 of them.']) expect(text).toContain(n);
    expect(text).toContain('The other 62 earned most of it, about $2,890. 61 are in 25 small groups of two to five, and one is tied to the group of 20 by a second wallet.');
  });

  it('says about the two groups what their payments say', () => {
    // "It paid for 15 of their memberships", "about 0.012 ETH", "mostly within half a minute"
    expect(first!.wallets).toHaveLength(20);
    const paid = first!.wallets.flatMap((w) => paidFor(w) ?? []);
    expect(paid).toHaveLength(15);
    expect(paid.filter((p) => p.seconds <= 30)).toHaveLength(12);
    for (const p of paid) expect(parseFloat(p.eth.amount)).toBeCloseTo(0.0125, 2.5);
    const days = paid.map((p) => p.eth.at.slice(0, 10)).sort();
    expect([days[0], days.at(-1)]).toEqual(['2026-07-10', '2026-07-29']);
    // "16 of the 20 sent it money too: about $340 in all, mostly fees from token launches", which are paid in WETH
    expect(first!.wallets.filter((w) => way(w, 'sent').length)).toHaveLength(16);
    const sent = first!.wallets.flatMap((w) => way(w, 'sent').map((p) => p.amount));
    const sum = (unit: RegExp) => sent.filter((a) => unit.test(a)).reduce((n, a) => n + parseFloat(a.replace('$', '')), 0);
    const [weth, eth, usd] = [sum(/ WETH$/), sum(/ ETH$/), sum(/^\$/)];
    // What 0.0113 ETH brought them in dollars, swap by swap: one ETH was about $1,830 then.
    expect(Math.round(((weth + eth) * 1830 + usd) / 10) * 10).toBe(340);
    expect(weth / (weth + eth)).toBeGreaterThan(0.85);
    // Only one of them is tied to a winner outside the two groups, and says so.
    expect(first!.aside!.map((i) => first!.wallets[i]!.note)).toEqual([expect.stringContaining('we only count it here.')]);

    const got = second!.wallets.filter((w) => way(w, 'got').length);
    expect([second!.wallets.length, got.length, got.filter((w) => (paidFor(w)?.seconds ?? 999) <= 120).length]).toEqual([6, 3, 2]);
    expect(second!.wallets.filter((w) => !got.includes(w)).map((w) => way(w, 'sent').length > 0)).toEqual([true, true, true]);
    // First the money went in, a day later it came out.
    expect([...new Set(second!.wallets.flatMap((w) => way(w, 'sent')).map((p) => p.at.slice(0, 10)))]).toEqual(['2026-07-14']);
    expect([...new Set(second!.wallets.flatMap((w) => way(w, 'got')).map((p) => p.at.slice(0, 10)))]).toEqual(['2026-07-15']);
  });

  // What speaks against a finding is worth as much as the finding, so it is counted the same way.
  it('says what weakens it, and proves that too', () => {
    // Every one of them has its own membership on the page.
    expect(bankr.groups.map((g) => g.wallets.filter((w) => way(w, 'club').some((p) => p.amount === '$20.00')).length)).toEqual([20, 6]);
    expect(bankr.groups.map((g) => g.wallets.filter((w) => w.claimed).length)).toEqual([1, 0]);
    const dollars = bankr.groups.map((g) => Math.round(earned(g) * bankr.price));
    expect(dollars).toEqual([90, 66]);
    expect(dollars[0]).toBeLessThan(15 * 20);
    expect(dollars[1]).toBeLessThan(6 * 20);
    expect(text).toContain('those 15 memberships cost $300, all 20 together earned about $90 in BNKR, and only one has collected its reward.');
    expect(text).toContain('all six memberships cost $120, together they earned about $66 in BNKR, and none has collected its reward.');
    expect(text).toContain("In both groups the BNKR came to less than the memberships cost. But the season also promised AI credits, which the chain doesn't show.");
    expect(text.match(/could be one person, or a service that sets up accounts for others\./g)).toHaveLength(1);
  });

  it('links every payment it counts, and none that is not in the case', () => {
    const txs = new Set([...html.matchAll(/\/tx\/(0x[0-9a-f]{64})/g)].map((m) => m[1]!));
    const all = bankr.groups.flatMap((g) => g.wallets.flatMap((w) => w.payments.map((p) => p.tx)));
    expect(new Set(all)).toEqual(txs);
    expect(text).toContain('All 20 wallets and their payments');
    expect(text).toContain('All 6 wallets and their payments');
    // One line for each, so nothing is hidden behind another.
    const lines = bankr.groups.flatMap((g) => g.wallets.flatMap((w) => w.payments.map((p) => w.address + p.tx + p.way + p.amount)));
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.length).toBe(120);
  });

  // It is a real program with real winners. The two largest groups are shown to be checked. Nobody else is named,
  // neither on the page nor in the file behind it.
  it('names nobody but the two groups', () => {
    const mine = new Set(bankr.groups.flatMap((g) => [g.hub, ...g.wallets.map((w) => w.address)]));
    expect(mine.size).toBe(28);
    const inFile = new Set(JSON.stringify(data).match(/0x[0-9a-f]{40}(?![0-9a-f])/g));
    expect(inFile).toEqual(mine);
    const sheet = html.slice(html.indexOf('<article class="sheet"'), html.indexOf('</article>'));
    const shown = new Set([...sheet.matchAll(/\/address\/(0x[0-9a-f]{40})/g)].map((m) => m[1]!));
    expect(shown).toEqual(mine);
    expect(text).toContain('This sample is public, so we only count them here.');
  });

  // It shows wallets under Hold that broke no rule we know of, so it says that, and where to object.
  it('is fair to the people behind the wallets', () => {
    expect(text).toContain('We found no Bankr rule against a second account, so a link here is a question, not a broken rule.');
    expect(text).toContain('Is one of these wallets yours? Write to hello@chainward.ai and we will look again.');
  });

  it('never calls anyone anything', () => {
    expect(text).not.toMatch(/\b(rings?|frauds?|scams?|fakes?|farm\w*|cheat\w*|operators?|caught|culprits?|sybils?)\b/i);
    expect(text).toContain('look linked');
    expect(text).toContain("Bankr didn't order it.");
  });

  // The free page has to be worth having, and show plainly what is not on it.
  it('shows a part of the full check and says how much is missing', () => {
    expect(text).toContain('All 916 winners, one row each');
    expect(text).toContain('913 more rows in the file.');
    expect(text).toContain('The full check lists every one.');
  });

  it('takes the bad one from the published decode', () => {
    for (const n of ['18,862', '19,900', '5,384', '13,417', '488', '$503,066', '$507,564', '$2,988.90', '98 seconds']) {
      expect(text, n).toContain(n);
      expect(decode, n).toContain(n);
    }
    expect(5384 + 13417 + 611 + 488).toBe(19900);
    // What the decode counts as paying each other, and what it can't tell about.
    expect(61 + 418 + 132).toBe(611);
    expect(5384 + 13417 + 61).toBe(18862);
    expect(html).toContain(termixData.cashOut.address);
  });

  it('ends with the two things to do next, both leading to the form', () => {
    const offers = html.slice(html.indexOf('class="offers"'));
    expect(offers).toMatch(/href="#ask">Ask for the full check</);
    expect(offers).toMatch(/href="#ask">Ask about monitoring</);
    // The alert is about the other project, not about the list above it.
    expect(text).toContain('What 326 wallets did on TermiX, a marketplace for AI agents, Sep 22, 21:39 UTC');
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
