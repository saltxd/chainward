import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fourAgents } from '@/cases/four-agents-one-wallet';
import { termix } from '@/cases/termix-on-chain';
import { AGENTS_WIDE, drawAgents } from '../agents';
import { LinkedWallets } from '../LinkedWallets';
import { spotsOf } from '../spots';
import { TALL, WIDE, drawThreads } from '../threads';
import { CLOSEST, dotsIn, homeOf, moveBy, nearest, scaleOf, viewOn, zoomBy, type Point, type View } from '../view';

const FRAME: Point = [800, 520];
const home = homeOf(FRAME, [1000, 900]);
const isInside = (v: View) => {
  expect(v.x).toBeGreaterThanOrEqual(home.x - 1e-9);
  expect(v.y).toBeGreaterThanOrEqual(home.y - 1e-9);
  expect(v.x + v.w).toBeLessThanOrEqual(home.x + home.w + 1e-9);
  expect(v.y + v.h).toBeLessThanOrEqual(home.y + home.h + 1e-9);
};

describe('moving the drawing', () => {
  it('starts with all of it on the stage, undistorted', () => {
    expect(home.w / home.h).toBeCloseTo(1000 / 900);
    expect(home.w).toBeGreaterThanOrEqual(FRAME[0]);
    expect(home.h).toBeGreaterThanOrEqual(FRAME[1]);
    expect(home.x + home.w / 2).toBeCloseTo(FRAME[0] / 2);
    expect(home.y + home.h / 2).toBeCloseTo(FRAME[1] / 2);
  });

  it('keeps the point under the finger where it is', () => {
    const at: Point = [420, 250];
    const before = viewOn([400, 260], home, 2);
    const after = zoomBy(before, home, 1.7, at);
    expect((at[0] - after.x) / after.w).toBeCloseTo((at[0] - before.x) / before.w);
    expect((at[1] - after.y) / after.h).toBeCloseTo((at[1] - before.y) / before.h);
    expect(scaleOf(after, home)).toBeCloseTo(3.4);
  });

  it('never goes further out than the whole, nor closer than a dot, and never loses the drawing', () => {
    let v = home;
    for (const [by, at] of [[50, [0, 0]], [0.4, [800, 520]], [3, [790, 5]], [0.001, [10, 10]], [7, [400, 260]]] as [number, Point][]) {
      v = zoomBy(v, home, by, at);
      expect(scaleOf(v, home)).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(scaleOf(v, home)).toBeLessThanOrEqual(CLOSEST + 1e-9);
      isInside(v);
      v = moveBy(v, home, [5000, -5000]);
      isInside(v);
    }
    expect(zoomBy(v, home, 0.0001, [0, 0])).toEqual({ ...home, x: expect.closeTo(home.x), y: expect.closeTo(home.y) });
  });

  it('opens the mark that was meant', () => {
    const marks = [{ at: [100, 100] as Point, size: 17, id: 'big' }, { at: [125, 100] as Point, size: 2.7, id: 'dot' }];
    expect(nearest(marks, [112, 100], 10)?.id).toBe('big');
    expect(nearest(marks, [124, 101], 10)?.id).toBe('dot');
    expect(nearest(marks, [300, 300], 10)).toBeNull();
  });
});

describe('what opens in the drawing', () => {
  const threads = spotsOf(termix);
  const agents = spotsOf(fourAgents);

  it('stands exactly on its own dot', () => {
    for (const [shape, f] of [['wide', WIDE], ['tall', TALL]] as const) {
      const d = drawThreads(termix.linked.threads, f);
      const cashed = new Set(dotsIn(d.cashedWallets).map(String));
      const plain = new Set(dotsIn(d.wallets).map(String));
      expect(cashed.size + plain.size).toBe(326);
      expect(d.places.map((p) => p.length)).toEqual(termix.linked.threads.map((t) => t.wallets));
      const wallets = threads.spots.filter((s) => s.row);
      expect(wallets).toHaveLength(16);
      for (const w of wallets) {
        // A wallet that paid the collecting wallet is a red dot, and only that one.
        const sent = w.lines.some((l) => l.before === 'Sent');
        expect((sent ? cashed : plain).has(String(w.at[shape])), `${w.title}, ${w.row}`).toBe(true);
      }
    }
    expect(agents.spots.slice(0, 4).map((s) => s.at.wide)).toEqual(drawAgents(fourAgents.linked.crowd, [1, 1, 1, 1], AGENTS_WIDE).agents);
  });

  it('leads along the money to where it ended', () => {
    const by = new Map(threads.spots.map((s) => [s.id, s]));
    const path = ['account'];
    while (by.get(path.at(-1)!)?.next) path.push(by.get(path.at(-1)!)!.next!.id);
    expect(path).toEqual(['account', '0-0', '0-1', '0-2', '0-3', '0-4', '0-5', '0-6', '0-7', 'collector']);
    for (const s of agents.spots.slice(0, 4)) expect(s.next?.id).toBe('owner');
  });

  it('says that others use the custodial account, wherever it is shown', () => {
    expect(threads.spots[0]!.text).toContain('Other people can use a custodial account too. Leave it out, and payments still tie 318 of the 326 together.');
  });

  // The rest of the list is sold, and buyers are third parties.
  it('names no wallet the finding does not name already', () => {
    const shown = new Set(termix.twins.rows.flatMap((r) => [r.left.address, r.right.address]));
    const known = new Set([...shown, termix.flow.from.address, termix.flow.to.address]);
    for (const s of threads.spots) expect(known.has(s.node.address)).toBe(true);
    expect(threads.other).toContain('One of the 310 wallets');
    const sellers = new Set([...fourAgents.agents.map((a) => a.address), fourAgents.linked.owner.address]);
    expect(new Set(agents.spots.map((s) => s.node.address))).toEqual(sellers);
  });

  it('keeps to the words of the page', () => {
    const words = JSON.stringify([threads, agents]);
    expect(words).not.toMatch(/—|\bsaved\b|\bproves?\b|\bfraud|\bscam|another owner/i);
    expect(agents.spots.at(-1)!.text).toBe('$200,864.85 came in from the four agents, in 99 payments.');
  });
});

describe('the page', () => {
  const html = renderToStaticMarkup(<LinkedWallets file={termix} />);

  it('has the still drawing, and the big one only when asked', () => {
    expect(html).toContain('Look closer</button>');
    expect(html).not.toContain('<dialog');
    expect(html.match(/<svg class="lw-svg/g)).toHaveLength(2);
  });
});
