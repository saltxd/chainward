import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { bankr, sky } from '@/cases/bankr-season-2';
import { STARS, drawStars } from '../stars';
import { WinnersMap, aboutDollars } from '../WinnersMap';
import { dotsIn } from '../view';

const { groups, small, loose } = bankr;

describe.each(Object.entries(STARS))('the map of winners, %s', (_, frame) => {
  const d = drawStars(sky, frame);
  const all = [...d.winners.flat(), ...d.aside, ...d.knots.flat(), ...d.loose, ...d.quiet];

  it('has one dot for every winner, and the shared wallets besides', () => {
    expect(all).toHaveLength(bankr.winners);
    expect(d.winners.map((g) => g.length)).toEqual(groups.map((g) => g.wallets.length));
    expect(d.knots.map((k) => k.length)).toEqual(small);
    expect(d.aside).toHaveLength(1);
    expect(d.off).toHaveLength(loose.drawn.singles);
    expect(d.loose).toHaveLength(loose.wallets);
    expect(d.hubs).toHaveLength(groups.length);
  });

  it('keeps them all inside, and apart enough to count', () => {
    for (const [x, y] of [...all, ...d.off, ...d.hubs]) {
      expect(x).toBeGreaterThan(2);
      expect(x).toBeLessThan(frame.width - 2);
      expect(y).toBeGreaterThan(2);
      expect(y).toBeLessThan(frame.height - 2);
    }
    let closest = Infinity;
    const marks = [...all, ...d.off];
    marks.forEach(([x, y], i) => {
      for (const [u, v] of marks.slice(i + 1)) closest = Math.min(closest, Math.hypot(u - x, v - y));
    });
    // The largest dots are 6 wide on the wide map and 4.4 on the tall one.
    expect(closest).toBeGreaterThan(frame.width > frame.height ? 6 : 4.4);
  });

  // The server and the browser draw it, and a picture that differs between two visits can't be checked.
  it('is the same every time', () => {
    expect(drawStars(sky, frame)).toEqual(d);
  });
});

describe('what the map says', () => {
  const html = renderToStaticMarkup(<WinnersMap verdict="88 of 916 winners look linked." />);

  it('draws what it was given', () => {
    const wide = html.slice(html.indexOf('lw-svg--wide'), html.indexOf('lw-svg--tall'));
    const count = (cls: string) => dotsIn(wide.match(new RegExp(`class="${cls}" d="([^"]*)"`))![1]!).length;
    expect([count('st-quiet'), count('st-asked'), count('lw-wallets')]).toEqual([768, 60, 88]);
    // Opened up, every dot can be tapped. The rings are no winners, so they are no dots.
    expect(dotsIn(wide)).toHaveLength(bankr.winners);
    expect(wide.match(/class="st-off"/g)).toHaveLength(7);
  });

  it('tells it to those who cannot see it', () => {
    expect(html).toContain('aria-label="916 dots, one for each winner. 768 show nothing we would hold them for. 26 stand around two shared wallets, 20 and 6, and 1 more is tied to one of these. 61 are tied in 25 groups of two to five. 60 are tied to another winner, but not by enough to hold them."');
  });

  // A price of a day is not worth more digits than that.
  it('rounds dollars to what a price of one day can say', () => {
    expect([aboutDollars(bankr.linked.bnkr), aboutDollars(bankr.loose.bnkr), aboutDollars(331_634)]).toEqual(['about $3,050', 'about $4,480', 'about $66']);
  });
});
