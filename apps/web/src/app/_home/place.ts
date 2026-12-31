/**
 * Turning or unfolding a phone changes every height on the page, and the browser then shows some other
 * part of it. This remembers what the reader was looking at and finds it again.
 */

import { clamp } from './camera';

/** Where on the screen people read, from the top. */
const EYE = 0.4;

/** Pieces small enough to be found again in any layout. */
const SPOTS = [
  '.hero', '.sec .kicker', '.loop', '.send > div', '.get-go', '.paysheet > header', '.dots', '.call', '.ties li',
  '.marks', '.tally > div', '.cant', '.otr li', '.asked details', '#ask .ask-box', '.ph-colophon',
].join(', '); // prettier-ignore

/** These columns stand still beside the other one on a wide screen, so they say nothing about the place. */
const STANDING = '.get > :first-child, .limits > :first-child';

/** The case as it is now: null while it is not pinned. */
type Pinned = { top: number; length: number } | null;

export interface Place {
  /** Remembers the place. Call it when scrolling has come to rest. */
  note(): void;
  /** Scrolls back to it, once the page is laid out for the new width. */
  find(): void;
}

export function keepPlace(page: HTMLElement, captions: HTMLElement[], pinned: () => Pinned): Place {
  let spot: { through: number } | { el: Element; part: number } | null = null;

  const standsStill = (el: Element) => {
    const column = el.closest(STANDING);
    return column !== null && getComputedStyle(column).position === 'sticky';
  };

  return {
    note() {
      const y = window.scrollY;
      spot = null;
      if (y < 30) return;
      const story = pinned();
      const through = story ? (y - story.top) / story.length : -1;
      if (through >= 0 && through <= 1) {
        spot = { through };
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
      const story = pinned();
      let to: number;
      if ('through' in spot && story) {
        to = story.top + spot.through * story.length;
      } else {
        // The case is no longer pinned: the caption of that moment stands somewhere on the page.
        const el = 'el' in spot ? spot.el : captions[spot.through > 0.56 ? 2 : spot.through > 0.12 ? 1 : 0]!;
        page.classList.add('home--loose');
        const box = el.getBoundingClientRect();
        to = box.top + window.scrollY + ('el' in spot ? spot.part * box.height : 0) - window.innerHeight * EYE;
        page.classList.remove('home--loose');
      }
      window.scrollTo({ top: clamp(to, 0, Infinity), behavior: 'instant' });
    },
  };
}
