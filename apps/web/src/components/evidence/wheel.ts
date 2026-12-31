import type { Point } from './view';

/**
 * One wallet's trades as a wheel: ring by ring from the inside out, in the order they were made, around the money they were
 * made with. Every dot is as large as its dollars, and the whole drawing keeps to one scale.
 */

export interface WheelFrame {
  width: number;
  height: number;
  /** Where the money comes from, the middle of the wheel, and everybody else's trades. */
  owner: Point;
  centre: Point;
  others: Point;
  /** Square units for a dollar. */
  scale: number;
  /** The first ring, the room between two dots, and the way in for the money. */
  hole: number;
  gap: number;
  way: number;
  /** The money comes in from above instead of from the left. */
  tall?: boolean;
}

export const WHEEL_WIDE: WheelFrame = { width: 800, height: 520, owner: [26, 260], centre: [396, 260], others: [728, 236], scale: 0.00173, hole: 115, gap: 2.2, way: 18 };
export const WHEEL_TALL: WheelFrame = { width: 350, height: 486, owner: [175, 16], centre: [175, 224], others: [118, 440], scale: 0.00078, hole: 77.5, gap: 1.5, way: 13, tall: true };

export interface WheelDrawing {
  /** Path data for dots of one size. A dot is a line of no length with round ends. */
  dots: { sold: boolean; width: number; d: string }[];
  /** Where each trade stands and half its width, in order. */
  places: Point[];
  radii: number[];
  /** From the owner to the money. */
  thread: string;
  /** How far the outer ring goes around, from 0 to 1. */
  full: number;
}

const r = (n: number) => Math.round(n * 10) / 10;

export const radiusOf = (usd: number, { scale }: Pick<WheelFrame, 'scale'>): number => Math.sqrt((Math.abs(usd) * scale) / Math.PI);

export function drawWheel(trades: number[], money: number, f: WheelFrame): WheelDrawing {
  const [x0, y0] = f.centre;
  const radii = trades.map((usd) => radiusOf(usd, f));
  const enters = f.tall ? -Math.PI / 2 : Math.PI;
  const places: Point[] = [];
  let [out, full, i] = [f.hole, 0, 0];
  while (i < radii.length) {
    const widest = Math.max(...radii.slice(i, i + 80));
    const half = Math.asin((f.way / 2 + widest) / out);
    const room = 2 * (Math.PI - half) * out;
    let [used, end] = [0, i];
    while (end < radii.length && used + 2 * radii[end]! + f.gap <= room) used += 2 * radii[end++]! + f.gap;
    full = used / room;
    const slack = (room - used) / (end - i);
    let at = enters + half;
    for (; i < end; i += 1) {
      const step = (radii[i]! + (f.gap + slack) / 2) / out;
      at += step;
      places.push([r(x0 + out * Math.cos(at)), r(y0 + out * Math.sin(at))]);
      at += step;
    }
    out += 2 * widest * 0.93 + f.gap;
  }
  const dots = new Map<string, WheelDrawing['dots'][number]>();
  trades.forEach((usd, k) => {
    const [sold, width] = [usd < 0, r(2 * radii[k]!)];
    const path = dots.get(`${sold}${width}`) ?? { sold, width, d: '' };
    path.d += `M${places[k]!.join(' ')}h.01`;
    dots.set(`${sold}${width}`, path);
  });
  const [ox, oy] = f.owner;
  const stop = radiusOf(money, f);
  const thread = f.tall ? `M${ox} ${oy}L${x0} ${r(y0 - stop)}` : `M${ox} ${oy}L${r(x0 - stop)} ${y0}`;
  return { dots: [...dots.values()], places, radii, thread, full };
}
