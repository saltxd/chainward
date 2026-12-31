/** The size of the window as the page should take it: phones report it in more than one way. */

/** Zoomed in with two fingers, iPhone Safari calls the part that shows the window. The layout doesn't change by that. */
const zoom = () => Math.max(1, document.documentElement.clientWidth / window.innerWidth);

export const windowWidth = () => document.documentElement.clientWidth;
export const windowHeight = () => window.innerHeight * zoom();

/** Browsers round sizes, and a toolbar is never this low. */
const ROUNDING = 12;
/** No toolbar takes more than this much of the screen. A window that shows less isn't one anybody looks at yet. */
const LEAST = 0.6;

export type Held = { claimed: number; to: number };

/**
 * How high a screen really is, when the browser's own answer (`claimed`, 100svh) is more than what shows of the page.
 * Null when it can be believed. Once a height is held it stays while the claim does: what shows grows as the toolbar
 * folds away, and the page must not move under the reader's thumb.
 */
export function heldScreen(claimed: number, shows: number, before?: Held): Held | null {
  if (shows < claimed * LEAST) return before ?? null;
  const to = before?.claimed === claimed ? Math.min(before.to, shows) : shows;
  return to < claimed - ROUNDING ? { claimed, to } : null;
}

const held = new WeakMap<HTMLElement, Held>();

/**
 * Now and then iPhone Safari opens a page as if it had no toolbar. 100svh is then the whole screen, and the bottom of
 * the pinned case, with its three counts, lies under the toolbar. This sets the page's --screen to what shows instead.
 */
export function holdToWhatShows(page: HTMLElement): void {
  page.style.removeProperty('--screen');
  const claimed = parseFloat(getComputedStyle(page.querySelector('.hero')!).minHeight);
  const now = heldScreen(claimed, windowHeight(), held.get(page));
  if (now) {
    held.set(page, now);
    page.style.setProperty('--screen', `${now.to}px`);
  } else {
    held.delete(page);
  }
}
