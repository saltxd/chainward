/** The pieces of the home page the live field works with, and where they are. */

import type { Measures } from './camera';
import { windowHeight, windowWidth } from './viewport';

/** The pinned box ends this far above the screen's edge, so Safari paints no bar of its own behind its toolbar. */
const SHORT = 16;

export function findParts(page: HTMLElement) {
  const one = <T extends HTMLElement = HTMLElement>(selector: string): T => {
    const el = page.querySelector<T>(selector);
    if (!el) throw new Error(`live field: no ${selector} on the page`);
    return el;
  };
  return {
    stage: one('.stage'),
    hero: one('.hero'),
    /** The last words before the picture is free, on the first and on the last screen. */
    heroWords: one('.hero .ask-box'),
    heroText: one('.hero-sub'),
    peek: one('.peek'),
    peekLink: one('.peek-box'),
    story: one('.case'),
    pin: one('.pin'),
    captions: one('.caps'),
    caption: [...page.querySelectorAll<HTMLElement>('.cap')],
    pictures: [...page.querySelectorAll<HTMLCanvasElement>('.cap-still')],
    dial: one('.dial'),
    console: one('.console'),
    counts: one('.counts'),
    count: [...page.querySelectorAll<HTMLButtonElement>('.counts button')],
    inRings: one('[data-count=rings]'),
    ordinary: one('[data-count=ordinary]'),
    after: one('.after'),
    last: one('#ask'),
    lastWords: one('#ask .ask-box'),
    foot: one('.ph-colophon'),
  };
}

export type Parts = ReturnType<typeof findParts>;

/** How long the case stays pinned, in pixels of scroll. */
export const pinnedFor = (story: HTMLElement) =>
  Math.max(1, story.offsetHeight - story.querySelector<HTMLElement>('.pin')!.offsetHeight - SHORT);

/** Nothing can be pinned in a window this small. */
export function isTiny(parts: Parts): boolean {
  // The first screen is as high as the window with the browser's bars open. What shows changes while scrolling.
  const height = Math.min(windowHeight(), parseFloat(getComputedStyle(parts.hero).minHeight) || windowHeight());
  return height < 250 || (windowWidth() < 560 && height < 430);
}

/** Everything the camera needs to know, except the scale that fits the field into the dial. */
export function measure(page: HTMLElement, parts: Parts, canvas: HTMLElement, flat: boolean): Omit<Measures, 'fit'> {
  const { pin, captions, caption, dial, story } = parts;
  const down = window.scrollY;
  const top = (el: HTMLElement) => el.getBoundingClientRect().top + down;
  const bottom = (el: HTMLElement) => el.getBoundingClientRect().bottom + down;
  // home.css decides which layout this window gets.
  const shape = getComputedStyle(page).getPropertyValue('--shape').trim() as Measures['shape'];
  const screen = flat ? windowHeight() : pin.offsetHeight + SHORT;
  const width = canvas.clientWidth;
  const tallest = Math.max(...caption.map((c) => c.offsetHeight));
  if (!flat) captions.style.minHeight = shape === 'tall' ? `${tallest}px` : '';
  const box = pin.getBoundingClientRect();
  const words = captions.getBoundingClientRect();
  const free = dial.getBoundingClientRect();
  return {
    width,
    height: canvas.clientHeight,
    screen,
    shape,
    flat,
    dial: flat
      ? { x: 0, y: screen * 0.2, w: width, h: screen * 0.7 }
      : { x: free.left - box.left, y: free.top - box.top, w: free.width, h: free.height },
    caseTop: top(story),
    caseLength: pinnedFor(story),
    afterTop: top(parts.after),
    endTop: top(parts.last),
    footTop: top(parts.foot),
    caption: {
      top: words.top - box.top,
      bottom: words.top - box.top + (shape === 'tall' ? tallest : 0),
      right: words.right - box.left,
    },
    countsTop: parts.console.getBoundingClientRect().top - box.top,
    hero: {
      bottom: bottom(parts.heroWords),
      // Beside a sideways phone's words is the form: the picture stays dim across the whole first screen.
      right: shape === 'low' ? width + 400 : parts.heroText.getBoundingClientRect().right,
    },
    ask: { bottom: bottom(parts.lastWords), right: parts.lastWords.getBoundingClientRect().right },
  };
}
