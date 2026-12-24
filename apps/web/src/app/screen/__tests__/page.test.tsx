import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ScreenPage, { metadata } from '../page';
import DocsPage from '../../docs/page';

// /screen sells one thing: check a list of wallets before paying them. The page
// states the price, what comes back and its limits in plain words, and never
// calls a wallet "safe".
describe('/screen', () => {
  const html = renderToStaticMarkup(<ScreenPage />);
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

  // People meet this page as a preview in a chat, before they see the site.
  it('shares its own card, not the wallet check\'s', () => {
    expect(metadata.openGraph.images[0]!.url).toBe('/story/og-screen.png');
    expect(metadata.twitter.images).toEqual(['/story/og-screen.png']);
    expect(existsSync(join(process.cwd(), 'public/story/og-screen.png'))).toBe(true);
  });

  it('names the offer', () => {
    expect(text).toContain('Check a payout list before you pay it');
  });

  // Same terms as the home page: a free first page, then one fixed price per list.
  // "By the size of the payout" read like a percentage, so the page says it isn't one.
  it('states the free first check and how a list is priced', () => {
    expect(text).toContain('The first check of your first list is free');
    expect(text).toContain('one fixed price, agreed before we start');
    expect(text).toContain('never a cut of the payout');
    expect(text).toContain('paid on delivery');
    expect(text).not.toMatch(/per wallet/);
    expect(text).toMatch(/USDC/);
  });

  it('says what comes back', () => {
    expect(text).toMatch(/share a funder/);
    expect(text).toMatch(/OFAC/);
  });

  // Fulfilment looks up each address at blockchain nodes and works with other companies'
  // tools, so the page can promise not to publish or sell the list, not that nobody else
  // handles it. The privacy page names them.
  it('promises only what fulfilment can keep', () => {
    expect(text).toContain("We don't publish or sell your list, your project's name or what we find.");
    expect(html).toContain('href="/privacy"');
    expect(text).not.toMatch(/stays private|privately|publish or share/i);
  });

  // The sample is a whole investigation. A list always gets the first-funder check; the rest depends on the record.
  it('promises a page like the sample, not the sample itself', () => {
    expect(text).toContain('a page like the one above, made from your list');
    expect(text).toContain('We always check which wallets were first funded by the same wallet.');
    expect(text).toContain('only there when the blockchain record shows them');
    expect(text).not.toMatch(/the page above|same tracing|The page you get back/);
  });

  it('says that real users can be tied together, with the limit the checker uses', () => {
    expect(text).toContain('Could you tie two real users together?');
    const checker = readFileSync(join(process.cwd(), '../../packages/decode/src/payout-screen.ts'), 'utf8');
    const limit = checker.match(/export const CHECK_RECIPIENTS = (\d+);/)![1];
    expect(text).toContain(`has paid ${limit} or more wallets`);
  });

  it('states the limits', () => {
    expect(text).toContain('A shared funder is not proof');
    // The checker looks up direct transfers of the native coin only. Stablecoins show up either way.
    expect(text).toContain("ETH or BNB that reached a wallet inside a contract call doesn't show up in this check, so we can miss a link.");
    expect(text).toMatch(/not compliance advice/);
  });

  it('gives the contact and worked examples', () => {
    expect(html).toContain('hello@chainward.ai');
    expect(html).toContain('href="/decodes/termix-on-chain"');
    expect(html).toContain('href="/decodes/set-and-earn-week-one"');
  });

  it('never says safe and uses no em dashes in its own copy', () => {
    // The shared masthead and dateline are site chrome; check the page's sections.
    const own = html.slice(html.indexOf('<article class="da">'), html.indexOf('</article>'));
    expect(own.length).toBeGreaterThan(500);
    expect(own).not.toMatch(/\bsafe\b/i);
    expect(own).not.toContain('—');
  });

  it('is linked from /docs', () => {
    expect(renderToStaticMarkup(<DocsPage />)).toContain('href="/screen"');
  });
});
