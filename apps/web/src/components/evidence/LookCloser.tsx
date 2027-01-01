'use client';

import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { track } from '@/lib/track';
import type { Spot, Spots } from './spots';
import { roomy } from './room';
import type { Picture } from './Stage';
import type { Shape } from './threads';
import type { Point, Seen } from './view';
import { Viewer } from './Viewer';

/** Drawings in which every dot opens bring the rest of what they say when they are opened. */
const EVERY_DOT: Record<string, () => Promise<Spot[]>> = {
  'anthropic-token-220k-pool': () => import('./everyTrade').then((m) => m.everyTrade()),
  'one-pot-22-billion': () => import('./everyToken').then((m) => m.everyToken()),
};

type Opened = { pictures: Record<Shape, Picture>; seen: Seen & { shape: Shape } };

/**
 * The drawing on the page stays a still picture, so nothing catches a reader who scrolls past.
 * Opened, the same picture fills the screen and moves.
 */
export function LookCloser({ finding, verdict, children, ...spots }: Spots & { finding: string; verdict: string; children: ReactNode }) {
  const still = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);

  const open = (e: MouseEvent) => {
    const find = (shape: Shape) => still.current!.querySelector<SVGSVGElement>(`.lw-svg--${shape}`)!;
    // Taken from the page instead of sent a second time.
    const take = (shape: Shape): Picture => {
      const svg = find(shape);
      const { width, height } = svg.viewBox.baseVal;
      return { className: svg.getAttribute('class')!, frame: [width, height], inside: svg.innerHTML };
    };
    const long = find('wide').classList.contains('st-svg--long') ? roomy(find('wide')) : null;
    const pictures = { wide: long ?? take('wide'), tall: take('tall') };
    // Only one of the two shows. It opens closer than that, at the place that was tapped.
    const shape: Shape = find('wide').getBoundingClientRect().width ? 'wide' : 'tall';
    const svg = find(shape);
    const { width, height } = svg.viewBox.baseVal;
    const box = svg.getBoundingClientRect();
    const tapped: Point | undefined = svg.contains(e.target as Node)
      ? [((e.clientX - box.left) / box.width) * width, ((e.clientY - box.top) / box.height) * height]
      : undefined;
    setOpened({
      pictures,
      seen: {
        shape,
        size: Math.sqrt(box.width * box.height),
        at: tapped && long && shape === 'wide' ? long.moved(tapped) : tapped,
      },
    });
    track('drawing_open', { finding });
  };

  return (
    <>
      <div className="lx-still" ref={still} onClick={open}>
        {children}
      </div>
      <button type="button" className="lx-go" onClick={open}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M9.5 2.5h4v4M13.5 2.5l-4.7 4.7M6.5 13.5h-4v-4M2.5 13.5l4.7-4.7" />
        </svg>
        Look closer
      </button>
      {opened && <Viewer {...opened} {...spots} more={EVERY_DOT[finding]} verdict={verdict} onClose={() => setOpened(null)} />}
    </>
  );
}
