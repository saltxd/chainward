'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { keepPlace, onceAtRest } from './place';
import { revealOnScroll } from './reveal';
import { holdToWhatShows } from './viewport';

/** How long the page waits for its picture before it does without, in milliseconds. */
const PATIENCE = 9000;

/**
 * Pins the case before the page is first painted, so nothing moves when the field arrives. Someone who
 * asked for less motion, or whose browser can't draw the field, keeps the stacked page. So does someone
 * whose scripts never come (an old copy of the page after a deploy): a pinned case without its picture
 * hides most of its words. The reader keeps their place, or gets the first words of the case.
 */
const PIN = `if('WebGL2RenderingContext'in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
const home=document.currentScript.parentElement;home.dataset.field='live';
setTimeout(()=>{if(home.dataset.field==='flat'||home.querySelector('.stage--on'))return;
const top=s=>home.querySelector(s).getBoundingClientRect().top,was=top('#loop');
home.dataset.field='flat';home.dataset.late='';
scrollBy({top:was<innerHeight?top('#loop')-was:Math.min(0,top('.cap')-84),behavior:'instant'})},${PATIENCE})}`;

/** The same once the page's own code runs: the picture isn't coming, or not soon. The words carry the story alone. */
function giveUp(page: HTMLElement, signal: AbortSignal): void {
  onceAtRest(() => {
    if (page.dataset.field === 'flat' || page.querySelector('.stage--on')) return;
    const place = keepPlace(page);
    place.note();
    page.dataset.field = 'flat';
    place.find();
  }, signal);
}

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
    const el = page.current;
    if (!el) return;
    holdToWhatShows(el);
    // PIN doesn't run on the way in from another page of the site. Where it ran and gave up, the case stays stacked
    // until the picture is there.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && 'WebGL2RenderingContext' in window && el.dataset.late === undefined) el.dataset.field = 'live';
  }, []);

  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const gone = new AbortController();
    let stop = () => {};
    const unreveal = revealOnScroll(el);
    const late = setTimeout(giveUp, PATIENCE, el, gone.signal);
    bringUp(el, gone.signal)
      .then((stopField) => {
        stop = stopField;
      })
      .catch(() => giveUp(el, gone.signal))
      .finally(() => clearTimeout(late));
    return () => {
      clearTimeout(late);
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
