'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { track } from '@/lib/track';
import { AT_START, parseEnds, seat, sizeAt, START, tally, type Ends } from './ends';

const BONE = '236, 226, 205';
const RED = '226, 38, 44';
const count = (n: number) => n.toLocaleString('en-US');

/**
 * Draws `n` wallets, which need not be whole: the disc breathes between two sizes. Few wallets
 * are hats seen from above, like the ring of men; many are points.
 */
function draw(g: CanvasRenderingContext2D, ends: Ends, n: number, size: number) {
  const R = size * 0.46;
  const mid = size / 2;
  const hat = Math.min(15, Math.max(1.3, (R / Math.sqrt(n)) * 0.36));
  const at = (i: number): [number, number] => {
    const [x, y] = seat(i, Math.max(n, i + 1));
    return [mid + x * R, mid + y * R];
  };
  // Newcomers fade in over the last few percent of the list.
  const fresh = (first: number) => Math.min(1, Math.max(0, (n - first) / (n * 0.06 + 0.6)));

  g.clearRect(0, 0, size, size);
  g.globalCompositeOperation = 'lighter';
  let within = 0;
  while (within < ends.pairs.length && ends.pairs[within + 1]! < n) within += 2;
  const strands = within / 2;
  const alpha = Math.min(0.85, Math.max(0.045, 3.6 / Math.sqrt(strands + 1)));
  g.lineWidth = Math.min(1.8, Math.max(0.7, hat * 0.16));
  // Strands share a path in small batches: single strokes are slow, one big path hides the overlaps.
  const batch = Math.max(1, Math.ceil(strands / 90));
  for (let i = 0; i < within; i += batch * 2) {
    g.beginPath();
    for (let j = i; j < Math.min(within, i + batch * 2); j += 2) {
      const [ax, ay] = at(ends.pairs[j]!);
      const [bx, by] = at(ends.pairs[j + 1]!);
      g.moveTo(ax, ay);
      g.quadraticCurveTo(mid + ((ax + bx) / 2 - mid) * 0.55, mid + ((ay + by) / 2 - mid) * 0.55, bx, by);
    }
    g.strokeStyle = `rgba(${RED}, ${alpha * fresh(ends.pairs[Math.min(within, i + batch * 2) - 1]!)})`;
    g.stroke();
  }

  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < Math.min(ends.count, Math.ceil(n)); i++) {
    const [x, y] = at(i);
    const seen = fresh(i);
    const first = ends.showsAt[i]!;
    const lit = first && first - 1 < n ? fresh(first - 1) : 0;
    const dot = (radius: number, colour: string) => {
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
      g.fillStyle = colour;
      g.fill();
    };
    if (hat > 4) {
      dot(hat, `rgba(28, 26, 23, ${seen})`);
      g.lineWidth = 1;
      g.strokeStyle = `rgba(${BONE}, ${0.42 * seen * (1 - lit)})`;
      g.stroke();
      dot(hat * 0.56, `rgba(${BONE}, ${0.5 * seen * (1 - lit)})`);
      if (lit) {
        g.beginPath();
        g.arc(x, y, hat, 0, Math.PI * 2);
        g.strokeStyle = `rgba(${RED}, ${lit})`;
        g.lineWidth = 1.6;
        g.stroke();
        dot(hat * 0.56, `rgba(${RED}, ${lit})`);
      }
    } else {
      dot(hat, `rgba(${BONE}, ${0.62 * seen * (1 - lit)})`);
      if (lit) dot(hat, `rgba(${RED}, ${lit})`);
    }
  }
}

/** Check more wallets of one real program and watch the links appear, because their other ends came in. */
export function TwoEnds() {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const goal = useRef(AT_START.checked);
  const kick = useRef<() => void>(() => {});
  const [step, setStep] = useState(START);
  const [ends, setEnds] = useState<Ends | null>(null);
  const [state, setState] = useState<'wait' | 'on' | 'off'>('wait');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let gone = false;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        near.disconnect();
        fetch('/story/two-ends.bin')
          .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
          .then((bytes) => {
            if (gone) return;
            setEnds(parseEnds(bytes));
            setState('on');
          })
          .catch(() => !gone && setState('off')); // the words carry the point alone
      },
      { rootMargin: '80% 0px' },
    );
    near.observe(cv);
    return () => {
      gone = true;
      near.disconnect();
    };
  }, []);

  useEffect(() => {
    const cv = canvas.current;
    const g = cv?.getContext('2d');
    if (!cv || !g || !ends) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let now = still ? goal.current : 10;
    let frame = 0;
    let shown = still;
    let size = 0;
    const paint = () => {
      frame = 0;
      const away = Math.log(goal.current / now);
      now = still || Math.abs(away) < 0.002 ? goal.current : now * Math.exp(away * 0.11);
      draw(g, ends, now, size);
      if (now !== goal.current) frame = requestAnimationFrame(paint);
    };
    const go = () => {
      if (shown && !frame) frame = requestAnimationFrame(paint);
    };
    kick.current = go;
    const sized = new ResizeObserver(() => {
      size = cv.clientWidth;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = cv.height = Math.round(size * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (size) draw(g, ends, now, size);
    });
    sized.observe(cv);
    // The first links tie themselves when the picture is really in view.
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        shown = true;
        seen.disconnect();
        go();
      },
      { threshold: 0.55 },
    );
    seen.observe(cv);
    return () => {
      kick.current = () => {};
      cancelAnimationFrame(frame);
      sized.disconnect();
      seen.disconnect();
    };
  }, [ends]);

  const now = ends ? tally(ends, sizeAt(step)) : AT_START;
  const spoken = `${count(now.checked)} wallets checked: ${count(now.showing)} of the ${count(now.linked)} linked ones show`;

  return (
    <div className="ends-play" data-state={state}>
      <noscript>
        <style>{'.ends-disc, .ends-pull { display: none !important; }'}</style>
      </noscript>
      <canvas ref={canvas} className="ends-disc" aria-hidden="true" />
      <div className="ends-ctl">
        <p className="ends-read">
          <b className="press-display">
            {count(now.showing)} of {count(now.linked)}
          </b>{' '}
          <span>linked wallets show</span> <span>when you check {count(now.checked)}.</span>
        </p>
        <div className="ends-pull" style={{ '--at': step / 100 } as React.CSSProperties}>
          <label htmlFor={id}>Pull the thread to check more</label>
          <input
            id={id}
            type="range"
            min={0}
            max={100}
            value={step}
            disabled={!ends}
            data-touched={touched || undefined}
            aria-valuetext={spoken}
            onChange={(e) => {
              const next = Number(e.target.value);
              setStep(next);
              goal.current = sizeAt(next);
              kick.current();
              if (!touched) {
                setTouched(true);
                track('ends_pulled');
              }
            }}
          />
          <div className="ends-scale" aria-hidden="true">
            <span>10</span>
            <span>2,000</span>
          </div>
        </div>
      </div>
    </div>
  );
}
