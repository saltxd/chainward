import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fourAgents } from '@/cases/four-agents-one-wallet';
import { termix } from '@/cases/termix-on-chain';
import { AGENTS_WIDE, drawAgents } from '../agents';
import { LinkedWallets } from '../LinkedWallets';
import { spotsOf } from '../spots';
import { TALL, WIDE, drawThreads } from '../threads';
import { CLOSEST, closeUp, coast, dotsIn, homeOf, middle, moveBy, nearest, opening, reachOf, refit, reveal, scaleOf, speedOf, viewOn, zoomBy, type Home, type Point, type View } from '../view';

const FRAME: Point = [800, 520];
const home = homeOf(FRAME, [1000, 900]);
/** The middle of the screen is part of the drawing, so there is always some of it to see. */
const isOnIt = (v: View) => {
  const [x, y] = middle(v);
  for (const [at, end] of [[x, FRAME[0]], [y, FRAME[1]]] as const) {
    expect(at).toBeGreaterThanOrEqual(-1e-9);
    expect(at).toBeLessThanOrEqual(end + 1e-9);
  }
};
const shows = (v: View, [x, y]: Point) => x > v.x && x < v.x + v.w && y > v.y && y < v.y + v.h;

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
    let v: View = home;
    for (const [by, at] of [[50, [0, 0]], [0.4, [800, 520]], [3, [790, 5]], [0.001, [10, 10]], [7, [400, 260]]] as [number, Point][]) {
      v = zoomBy(v, home, by, at);
      expect(scaleOf(v, home)).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(scaleOf(v, home)).toBeLessThanOrEqual(CLOSEST + 1e-9);
      isOnIt(v);
      v = moveBy(v, home, [5000, -5000]);
      isOnIt(v);
    }
    expect(scaleOf(zoomBy(v, home, 0.0001, [0, 0]), home)).toBeCloseTo(1);
  });

  // "Drag to move" stood under a drawing that did not move until somebody zoomed in.
  it('moves with the first drag, also while all of it shows', () => {
    const v = moveBy(home, home, [-90, 60]);
    expect([v.x - home.x, v.y - home.y]).toEqual([-90, 60]);
    expect(reachOf(home, home)).toBe('home');
    expect(reachOf(v, home)).toBe('far');
    expect(reachOf(viewOn([400, 260], home, 2), home)).toBe('some');
    expect(reachOf(viewOn([400, 260], home, 99), home)).toBe('closest');
  });

  it('opens closer than it was on the page', () => {
    // An upright phone, an unfolded one, a laptop: the stage, and how large the drawing was on the page.
    const rooms: [Point, Point, Point][] = [
      [[350, 600], [382, 390], [350, 600]],
      [[350, 600], [787, 760], [723, 470]],
      [[800, 520], [1068, 860], [1015, 660]],
    ];
    for (const [frame, room, [width, height]] of rooms) {
      const whole = homeOf(frame, room);
      const seen = { size: Math.sqrt(width * height) };
      const v = opening(whole, room, seen);
      const now = Math.sqrt(frame[0] * frame[1]) * (room[0] / v.w);
      expect(now / seen.size).toBeGreaterThan(1.4);
      // With its beginning in sight: the account at the top of a tall drawing, at the left of a wide one.
      const start: Point = frame[1] > frame[0] ? [175, 16] : [26, 260];
      expect(shows(v, start)).toBe(true);
      // And where it was tapped, if it was tapped.
      const tapped: Point = [frame[0] * 0.55, frame[1] * 0.45];
      const [x, y] = middle(opening(whole, room, { ...seen, at: tapped }));
      expect(Math.hypot(x - tapped[0], y - tapped[1])).toBeLessThan(frame[0] * 0.1);
    }
  });

  it('goes to a wallet without leaving half the screen empty, and never further away than it was', () => {
    for (const [frame, room] of [[[350, 600], [382, 390]], [[350, 600], [787, 560]], [[800, 520], [1068, 860]]] as [Point, Point][]) {
      const whole = homeOf(frame, room);
      const start: Point = frame[1] > frame[0] ? [175, 16] : [26, 260];
      const before = viewOn(start, whole, 1.8);
      const v = closeUp(start, before, whole, room, 330);
      expect(shows(v, start)).toBe(true);
      expect(v.w).toBeLessThanOrEqual(before.w + 1e-9);
      // From corner to corner: the drawing fills the screen, or stands in the middle of it.
      for (const at of [[0, 0], frame, [frame[0] / 2, frame[1] / 2], [frame[0] * 0.1, frame[1] * 0.6]] as Point[]) {
        const near = closeUp(at, before, whole, room, 170);
        expect(shows(near, at)).toBe(true);
        expect(near.w).toBeLessThan(v.w);
        for (const [from, shown, size] of [[near.x, near.w, frame[0]], [near.y, near.h, frame[1]]] as const) {
          const [bare, after] = [Math.max(-from, 0), Math.max(from + shown - size, 0)];
          if (bare && after) expect(bare).toBeCloseTo(after);
          else expect(Math.max(bare, after)).toBeLessThanOrEqual(size * 0.05 + 1e-9);
        }
      }
    }
  });

  it('keeps its size and its place when the card under it grows, and the wallet in sight', () => {
    const [before, after]: Point[] = [[382, 390], [382, 260]];
    const [was, now] = [homeOf([350, 600], before!), homeOf([350, 600], after!)] as [Home, Home];
    const v = viewOn([175, 200], was, 2.4);
    const next = refit(v, before!, now, after!);
    expect([next.x, next.y, next.w / after![0]]).toEqual([v.x, v.y, expect.closeTo(v.w / before![0])]);
    const low: Point = [175, v.y + v.h * 0.95];
    expect(shows(next, low)).toBe(false);
    expect(shows(reveal(next, now, low), low)).toBe(true);
    expect(reveal(next, now, middle(next))).toBe(next);
  });

  it('never runs on into an empty screen, and never jumps back from one', () => {
    const v = viewOn([400, 260], home, 3);
    const far = coast(v, home, [9000, 0]);
    expect(far.x + far.w * 0.75).toBeCloseTo(FRAME[0]);
    // Dragged further than that by hand, it stays there.
    const dragged = moveBy(v, home, [9000, 0]);
    expect(dragged.x).toBeGreaterThan(far.x);
    expect(coast(dragged, home, [50, 0])).toEqual(dragged);
    expect(coast(dragged, home, [-50, 0]).x).toBeCloseTo(dragged.x - 50);
    expect(coast(home, home, [30, 0]).x).toBeCloseTo(home.x + 30);
  });

  it('runs on after a quick drag, and stays where it is when the finger rested', () => {
    const trail = [0, 16, 32, 48].map((time) => ({ at: [100 + time * 2, 50] as Point, time }));
    expect(speedOf(trail, 50)).toEqual([2, 0]);
    expect(speedOf(trail, 140)).toEqual([0, 0]);
    expect(speedOf([], 50)).toEqual([0, 0]);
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
