/**
 * Turning or unfolding a phone changes every height on the page, and so does stacking the case. The browser
 * then shows some other part of it. This remembers what the reader was looking at and finds it again.
 */

import { clamp } from './camera';
import { pinnedFor } from './parts';

/** Where on the screen people read, from the top. */
const EYE = 0.4;

/** Pieces small enough to be found again in any layout. */
const SPOTS = [
  '.hero', '.sec .kicker', '.loop', '.send > div', '.get-go', '.paysheet > header', '.dots', '.call', '.ties li',
  '.marks', '.tally > div', '.cant', '.otr li', '.asked details', '#ask .ask-box', '.ph-colophon',
].join(', '); // prettier-ignore

/** These columns stand still beside the other one on a wide screen, so they say nothing about the place. */
const STANDING = '.get > :first-child, .limits > :first-child';

/** Above this the reader is at the top of the page, and nothing that changes further down moves it. */
const TOP = 30;
/** So many frames without movement count as rest. */
const QUIET = 8;

/** Calls back once the page has stopped moving: a new layout would cut the browser's own glide to the form short. */
export function onceAtRest(then: () => void, signal: AbortSignal): void {
  let last = window.scrollY;
  let quiet = last < TOP && !window.location.hash ? QUIET : 0;
  const look = () => {
    if (signal.aborted) return;
    quiet = window.scrollY === last ? quiet + 1 : 0;
    last = window.scrollY;
    if (quiet > QUIET) then();
    else requestAnimationFrame(look);
  };
  look();
}

export interface Place {
  /** Remembers the place. Call it when scrolling has come to rest, or right before the layout changes. */
  note(): void;
  /** Scrolls back to it, once the page is laid out anew. */
  find(): void;
}

export function keepPlace(page: HTMLElement): Place {
  const story = page.querySelector<HTMLElement>('.case')!;
  const captions = [...page.querySelectorAll('.cap')];
  /** In the pinned case: how far through it, and which of its captions was up. Elsewhere: the piece at eye level. */
  let spot: { through: number; read: Element } | { el: Element; part: number } | null = null;

  /** The case as it is now: null while it is not pinned. */
  const pinned = () =>
    page.dataset.field === 'live'
      ? { top: story.getBoundingClientRect().top + window.scrollY, length: pinnedFor(story) }
      : null;

  const standsStill = (el: Element) => {
    const column = el.closest(STANDING);
    return column !== null && getComputedStyle(column).position === 'sticky';
  };

  return {
    note() {
      const y = window.scrollY;
      spot = null;
      if (y < TOP) return;
      const held = pinned();
      const through = held ? (y - held.top) / held.length : -1;
      if (through >= 0 && through <= 1) {
        spot = { through, read: captions.find((el) => el.classList.contains('cap--on')) ?? captions[0]! };
        return;
      }
      let highest = -Infinity;
      for (const el of page.querySelectorAll(SPOTS)) {
        const box = el.getBoundingClientRect();
        const above = window.innerHeight * EYE - box.top;
        if (!box.height || above < 0 || box.top <= highest || standsStill(el)) continue;
        highest = box.top;
        spot = { el, part: above / box.height };
      }
    },

    find() {
      if (!spot) return;
      const held = pinned();
      let to: number;
      if ('through' in spot && held) {
        to = held.top + spot.through * held.length;
      } else {
        // The case is no longer pinned: the caption of that moment stands somewhere on the page.
        const el = 'el' in spot ? spot.el : spot.read;
        page.classList.add('home--loose');
        const box = el.getBoundingClientRect();
        to = box.top + window.scrollY + ('el' in spot ? spot.part * box.height : 0) - window.innerHeight * EYE;
        page.classList.remove('home--loose');
      }
      window.scrollTo({ top: clamp(to, 0, Infinity), behavior: 'instant' });
    },
  };
}
