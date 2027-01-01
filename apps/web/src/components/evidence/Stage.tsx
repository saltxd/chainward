'use client';

import { useImperativeHandle, useMemo, type KeyboardEvent, type Ref } from 'react';
import type { Spot } from './spots';
import type { Shape } from './threads';
import { useMoves } from './useMoves';
import { nearest, type Point, type Seen } from './view';

export interface Picture {
  className: string;
  frame: Point;
  /** The drawing's own markup. */
  inside: string;
  /** Where reading starts, if not in the middle of an edge. */
  start?: Point;
}

/** A dot, or a word: `half` is half its length. */
export type Mark = { at: Point; size: number; half?: number; spot?: Spot };

/** The keys work wherever the focus is in the dialog, and the wallets it names have buttons outside the stage. */
export interface StageHandle {
  goTo: (mark: Mark) => void;
  keys: (e: KeyboardEvent) => void;
}

/** How much of the drawing shows around it: a few wallets around one, everything it pays around an account. */
const roomFor = ({ size }: Mark) => Math.min(130 + 15 * size, 330);

/** The drawing and its three buttons: drag it, pinch it, tap a wallet. */
export function Stage({
  ref,
  picture,
  shape,
  seen,
  marks,
  picked,
  onPick,
}: {
  ref: Ref<StageHandle>;
  picture: Picture;
  shape: Shape;
  seen: Seen | null;
  marks: Mark[];
  picked: Mark | null;
  onPick: (mark: Mark | null) => void;
}) {
  const { stage, svg, reach, zoom, keys, goTo, hands } = useMoves(picture.frame, seen, picked?.at ?? null, (at, within) =>
    onPick(nearest(marks, at, within)),
  );
  useImperativeHandle(ref, () => ({ keys, goTo: (mark) => goTo(mark.at, roomFor(mark)) }));

  // The same element every time: React would write the whole drawing again at every change, under the fingers on it.
  const drawing = useMemo(() => <g dangerouslySetInnerHTML={{ __html: picture.inside }} />, [picture]);

  return (
    <div className="lx-room">
      <div className="lx-stage" ref={stage} tabIndex={0} role="group" aria-label="The drawing. Arrow keys move it, plus and minus zoom." {...hands}>
        <svg ref={svg} className={picture.className} aria-hidden="true">
          {drawing}
          {marks.map(({ at, size, spot }) =>
            spot && size < 5 && !spot.quiet ? (
              <circle key={spot.id} className="lx-opens lw-pin" style={{ transformOrigin: `${at[0]}px ${at[1]}px` }} cx={at[0]} cy={at[1]} r={size * 1.75} />
            ) : null,
          )}
          {picked?.half && (
            <rect
              className="lx-picked"
              x={picked.at[0] - picked.half - 6}
              y={picked.at[1] - picked.size - 3}
              width={2 * picked.half + 12}
              height={2 * picked.size + 6}
              rx={shape === 'wide' ? 7 : 5}
            />
          )}
          {picked && !picked.half && (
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
        <button type="button" aria-label="Zoom out" disabled={reach === 'home' || reach === 'far'} onClick={() => zoom(1 / 1.8)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
        <button type="button" aria-label="Show all of it" title="Show all of it" disabled={reach === 'home'} onClick={() => zoom(0)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
          </svg>
        </button>
      </div>
    </div>
  );
}
