/**
 * The part of a drawing that is on the screen, in the drawing's own units. Everything that moves it
 * goes through here, so no gesture can lose the drawing: whatever is in the middle of the screen is
 * part of it. That leaves room to drag at any zoom, also while all of it shows.
 */

export type Point = [number, number];

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The view that shows all of a drawing. */
export interface Home extends View {
  frame: Point;
}

/** How the drawing stood on the page: the side of a square of the same size, and the place that was tapped. */
export interface Seen {
  size: number;
  at?: Point;
}

/** Close enough to put a finger on one dot of 326. */
export const CLOSEST = 9;
/** A drawing much longer than it is wide is small when all of it shows, so it may come closer by as much. */
const long = ([width, height]: Point) => Math.max(Math.max(width, height) / Math.min(width, height) / 2.5, 1);
export const closestOf = ({ frame }: Home): number => CLOSEST * long(frame);
/** Room around the drawing, on each side, as a part of its size. */
const AIR = 0.05;
/** A long drawing needs no more of it at its ends than at its sides. */
const airOf = (frame: Point, axis: 0 | 1) => (long(frame) > 1 ? Math.min(...frame) : frame[axis]) * AIR;
/** "Look closer" keeps its word: so much larger than it was on the page. */
const CLOSER = 1.45;

const between = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** The whole drawing with some air around it, in the shape of the stage. */
export function homeOf(frame: Point, [stageWidth, stageHeight]: Point): Home {
  const [width, height] = frame;
  const units = Math.max((width * (1 + 2 * AIR)) / stageWidth, (height * (1 + 2 * AIR)) / stageHeight);
  const [w, h] = [stageWidth * units, stageHeight * units];
  return { x: (width - w) / 2, y: (height - h) / 2, w, h, frame };
}

export const scaleOf = (view: View, home: Home): number => home.w / view.w;
export const middle = (view: View): Point => [view.x + view.w / 2, view.y + view.h / 2];

/** The middle of the screen stays on the drawing. */
function inside(view: View, { frame: [width, height] }: Home): View {
  return {
    x: between(view.x, -view.w / 2, width - view.w / 2),
    y: between(view.y, -view.h / 2, height - view.h / 2),
    w: view.w,
    h: view.h,
  };
}

export function moveBy(view: View, home: Home, [dx, dy]: Point): View {
  return inside({ ...view, x: view.x + dx, y: view.y + dy }, home);
}

/** How far a flick carries it. A quarter of the screen may end up empty, more than that only by hand. */
export function coast(view: View, home: Home, by: Point): View {
  const next = moveBy(view, home, by);
  const hold = (from: number, to: number, shown: number, size: number) => {
    const ends = [from, -shown / 4, size - shown * 0.75];
    return between(to, Math.min(...ends), Math.max(...ends));
  };
  return { ...next, x: hold(view.x, next.x, view.w, home.frame[0]), y: hold(view.y, next.y, view.h, home.frame[1]) };
}

/** Closer or further by a factor, with the point under the finger staying where it is. */
export function zoomBy(view: View, home: Home, by: number, [x, y]: Point): View {
  const scale = between(scaleOf(view, home) * by, 1, closestOf(home));
  const [w, h] = [home.w / scale, home.h / scale];
  return inside({ x: x - ((x - view.x) / view.w) * w, y: y - ((y - view.y) / view.h) * h, w, h }, home);
}

/** Nothing shows that the view of all of it doesn't: whoever scrolls out to the end has it in the middle. */
export function settle(view: View, home: Home): View {
  return { ...view, x: between(view.x, home.x, home.x + home.w - view.w), y: between(view.y, home.y, home.y + home.h - view.h) };
}

/** One point in the middle, or as near to it as the drawing goes: a flight never ends on half a screen of nothing. */
export function viewOn(at: Point, home: Home, scale: number): View {
  const by = between(scale, 1, closestOf(home));
  const [w, h] = [home.w / by, home.h / by];
  const start = (axis: 0 | 1, shown: number) => {
    const [size, air] = [home.frame[axis], airOf(home.frame, axis)];
    // A long one ends in the corner where the buttons are on a phone, so its last row may come up clear of all three.
    const after = long(home.frame) > 1 && size === Math.max(...home.frame) ? Math.max(air, shown * 0.4) : air;
    return shown > size + 2 * air ? (size - shown) / 2 : between(at[axis] - shown / 2, -air, size + after - shown);
  };
  return { x: start(0, w), y: start(1, h), w, h };
}

/** On one wallet: so many units across the threads, or closer if it was closer already. */
export function closeUp(at: Point, now: View, home: Home, [stageWidth, stageHeight]: Point, across: number): View {
  const [width, height] = home.frame;
  const wanted = (height > width ? stageWidth : stageHeight) / across;
  const pixels = between(stageWidth / now.w, wanted, wanted * 2.2);
  return viewOn(at, home, (pixels * home.w) / stageWidth);
}

/** How it opens: closer than on the page, at the place that was tapped, or else where the money starts. */
export function opening(home: Home, [stageWidth]: Point, seen: Seen): View {
  const [width, height] = home.frame;
  const fitted = (Math.sqrt(width * height) * stageWidth) / home.w;
  const scale = between((CLOSER * seen.size) / fitted, 1.2, 4 * long(home.frame));
  if (seen.at) return viewOn(seen.at, home, scale);
  // A tall drawing starts at its top, a wide one at its left, and a long one is read like a page.
  if (long(home.frame) > 1) return viewOn([0, 0], home, scale);
  return viewOn(height > width ? [width / 2, 0] : [0, height / 2], home, scale);
}

/** The stage got another size. What shows keeps its size, and its place too when only the height changed. */
export function refit(view: View, [width]: Point, home: Home, [newWidth, newHeight]: Point): View {
  const units = view.w / width;
  const next = { ...view, w: newWidth * units, h: newHeight * units };
  if (next.w > home.w) return viewOn(middle(view), home, 1);
  return inside(newWidth === width ? next : { ...next, x: view.x + (view.w - next.w) / 2, y: view.y + (view.h - next.h) / 2 }, home);
}

/** Moved just far enough for a point to show, clear of the edge. Not at all if it shows already. */
export function reveal(view: View, home: Home, [x, y]: Point): View {
  const off = Math.max(Math.abs(x - middle(view)[0]) / view.w, Math.abs(y - middle(view)[1]) / view.h);
  if (off < 0.46) return view;
  const [side, top] = [view.w * 0.12, view.h * 0.16];
  return inside({ ...view, x: between(view.x, x + side - view.w, x - side), y: between(view.y, y + top - view.h, y - top) }, home);
}

/** What is left to do: nothing (all of it, in the middle), no further out, anything, or no closer. */
export type Reach = 'home' | 'far' | 'some' | 'closest';
export function reachOf(view: View, home: Home): Reach {
  const scale = scaleOf(view, home);
  if (scale > closestOf(home) * 0.99) return 'closest';
  if (scale > 1.01) return 'some';
  const [now, all] = [middle(view), middle(home)];
  return Math.hypot(now[0] - all[0], now[1] - all[1]) < home.w * 0.01 ? 'home' : 'far';
}

/** Part of the way from one view to another. */
export function onTheWay(a: View, b: View, t: number): View {
  const at = (from: number, to: number) => from + (to - from) * t;
  return { x: at(a.x, b.x), y: at(a.y, b.y), w: at(a.w, b.w), h: at(a.h, b.h) };
}

/** Where a finger was and when. The speed it left with, in pixels a millisecond: none if it rested before it lifted. */
export function speedOf(trail: { at: Point; time: number }[], now: number): Point {
  const recent = trail.filter((p) => now - p.time < 100);
  const [first, last] = [recent[0], recent.at(-1)];
  if (!first || !last || last.time - first.time < 8 || now - last.time > 50) return [0, 0];
  const [x, y] = [0, 1].map((i) => between((last.at[i]! - first.at[i]!) / (last.time - first.time), -4, 4));
  return [x!, y!];
}

/** Every dot in the drawing's own path data: a dot is a line of no length. */
export function dotsIn(drawing: string): Point[] {
  return [...drawing.matchAll(/M(-?[\d.]+) (-?[\d.]+)h\.01/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

/** The one nearest to a finger, if it is near enough. A big mark counts from its edge, and a word along all its letters. */
export function nearest<T extends { at: Point; size: number; half?: number }>(marks: T[], [x, y]: Point, within: number): T | null {
  let [best, least]: [T | null, number] = [null, within];
  for (const mark of marks) {
    const beside = Math.max(Math.abs(mark.at[0] - x) - (mark.half ?? 0), 0);
    const off = Math.hypot(beside, mark.at[1] - y) - mark.size;
    if (off < least) [best, least] = [mark, off];
  }
  return best;
}
