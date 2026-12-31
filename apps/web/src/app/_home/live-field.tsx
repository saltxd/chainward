'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { revealOnScroll } from './reveal';
import { holdToWhatShows } from './viewport';

/**
 * Pins the case before the page is first painted, so nothing moves when the field arrives. Someone who
 * asked for less motion, or whose browser can't draw the field, keeps the stacked page. So does someone
 * whose scripts never come (an old copy of the page after a deploy): a pinned case without its picture
 * hides most of its words.
 */
const PIN = `if('WebGL2RenderingContext'in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
const home=document.currentScript.parentElement;home.dataset.field='live';
setTimeout(()=>{if(!home.querySelector('.stage--on'))home.dataset.field='flat'},9000)}`;

/** Does work that comes in steps without holding the page up. A page nobody sees yet can have it in one go. */
async function inPassing<T>(work: Generator<void, T>, signal: AbortSignal): Promise<T> {
  while (!signal.aborted) {
    const pause = performance.now() + 30;
    do {
      const step = work.next();
      if (step.done) return step.value;
    } while (document.hidden || performance.now() < pause);
    await new Promise((go) => setTimeout(go));
  }
  throw signal.reason;
}

/** Fetches the wallets and the code that draws them, and brings the picture up. Returns the way to stop it. */
async function bringUp(page: HTMLElement, signal: AbortSignal): Promise<() => void> {
  const [res, { parseField }, { layOutInSteps }, { firstShape, startField }] = await Promise.all([
    fetch('/story/termix-field.bin', { signal }),
    import('./field'),
    import('./crowd'),
    import('./engine'),
    // The words decide where the picture has room, so they need their own typeface first.
    document.fonts.ready,
  ]);
  if (!res.ok) throw new Error(`wallet field: ${res.status}`);
  const field = parseField(await res.arrayBuffer());
  const crowd = await inPassing(layOutInSteps(field, firstShape(page)), signal);
  return startField(page, field, crowd);
}

/**
 * The page with 19,900 wallets behind its first screen, its case and its last screen. The server sends
 * the whole story in words; the field, the pinning and everything that comes up on scroll are added here.
 */
export function LiveField({ children }: { children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!page.current) return;
    holdToWhatShows(page.current);
    // PIN doesn't run on the way in from another page of the site.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && 'WebGL2RenderingContext' in window) page.current.dataset.field = 'live';
  }, []);

  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const gone = new AbortController();
    let stop = () => {};
    const unreveal = revealOnScroll(el);
    bringUp(el, gone.signal)
      .then((stopField) => {
        stop = stopField;
      })
      .catch(() => {
        if (!gone.signal.aborted) el.dataset.field = 'flat'; // the words carry the story alone
      });
    return () => {
      gone.abort();
      stop();
      unreveal();
    };
  }, []);

  return (
    <div ref={page} className="home" data-field="flat" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: PIN }} />
      <div className="stage" aria-hidden="true" />
      {children}
    </div>
  );
}
