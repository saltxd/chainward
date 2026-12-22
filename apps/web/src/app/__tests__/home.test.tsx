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
    PressDateline: () => null,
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
import { getAllDecodes, getDecodeBySlug } from '@/lib/decodes';
import { HOME_OG_IMAGE } from '@/lib/siteCopy';

const css = readFileSync(join(process.cwd(), 'src/app/_home/home.css'), 'utf8');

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

async function render() {
  const html = renderToStaticMarkup(await HomePage({ searchParams: Promise.resolve({}) }));
  return {
    html,
    text: plain(html),
    hero: section(html, 'For reward programs'),
    close: html.slice(html.indexOf('id="ask"'), html.indexOf('id="check"')),
    door: section(html, 'For platforms'),
  };
}

// The only sale so far came from a program with a payout and a measured loss to
// linked wallets. So the page asks that buyer one question a stranger can
// repeat, shows one real case, and has one thing to do. The free tools follow.
describe('home page', () => {
  it('opens with the one question, who it is for, and one field to answer it', async () => {
    const { html, hero } = await render();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(hero).toMatch(/<h1[^>]*>How many of your winners are the same person\?<\/h1>/);
    expect(plain(hero)).toContain('Paying out points, an airdrop or trading rewards? Before the money goes out,');
    expect(hero).toContain('Your program');
    expect(hero).toContain('Check it free');
    // One field first. The contact is asked for once there is something to check.
    expect(hero).not.toContain('Where should we answer?');
  });

  it('asks again at the end, and always shows an address to write to', async () => {
    const { hero, close } = await render();
    expect(close).toContain('Your program');
    expect(close).toContain('Where should we answer?');
    expect(hero).toContain('href="mailto:hello@chainward.ai?subject=Free%20first%20check"');
  });

  // Between the two forms a button follows the reader; it starts hidden, also from the keyboard.
  it('keeps the ask in reach between the forms without adding a stray tab stop', async () => {
    const { html } = await render();
    expect(html).toMatch(/<div class="follow" aria-hidden="true"><a href="#ask" tabindex="-1">/);
  });

  // Without JavaScript a plain form would put the visitor's contact in the page's address.
  it('never sends what is typed in a URL', async () => {
    const { html } = await render();
    const forms = html.match(/<form class="ask[^>]*>/g)!;
    expect(forms).toHaveLength(2);
    for (const form of forms) expect(form).toContain('method="post"');
  });

  // The free check covers two chains. A program elsewhere should still ask, so
  // the limit stands in the questions, with a way in, and never in the hero.
  it('does not turn away programs on other chains in the hero', async () => {
    const { hero, text } = await render();
    expect(hero).not.toMatch(/Base|BNB/);
    expect(text).toContain('On another one? Put it in the form');
  });

  it('names no price for the payout check', async () => {
    const { hero, close, door } = await render();
    for (const part of [hero, close, door]) expect(plain(part)).not.toMatch(/\$\s?\d|USDC/);
  });

  // Each number is quoted from the published investigation, not typed from memory.
  it('tells the case with numbers the published investigation contains', async () => {
    const { text, html } = await render();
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

  it('says what a link does and does not prove', async () => {
    const { text } = await render();
    expect(text).toContain('Does a link prove it is one person? No.');
    expect(text).toContain('not an automatic ban list');
  });

  it('keeps the free check, in plain words: what you paste and what you get', async () => {
    const { html, text } = await render();
    expect(html).toContain('id="check"');
    expect(text).toContain('About to buy a token or pay a wallet? Paste the address first.');
    expect(text).toContain('we answer Pay or Hold, with the reason');
    expect(text).toContain('who launched it and whether they dumped it');
    expect(text).toContain('We only read the public blockchain record, and every answer links to it.');
    expect(text).not.toMatch(/Forensic/i);
  });

  it('keeps the order: the ask, the free check, the findings, the guide, recent checks', async () => {
    const { html } = await render();
    const at = ['id="ask"', 'id="check"', 'aria-label="Latest findings"', 'aria-label="For platforms"', 'aria-label="How to read a report"', 'aria-label="Recent wallet checks"'].map((s) => html.indexOf(s));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('shows the newest findings with their dates', async () => {
    const { html } = await render();
    const newest = getAllDecodes()[0]!;
    const latest = plain(section(html, 'Latest findings'));
    const month = new Date(newest.date).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    expect(latest).toContain(newest.title);
    expect(latest).toContain(`${month} ${new Date(newest.date).getUTCDate()}`);
  });

  it('keeps a free first check for launchpads, wallets and bots', async () => {
    const { door } = await render();
    expect(door).toContain('Run a launchpad, a wallet or a trading bot?');
    expect(door).toContain('free first check');
    expect(door).toContain('daily feed');
    expect(door).toContain('Quoted per platform, paid on delivery.');
  });

  it('uses no em dashes in its own copy', async () => {
    const { text } = await render();
    // Titles of findings are quoted as published.
    const own = getAllDecodes().slice(0, 3).reduce((t, d) => t.replace(d.title, '').replace(d.subtitle ?? '', ''), text);
    expect(own).not.toContain('—');
  });
});

describe('home page pictures and motion', () => {
  it('is black in light mode too, like its film', async () => {
    expect((await render()).html).toContain('data-tone="night"');
  });

  it('hides decoration from screen readers', async () => {
    const { html } = await render();
    for (const img of html.match(/<img[^>]*>/g) ?? []) expect(img).toContain('alt=""');
    for (const cls of ['film', 'cut-film film', 'thread']) {
      const at = html.indexOf(`class="${cls}"`);
      expect(at).toBeGreaterThan(-1);
      expect(html.slice(at, html.indexOf('>', at))).toContain('aria-hidden="true"');
    }
  });

  // The server sends pictures. Films are added in the browser, and only for
  // someone who has not asked for less motion or less data.
  it('sends stills first, never a film', async () => {
    const { html } = await render();
    expect(html).not.toContain('<video');
    expect(html).toContain('/story/queue.webp');
  });

  it('stops its own animations under Reduce Motion', () => {
    const reduce = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduce).toMatch(/\.torch \{\s*animation: none/);
    expect(reduce).toMatch(/\.ask-field \{\s*animation: none/);
  });

  it('only names pictures that exist', async () => {
    const { html } = await render();
    const named = new Set(html.match(/\/story\/[\w.-]+/g));
    expect(named.size).toBeGreaterThan(5);
    for (const path of [...named, HOME_OG_IMAGE.url]) expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    expect(JSON.stringify(metadata.openGraph)).toContain(HOME_OG_IMAGE.url);
  });
});
