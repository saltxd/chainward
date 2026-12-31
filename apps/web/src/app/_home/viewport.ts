/** The size of the window as the page should take it: phones report it in more than one way. */

/** Zoomed in with two fingers, iPhone Safari calls the part that shows the window. The layout doesn't change by that. */
const zoom = () => Math.max(1, document.documentElement.clientWidth / window.innerWidth);

/** For someone who asked for less motion, and for someone who reads in colours of their own, which the live picture can't take. */
export const CALM = '(prefers-reduced-motion: reduce), (forced-colors: active)';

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
/** The window as it was when somebody on a touch screen went to a field. */
const before = new WeakMap<HTMLElement, { width: number; height: number }>();

/**
 * Inside other apps Android's keyboard makes the window itself lower, and 100svh with it: everything above the field
 * would shrink and take the field away from the thumb that just tapped it. So the page keeps its height from then on,
 * until the keyboard has left. Call it when a field gets the focus.
 */
export function holdForKeyboard(page: HTMLElement): void {
  if (before.has(page) || !navigator.maxTouchPoints) return;
  before.set(page, { width: windowWidth(), height: windowHeight() });
  page.style.setProperty('--screen', getComputedStyle(page.querySelector('.hero')!).minHeight);
}

/** The keyboard may be up although no field has the focus any more: it takes a moment to leave. */
export function keyboardIsUp(page: HTMLElement): boolean {
  const was = before.get(page);
  return was !== undefined && was.width === windowWidth() && windowHeight() < was.height - ROUNDING;
}

/**
 * Now and then iPhone Safari opens a page as if it had no toolbar. 100svh is then the whole screen, and the bottom of
 * the pinned case, with its three counts, lies under the toolbar. This sets the page's --screen to what shows instead.
 */
export function holdToWhatShows(page: HTMLElement): void {
  before.delete(page);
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
