import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Masthead and footer read the session and node telemetry; not this test's subject.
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
import { PICKED } from '../_home/picked';
import { PER_COLUMN, PER_LINE, ROWS } from '../_home/walk';
import { getAllDecodes, getDecodeBySlug } from '@/lib/decodes';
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

/** From the tag that carries `mark` to the end of its section. */
function section(html: string, mark: string): string {
  const start = html.indexOf(mark);
  return start === -1 ? '' : html.slice(html.lastIndexOf('<', start), html.indexOf('</section>', start));
}

function render() {
  const html = renderToStaticMarkup(<HomePage />);
  return {
    html,
    text: plain(html),
    hero: section(html, 'class="hero"'),
    close: section(html, 'id="ask"'),
  };
}

async function renderCheck(chain?: string) {
  const html = renderToStaticMarkup(await CheckPage({ searchParams: Promise.resolve({ chain }) }));
  return { html, text: plain(html), door: section(html, 'aria-label="For platforms"') };
}

// The only sale so far came from a program with a payout and a measured loss to
// linked wallets. So the page asks that buyer one question a stranger can
// repeat, shows one real case, and has one thing to do. The free tools have /check.
describe('home page', () => {
  it('opens with the one question, who it is for, and one field to answer it', () => {
    const { html, hero } = render();
    expect(html.match(/<h1/g)).toHaveLength(1);
    const question = 'How many of your winners are the same person?';
    expect(plain(hero.match(/<h1[\s\S]*?<\/h1>/)![0]).trim()).toBe(question);
    // Its words are animated one by one. Read aloud it stays one sentence.
    expect(hero).toContain(`aria-label="${question}"`);
    expect(plain(hero)).toMatch(/Sybil check for airdrops ?, points and contests/);
    // The number that makes a stranger stop, before any scrolling, and in the search result.
    expect(plain(hero)).toContain('18,862 of 19,900 wallets at one project paid each other.');
    expect(HOME_DESCRIPTION).toContain('18,862 of 19,900 wallets were paying each other');
    expect(hero).toContain('Who is paying out?');
    expect(hero).toContain('Get a free check');
    // One field first. The contact is asked for once there is something to check.
    expect(hero).not.toContain('Where should we write to you?');
  });

  // The number is the claim a stranger doubts, so it leads to the case, and the case to its source.
  it('leads from the claim to the case and from the case to its source', () => {
    const { html, hero } = render();
    expect(hero).toMatch(
      /<a class="peek-box" href="#case" aria-label="18,862 of 19,900 wallets at one project paid each other\. See it\."/,
    );
    const story = section(html, 'id="case"');
    expect(plain(story)).toContain('18,862 were paying each other.');
    expect(story).toContain('<a href="/decodes/termix-on-chain">Source</a>');
    expect(html).toContain('<a href="/screen#sample">See one that came back mostly clean</a>');
  });

  // A reader took "Your program" for something technical: to many in crypto a program is a smart
  // contract. The form says project, and the page says what happens after a name is typed.
  it('asks for a project in plain words and says what happens next', () => {
    const { html, hero, close } = render();
    for (const part of [hero, close]) expect(plain(part)).not.toMatch(/\bprogram\b/i);
    // Most of the people we want have not paid yet, so there is a list to send. They must not think this form takes it.
    expect(plain(section(html, 'id="get"'))).toContain(
      "You send your project's name. We write back, and you email us the list. Already paid out? The name is enough: the payouts are public.",
    );
    // Someone who only wants one wallet looked up has a way out next to the form.
    for (const part of [hero, close]) expect(part).toContain('<a href="/check">Check it here</a>');
    expect(plain(html)).not.toMatch(/\bprogram\b/i);
  });

  // The people who run airdrops call this a sybil check, and that is what they search for.
  it('uses the word the buyer uses, next to what it means', () => {
    const { hero, text } = render();
    expect(plain(hero)).toContain(
      'We check your payout list before the money goes out: how many wallets are linked, and what ties them.',
    );
    expect(JSON.stringify(metadata.title)).toMatch(/^\{"absolute":"Sybil check for airdrops/);
    expect(HOME_DESCRIPTION).toMatch(/sybil/);
    expect(text).toContain('Is this a sybil check? Yes. A sybil is one person using many wallets');
    // Every list gets the first; the other two depend on what we can read that day.
    expect(text).toContain('We check who first funded each wallet. We add links by timing, or by where the money ends up, when we can.');
  });

  // The proof on this page is an investigation of a named project. Someone about to type
  // their own project's name has to know that theirs will not be the next one.
  it('says that a project that asks is never written about, before and after the form', () => {
    const { hero, close, text, html } = render();
    for (const part of [hero, close]) {
      expect(plain(part)).toMatch(/Private : the results go only to you \. We don't publish or sell your project's name, your list or what we find\./);
      expect(part).toContain('<a href="/privacy">What we keep</a>');
    }
    expect(text).toContain(
      "will you write about us? The one person who runs ChainWard, and the companies whose tools we use . We won't write about you: we don't publish or sell your project's name, your list or what we find, and the results go only to you.",
    );
    // Tools of other companies see the list while we work, so "never shared" would be wrong.
    expect(html).toContain('<a href="/privacy">the companies whose tools we use</a>');
    expect(text).not.toMatch(/don't publish or share/);
  });

  // The free part and the paid part, in the same words here and on /screen.
  it('says what is free and what the rest costs', () => {
    const { html, text } = render();
    // The sheet in it has sections of its own.
    const get = plain(html.slice(html.indexOf('id="get"'), html.indexOf('id="often"')));
    expect(get).toContain('You get this page about your own list, within 48 hours of sending it. Free the first time, for up to 1,000 wallets. A longer list? Ask us first.');
    expect(get).toContain('The full check, $125, names every wallet and its group, the transactions behind each link');
    // The page promised the list with its payments to everyone once. Only the full check has that.
    expect(text).toContain('So the full check is a list to review, with the transactions next to every group');
    expect(text).toContain('The full check shows the payments behind every group, so you can overrule us.');
    // What the page is for: a call on every wallet, and one of them is always "pay".
    expect(get).toMatch(/Hold 5,384 .* Look 13,417 .* 611 .* Pay 488 look like ordinary users\. \$1,991 in fees\. Pay them\./);
    expect(text).toContain('The first check of your first list is free, for up to 1,000 wallets');
    expect(text).toContain('The full check is $125 for one list of up to 1,000 wallets on Base or BNB Chain, paid when it is delivered.');
    expect(text).toContain('Never a cut of the payout.');
    // The offer comes right after the case, not at the end of the page.
    const order = ['case', 'group', 'get', 'often', 'limits', 'questions', 'ask'].map((id) => html.indexOf(`id="${id}"`));
    expect(order[0]).toBeGreaterThan(0);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  // The form is on /screen and under every article too, and most of those readers hold a phone.
  it('stacks the form on narrow screens on every page, not only this one', () => {
    expect(askCss).toMatch(/@media \(max-width: 860px\) \{\s*\.press \.ask-fields \{\s*flex-direction: column/);
    // The home page's own form: nothing of it may reach the others.
    const rules = css.match(/[^{}]*\.ask-[a-z-]+[^{}]*\{/g)!.flatMap((rule) => rule.replace(/\/\*[\s\S]*?\*\//g, '').split(/,(?![^(]*\))/));
    expect(rules.length).toBeGreaterThan(20);
    for (const rule of rules) expect(rule).toContain('.deep');
  });

  it('leads a lost visitor to the payout check first', () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html.indexOf('href="/screen"')).toBeGreaterThan(-1);
    expect(html.indexOf('href="/screen"')).toBeLessThan(html.indexOf('href="/check"'));
    expect(html).not.toMatch(/hire an AI/);
  });

  it('asks again at the end, and always shows an address to write to', () => {
    const { hero, close } = render();
    expect(close).toContain('Who is paying out?');
    expect(close).toContain('Where should we write to you?');
    expect(hero).toContain('href="mailto:hello@chainward.ai?subject=Free%20first%20check"');
  });

  // A phone's header leaves the ask to the page while the same button is in view. Hidden, it is no tab stop either.
  it('keeps the ask in reach between the forms without adding a stray tab stop', () => {
    expect(render().html).toContain('<a class="bar-ask" href="#ask">Get a free check</a>');
    expect(css).toMatch(/\n\.deep \.bar-ask \{[^}]*visibility: hidden;/);
    expect(css).toMatch(/\n\.deep \.bar--asks \.bar-ask \{[^}]*visibility: visible;/);
  });

  // In crypto nobody signs in: you connect a wallet. Nobody needs one to ask, so it is never the main thing.
  it('offers to connect a wallet, and says that asking needs none', () => {
    const { html, text } = render();
    expect(html).toContain('<a class="bar-wallet" href="/login">Connect wallet</a>');
    expect(text).not.toMatch(/sign in/i);
    expect(text).toContain("you don't have to connect a wallet");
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

  // The price stands with the questions and on /screen. Next to a form it would answer a question nobody has asked yet.
  it('names no price beside a form', async () => {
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
      '19,900', '483,738', '$25.4', '18,862', '488', '$503,066', '$507,564',
      '$137,159', '5,384', '13,417', '86 seconds', '400', '$49.83', '$74.75', '$2,988.90', '98 seconds',
    ]) {
      expect(source).toContain(n);
      expect(text).toContain(n);
    }
    for (const wallets of ROWS) expect(text).toContain(wallets.toLocaleString('en-US'));
    expect(source).toContain('79 cycling wallets');
    expect(plain(html.slice(html.indexOf('class="ties"')))).toMatch(/79 Same exit Sent \$2,988\.90/);
    // The case names its project right under the promise that ours is private.
    expect(text).toContain('Our own pick, never a customer.');
  });

  // One number for one thing: the case and the sheet once gave the fees of the same 488 wallets over different days,
  // and 18,862 linked wallets came out as 18,801 further down.
  it('gives the same wallets the same numbers in the case and on the sheet', () => {
    const { html } = render();
    const [story, sheet] = [plain(section(html, 'id="case"')), plain(html.slice(html.indexOf('class="paysheet"'), html.indexOf('id="often"')))];
    for (const fees of ['$1,991', '$503,066']) for (const part of [story, sheet]) expect(part).toContain(fees);
    expect(story).toContain('Another 550 fit neither group.');
    expect(sheet).toContain('550 fit only part of the pattern, and for 61 of the 18,862 we found no second link');
    expect(ROWS[0]! + ROWS[1]! + 61).toBe(18_862);
    expect(550 + 61).toBe(ROWS[2]);
    // The counts under the picture are the ones in the headlines, wherever somebody stops scrolling.
    expect([...section(html, 'class="counts"').matchAll(/<b class="num">([\d,]+)<\/b>/g)].map(([, n]) => n)).toEqual(['19,900', '18,862', '488']);
  });

  // The sheet rounds the fees of the published table, and says where the rest of them came from.
  it('accounts for every wallet and every dollar of fees on the sheet', () => {
    expect(ROWS.reduce<number>((sum, wallets) => sum + wallets, 0)).toBe(19_900);
    const { html } = render();
    const sheet = plain(html.slice(html.indexOf('class="paysheet"'), html.indexOf('id="often"')));
    const [total, ...parts] = [...sheet.matchAll(/\$([\d,]+) in fees/g)].map(([, dollars]) => Number(dollars!.replace(',', '')));
    expect(parts).toHaveLength(4);
    expect(parts.reduce((sum, dollars) => sum + dollars)).toBe(total);
    const source = JSON.stringify(getDecodeBySlug('termix-on-chain'));
    for (const exact of ['$137,159.06', '$364,555.95', '$1,990.84']) expect(source).toContain(exact);
  });

  it('gives every wallet its own dot there, in parts as large as their numbers', () => {
    const { html } = render();
    for (const [name, way, per] of [['lines', 'h', PER_LINE], ['columns', 'v', PER_COLUMN]] as const) {
      const drawn = [...html.matchAll(new RegExp(`class="crowd-${name}"[^>]*><path d="([^"]*)"`, 'g'))].map(([, d]) => d!);
      // A stroke of 139.01 is dashed into 140 dots.
      const dots = drawn.map((d) => [...d.matchAll(new RegExp(`${way}(\\d+)\\.01`, 'g'))].map(([, length]) => Number(length) + 1));
      expect(dots.map((rows) => rows.reduce((sum, n) => sum + n))).toEqual([...ROWS]);
      for (const rows of dots) expect(rows.slice(0, -1).every((n) => n === per)).toBe(true);
    }
  });

  // One dramatic case invites "was that just them?". The clean ones are in the count, and nobody is named.
  it('says how often it happens, in pictures that match the words', () => {
    const { html, text } = render();
    const often = section(html, 'id="often"');
    expect(plain(often)).toContain('That was one project. In December we read 23 more.');
    // A ring for each one with linked wallets, none for the clean ones: all in one row, and again in parts for a phone.
    const rows = often.match(/<svg class="projects [\s\S]*?<\/svg>/g)!;
    const rings = rows.map((svg) => svg.match(/class="projects-ring"/g)?.length ?? 0);
    const dots = rows.map((svg) => svg.match(/h\.01/g)?.length ?? 0);
    expect(rings).toEqual([15, 8, 7, 0, 0]);
    expect(dots).toEqual([23, 8, 7, 8, 0]);
    expect(often).toContain('and 23 more: 15 with a ring for linked wallets, 8 without.');
    // A red line is a payment, everywhere on the page, so nothing red runs from one project to the next.
    const [first, second] = [...rows[0]!.matchAll(/class="projects-ring" d="M([\d.]+) /g)].map(([, x]) => Number(x));
    expect(second! - first!).toBeGreaterThan(2 * 15.5);
    expect(plain(often)).toContain('15 had linked wallets on the list.');
    expect(plain(often)).toContain('8 came back with nothing.');
    expect(plain(often)).toContain('this is not a survey');
    expect(text).toContain('It was the answer at 8 of the 23 projects we read in December.');
    // The empty place is the visitor's own project, and leads to the form.
    expect(rows.map((svg) => svg.includes('projects-yours'))).toEqual([true, false, false, false, true]);
    expect(often).toMatch(/Yours\.<\/b>.*<a href="#ask">Get a free check<\/a>/);
  });

  // The newest finding may be about anything. These three are about who gets paid, and each has to be there.
  it('shows three published findings about linked wallets, and the way to all of them', () => {
    const { html, text } = render();
    const open = html.slice(html.indexOf('class="open '), html.indexOf('class="open-all"'));
    expect([...open.matchAll(/href="\/decodes\/([^"]+)"/g)].map(([, slug]) => slug)).toEqual(PICKED);
    for (const slug of PICKED) expect(getDecodeBySlug(slug)).toBeTruthy();
    expect(text).toContain(`All ${getAllDecodes().length} findings, free to read`);
  });

  // The strongest claim on the page stands on an account that other people use too.
  it('says what weakens the group next to its drawing, and what each step moved', () => {
    const group = plain(section(render().html, 'id="group"'));
    expect(group).toContain('What weakens it: Other people can use a custodial account too. Leave it out, and payments still tie 318 of the 326 together.');
    expect(group).toContain('$10,000 from a custodial account');
    expect(group).toContain('Two by two they hired only each other: 12,333 jobs, $303,070.');
    expect(group).toContain('$2,988.90 into a collecting wallet');
  });

  it('says what a link does and does not prove', () => {
    const { text } = render();
    expect(text).toContain('A link is not a person.');
    expect(text).toContain('Teams, families and services fund wallets too.');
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

describe('home page picture and motion', () => {
  it('is dark in light mode too, like its picture', () => {
    expect(render().html).toContain('data-tone="deep"');
  });

  // One of them missing means no picture at all: the engine stops and the page stays with its words.
  it('has every piece the live picture looks for', () => {
    const { html } = render();
    const wanted = readFileSync(join(process.cwd(), 'src/app/_home/parts.ts'), 'utf8');
    const selectors = [...wanted.slice(0, wanted.indexOf('export type Parts')).matchAll(/(?:one|querySelectorAll)(?:<[^>]+>)?\('([^']+)'\)/g)].map(([, s]) => s!);
    expect(selectors.length).toBeGreaterThan(20);
    for (const selector of selectors.filter((s) => s !== '.ph-colophon')) {
      const last = selector.split(' ').at(-1)!;
      const [, kind, name] = last.match(/^([.#]?)(\[data-count=\w+\]|[\w-]+)$/)!;
      const pattern = name!.startsWith('[')
        ? name!.slice(1, -1).replace('=', '="') + '"'
        : kind === '.' ? `class="(?:[^"]* )?${name}(?: [^"]*)?"` : kind === '#' ? `id="${name}"` : `<${name}[ >]`;
      expect(html, selector).toMatch(new RegExp(pattern));
    }
  });

  it('hides decoration from screen readers, and gives every picture words', () => {
    const { html } = render();
    for (const cls of ['stage', 'crowd', 'peek-down']) {
      const tags = html.match(new RegExp(`<[a-z]+ class="${cls}[ "][^>]*>`, 'g'))!;
      for (const tag of tags) expect(tag).toContain('aria-hidden="true"');
    }
    for (const picture of html.match(/<(canvas|svg)[^>]*>/g)!) expect(picture).toMatch(/aria-label="|aria-hidden="true"/);
    expect(html).not.toContain('<img');
  });

  // The field, the pinned case and everything that comes up on scroll are added in the browser.
  // What the server sends has to be the whole story, also for a browser that adds nothing.
  it('sends the whole story in words, laid out without the live field', () => {
    const { html } = render();
    expect(html).toContain('<div class="home" data-field="flat">');
    expect(html).not.toContain('data-reveal');
    const story = plain(section(html, 'id="case"'));
    for (const words of ['19,900 wallets. From the outside, a hit.', '18,862 were paying each other.', '488 looked like ordinary users.']) {
      expect(story).toContain(words);
    }
  });

  it('stops its own animations under Reduce Motion', () => {
    const reduce = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduce).toMatch(
      /\.press\.deep \*,\s*\.press\.deep ::before,\s*\.press\.deep ::after \{\s*animation: none !important;\s*transition: none !important/,
    );
  });

  it('only names files that exist', () => {
    const { html } = render();
    const live = readFileSync(join(process.cwd(), 'src/app/_home/live-field.tsx'), 'utf8');
    const named = [...live.matchAll(/\/story\/[\w.-]+/g)].map((m) => m[0]);
    expect(named).toEqual(['/story/termix-field.bin']);
    for (const path of [...named, HOME_OG_IMAGE.url]) expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    // It reads in the site's own type, which the layout asks for: no font of its own.
    expect(html).not.toContain('/fonts/');
    expect(css).not.toContain('@font-face');
    expect(JSON.stringify(metadata.openGraph)).toContain(HOME_OG_IMAGE.url);
  });
});
