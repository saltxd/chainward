import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ScreenPage, { metadata } from '../page';
import DocsPage from '../../docs/page';
import HomePage from '../../page';
import { Colophon } from '@/components/press';

// /screen sells one thing: check a list of wallets before paying them. The page
// states the price, what comes back and its limits in plain words, and never
// calls a wallet "safe".
describe('/screen', () => {
  const html = renderToStaticMarkup(<ScreenPage />);
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

  // People meet this page as a preview in a chat, before they see the site.
  it('shares its own card, not the wallet check\'s', () => {
    expect(metadata.openGraph.images[0]!.url).toBe('/story/og-winners.png');
    expect(metadata.twitter.images).toEqual(['/story/og-winners.png']);
    expect(existsSync(join(process.cwd(), 'public/story/og-winners.png'))).toBe(true);
    // Screen readers and X get the picture's number from here.
    expect(metadata.openGraph.images[0]!.alt).toContain('916 dots, one for each winner of a real payout: 88 look linked');
  });

  it('names the offer', () => {
    expect(text).toContain('Check a payout list before you pay it');
  });

  // Same terms as the home page and llms.txt: a free first page, then one price per list.
  // "By the size of the payout" read like a percentage, so the page says it isn't one.
  it('states the free first check and how a list is priced', () => {
    expect(text).toContain('The first check of your first list is free, for up to 1,000 wallets.');
    const terms = '$125 for one list of up to 1,000 wallets on Base or BNB Chain';
    const home = renderToStaticMarkup(<HomePage />);
    for (const place of [text, home, readFileSync(join(process.cwd(), 'public/llms.txt'), 'utf8')]) expect(place).toContain(terms);
    expect(text).not.toMatch(/costs more/);
    // A free check of any length could use up what the live site shares with it.
    const docs = renderToStaticMarkup(<DocsPage />).replace(/\s+/g, ' ');
    expect(docs).toContain('The first check is free, for a list of up to 1,000 wallets.');
    expect(readFileSync(join(process.cwd(), 'public/llms.txt'), 'utf8')).toContain('Free first check of a first list, up to 1,000 wallets');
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

  // The sample is a whole investigation. A list always gets the first-funder check; the rest depends on what we can read.
  it('promises a page like the sample, not the sample itself', () => {
    expect(text).toContain('a page like the Bankr one above, made from your list');
    expect(text).toContain('We always check which wallets were first funded by the same wallet.');
    expect(text).toContain('We add links by timing, or by where the money ends up, when we can.');
    expect(text).not.toMatch(/record (shows|allows)/);
    expect(text).not.toMatch(/the page above|same tracing|The page you get back/);
  });

  // Someone we wrote to comes here to see whether the message is real, and how to answer it.
  it('names the account we write from, the one the footer links to', () => {
    expect(text).toMatch(/Did Marley write to you from @chainwardai on X\? Just answer there\./);
    const footer = renderToStaticMarkup(<Colophon />);
    const account = footer.match(/href="https:\/\/x\.com\/(\w+)"/)![1];
    expect(html).toContain(`<a href="https://x.com/${account}" target="_blank" rel="noopener noreferrer">@${account}</a>`);
  });

  // A contest that already paid, a firm that pays traders, a payout on another chain: none of them should stop here.
  it('says who it is for and what happens on another chain, in the same words as the home page', () => {
    expect(text).toContain('Paying out prizes, rewards, cashback, an airdrop or trading profits? Send us the list of wallets first.');
    expect(text).toContain('Who is paying out?');
    const home = renderToStaticMarkup(<HomePage />).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
    for (const line of [
      'We write back, and you email us the list. Already paid out? The name is enough: the payouts are public.',
      'for up to 1,000 wallets. A longer list? Ask us first.',
      "On another one? Write it next to the project's name, and we will tell you if we can read it.",
    ]) {
      expect(text).toContain(line);
      expect(home).toContain(line);
    }
  });

  // Amounts in the sample, its alert and the titles of findings are evidence, not prices.
  it('names one price in its own words, and no other', () => {
    const own = html.slice(html.indexOf('<article class="da">'), html.lastIndexOf('</article>')).replace(/<article class="sheet"[\s\S]*?<\/article>/, '').replace(/<section id="bad"[\s\S]*?<\/section>/, '').replace(/<div class="offer-alert">[\s\S]*?<\/div>/, '').replace(/<div class="recent">[\s\S]*?<\/div>/, '');
    expect(own).toContain('What you send');
    expect(new Set(own.match(/\$[\d,.]*\d/g))).toEqual(new Set(['$125']));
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
