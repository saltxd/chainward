'use client';

import { useEffect, useRef, useState } from 'react';

interface NetworkInformation {
  saveData?: boolean;
}

/** False for a visitor who asked for less motion or less data. */
export function wantsFilm(): boolean {
  const saveData = (navigator as Navigator & { connection?: NetworkInformation }).connection?.saveData;
  return !saveData && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A silent loop over its own first frame. The picture is what the server sends
 * and what stays when the film can't play (Reduce Motion, Save-Data, iOS low
 * power, no JavaScript); the film loads only when it is about to be seen and
 * stops when it leaves the screen.
 */
export function Film({
  name,
  poster,
  wide,
  priority = false,
  width = 1280,
  height = 720,
}: {
  name: string;
  /** The still, without its extension; `wide` says a 960px version exists too. */
  poster?: string;
  wide?: boolean;
  priority?: boolean;
  width?: number;
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [film, setFilm] = useState(false);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (!box.current || !wantsFilm()) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setFilm(true);
          video.current?.play().catch(() => {});
        } else {
          video.current?.pause();
        }
      },
      { rootMargin: '25% 0px' },
    );
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);

  const still = poster ?? name;
  return (
    <div ref={box} className="film" aria-hidden="true">
      <img
        src={`/story/${still}.webp`}
        srcSet={wide ? `/story/${still}-960.webp 960w, /story/${still}.webp 1792w` : undefined}
        sizes={wide ? '(max-width: 860px) 100vw, 60vw' : undefined}
        width={width}
        height={height}
        alt=""
        decoding="async"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
      />
      {film && (
        <video
          ref={(el) => {
            video.current = el;
            if (el) el.muted = true;
          }}
          className={rolling ? 'film-on' : undefined}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          tabIndex={-1}
          onPlaying={() => setRolling(true)}
        >
          <source src={`/story/${name}.webm`} type='video/webm; codecs="av01.0.05M.10"' />
          <source src={`/story/${name}.mp4`} type="video/mp4" />
        </video>
      )}
    </div>
  );
}

/** A torch that follows the pointer over the line of men; without a pointer it walks the line by itself. */
export function Torch() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const area = el?.parentElement?.parentElement;
    if (!el || !area || !wantsFilm()) return;
    let x = 0;
    let y = 0;
    let tx = 0;
    let ty = 0;
    let frame = 0;
    const step = () => {
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.4 ? requestAnimationFrame(step) : 0;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const r = el.parentElement!.getBoundingClientRect();
      tx = e.clientX - r.left;
      ty = e.clientY - r.top;
      if (!el.classList.contains('torch--held')) {
        x = tx;
        y = ty;
        el.classList.add('torch--held');
      }
      if (!frame) frame = requestAnimationFrame(step);
    };
    const leave = () => {
      el.classList.remove('torch--held');
      el.style.transform = '';
    };
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerleave', leave);
    };
  }, []);

  return <div ref={ref} className="torch" />;
}
