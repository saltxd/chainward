'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { dollars } from '@/lib/money';
import type { Spot } from './spots';
import type { Shape } from './threads';
import { TxLink } from './TxLink';
import { CLOSEST, dotsIn, homeOf, moveBy, nearest, onTheWay, scaleOf, viewOn, zoomBy, type Point, type View } from './view';
import { WalletChip } from './WalletChip';

export interface Picture {
  className: string;
  frame: Point;
  /** The drawing's own markup. */
  inside: string;
}

type Mark = { at: Point; size: number; spot?: Spot };

const middleOf = (points: Point[]): Point => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];
const spreadOf = ([a, b]: Point[]): number => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 1);

const KEYS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The drawing over the whole screen: drag it, zoom it, open the wallets it names and follow the money. */
export function Viewer({
  pictures,
  spots,
  other,
  verdict,
  onClose,
}: {
  pictures: Record<Shape, Picture>;
  spots: Spot[];
  other: string;
  verdict: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const home = useRef<View>({ x: 0, y: 0, w: 1, h: 1 });
  const view = useRef<View>(home.current);
  const flight = useRef(0);
  const fingers = useRef(new Map<number, Point>());
  /** Where a press began, until it turns into a drag. */
  const press = useRef<Point | null>(null);

  const [shape, setShape] = useState<Shape>(() => (window.innerWidth > window.innerHeight ? 'wide' : 'tall'));
  const [reach, setReach] = useState<'all' | 'some' | 'closest'>('all');
  const [picked, setPicked] = useState<Mark | null>(null);
  const picture = pictures[shape];

  const marks = useMemo((): Mark[] => {
    const named = spots.map((spot) => ({ at: spot.at[shape], size: spot.size[shape], spot }));
    const taken = new Set(named.map((m) => m.at.join()));
    const rest = dotsIn(picture.inside).filter((at) => !taken.has(at.join()));
    return [...named, ...rest.map((at) => ({ at, size: shape === 'wide' ? 2.7 : 1.9 }))];
  }, [spots, shape, picture]);

  // Straight to the drawing: at sixty moves a second React has nothing to add.
  const show = useCallback((next: View) => {
    view.current = next;
    const scale = scaleOf(next, home.current);
    svg.current!.setAttribute('viewBox', `${next.x} ${next.y} ${next.w} ${next.h}`);
    svg.current!.style.setProperty('--k', String(scale ** -0.45));
    svg.current!.style.setProperty('--t', String(scale ** -0.3));
    setReach(scale < 1.01 ? 'all' : scale > CLOSEST * 0.99 ? 'closest' : 'some');
  }, []);

  const flyTo = useCallback(
    (to: View) => {
      cancelAnimationFrame(flight.current);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(to);
      const [from, start] = [view.current, performance.now()];
      const step = (now: number) => {
        const t = Math.min(Math.max((now - start) / 420, 0), 1);
        show(onTheWay(from, to, 1 - (1 - t) ** 3));
        if (t < 1) flight.current = requestAnimationFrame(step);
      };
      flight.current = requestAnimationFrame(step);
    },
    [show],
  );

  useEffect(() => {
    dialog.current!.showModal();
    // Not on the first button, which would open with a ring around it.
    dialog.current!.focus();
    return () => cancelAnimationFrame(flight.current);
  }, []);

  // Fits the drawing to the room it has, and again when a phone is turned.
  useLayoutEffect(() => {
    const room = stage.current!;
    const fit = () => {
      const [width, height] = [room.clientWidth, room.clientHeight];
      if (!width || !height) return;
      const fits: Shape = width > height ? 'wide' : 'tall';
      if (fits !== shape) {
        // The other drawing has its dots in other places.
        view.current = home.current;
        setPicked(null);
        return setShape(fits);
      }
      const [before, was] = [home.current, view.current];
      const scale = scaleOf(was, before);
      home.current = homeOf(picture.frame, [width, height]);
      cancelAnimationFrame(flight.current);
      show(scale > 1.01 ? viewOn([was.x + was.w / 2, was.y + was.h / 2], home.current, scale) : home.current);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    return () => watch.disconnect();
  }, [picture, shape, show]);

  const unitsPerPixel = () => view.current.w / stage.current!.clientWidth;
  const inDrawing = useCallback(([x, y]: Point): Point => {
    const box = stage.current!.getBoundingClientRect();
    const v = view.current;
    return [v.x + ((x - box.left) / box.width) * v.w, v.y + ((y - box.top) / box.height) * v.h];
  }, []);

  // React listens to the wheel passively, and this one has to keep the page from scrolling.
  useEffect(() => {
    const room = stage.current!;
    const turn = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(flight.current);
      const pixels = e.deltaMode ? e.deltaY * 16 : e.deltaY;
      // A pinch on a trackpad arrives as small steps with the control key down.
      const by = Math.exp(Math.min(Math.max(-pixels * (e.ctrlKey ? 0.012 : 0.0022), -1), 1));
      show(zoomBy(view.current, home.current, by, inDrawing([e.clientX, e.clientY])));
    };
    room.addEventListener('wheel', turn, { passive: false });
    return () => room.removeEventListener('wheel', turn);
  }, [inDrawing, show]);

  const pick = (mark: Mark | null, fly = false) => {
    setPicked(mark);
    side.current!.scrollTo(0, 0);
    if (mark && fly) flyTo(viewOn(mark.at, home.current, mark.size < 5 ? 4.5 : 2));
  };
  const goTo = (id: string) => pick(marks.find((m) => m.spot?.id === id) ?? null, true);

  const down = (e: PointerEvent) => {
    if (e.button) return;
    cancelAnimationFrame(flight.current);
    stage.current!.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    press.current = fingers.current.size === 1 ? [e.clientX, e.clientY] : null;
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
    const moved = moveBy(view.current, home.current, [(from[0] - now[0]) * units, (from[1] - now[1]) * units]);
    show(moved);
    if (after.length > 1) show(zoomBy(moved, home.current, spreadOf(after) / spreadOf(before), inDrawing(now)));
  };
  const up = (e: PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    if (press.current && e.type === 'pointerup') {
      const near = (e.pointerType === 'mouse' ? 12 : 22) * unitsPerPixel();
      pick(nearest(marks, inDrawing(press.current), near));
    }
    press.current = null;
  };

  const zoom = (by: number) => {
    const v = view.current;
    flyTo(by ? zoomBy(v, home.current, by, [v.x + v.w / 2, v.y + v.h / 2]) : home.current);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const way = KEYS[e.key];
    if (way && e.target === stage.current) {
      e.preventDefault();
      show(moveBy(view.current, home.current, [way[0] * view.current.w * 0.12, way[1] * view.current.h * 0.12]));
    } else if (e.key === '+' || e.key === '=') zoom(1.6);
    else if (e.key === '-') zoom(1 / 1.6);
    else if (e.key === '0') zoom(0);
  };

  const spot = picked?.spot;
  const rows = [...new Set(spots.map((s) => s.row))];

  return (
    <dialog className="lx" ref={dialog} tabIndex={-1} aria-label={verdict} onClose={onClose} onKeyDown={keys}>
      <div className="lx-head">
        <p className="press-display">{verdict}</p>
        <button type="button" className="lx-close" onClick={() => dialog.current!.close()}>
          Close
        </button>
      </div>
      <div className="lx-room">
        <div
          className="lx-stage"
          ref={stage}
          tabIndex={0}
          role="group"
          aria-label="The drawing. Arrow keys move it, plus and minus zoom."
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onDoubleClick={(e) => flyTo(zoomBy(view.current, home.current, 2, inDrawing([e.clientX, e.clientY])))}
        >
          <svg ref={svg} className={picture.className} aria-hidden="true">
            <g dangerouslySetInnerHTML={{ __html: picture.inside }} />
            {marks.map(({ at, size, spot: s }) =>
              s && size < 5 ? <circle key={s.id} className="lx-opens lw-pin" style={{ transformOrigin: `${at[0]}px ${at[1]}px` }} cx={at[0]} cy={at[1]} r={size * 1.75} /> : null,
            )}
            {picked && (
              <circle
                className="lx-picked lw-pin"
                style={{ transformOrigin: `${picked.at[0]}px ${picked.at[1]}px` }}
                cx={picked.at[0]}
                cy={picked.at[1]}
                r={picked.size + (shape === 'wide' ? 5 : 3.6)}
              />
            )}
          </svg>
        </div>
        <div className="lx-tools">
          <button type="button" aria-label="Zoom in" disabled={reach === 'closest'} onClick={() => zoom(1.8)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </button>
          <button type="button" aria-label="Zoom out" disabled={reach === 'all'} onClick={() => zoom(1 / 1.8)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8h10" />
            </svg>
          </button>
          <button type="button" aria-label="Show all of it" title="Show all of it" disabled={reach === 'all'} onClick={() => zoom(0)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
            </svg>
          </button>
        </div>
      </div>
      <div className="lx-side" ref={side}>
        <div className="lx-card" aria-live="polite">
          {spot ? (
            <>
              <b>{spot.title}</b>
              <WalletChip value={spot.node.address} chain={spot.node.chain} digits={spot.node.digits} />
              {spot.lines.map((l) => (
                <p key={l.tx}>
                  {l.before}{' '}
                  <TxLink hash={l.tx} chain={spot.node.chain}>
                    {dollars(l.usd)}
                  </TxLink>{' '}
                  {l.after}
                </p>
              ))}
              {spot.text && <p>{spot.text}</p>}
              {spot.next && (
                <button type="button" className="lx-next" onClick={() => goTo(spot.next!.id)}>
                  {spot.next.text}
                </button>
              )}
            </>
          ) : (
            <p>{picked ? other : 'Drag to move, pinch or scroll to zoom. Open one of these to see its address and its payments.'}</p>
          )}
        </div>
        {rows.map((row) => (
          <div key={row ?? ''} className={row ? 'lx-row lx-row--numbers' : 'lx-row'} role="group" aria-label={row}>
            {row && <span>{row}</span>}
            {spots
              .filter((s) => s.row === row)
              .map((s) => (
                <button key={s.id} type="button" aria-label={row && s.title} aria-pressed={s === spot} onClick={() => goTo(s.id)}>
                  {s.button}
                </button>
              ))}
          </div>
        ))}
      </div>
    </dialog>
  );
}
