import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Masthead and dateline read the session and node telemetry; not this test's subject.
vi.mock('@/components/press', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/press')>();
  return {
    ...actual,
    PressShell: ({ children, tone }: { children: ReactNode; tone?: string }) => <div data-tone={tone}>{children}</div>,
    Masthead: () => null,
    Colophon: () => null,
  };
});

// The check form uses the app router; there is none in a static render.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/',
}));

import HomePage, { metadata } from '../page';
import CheckPage from '../check/page';
import { getDecodeBySlug } from '@/lib/decodes';
import { HOME_DESCRIPTION, HOME_OG_IMAGE } from '@/lib/siteCopy';
import NotFound from '../not-found';

const css = readFileSync(join(process.cwd(), 'src/app/_home/home.css'), 'utf8');
const askCss = readFileSync(join(process.cwd(), 'src/app/_home/ask.css'), 'utf8');

function plain(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

function section(html: string, label: string): string {
  const start = html.indexOf(`aria-label="${label}"`);
  return start === -1 ? '' : html.slice(start, html.indexOf('</section>', start));
}

function render() {
  const html = renderToStaticMarkup(<HomePage />);
  return {
    html,
    text: plain(html),
    hero: section(html, 'For reward programs'),
    close: html.slice(html.indexOf('id="ask"')),
  };
}

async function renderCheck(chain?: string) {
  const html = renderToStaticMarkup(await CheckPage({ searchParams: Promise.resolve({ chain }) }));
  return { html, text: plain(html), door: section(html, 'For platforms') };
}

// The only sale so far came from a program with a payout and a measured loss to
// linked wallets. So the page asks that buyer one question a stranger can
// repeat, shows one real case, and has one thing to do. The free tools have /check.
describe('home page', () => {
  it('opens with the one question, who it is for, and one field to answer it', () => {
    const { html, hero } = render();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(hero).toMatch(/<h1[^>]*>How many of your winners are the same person\?<\/h1>/);
    expect(plain(hero)).toContain('Paying out an airdrop, points or contest prizes?');
    // The number that makes a stranger stop, before any scrolling, and in the search result.
    expect(plain(hero)).toContain('18,862 of the 19,900 wallets were paying each other.');
    expect(HOME_DESCRIPTION).toContain('18,862 of 19,900 wallets were paying each other');
    expect(hero).toContain('Which project is paying out?');
    expect(hero).toContain('Get a free check');
    // One field first. The contact is asked for once there is something to check.
    expect(hero).not.toContain('Where should we write to you?');
  });

  // The number is the claim a stranger doubts, so it can be checked where it is made.
  it('puts the proof next to the claim and the ask', () => {
    const { hero } = render();
    expect(hero).toContain('<a href="/screen#sample">18,862 of the 19,900 wallets were paying each other.</a>');
  });

  // A reader took "Your program" for something technical: to many in crypto a program is a smart
  // contract. The form says project, and says what happens after a name is typed.
  it('asks for a project in plain words and says what happens next', () => {
    const { html, hero, close } = render();
    for (const part of [hero, close]) expect(plain(part)).not.toMatch(/\bprogram\b/i);
    const steps = hero.match(/<ol class="hero-steps"[\s\S]*?<\/ol>/)![0];
    expect(steps.match(/<li>/g)).toHaveLength(3);
    // Most payouts can be read from public data, so sending a list is not a condition.
    expect(plain(steps)).toContain('We read its payouts on the blockchain, or ask for the list.');
    // Someone who only wants one wallet looked up has a way out next to the form.
    expect(hero).toContain('<a href="/check">Check it here</a>');
    expect(plain(html)).not.toMatch(/\bprogram\b/i);
  });

  // The people who run airdrops call this a sybil check, and that is what they search for.
  it('uses the word the buyer uses, next to what it means', () => {
    const { hero, text } = render();
    expect(plain(hero)).toContain('We run a sybil check on your list before the money goes out: which wallets are linked');
    expect(JSON.stringify(metadata.title)).toMatch(/^\{"absolute":"Sybil check for airdrops/);
    expect(HOME_DESCRIPTION).toMatch(/sybil/);
    expect(text).toContain('Is this a sybil check? Yes. A sybil is one person using many wallets');
    // Every list gets the first; the other two depend on what the record shows.
    expect(text).toContain('We check who first funded each wallet. Where the record allows it, we also look for the same moments');
  });

  // The proof on this page is an investigation of a named project. Someone about to type
  // their own project's name has to know that theirs will not be the next one.
  it('says that a project that asks is never written about, before and after the form', () => {
    const { hero, text } = render();
    expect(plain(hero)).toContain("We don't publish your project's name, your list or what we find.");
    expect(text).toContain("Will you write about us? No. We don't publish or sell your project's name, your list or what we find.");
    // Tools of other companies see the list while we work, so "never shared" would be wrong.
    expect(text).toContain('The companies whose tools we use are on the privacy page');
    expect(text).not.toMatch(/don't publish or share/);
  });

  // The free part and the paid part, in the same words here and on /screen.
  it('says what is free and how the rest is priced, without a price', () => {
    const { html, text } = render();
    const give = plain(section(html, 'What you send and what you get'));
    expect(give).toContain('Free the first time: one page you can forward.');
    expect(give).toContain('The full check, if you want it: every wallet with its group');
    expect(give).toContain('Hold the wallets linked by a transfer.');
    expect(text).toContain('one fixed price, agreed before we start');
    expect(text).toContain('Never a cut of the payout.');
    // The offer comes right after the case, not at the end of the page.
    expect(html.indexOf('class="give"')).toBeLessThan(html.indexOf('class="often"'));
  });

  // The form is on /screen and under every article too, and most of those readers hold a phone.
  it('stacks the form on narrow screens on every page, not only this one', () => {
    expect(askCss).toMatch(/@media \(max-width: 860px\) \{\s*\.press \.ask-fields \{\s*flex-direction: column/);
    expect(css).not.toContain('.ask-fields');
  });

  it('leads a lost visitor to the payout check first', () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html.indexOf('href="/screen"')).toBeGreaterThan(-1);
    expect(html.indexOf('href="/screen"')).toBeLessThan(html.indexOf('href="/check"'));
    expect(html).not.toMatch(/hire an AI/);
  });

  it('asks again at the end, and always shows an address to write to', () => {
    const { hero, close } = render();
    expect(close).toContain('Which project is paying out?');
    expect(close).toContain('Where should we write to you?');
    expect(hero).toContain('href="mailto:hello@chainward.ai?subject=Free%20first%20check"');
  });

  // Between the two forms a button follows the reader; it starts hidden, also from the keyboard.
  it('keeps the ask in reach between the forms without adding a stray tab stop', () => {
    const { html } = render();
    expect(html).toMatch(/<div class="follow follow--home" aria-hidden="true"><a href="#ask" tabindex="-1">/);
  });

  // Without JavaScript a plain form would put the visitor's contact in the page's address.
  it('never sends what is typed in a URL', () => {
    const { html } = render();
    const forms = html.match(/<form class="ask[^>]*>/g)!;
    expect(forms).toHaveLength(2);
    for (const form of forms) {
      expect(form).toContain('method="post"');
      // Chrome calls a form with a mailto: target "not secure".
      expect(form).not.toContain('action=');
    }
    // Off until the page can handle a press, so nothing typed is lost to a reload.
    expect(html.match(/<button type="submit" class="ask-go" disabled=""/g)).toHaveLength(2);
  });

  // The free check covers two chains. A program elsewhere should still ask, so
  // the limit stands in the questions, with a way in, and never in the hero.
  it('does not turn away programs on other chains in the hero', () => {
    const { hero, text } = render();
    expect(hero).not.toMatch(/Base|BNB/);
    // The form has no field for a chain, so the answer says where to write it.
    expect(text).toContain("On another one? Write it next to the project's name");
  });

  it('names no price for the payout check', async () => {
    const { hero, close } = render();
    const { door } = await renderCheck();
    for (const part of [hero, close, door]) expect(plain(part)).not.toMatch(/\$\s?\d|USDC/);
  });

  // Each number is quoted from the published investigation, not typed from memory.
  it('tells the case with numbers the published investigation contains', () => {
    const { text, html } = render();
    const decode = getDecodeBySlug('termix-on-chain');
    expect(decode).toBeTruthy();
    const source = JSON.stringify(decode);
    for (const n of [
      '19,900', '483,738', '18,862', '488', '$2.12', '$28.68', '$27.82', '$27.49',
      '680', '8,748', '79 cycling wallets', '$2,988.90', '98 seconds', '$49.83', '$74.75',
    ]) {
      expect(source).toContain(n);
      expect(text).toContain(n.replace(' cycling', ''));
    }
    expect(text).toContain('Addresses, not people.');
    expect(html).toContain('href="/decodes/termix-on-chain"');
  });

  // One dramatic case invites "was that just them?". The clean ones are in the count, and nobody is named.
  it('says how often it happens, in pictures that match the words', () => {
    const { html, text } = render();
    const often = section(html, 'How often it happens');
    expect(plain(often)).toContain('That was one project. In December we read 23 more.');
    expect(often.match(/queue--tied/g)).toHaveLength(15);
    expect(often.match(/queue--free/g)).toHaveLength(8);
    expect(plain(often)).toContain('15 had linked wallets on the list.');
    expect(plain(often)).toContain('8 came back with nothing.');
    expect(plain(often)).toContain('this is not a survey');
    expect(text).toContain('It was the answer at 8 of the 23 projects we read in December.');
    // The empty place is the visitor's own project, and leads to the form.
    expect(often).toMatch(/<a class="queue-ask" href="#ask">.*Yours\?/);
  });

  it('says what a link does and does not prove', () => {
    const { text } = render();
    expect(text).toContain('Does a link prove it is one person? No.');
    expect(text).toContain('not an automatic ban list');
  });

  // A visitor who has read as far as the ask has one thing left to do.
  it('ends with the ask, and leads old links to the free check', () => {
    const { html, close } = render();
    expect(close.match(/<h[23]/g)).toHaveLength(1);
    expect(html).not.toContain('Run a risk check');
    expect(html).toContain("if(location.hash==='#check')location.replace('/check')");
  });

  it('uses no em dashes in its own copy', async () => {
    expect(render().text).not.toContain('—');
    expect((await renderCheck()).text).not.toContain('—');
  });
});

describe('the free check page', () => {
  it('says in plain words what you paste and what you get', async () => {
    const { html, text } = await renderCheck();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(text).toContain('About to buy a token or pay a wallet? Paste the address first.');
    expect(text).toContain('we answer Pay or Hold, with the reason');
    expect(text).toContain('who launched it and whether they dumped it');
    expect(text).toContain('We only read the public blockchain record, and every answer links to it.');
    expect(html).toContain('Run a risk check');
    expect(text).not.toMatch(/Forensic/i);
  });

  it('keeps a free first check for launchpads, wallets and bots', async () => {
    const { door } = await renderCheck();
    expect(door).toContain('Run a launchpad, a wallet or a trading bot?');
    expect(door).toContain('daily feed');
    expect(door).toContain('Quoted per platform, paid on delivery.');
  });

  it('takes the chain from the old home page links', async () => {
    expect((await renderCheck('bsc')).html).toMatch(/aria-checked="true"[^>]*>BNB Chain/);
    expect((await renderCheck()).html).toMatch(/aria-checked="true"[^>]*>Base/);
  });
});

describe('home page pictures and motion', () => {
  it('is black in light mode too, like its film', () => {
    expect(render().html).toContain('data-tone="night"');
  });

  it('hides decoration from screen readers', () => {
    const { html } = render();
    for (const img of html.match(/<img[^>]*>/g) ?? []) expect(img).toContain('alt=""');
    for (const cls of ['film', 'cut-film film', 'thread']) {
      const at = html.indexOf(`class="${cls}"`);
      expect(at).toBeGreaterThan(-1);
      expect(html.slice(at, html.indexOf('>', at))).toContain('aria-hidden="true"');
    }
  });

  // The server sends pictures. Films are added in the browser, and only for
  // someone who has not asked for less motion or less data.
  it('sends stills first, never a film', () => {
    const { html } = render();
    expect(html).not.toContain('<video');
    expect(html).toContain('/story/queue.webp');
  });

  it('stops its own animations under Reduce Motion', () => {
    const reduce = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduce).toMatch(/\.torch \{\s*animation: none/);
    expect(reduce).toMatch(/\.ask-field \{\s*animation: none/);
  });

  it('only names pictures that exist', () => {
    const { html } = render();
    const named = new Set(html.match(/\/story\/[\w.-]+/g));
    expect(named.size).toBeGreaterThan(5);
    for (const path of [...named, HOME_OG_IMAGE.url]) expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    expect(JSON.stringify(metadata.openGraph)).toContain(HOME_OG_IMAGE.url);
  });
});
