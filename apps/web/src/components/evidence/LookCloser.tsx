'use client';

import { useRef, useState, type ReactNode } from 'react';
import { track } from '@/lib/track';
import type { Spots } from './spots';
import type { Shape } from './threads';
import { Viewer, type Picture } from './Viewer';

/**
 * The drawing on the page stays a still picture, so nothing catches a reader who scrolls past.
 * Opened, the same picture fills the screen and moves.
 */
export function LookCloser({ finding, verdict, spots, other, children }: Spots & { finding: string; verdict: string; children: ReactNode }) {
  const still = useRef<HTMLDivElement>(null);
  const [pictures, setPictures] = useState<Record<Shape, Picture> | null>(null);

  const open = () => {
    // Taken from the page instead of sent a second time.
    const take = (shape: Shape): Picture => {
      const svg = still.current!.querySelector<SVGSVGElement>(`.lw-svg--${shape}`)!;
      const { width, height } = svg.viewBox.baseVal;
      return { className: svg.getAttribute('class')!, frame: [width, height], inside: svg.innerHTML };
    };
    setPictures({ wide: take('wide'), tall: take('tall') });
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
      {pictures && <Viewer pictures={pictures} spots={spots} other={other} verdict={verdict} onClose={() => setPictures(null)} />}
    </>
  );
}
