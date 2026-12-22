'use client';

import { useEffect, useRef } from 'react';

export type Knot = [x: number, y: number];

/** Through the knots (fractions of the box), leaving and entering each one straight down. */
export function threadPath(knots: Knot[], w: number, h: number): string {
  let d = '';
  knots.forEach(([fx, fy], i) => {
    const x = fx * w;
    const y = fy * h;
    if (i === 0) {
      d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
      return;
    }
    const [px, py] = knots[i - 1]!;
    const bend = ((fy - py) * h) / 2;
    d += ` C${(px * w).toFixed(1)} ${(py * h + bend).toFixed(1)} ${x.toFixed(1)} ${(y - bend).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return d;
}

/**
 * The red thread through one section, drawn as far down as you have read.
 * Sections share the x of their first and last knot, so it reads as one thread.
 */
export function Thread({ knots, narrow }: { knots: Knot[]; narrow?: Knot[] }) {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svg.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const paths = [...el.querySelectorAll('path')];
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let length = 0;
    /** How much thread there is above each 1/64th of the section. */
    let above: number[] = [];
    let frame = 0;
    let near = false;
    /** Measuring walks the whole curve, so a thread waits until it is about to be seen. */
    let stale = true;

    const measure = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (!w || !h) return;
      stale = false;
      el.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const d = threadPath(w < 860 && narrow ? narrow : knots, w, h);
      paths.forEach((p) => p.setAttribute('d', d));
      length = paths[0]!.getTotalLength();
      above = [];
      for (let i = 0; i <= 200; i++) {
        const at = (length * i) / 200;
        const row = Math.min(64, Math.max(0, Math.ceil((paths[0]!.getPointAtLength(at).y / h) * 64)));
        above[row] = at;
      }
      for (let i = 1; i <= 64; i++) above[i] = Math.max(above[i] ?? 0, above[i - 1] ?? 0);
      above[64] = length;
      el.style.setProperty('--len', String(length));
    };
    const paint = () => {
      frame = 0;
      const r = box.getBoundingClientRect();
      const read = still ? 1 : (window.innerHeight * 0.72 - r.top) / r.height;
      const at = Math.min(64, Math.max(0, read * 64));
      const low = Math.floor(at);
      const drawn = (above[low] ?? 0) + ((above[Math.min(64, low + 1)] ?? 0) - (above[low] ?? 0)) * (at - low);
      el.style.setProperty('--drawn', String(Math.min(length, drawn)));
    };
    const kick = () => {
      if (near && !frame) frame = requestAnimationFrame(paint);
    };
    const seen = new IntersectionObserver(([entry]) => {
      near = !!entry?.isIntersecting;
      if (near && stale) measure();
      kick();
    }, { rootMargin: '20% 0px' });
    seen.observe(box);
    const sized = new ResizeObserver(() => {
      stale = true;
      if (!near) return;
      measure();
      paint();
    });
    sized.observe(box);
    window.addEventListener('scroll', kick, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener('scroll', kick);
    };
  }, [knots, narrow]);

  return (
    <svg ref={svg} className="thread" aria-hidden="true" focusable="false">
      <path className="thread-glow" />
      <path className="thread-line" />
      <path className="thread-shine" />
    </svg>
  );
}
