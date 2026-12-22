'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AskForm, type AskStage } from './ask-form';
import { wantsFilm } from './film';

/** Where the scissors stop, in seconds of the clip: open, half closed, touching the thread, cut. */
export const CUT_STOPS = [0, 3.4, 6.9, 10.9] as const;

/**
 * The end of the thread. The scissors close as the form fills in, and cut when
 * it is sent. Without the film the open scissors stay as a picture.
 */
export function Cut({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<number>(CUT_STOPS[0]);
  const frame = useRef(0);
  const [film, setFilm] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!box.current || !wantsFilm()) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setFilm(true);
          seen.disconnect();
        }
      },
      { rootMargin: '60% 0px' },
    );
    seen.observe(box.current);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const roll = useCallback(() => {
    const v = video.current;
    if (!v || v.currentTime >= stop.current - 0.02) return;
    v.playbackRate = stop.current === CUT_STOPS[3] ? 1.25 : 2;
    v.play().catch(() => {});
    cancelAnimationFrame(frame.current);
    const watch = () => {
      if (v.currentTime >= stop.current - 0.02 || v.ended) v.pause();
      else frame.current = requestAnimationFrame(watch);
    };
    frame.current = requestAnimationFrame(watch);
  }, []);

  const onStage = useCallback(
    (stage: AskStage) => {
      stop.current = Math.max(stop.current, CUT_STOPS[stage]);
      roll();
    },
    [roll],
  );

  return (
    <div className="cut">
      <div ref={box} className="cut-film film" aria-hidden="true">
        <img src="/story/scissors.webp" width={1280} height={704} alt="" loading="lazy" decoding="async" />
        {film && (
          <video
            ref={(el) => {
              video.current = el;
              if (el) el.muted = true;
            }}
            className={ready ? 'film-on' : undefined}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            tabIndex={-1}
            onLoadedData={() => {
              setReady(true);
              roll();
            }}
          >
            <source src="/story/scissors.webm" type='video/webm; codecs="av01.0.05M.10"' />
            <source src="/story/scissors.mp4" type="video/mp4" />
          </video>
        )}
      </div>
      <div className="press-wrap cut-copy">
        {children}
        <AskForm placement="close" onStage={onStage} />
      </div>
    </div>
  );
}
