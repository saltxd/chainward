/**
 * Turning or unfolding a phone changes every height on the page, and so does stacking the case. The browser
 * then shows some other part of it. This remembers what the reader was looking at and finds it again.
 */

import { clamp, VIEW_AT } from './camera';
import { pinnedFor } from './parts';

/** Where on the screen people read, from the top. */
const EYE = 0.4;

/** Pieces small enough to be found again in any layout. */
const SPOTS = [
  '.hero', "[data-field='flat'] .cap :is(h2, p, .cap-still)", '.sec h2', '.group-fig', '.group-steps li', '.group-foot p',
  '.get-how p', '.get-go', '.paysheet-bar', '.paysheet-verdict', '.call h3', '.call-says', '.call-more', '.ties h3', '.ties li',
  '.often-row', '.tally li', '.often-note', '.link', '.cant p', '.open li', '.otr li', '.asked details', '#ask .ask-box',
  '.ph-colophon',
].join(', '); // prettier-ignore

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
  /** The piece at eye level and which part of it. In the case also how far through it that is. */
  let spot: { el: Element; part: number; through?: number } | null = null;

  /** The case as it is now: null while it is not pinned. */
  const pinned = () =>
    page.dataset.field === 'live'
      ? { top: story.getBoundingClientRect().top + window.scrollY, length: pinnedFor(story) }
      : null;

  return {
    note() {
      const y = window.scrollY;
      spot = null;
      if (y < TOP) return;
      const held = pinned();
      const through = held ? (y - held.top) / held.length : -1;
      if (through >= 0 && through <= 1) {
        spot = { el: captions.find((el) => el.classList.contains('cap--on')) ?? captions[0]!, part: 0, through };
        return;
      }
      const eye = window.innerHeight * EYE;
      let highest = -Infinity;
      for (const el of page.querySelectorAll(SPOTS)) {
        const box = el.getBoundingClientRect();
        const above = eye - box.top;
        if (!box.height || above < 0 || box.top <= highest) continue;
        highest = box.top;
        spot = { el, part: above / box.height, through: VIEW_AT[captions.findIndex((cap) => cap.contains(el))] };
      }
    },

    find() {
      if (!spot) return;
      const held = pinned();
      let to: number;
      if (spot.through !== undefined && held) {
        to = held.top + spot.through * held.length;
      } else {
        const box = spot.el.getBoundingClientRect();
        to = box.top + window.scrollY + spot.part * box.height - window.innerHeight * EYE;
      }
      window.scrollTo({ top: clamp(to, 0, Infinity), behavior: 'instant' });
    },
  };
}
