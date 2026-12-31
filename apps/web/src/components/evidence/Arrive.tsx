'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Lets a drawing further down the page draw itself once, as the reader gets to it. It arrives complete: only a
 * reader with scripts, who allows motion and hasn't seen it yet, gets it this way. Styles: [data-arrive].
 */
export function Arrive({ className, children }: { className?: string; children: ReactNode }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = at.current!;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || el.getBoundingClientRect().top < innerHeight) return;
    el.dataset.arrive = 'wait';
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) return;
        el.dataset.arrive = 'go';
        seen.disconnect();
      },
      // Once some of it is in the middle of the window, however low the window is and wherever the reader comes from.
      { rootMargin: '-30% 0px' },
    );
    seen.observe(el);
    return () => {
      seen.disconnect();
      delete el.dataset.arrive;
    };
  }, []);
  return (
    <div ref={at} className={className}>
      {children}
    </div>
  );
}
