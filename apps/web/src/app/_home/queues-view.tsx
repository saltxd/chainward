'use client';

import { useEffect, useRef } from 'react';
import { askBelow } from './follow';
import { peoplePath, READ, threadThrough } from './queues';

const EACH = 1100;
const APART = 75;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const VIEW = '-50 -27 100 54';

/** A thread and the people on it, seen from above: a brim and a crown each. */
function Marks({ t }: { t: number }) {
  const people = peoplePath(t);
  return (
    <>
      <path className="queue-thread" d={threadThrough(t)} />
      <path className="queue-brim" d={people} />
      <path className="queue-crown" d={people} />
    </>
  );
}

/**
 * Every project we read, as people waiting to be paid. They all look like
 * queues until you watch: some bend round and close. The last place is empty.
 *
 * The server sends the end of the story, so it reads without scripts and under
 * Reduce Motion; with them, the queues straighten while they are out of sight.
 */
export function Queues() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const marks = [...el.querySelectorAll<SVGSVGElement>('.queue--tied')];
    const yours = el.querySelector<SVGSVGElement>('.queue--yours');
    const draw = (svg: SVGSVGElement, t: number) => {
      const [thread, brim, crown] = svg.querySelectorAll('path');
      const people = peoplePath(t);
      thread?.setAttribute('d', threadThrough(t));
      brim?.setAttribute('d', people);
      crown?.setAttribute('d', people);
      svg.style.setProperty('--tied', String(Math.max(0, (t - 0.55) / 0.45)));
    };
    let frame = 0;
    let near = false;
    /** When the first queue began to bend. */
    let begun = 0;
    let done = true;
    const step = (now: number) => {
      frame = 0;
      if (!done) {
        const t = now - begun;
        marks.forEach((svg, i) => {
          const own = Math.min(1, Math.max(0, (t - i * APART) / EACH));
          draw(svg, ease(own));
          if (own === 1) svg.classList.add('queue--round');
        });
        done = t > marks.length * APART + EACH;
      }
      // Nobody has read this one yet: it can't make up its mind.
      if (yours) draw(yours, 0.36 - 0.3 * Math.cos(now / 1500));
      if (near) frame = requestAnimationFrame(step);
    };
    // Only what is still below the screen may change shape unseen.
    const waiting = el.getBoundingClientRect().top > window.innerHeight;
    marks.forEach((svg) => (waiting ? draw(svg, 0) : svg.classList.add('queue--round')));
    const seen = new IntersectionObserver(
      ([entry]) => {
        near = !!entry?.isIntersecting;
        el.classList.toggle('queues--on', near);
        if (near && waiting && !begun) {
          begun = performance.now();
          done = false;
        }
        if (near && !frame) frame = requestAnimationFrame(step);
      },
      { rootMargin: '0px 0px -30% 0px' },
    );
    seen.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
    };
  }, []);

  return (
    <div ref={box} className="queues">
      {[...READ].map((mark, i) => (
        <svg key={i} className={`queue queue--${mark === 'o' ? 'tied' : 'free'}`} viewBox={VIEW} aria-hidden="true">
          <Marks t={mark === 'o' ? 1 : 0} />
        </svg>
      ))}
      <a className="queue-ask" href="#ask" onClick={(e) => askBelow(e, 'yours')}>
        <svg className="queue queue--yours" viewBox={VIEW} aria-hidden="true">
          <Marks t={0.3} />
        </svg>
        <span>Yours?</span>
      </a>
    </div>
  );
}
