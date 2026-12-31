/**
 * Where everything goes in the drawing of a whole payout list: one dot for every winner, like a map of
 * stars, and the linked ones tied together as constellations. How many there are, how they are grouped and
 * which payments tie them is the data's; where a dot stands is only ours. The same every time.
 */

import type { Shape } from './threads';
import type { Point } from './view';

/** What there is to draw. */
export interface Sky {
  /** Winners around the wallet that ties them, clockwise from the top, and which of them tie one more winner to it. */
  hubs: { size: number; aside: number[] }[];
  /** The small groups, by size. */
  knots: number[];
  /** Winners with some tie: among themselves, by size, one beside each of these small groups, and so many tied to a wallet off the list. */
  loose: { knots: number[]; beside: number[]; singles: number };
  /** Everybody else. */
  quiet: number;
}

export interface StarFrame {
  width: number;
  height: number;
  /** The hubs: the middle of each, and how far out its winners stand, nearer and further in turn. */
  hubs: { at: Point; reach: [number, number] }[];
  /** From one wallet of a small group to the next. */
  link: number;
  /** Kept free at the edge. */
  edge: number;
}

export const STARS: Record<Shape, StarFrame> = {
  wide: {
    width: 960,
    height: 540,
    hubs: [
      { at: [286, 268], reach: [104, 146] },
      { at: [664, 176], reach: [58, 72] },
    ],
    link: 21,
    edge: 9,
  },
  tall: {
    width: 350,
    height: 640,
    hubs: [
      { at: [160, 178], reach: [82, 114] },
      { at: [236, 430], reach: [44, 56] },
    ],
    link: 16,
    edge: 7,
  },
};

export interface Stars {
  hubs: Point[];
  /** Around each hub, in the order the data lists them. */
  winners: Point[][];
  /** Those that one of them ties to it. */
  aside: Point[];
  /** The small groups, wallet by wallet. */
  knots: Point[][];
  loose: Point[];
  /** Wallets that are not on the list, at the other end of a loose tie. */
  off: Point[];
  quiet: Point[];
  /** Path data: payments from or to a hub, the ties of the small groups, and the loose ones. */
  paid: string;
  ties: string;
  looseTies: string;
}

const r = (n: number) => Math.round(n * 10) / 10;
const round = ([x, y]: Point): Point => [r(x), r(y)];

/** Path data for dots: a dot is a line of no length. */
export const dots = (at: Point[]) => at.map(([x, y]) => `M${x} ${y}h.01`).join('');

/** The same numbers every time (mulberry32). */
function chance(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points along a line, so the quiet dots keep clear of it. */
function along([ax, ay]: Point, [bx, by]: Point, step: number): Point[] {
  const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
  return Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
}

/** Spread evenly without a pattern: they push each other away until the field is calm. */
function spread(count: number, { width, height, edge }: StarFrame, taken: Point[], random: () => number): Point[] {
  const near = Math.sqrt((width * height) / (count + taken.length)) * 1.32;
  const free = ([x, y]: Point) => taken.every(([tx, ty]) => Math.hypot(tx - x, ty - y) > near * 0.72);
  const at: Point[] = [];
  while (at.length < count) {
    const p: Point = [edge + random() * (width - 2 * edge), edge + random() * (height - 2 * edge)];
    if (free(p)) at.push(p);
  }
  const cells = Math.ceil(width / near) + 1;
  const cell = ([x, y]: Point) => Math.floor(y / near) * cells + Math.floor(x / near);
  for (let turn = 0; turn < 90; turn++) {
    const grid = new Map<number, Point[]>();
    for (const p of [...at, ...taken]) grid.set(cell(p), [...(grid.get(cell(p)) ?? []), p]);
    const next = at.map((p): Point => {
      let [dx, dy] = [0, 0];
      const c = cell(p);
      for (const row of [-cells, 0, cells])
        for (const col of [-1, 0, 1])
          for (const q of grid.get(c + row + col) ?? []) {
            const [ox, oy] = [p[0] - q[0], p[1] - q[1]];
            const off = Math.hypot(ox, oy);
            if (!off || off >= near) continue;
            const push = ((1 - off / near) * near * 0.24) / off;
            dx += ox * push;
            dy += oy * push;
          }
      // Held back a little before the edge, so no row of dots lines up along it.
      const wall = (n: number, size: number) => Math.max(0, near * 0.5 - n) * 0.3 - Math.max(0, near * 0.5 - (size - n)) * 0.3;
      const [x, y] = [p[0] + dx + wall(p[0], width), p[1] + dy + wall(p[1], height)];
      return [Math.min(Math.max(x, edge), width - edge), Math.min(Math.max(y, edge), height - edge)];
    });
    at.splice(0, count, ...next);
  }
  return at;
}

/** Wallets of a small group: two side by side, three at a corner, more in a zigzag. */
function knot(size: number, [x, y]: Point, degrees: number, link: number): Point[] {
  const turn = (degrees * Math.PI) / 180;
  return Array.from({ length: size }, (_, i): Point => {
    const [ox, oy] = [(i - (size - 1) / 2) * link, size > 2 && i % 2 ? -link * 0.62 : 0];
    return round([x + ox * Math.cos(turn) - oy * Math.sin(turn), y + ox * Math.sin(turn) + oy * Math.cos(turn)]);
  });
}

const chain = (at: Point[]) => `M${at.map((p) => p.join(' ')).join('L')}`;

export function drawStars({ hubs, knots, loose, quiet }: Sky, f: StarFrame): Stars {
  const random = chance(916);
  const d = { paid: '', ties: '', looseTies: '' };
  const step = f.link * 0.55;
  /** What stands already, for the next one to keep clear of. */
  const taken: Point[] = [];

  const tie = (at: Point[], path: 'ties' | 'looseTies') => {
    d[path] += chain(at);
    at.slice(1).forEach((end, i) => taken.push(...along(at[i]!, end, step)));
    return at;
  };

  const aside: Point[] = [];
  const winners = hubs.map((hub, h) => {
    const { at, reach } = f.hubs[h]!;
    return Array.from({ length: hub.size }, (_, i): Point => {
      const angle = ((i + 0.5) / hub.size) * 2 * Math.PI - Math.PI / 2;
      const out = reach[i % 2]! + (random() - 0.5) * 10;
      const end = round([at[0] + out * Math.cos(angle), at[1] + out * Math.sin(angle)]);
      // Every thread leans the same way, so they read as threads and not as a wheel.
      const lean = angle + 0.34;
      const bend = round([at[0] + out * 0.56 * Math.cos(lean), at[1] + out * 0.56 * Math.sin(lean)]);
      d.paid += `M${at[0]} ${at[1]}Q${bend[0]} ${bend[1]} ${end[0]} ${end[1]}`;
      taken.push(...along(at, end, step));
      if (hub.aside.includes(i)) {
        const next = round([end[0] + f.link * Math.cos(angle + 0.7), end[1] + f.link * Math.sin(angle + 0.7)]);
        aside.push(tie([end, next], 'ties')[1]!);
      }
      return end;
    });
  });

  /** Wherever there is most room, one after the other, so they spread over the whole field. */
  const somewhere = (size: number): Point[] => {
    const room = f.link * Math.max(1.7, size / 2);
    let [best, most]: [Point, number] = [[0, 0], -1];
    for (let n = 0; n < 60; n++) {
      const p: Point = [room + random() * (f.width - 2 * room), room + random() * (f.height - 2 * room)];
      const off = Math.min(...taken.map(([x, y]) => Math.hypot(x - p[0], y - p[1])));
      if (off > most) [best, most] = [p, off];
    }
    return knot(size, best, random() * 180, f.link);
  };
  const small = knots.map((size) => tie(somewhere(size), 'ties'));

  // One that is tied to somebody in a small group stands beside it.
  const beside = loose.beside.map((k): Point => {
    const [first, last] = [small[k]![0]!, small[k]!.at(-1)!];
    const [dx, dy] = [last[0] - first[0], last[1] - first[1]];
    const on = f.link / Math.hypot(dx, dy);
    return tie([last, round([last[0] + (dx * 0.35 - dy) * on, last[1] + (dy * 0.35 + dx) * on])], 'looseTies')[1]!;
  });
  const elsewhere = loose.knots.flatMap((size) => tie(somewhere(size), 'looseTies'));
  const singles = Array.from({ length: loose.singles }, () => tie(somewhere(2), 'looseTies') as [Point, Point]);

  return {
    hubs: f.hubs.slice(0, hubs.length).map((h) => h.at),
    winners,
    aside,
    knots: small,
    loose: [...beside, ...elsewhere, ...singles.map(([winner]) => winner)],
    off: singles.map(([, other]) => other),
    quiet: spread(quiet, f, taken, random).map(round),
    ...d,
  };
}
