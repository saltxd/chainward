import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { anthropicToken as file } from '@/cases/anthropic-token-220k-pool';
import { dollars } from '@/lib/money';
import { CaseFigures } from '../CaseFigures';
import { drawCrowd } from '../crowd';
import { everyTrade } from '../everyTrade';
import { spotsOf } from '../spots';
import { dotsIn, type Point } from '../view';
import { WHEEL_TALL, WHEEL_WIDE, drawWheel, radiusOf } from '../wheel';

const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/[\s\u00a0]+/g, ' ');
const { trades, money } = file.wheel;
const apart = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);
const shapes = [['wide', WHEEL_WIDE], ['tall', WHEEL_TALL]] as const;

describe('the wheel of trades', () => {
  it.each(shapes)('has a dot for every trade, none on another or outside the frame, %s', (_name, f) => {
    const { places, radii } = drawWheel(trades, money.usd, f);
    expect(places).toHaveLength(trades.length);
    places.forEach(([x, y], i) => {
      const r = radii[i]!;
      expect(Math.min(x - r, y - r, f.width - x - r, f.height - y - r)).toBeGreaterThan(0);
    });
    // One comparison for all 190,000 pairs: one each took a busy CI machine more than 5 s.
    const touching = places.flatMap((p, i) => places.slice(i + 1).flatMap((q, j) => (apart(p, q) > radii[i]! + radii[i + 1 + j]! ? [] : [`${i + 1} and ${i + j + 2}`])));
    expect(touching).toEqual([]);
  });

  it.each(shapes)('draws every dollar to one scale, %s', (_name, f) => {
    const { dots, radii } = drawWheel(trades, money.usd, f);
    const area = (r: number) => r * r;
    expect(area(radii[0]!) / area(radiusOf(money.usd, f))).toBeCloseTo(trades[0]! / money.usd, 6);
    expect(area(radii[44]!) / area(radii[0]!)).toBeCloseTo(trades[44]! / trades[0]!, 6);
    // On the page a dot is as wide as its stroke, to a tenth.
    for (const { sold, width, d } of dots) {
      const [first] = dotsIn(d);
      const i = drawWheel(trades, money.usd, f).places.findIndex((p) => p.join() === first!.join());
      expect(trades[i]! < 0).toBe(sold);
      expect(Math.abs(width - 2 * radii[i]!)).toBeLessThan(0.051);
    }
  });

  it.each(shapes)('leaves the way in free for the money, and room for its words, %s', (_name, f) => {
    const { places, radii } = drawWheel(trades, money.usd, f);
    const [x0, y0] = f.centre;
    places.forEach(([x, y], i) => {
      const beside = f.tall ? y < y0 : x < x0;
      if (beside) expect(Math.abs(f.tall ? x - x0 : y - y0)).toBeGreaterThan(radii[i]! + 4);
      expect(apart([x, y], f.centre) - radii[i]!).toBeGreaterThan(f.hole * 0.85);
    });
  });
});

describe('the traders', () => {
  const { payers, outsiders } = file.crowd;

  it.each(['wide', 'tall'] as const)('has a dot for each of them, a line for each it paid, and none in another, %s', (shape) => {
    const d = drawCrowd(payers.map((p) => p.paid), outsiders, shape);
    const [paid, loose] = [dotsIn(d.paid), dotsIn(d.loose)];
    expect([paid.length, loose.length]).toEqual([198, 70]);
    expect(d.rays.match(/M/g)).toHaveLength(198);
    expect(d.threads.match(/M/g)).toHaveLength(3);
    const all = [...paid, ...loose];
    const width = shape === 'wide' ? 5.4 : 3.7;
    for (const at of all) expect(Math.min(at[0], at[1], d.width - at[0], d.height - at[1])).toBeGreaterThan(width / 2);
    const touching = all.flatMap((p, i) => all.slice(i + 1).flatMap((q, j) => (apart(p, q) > width ? [] : [`${i} and ${i + 1 + j}`])));
    expect(touching).toEqual([]);
  });
});

describe('the page of the token', () => {
  const html = renderToStaticMarkup(<CaseFigures file={file} />);
  const text = plain(html);

  it('says the point and the dollars in words, before the drawing', () => {
    expect(text).toContain('At most $190,000 at a time, traded 620 times, made $57 million of volume.');
    expect(text.indexOf('At most $190,000 at a time')).toBeLessThan(text.indexOf('The first wallet gets $220,000'));
    expect(text).toContain('Two wallets, likely one operator.');
    expect(text).toContain('Traded by one wallet $56,972,331 of $56,976,749 in all');
    expect(text).toContain('Confidence High');
    expect(text).toContain('198 of its traders got their dollars from the first wallet.');
  });

  it('claims no more than we know, and does not call the trading flagged dollars', () => {
    expect(text).not.toMatch(/\bsaved\b|\bproves?\b|\bfraud|\bcriminal|\bscam|\bfake|wash trad|dollars flagged/i);
    expect(text).not.toContain('—');
  });

  it('links every wallet it names', () => {
    const shown = text.match(/0x[0-9a-f]{4,6}…[0-9a-f]{4,6}/gi)!;
    expect(html.match(/class="chip-go" href="https:\/\/basescan\.org\/address\/0x[0-9a-fA-F]{40}"/g)).toHaveLength(shown.length);
  });

  // Six hundred transactions are for the reader who opens the drawing, not for everybody who opens the page.
  it('keeps the transactions of the trades out of the page', () => {
    for (const { lines } of everyTrade()) expect(html).not.toContain(lines[0]!.tx);
  });
});

describe('the opened wheel', () => {
  const [named, rest] = [spotsOf(file).spots, everyTrade()];

  it('has every trade on its own dot, in order, with its transaction', () => {
    for (const [shape, f] of shapes) {
      const drawn = new Set(drawWheel(trades, money.usd, f).dots.flatMap((p) => dotsIn(p.d)).map(String));
      expect(drawn.size).toBe(trades.length);
      for (const spot of rest) expect(drawn.has(String(spot.at[shape])), spot.title).toBe(true);
    }
    expect(rest.map((s) => s.lines[0]!.amount)).toEqual(trades.map((usd) => dollars(Math.abs(usd))));
    expect(rest[0]!.title).toBe('Trade 1 of 620');
    expect(rest[0]!.lines[0]!.after).toBe('Oct 31, 12:50:25 UTC');
    expect(rest.at(-1)!.lines[0]!.after).toBe('Oct 31, 13:59:49 UTC');
  });

  // One sum handed over twice: listed apart, they would read as two.
  it('tells what was handed over and what came back in the order it happened', () => {
    const usd = (l: { amount: string }) => Number(l.amount.replace(/[$,]/g, ''));
    for (const id of ['owner', 'money']) {
      const lines = named.find((s) => s.id === id)!.lines.filter((l) => !l.before.startsWith('Got') || usd(l) < 200_000);
      expect(lines.map((l) => Math.round(usd(l)))).toEqual([190_000, 190_423, 90_000, 85_135]);
      expect([...lines].sort((a, b) => a.after.localeCompare(b.after))).toEqual(lines);
    }
  });

  it('leads from the money through all the trades, and never to nowhere', () => {
    const all = new Map([...named, ...rest].map((s) => [s.id, s]));
    let [at, steps] = [all.get('owner')!, 0];
    while (at.next) [at, steps] = [all.get(at.next.id)!, steps + 1];
    expect([at.id, steps]).toEqual(['trade-620', 621]);
  });

  it('gives no button to a trade, and no ring', () => {
    expect(named.every((s) => s.button && !s.quiet)).toBe(true);
    expect(rest.every((s) => !s.button && s.quiet)).toBe(true);
  });
});
