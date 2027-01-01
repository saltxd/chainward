'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  closeUp,
  coast,
  homeOf,
  middle,
  moveBy,
  onTheWay,
  opening,
  reachOf,
  refit,
  reveal,
  scaleOf,
  settle,
  speedOf,
  viewOn,
  zoomBy,
  type Home,
  type Point,
  type Reach,
  type Seen,
  type View,
} from './view';

const middleOf = (points: Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];
const spreadOf = ([a, b]: Point[]): number => (a && b ? Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1) : 1);

const KEYS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** This reader asked for less motion. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fingers, mouse, wheel and keys on a drawing. `kept` is a point that stays in sight when the stage gets smaller. */
export function useMoves(frame: Point, seen: Seen | null, kept: Point | null, onTap: (at: Point, within: number) => void) {
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const size = useRef<Point>([0, 0]);
  const home = useRef<Home>(homeOf(frame, [1, 1]));
  const view = useRef<View>(home.current);
  /** The animation that runs, and where it goes: the stage may change its size on the way. */
  const flight = useRef(0);
  const goal = useRef<(() => View) | null>(null);
  const fingers = useRef(new Map<number, Point>());
  /** Where a press began, until it turns into a drag. */
  const press = useRef<Point | null>(null);
  const trail = useRef<{ at: Point; time: number }[]>([]);
  const lastTap = useRef<{ at: Point; time: number } | null>(null);
  const keep = useRef(kept);
  const [reach, setReach] = useState<Reach>('home');

  // Straight to the drawing: at sixty moves a second React has nothing to add.
  const show = useCallback((next: View) => {
    view.current = next;
    svg.current!.setAttribute('viewBox', `${next.x} ${next.y} ${next.w} ${next.h}`);
    // Dots and lines grow slower than the room between them, and names slower still.
    const pixels = size.current[0] / next.w;
    svg.current!.style.setProperty('--k', String(Math.min(pixels ** -0.45, 1)));
    svg.current!.style.setProperty('--t', String(Math.min(pixels ** -0.6, 1.25)));
    setReach(reachOf(next, home.current));
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(flight.current);
    goal.current = null;
  }, []);

  const flyTo = useCallback(
    (to: () => View) => {
      stop();
      if (calm()) return show(to());
      goal.current = to;
      const [from, end, start] = [view.current, to(), performance.now()];
      const step = (now: number) => {
        const t = Math.min(Math.max((now - start) / 420, 0), 1);
        show(onTheWay(from, end, 1 - (1 - t) ** 3));
        if (t < 1) flight.current = requestAnimationFrame(step);
        else goal.current = null;
      };
      flight.current = requestAnimationFrame(step);
    },
    [show, stop],
  );

  /** It runs on a little after a drag, as everything does under a finger. */
  const glide = ([x, y]: Point) => {
    if (Math.hypot(x, y) < 0.15 || calm()) return;
    let [speed, last] = [1, performance.now()];
    const step = (now: number) => {
      const passed = Math.min(Math.max(now - last, 0), 40);
      last = now;
      const by = -speed * passed * unitsPerPixel();
      show(coast(view.current, home.current, [x * by, y * by]));
      speed *= Math.exp(-passed / 260);
      if (speed > 0.03) flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
  };

  useEffect(() => stop, [stop]);
  useEffect(() => {
    keep.current = kept;
  }, [kept]);

  // Fits the drawing to the room it has, and again when that changes.
  useLayoutEffect(() => {
    const room = stage.current!;
    const fit = () => {
      const [was, before, now] = [view.current, size.current, [room.clientWidth, room.clientHeight] as Point];
      if (!now[0] || !now[1] || now.join() === before.join()) return;
      const all = reachOf(was, home.current) === 'home';
      size.current = now;
      home.current = homeOf(frame, now);
      if (!before[0]) {
        show(home.current);
        if (seen) flyTo(() => opening(home.current, size.current, seen));
        return;
      }
      if (goal.current) return flyTo(goal.current);
      show(all ? home.current : refit(was, before, home.current, now));
      const at = keep.current;
      if (at) flyTo(() => reveal(view.current, home.current, at));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    return () => watch.disconnect();
  }, [frame, seen, show, flyTo]);

  // Measured on the screen: on a page that is zoomed in, the stage has other pixels than its styles say.
  const unitsPerPixel = () => view.current.w / stage.current!.getBoundingClientRect().width;
  const inDrawing = useCallback(([x, y]: Point): Point => {
    const box = stage.current!.getBoundingClientRect();
    const v = view.current;
    return [v.x + ((x - box.left) / box.width) * v.w, v.y + ((y - box.top) / box.height) * v.h];
  }, []);

  // React listens to these passively, and here they have to keep the browser from doing something of its own.
  useEffect(() => {
    const room = stage.current!;
    const turn = (e: WheelEvent) => {
      e.preventDefault();
      stop();
      const pixels = e.deltaMode ? e.deltaY * 16 : e.deltaY;
      // A pinch on a trackpad arrives as small steps with the control key down.
      const by = Math.exp(Math.min(Math.max(-pixels * (e.ctrlKey ? 0.012 : 0.0022), -1), 1));
      const next = zoomBy(view.current, home.current, by, inDrawing([e.clientX, e.clientY]));
      show(by < 1 ? settle(next, home.current) : next);
    };
    // `touch-action` says the same. A phone that misses it would take the drag for a scroll and drop the finger.
    const ours = (e: Event) => e.preventDefault();
    room.addEventListener('wheel', turn, { passive: false });
    room.addEventListener('touchmove', ours, { passive: false });
    room.addEventListener('gesturestart', ours);
    return () => {
      room.removeEventListener('wheel', turn);
      room.removeEventListener('touchmove', ours);
      room.removeEventListener('gesturestart', ours);
    };
  }, [inDrawing, show, stop]);

  const down = (e: PointerEvent) => {
    if (e.button) return;
    stop();
    // The first finger to come down: any other still on the list was lost on its way up.
    if (e.isPrimary) fingers.current.clear();
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    press.current = fingers.current.size === 1 ? [e.clientX, e.clientY] : null;
    trail.current = [];
    stage.current!.setPointerCapture(e.pointerId);
  };

  const move = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    const before = [...fingers.current.values()];
    const to: Point = [e.clientX, e.clientY];
    if (press.current) {
      if (Math.hypot(to[0] - press.current[0], to[1] - press.current[1]) < (e.pointerType === 'mouse' ? 4 : 9)) return;
      press.current = null;
    }
    fingers.current.set(e.pointerId, to);
    const after = [...fingers.current.values()];
    const [from, now] = [middleOf(before), middleOf(after)];
    const units = unitsPerPixel();
    show(moveBy(view.current, home.current, [(from[0] - now[0]) * units, (from[1] - now[1]) * units]));
    if (after.length > 1) {
      trail.current = [];
      show(zoomBy(view.current, home.current, spreadOf(after) / spreadOf(before), inDrawing(now)));
    } else trail.current = [...trail.current.slice(-12), { at: to, time: e.timeStamp }];
  };

  const tap = (at: Point, e: PointerEvent) => {
    const before = lastTap.current;
    const twice = before && e.timeStamp - before.time < 350 && Math.hypot(at[0] - before.at[0], at[1] - before.at[1]) < 30;
    lastTap.current = twice ? null : { at, time: e.timeStamp };
    if (!twice) return onTap(inDrawing(at), (e.pointerType === 'mouse' ? 12 : 22) * unitsPerPixel());
    const closer = zoomBy(view.current, home.current, 2, inDrawing(at));
    flyTo(() => closer);
  };

  const up = (e: PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    const pressed = press.current;
    press.current = null;
    if (e.type !== 'pointerup') return;
    if (pressed) tap(pressed, e);
    else if (!fingers.current.size) glide(speedOf(trail.current, e.timeStamp));
  };

  /** By a factor around the middle, or 0 for all of it. */
  const zoom = (by: number) => {
    const [at, scale] = [middle(view.current), scaleOf(view.current, home.current) * by];
    flyTo(() => (by ? viewOn(at, home.current, scale) : home.current));
  };

  const keys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const way = KEYS[e.key];
    // On the drawing, or on the dialog as it opens. Everywhere else the arrows scroll.
    if (way && (e.target === stage.current || e.target === e.currentTarget)) {
      e.preventDefault();
      stop();
      show(moveBy(view.current, home.current, [way[0] * view.current.w * 0.12, way[1] * view.current.h * 0.12]));
    } else if (e.key === '+' || e.key === '=') zoom(1.6);
    else if (e.key === '-') zoom(1 / 1.6);
    else if (e.key === '0') zoom(0);
  };

  /** Straight to one wallet, with so many units across the threads around it. */
  const goTo = (at: Point, across: number) => {
    const now = view.current;
    flyTo(() => closeUp(at, now, home.current, size.current, across));
  };

  return {
    stage,
    svg,
    reach,
    zoom,
    keys,
    goTo,
    hands: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up },
  };
}
