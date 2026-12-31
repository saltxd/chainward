'use client';

import { useEffect, type RefObject } from 'react';

/**
 * Many people pinch the picture on the page first. A dialog opened on a page that is zoomed in hangs half outside the
 * screen, with its buttons out of reach. This one takes exactly what shows, at its normal size.
 */
export function useCover(dialog: RefObject<HTMLDialogElement | null>): void {
  useEffect(() => {
    const shows = window.visualViewport;
    const el = dialog.current!;
    if (!shows) return;
    const cover = () => {
      const by = document.documentElement.clientWidth / shows.width;
      const zoomed = by > 1.02;
      el.style.width = zoomed ? `${shows.width * by}px` : '';
      el.style.height = zoomed ? `${shows.height * by}px` : '';
      el.style.transformOrigin = '0 0';
      el.style.transform = zoomed ? `translate(${shows.offsetLeft}px, ${shows.offsetTop}px) scale(${1 / by})` : '';
    };
    cover();
    shows.addEventListener('resize', cover);
    shows.addEventListener('scroll', cover);
    return () => {
      shows.removeEventListener('resize', cover);
      shows.removeEventListener('scroll', cover);
    };
  }, [dialog]);
}
