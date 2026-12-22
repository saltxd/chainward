'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { Frame, Scene, SceneState } from './scene';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (p: number, from: number, to: number) => {
  const t = clamp((p - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/**
 * The scene for a scroll position, counted in screens from the top of the
 * section: 0 the ring of men, 1 the crowd, 2 the ring of wallets, 3 the rest.
 */
export function sceneAt(p: number): SceneState & { photo: number } {
  return {
    photo: 1 - ramp(p, 0.32, 0.62),
    show: ramp(p, 0.3, 0.5),
    burst: ramp(p, 0.4, 0.9),
    bind: ramp(p, 1.35, 1.9),
    rest: ramp(p, 2.4, 2.85),
  };
}

async function fetchParts() {
  const [res, { parseField }, { createScene }] = await Promise.all([
    fetch('/story/termix-field.bin'),
    import('./field'),
    import('./scene'),
  ]);
  if (!res.ok) throw new Error(`wallet field: ${res.status}`);
  return { bytes: await res.arrayBuffer(), parseField, createScene };
}

/** Runs `then` when the page has loaded and the browser is idle. Returns the way to call it off. */
function whenSettled(then: () => void): () => void {
  let idle = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    if ('requestIdleCallback' in window) idle = window.requestIdleCallback(then, { timeout: 4000 });
    else timer = setTimeout(then, 1500); // Safari
  };
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, { once: true });
  return () => {
    window.removeEventListener('load', wait);
    if (idle) window.cancelIdleCallback(idle);
    clearTimeout(timer);
  };
}

/** The picture's own geometry: where the ring of men sits in it, as fractions of its height and width. */
const PHOTO = { x: 0.495, y: 0.464, r: 0.41, aspect: 16 / 9 };

/**
 * A pinned stage: the ring of men seen from above turns into the 19,900 wallets
 * of a real investigation. The words scroll over it as ordinary sections, so the
 * story still reads without WebGL, without JavaScript and under Reduce Motion.
 */
export function Ring({ children }: { children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = section.current;
    const pin = stage.current;
    const cv = canvas.current;
    const img = photo.current;
    if (!el || !pin || !cv || !img) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let scene: Scene | null = null;
    let frame = 0;
    let near = false;
    let gone = false;
    let ring = { x: 0, y: 0, r: 0 };
    let aside = { x: 0, y: 0, r: 0 };
    const pointer = { x: 0, y: 0, on: 0, want: 0 };
    const start = performance.now();

    const measure = () => {
      const w = pin.clientWidth;
      const h = pin.clientHeight;
      const narrow = window.matchMedia('(max-width: 860px)').matches;
      // The stage's padding is the safe area: the ring centres in what the browser leaves free.
      const pad = getComputedStyle(pin);
      const left = parseFloat(pad.paddingLeft);
      const free = w - left - parseFloat(pad.paddingRight);
      const x = left + free / 2;
      const r = narrow ? Math.min(free * 0.4, h * 0.2) : Math.min(h * 0.385, free * 0.3);
      ring = { x, y: narrow ? h * 0.27 : h * 0.515, r };
      aside = narrow ? { x, y: ring.y, r: r * 0.34 } : { x, y: ring.y - r * 0.5, r: r * 0.18 };
      const ph = r / PHOTO.r;
      const pw = ph * PHOTO.aspect;
      img.style.cssText = `width:${pw}px;height:${ph}px;left:${ring.x - pw * PHOTO.x}px;top:${ring.y - ph * PHOTO.y}px`;
      scene?.resize(w, h, Math.min(window.devicePixelRatio || 1, 2));
    };

    const paint = () => {
      frame = 0;
      const place = el.getBoundingClientRect();
      const p = -place.top / window.innerHeight;
      const s = sceneAt(p);
      img.style.opacity = scene ? String(s.photo) : p > 0.6 ? '0.35' : '1';
      if (!scene) return;
      pointer.on += (pointer.want - pointer.on) * 0.12;
      const state: Frame = {
        time: still ? 0 : (performance.now() - start) / 1000,
        state: s,
        ring,
        aside,
        pointer,
      };
      scene.draw(state);
      // Out of sight it rests; scrolling back wakes it.
      if (near && !still && s.show > 0 && place.bottom > 0) frame = requestAnimationFrame(paint);
    };
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };

    // The page's first second belongs to the first screen. The wallets are fetched once the
    // page has settled, and the scene is built (the heavy part) when the visitor first scrolls.
    let parts: ReturnType<typeof fetchParts> | null = null;
    const fetched = () => (parts ??= fetchParts());
    let built = false;
    const build = async () => {
      if (built) return;
      built = true;
      try {
        const { bytes, parseField, createScene } = await fetched();
        if (gone) return;
        scene = createScene(cv, parseField(bytes));
        el.dataset.scene = scene ? 'on' : 'off';
        measure();
        kick();
      } catch {
        el.dataset.scene = 'off'; // the picture and the words carry the story alone
      }
    };
    const unsettle = whenSettled(() => void fetched().catch(() => {}));

    const seen = new IntersectionObserver(
      ([entry]) => {
        near = !!entry?.isIntersecting;
        if (near && window.scrollY > 0) void build();
        kick();
      },
      { rootMargin: '60% 0px' },
    );
    seen.observe(el);
    const sized = new ResizeObserver(() => {
      measure();
      kick();
    });
    sized.observe(pin);
    const move = (e: PointerEvent) => {
      const r = pin.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.want = e.pointerType === 'touch' ? 0 : 1;
    };
    const leave = () => {
      pointer.want = 0;
    };
    const onScroll = () => {
      if (!near) return;
      void build();
      kick();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    window.addEventListener('scroll', onScroll, { passive: true });
    measure();
    return () => {
      gone = true;
      unsettle();
      cancelAnimationFrame(frame);
      seen.disconnect();
      sized.disconnect();
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      window.removeEventListener('scroll', onScroll);
      scene?.dispose();
    };
  }, []);

  return (
    <section ref={section} className="orbit" aria-label="What we found at one project">
      <div ref={stage} className="ring-stage" aria-hidden="true">
        <img
          ref={photo}
          className="ring-photo"
          src="/story/ring.webp"
          srcSet="/story/ring-960.webp 960w, /story/ring.webp 1792w"
          sizes="(max-width: 760px) 700px, 1500px"
          width={1792}
          height={1008}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <canvas ref={canvas} className="ring-canvas" />
      </div>
      <div className="ring-steps">{children}</div>
    </section>
  );
}
