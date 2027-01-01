import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { onePot as file } from '@/cases/one-pot-22-billion';
import { CaseFigures } from '../CaseFigures';
import { everyToken } from '../everyToken';
import { Seen } from '../Seen';
import { Drawing } from '../LinkedWallets';
import { spotsOf } from '../spots';
import { lay, STRAND_PIECE, STRAND_ROOM, STRAND_TALL, STRAND_WIDE, string } from '../strand';
import { closestOf, homeOf, nearest, opening, settle, viewOn, type Point } from '../view';

const { beads } = file.strand;
const shapes = [['wide', STRAND_WIDE], ['tall', STRAND_TALL], ['whole screen', STRAND_ROOM]] as const;

describe('the thread of tokens', () => {
  it.each(shapes)('has every token once, in the order they were traded, %s', (_name, f) => {
    const { words, months } = string(beads, f);
    expect(words.map((w) => w.bead)).toEqual(beads.map((_, i) => i));
    expect(words.map((w) => w.text)).toEqual(beads.map((b) => b.name));
    expect(months.map((m) => m.text)).toEqual(['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
  });

  it.each(shapes)('keeps every name inside the frame and clear of the others, %s', (_name, f) => {
    const d = string(beads, f);
    const all = [...d.words, ...d.months].map((w) => ({ text: w.text, left: w.x, right: w.x + w.width, top: w.middle[1] - w.size * 0.4, bottom: w.middle[1] + w.size * 0.4 }));
    expect(all.filter((a) => a.left < f.side - 0.1 || a.right > f.width - f.side + 0.1 || a.bottom >= d.height)).toEqual([]);
    const touching = all.flatMap((a, i) =>
      all.slice(i + 1).filter((b) => {
        const beside = a.right + f.air * 2 <= b.left || b.right + f.air * 2 <= a.left;
        return !beside && a.bottom >= b.top && b.bottom >= a.top;
      }),
    );
    expect(touching).toEqual([]);
  });

  it.each(shapes)('sets a name larger the more was traded in it, %s', (_name, f) => {
    const { words } = string(beads, f);
    const sorted = [...words].sort((a, b) => beads[a.bead!]!.usd - beads[b.bead!]!.usd);
    sorted.forEach((w, i) => i && expect(w.size).toBeGreaterThanOrEqual(sorted[i - 1]!.size));
    expect(Math.max(...words.map((w) => w.size))).toBe(f.large);
    expect(Math.min(...words.map((w) => w.size))).toBeGreaterThanOrEqual(f.small);
  });

  it.each(shapes)('is one thread, with a start and a loose end inside the frame, %s', (_name, f) => {
    const { thread, start, end, height } = string(beads, f);
    expect(thread).toMatch(/^M[\d., QCHM-]+$/);
    expect(thread).not.toContain('NaN');
    const xs = [...thread.matchAll(/[MQCH ,]?(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    expect(xs.length).toBeGreaterThan(beads.length * 4);
    for (const [x, y] of [start, end]) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(f.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(height);
    }
  });
});

describe('what a name opens', () => {
  const cards = everyToken();

  it('is a card for every token, with its address, its first trade and how much was traded', () => {
    expect(cards).toHaveLength(beads.length);
    for (const [i, card] of cards.entries()) {
      expect(card.node?.address).toMatch(/^0x[0-9a-f]{40}$/);
      expect(card.lines[0]!.tx).toMatch(/^0x[0-9a-f]{64}$/);
      expect(card.title.startsWith(beads[i]!.name)).toBe(true);
      expect(card.text).toMatch(new RegExp(`^Token ${i + 1} of ${beads.length}\\. The group made [\\d,]+ trades? with it, for \\$[\\d,]+[ .,]`));
      expect(card.text).not.toMatch(/undefined|NaN|null|\s{2}/);
    }
    expect(new Set(cards.map((c) => c.node!.address)).size).toBe(beads.length);
  });

  it('leads from one token to the next, and at the end to where the money is now', () => {
    const { spots } = spotsOf(file);
    const all = new Map([...spots, ...cards].map((s) => [s.id, s]));
    let at = spots[0]!;
    const seen = [at.id];
    while (at.next) {
      at = all.get(at.next.id)!;
      seen.push(at.id);
    }
    expect(seen).toHaveLength(beads.length + 2);
    expect(at.id).toBe('end');
  });

  it('opens along the whole word, not only in its middle', () => {
    const long = cards.find((c) => c.title === 'Effective Accelerationism')!;
    const [x, y] = long.at.wide;
    const marks = cards.map((c) => ({ at: c.at.wide, size: c.size.wide, half: c.half!.wide, id: c.id }));
    expect(nearest(marks, [x - long.half!.wide + 3, y], 4)?.id).toBe(long.id);
    expect(nearest(marks, [x + long.half!.wide - 3, y], 4)?.id).toBe(long.id);
  });
});

describe('what a buyer saw', () => {
  const html = renderToStaticMarkup(<Seen seen={file.seen} />);
  const panels = [...html.matchAll(/<svg[^>]*>(.*?)<\/svg>/g)].map((m) => m[1]!).filter((svg) => svg.includes('sn-'));
  /** The area of a path made of boxes: MxyhWvHh-Wz. */
  const area = (d: string) => [...d.matchAll(/M[-\d.e]+ [-\d.e]+h([\d.]+)v([\d.]+)/g)].reduce((sum, m) => sum + Number(m[1]) * Number(m[2]), 0);

  it('draws the money of outsiders to the scale of the rest', () => {
    const { pot, others } = file.seen.parts[0]!;
    const r = (name: string) => Number(new RegExp(`class="${name}"[^>]* r="([\\d.]+)"`).exec(panels[0]!)![1]);
    expect((r('sn-others') / r('sn-pot')) ** 2).toBeCloseTo(others / pot, 8);
    // Small, and still to be seen: a ring shows where it is.
    expect(r('sn-others')).toBeGreaterThan(0.6);
    expect(r('sn-ring')).toBeGreaterThan(r('sn-others') + 5);
  });

  it.each([1, 2])('has exactly one dot for each address, panel %s', (i) => {
    const { pot, others } = file.seen.parts[i]!;
    const cell = 300 / Math.ceil(Math.sqrt(pot + others));
    const [red, rest] = [...panels[i]!.matchAll(/<path d="([^"]+)"/g)].map((m) => area(m[1]!) / cell ** 2);
    expect(red).toBeCloseTo(pot, 3);
    expect(rest).toBeCloseTo(others, 3);
  });

  it('says in words what each panel shows', () => {
    for (const part of file.seen.parts) expect(html).toContain(part.text.slice(0, 20));
  });
});

describe('a drawing longer than the screen', () => {
  const html = renderToStaticMarkup(<CaseFigures file={file} />);

  it('is sent whole, in both shapes, and folded by the style sheet alone', () => {
    expect(html.match(/class="st-name/g)).toHaveLength(2 * beads.length);
    expect(html).not.toMatch(/class="fold"[^>]*data-open/);
    // Without scripts and on paper nobody could open it, so there it is never folded.
    const css = readFileSync(join(process.cwd(), 'src/components/evidence/evidence.css'), 'utf8');
    const [outside, inside] = css.split('@media screen and (scripting: enabled) {');
    expect(outside).toMatch(/\.fold-go \{\s*display: none;/);
    expect(outside).not.toMatch(/\.fold-in|mask-image/);
    expect(inside!.split('\n}\n')[0]).toMatch(/\.fold:not\(\[data-open\]\) \.fold-in \{\s*max-height/);
  });

  it('opens with a button that says what it does and what it opens', () => {
    const [, attributes, label] = /<div class="fold-go"><button ([^>]*)>([^<]*)</.exec(html)!;
    expect(label).toBe(`Show all ${beads.length} tokens`);
    expect(attributes).toContain('aria-expanded="false"');
    const id = /aria-controls="([^"]+)"/.exec(attributes!)![1];
    expect(html).toContain(`<div class="fold-in" id="${id}">`);
  });

  it('draws its thread once and uses it twice', () => {
    for (const shape of ['wide', 'tall']) {
      expect(html.match(new RegExp(`id="strand-${shape}"`, 'g'))).toHaveLength(1);
      expect(html.match(new RegExp(`href="#strand-${shape}"`, 'g'))).toHaveLength(2);
    }
  });

  // Folded, it shows neither of the names the headline promises, so the words above it say where they are.
  it('says above the drawing how to read it, and when OpenAI and Claude come', () => {
    expect(html.indexOf(file.linked.about!)).toBeGreaterThan(0);
    expect(html.indexOf(file.linked.about!)).toBeLessThan(html.indexOf('st-svg'));
    for (const name of ['OpenAI', 'Claude']) expect(beads.find((b) => b.name === name)!.at.slice(0, 7)).toBe('2026-06');
  });

  it('links the list of all of them', () => {
    expect(html).toContain(`<a href="/decodes/${file.slug}/tokens.csv">All ${beads.length} tokens as a list</a>`);
  });

  it('is a piece of it beside other findings', () => {
    const piece = renderToStaticMarkup(<Drawing file={file} shape="wide" label="" piece />);
    const [from, to] = file.strand.piece;
    expect(piece.match(/class="st-name/g)).toHaveLength(to - from);
    // About as high as the other drawings there.
    const { width, height } = string(beads.slice(from, to), STRAND_PIECE);
    expect(height / width).toBeGreaterThan(0.5);
    expect(height / width).toBeLessThan(0.85);
  });

  // All of it on a phone is a strip: nine times as close as that was still smaller than on the page.
  it.each([
    ['phone', STRAND_TALL, [390, 520], 358],
    ['laptop', STRAND_WIDE, [1068, 860], 784],
  ] as [string, typeof STRAND_WIDE, Point, number][])('comes closer than it was on the page, %s', (_name, f, room, onPage) => {
    const { height } = string(beads, f);
    const home = homeOf([f.width, height], room);
    const before = onPage / f.width;
    const first = opening(home, room, { size: before * Math.sqrt(f.width * height) });
    expect(room[0] / first.w / before).toBeGreaterThan(1.3);
    expect(first.x).toBeLessThan(0);
    expect(first.y).toBeLessThan(0);
    const near = viewOn([f.width / 2, height / 2], home, closestOf(home));
    expect((room[0] / near.w) * f.small).toBeGreaterThan(28);
  });

  // As a column it was a strip on a large screen, with names five pixels high.
  it.each([
    ['large window', [1530, 1285], 9],
    ['laptop', [896, 800], 5.5],
    ['full screen', [1536, 1080], 8.5],
  ] as [string, Point, number][])('fills a screen that lies on its side with all of it, %s', (_name, room, least) => {
    const column = homeOf([STRAND_WIDE.width, string(beads, STRAND_WIDE).height], room);
    const home = homeOf([STRAND_ROOM.width, string(beads, STRAND_ROOM).height], room);
    expect((room[0] / home.w) * STRAND_ROOM.small).toBeGreaterThan(least);
    expect(column.w / home.w).toBeGreaterThan(1.5);
  });

  // The full screen takes the names from the page and lays them out again. What opens was placed from the list.
  it('puts every name where its card is, whichever way it was laid out', () => {
    const page = renderToStaticMarkup(<Drawing file={file} shape="wide" label="" />);
    const texts = [...page.matchAll(/<text class="([^"]+)"[^>]* font-size="([\d.]+)" textLength="([\d.]+)"[^>]*>([^<]*)</g)];
    expect(texts).toHaveLength(beads.length + 9);
    const again = lay(texts.map(([, , size, width, text], bead) => ({ text: text!, size: Number(size), width: Number(width), bead })), STRAND_ROOM);
    const names = again.placed.filter((_, i) => texts[i]![1] !== 'st-month');
    expect(names.map((w) => w.middle)).toEqual(everyToken().map((card) => card.at.wide));
    const { spots } = spotsOf(file);
    expect([again.start, again.end]).toEqual([spots[0]!.at.wide, spots[1]!.at.wide]);
  });

  it('comes back to the middle for whoever scrolls out to the end', () => {
    const home = homeOf([1960, 1500], [1530, 1285]);
    const out = settle({ ...home, x: home.x + 400, y: home.y - 300 }, home);
    expect([out.x, out.y]).toEqual([home.x, home.y]);
    const near = viewOn([300, 300], home, 3);
    expect(settle(near, home)).toEqual(near);
  });

  // The buttons stand in the bottom right corner, 156 pixels high, and the ring around the end of the thread is 20 more.
  it('shows the end of the thread above the buttons on a phone', () => {
    const { height, end } = string(beads, STRAND_TALL);
    const home = homeOf([STRAND_TALL.width, height], [390, 520]);
    for (const scale of [3, 8, closestOf(home)]) {
      const v = viewOn(end, home, scale * (home.h / 520));
      expect(v.h).toBeLessThan(height);
      expect((end[1] - v.y) / v.h).toBeLessThan(1 - 176 / 520);
    }
  });
});

describe('the finding on its page', () => {
  const html = renderToStaticMarkup(<CaseFigures file={file} />);

  it('says what was traded, how sure we are, and what we do not know', () => {
    expect(html).toContain('likely one operator');
    expect(html).toContain('Confidence');
    expect(file.caveat).toMatch(/don't know who/);
  });

  it('names nobody and accuses nobody', () => {
    const said = JSON.stringify({ ...file, strand: undefined }).toLowerCase();
    for (const word of ['fraud', 'fake', 'wash', 'scam', 'rug', 'stole', 'criminal', '\u2014']) expect(said, word).not.toContain(word);
  });
});
