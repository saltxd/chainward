/**
 * The part of a drawing that is on the screen, in the drawing's own units. Everything that moves it
 * goes through here, so no gesture can lose the drawing: it stays inside `home`, the view that shows
 * all of it.
 */

export type Point = [number, number];

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Close enough to put a finger on one dot of 326. */
export const CLOSEST = 9;

/** The whole drawing with some air around it, in the shape of the stage. */
export function homeOf([width, height]: Point, [stageWidth, stageHeight]: Point, air = 1.1): View {
  const units = Math.max((width * air) / stageWidth, (height * air) / stageHeight);
  const [w, h] = [stageWidth * units, stageHeight * units];
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

export const scaleOf = (view: View, home: View): number => home.w / view.w;

const between = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

function inside(view: View, home: View): View {
  return {
    ...view,
    x: between(view.x, home.x, home.x + home.w - view.w),
    y: between(view.y, home.y, home.y + home.h - view.h),
  };
}

export function moveBy(view: View, home: View, [dx, dy]: Point): View {
  return inside({ ...view, x: view.x + dx, y: view.y + dy }, home);
}

/** Closer or further by a factor, with the point under the finger staying where it is. */
export function zoomBy(view: View, home: View, by: number, [x, y]: Point): View {
  const scale = between(scaleOf(view, home) * by, 1, CLOSEST);
  const [w, h] = [home.w / scale, home.h / scale];
  return inside({ x: x - ((x - view.x) / view.w) * w, y: y - ((y - view.y) / view.h) * h, w, h }, home);
}

/** One point in the middle. */
export function viewOn([x, y]: Point, home: View, scale: number): View {
  const [w, h] = [home.w / scale, home.h / scale];
  return inside({ x: x - w / 2, y: y - h / 2, w, h }, home);
}

/** Part of the way from one view to another. */
export function onTheWay(a: View, b: View, t: number): View {
  const at = (from: number, to: number) => from + (to - from) * t;
  return { x: at(a.x, b.x), y: at(a.y, b.y), w: at(a.w, b.w), h: at(a.h, b.h) };
}

/** Every dot in the drawing's own path data: a dot is a line of no length. */
export function dotsIn(drawing: string): Point[] {
  return [...drawing.matchAll(/M(-?[\d.]+) (-?[\d.]+)h\.01/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

/** The one nearest to a finger, if it is near enough. A big mark counts from its edge. */
export function nearest<T extends { at: Point; size: number }>(marks: T[], [x, y]: Point, within: number): T | null {
  let [best, least]: [T | null, number] = [null, within];
  for (const mark of marks) {
    const off = Math.hypot(mark.at[0] - x, mark.at[1] - y) - mark.size;
    if (off < least) [best, least] = [mark, off];
  }
  return best;
}
