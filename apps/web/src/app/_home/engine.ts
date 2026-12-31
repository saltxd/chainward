/**
 * Runs the home page's live field: measures the page, follows the scroll, moves the camera and draws.
 * It is fetched after the page, which reads the same without it, and `startField` returns the way to
 * stop it again.
 *
 * `data-field` on the page says which layout the case has: `live` pins it and lets the scroll tell the
 * story, `flat` stacks its three parts, each with a still picture.
 */

import { clamp, easeInOut, mix, restAt, ringsAt, shoot, VIEW_AT, type Measures, type Moment } from './camera';
import { foundAt, inOrderOfCheck, startOf } from './check';
import { layOut, type Crowd } from './crowd';
import type { WalletField } from './field';
import { createPacer } from './pace';
import { findParts, isTiny, lastOfHero, measure, measureGrounds } from './parts';
import { keepPlace, onceAtRest } from './place';
import { createRenderer, SCAN_SPEED, type Renderer } from './renderer';
import { drawBackdrop, drawView, viewHeight, type View } from './stills';
import { CALM, holdForKeyboard, holdToWhatShows, keyboardIsUp, windowWidth } from './viewport';
import { backAt, outOfSight, walkedAt, type Grounds } from './walk';

/** The check runs over the crowd once, so many seconds after the crowd starts to come up. */
const SCAN_AFTER = 0.7;
/** The turn of the camera on the first screen, about (camera.ts). */
const SEEN_FROM = -0.43;
/** Once the check is through and nobody has moved for this many milliseconds, the picture comes to rest. */
const QUIET = 5000;
/** The canvas never gets more pixels than this. */
const MOST_PIXELS = 4.4e6;
/** So many seconds the live dots and the page's own ones take to change places. */
const HANDOVER = 0.25;
/** A window that got lower or higher by no more than this, where people scroll by finger, only folded its toolbar. */
const TOOLBAR = 160;

/** Width over height of the place the field will stand in, held within what looks right. */
const shapeFor = (width: number, height: number) => clamp(width / Math.max(80, height), 0.55, 2.4);

/** The shape the page needs first, so the field can be laid out before `startField` is called. */
export function firstShape(page: HTMLElement): number {
  const { dial, caption } = findParts(page);
  const { width, height } = dial.getBoundingClientRect();
  if (height) return shapeFor(width, height);
  const across = caption[0]!.clientWidth;
  return across / viewHeight(across);
}

export function startField(page: HTMLElement, field: WalletField, first: Crowd): () => void {
  const parts = findParts(page);
  const over = new AbortController();
  const { signal } = over;
  const calm = window.matchMedia(CALM).matches;
  const pacer = createPacer(
    Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (window.innerWidth * window.innerHeight))),
  );

  let canvas = document.createElement('canvas');
  let renderer: Renderer | null = null;
  let crowd = first;
  /** The linked wallets in the order in which the check reaches them: the page counts along. */
  let order = inOrderOfCheck(first, SEEN_FROM);
  /** The case is stacked, not pinned. */
  let flat = false;
  /** Nothing moves at all: no motion wanted, or no WebGL2. */
  let still = false;
  let now: Measures | null = null;
  /** Where the dots stand below the case. Null while it is stacked: then the page has its own drawings there. */
  let grounds: Grounds | null = null;
  let width = windowWidth();

  /** The field for this shape. A small change of shape keeps the one we have. */
  const crowdFor = (aspect: number, slack: number): Crowd => {
    if (Math.abs(crowd.aspect / aspect - 1) <= slack) return crowd;
    crowd = layOut(field, aspect);
    order = inOrderOfCheck(crowd, SEEN_FROM);
    renderer?.load(crowd);
    return crowd;
  };

  /* ── Layout ─────────────────────────────────────────────────────────── */

  const place = keepPlace(page);

  const setFlat = (next: boolean) => {
    flat = next;
    if (flat) page.removeAttribute('data-walk');
    page.dataset.field = flat ? 'flat' : 'live';
    for (const picture of parts.pictures) picture.hidden = !flat;
    if (!flat) return;
    parts.captions.style.minHeight = '';
    parts.captions.style.opacity = '';
    parts.pictures.forEach((picture, view) => {
      const across = picture.clientWidth;
      drawView(picture, crowdFor(across / viewHeight(across), 0.2), view as View);
    });
  };

  const resize = () => {
    if (!now || !renderer) return;
    let ratio = Math.min(pacer.quality.ratio, window.devicePixelRatio || 1);
    const pixels = now.width * now.height;
    if (pixels * ratio * ratio > MOST_PIXELS) ratio = Math.max(1, Math.sqrt(MOST_PIXELS / pixels));
    renderer.resize(now.width, now.height, ratio);
  };

  const measureAll = () => {
    const seen = measure(page, parts, canvas, flat);
    const { w, h } = seen.dial;
    const { halfWidth } = crowdFor(shapeFor(w, h), 0.14);
    now = { ...seen, fit: Math.min(w / (2 * halfWidth), h / 2) * 0.94 };
    grounds = !flat && renderer ? measureGrounds(parts, now) : null;
    if (grounds) renderer!.settle(grounds);
    page.toggleAttribute('data-walk', grounds !== null);
    resize();
  };

  /* ── The story, frame by frame ──────────────────────────────────────── */

  const moment: Moment = { near: 0, rings: 0, rest: 0, time: 0 };
  let through = 0;
  let walked = 0;
  let back = 0;
  let arrival = 0;
  let last = 0;
  let frame = 0;
  let empty = false;
  /** How fast the picture's own time runs: 1, and 0 at rest. */
  let pace = 1;
  let touchedAt = 0;
  /** How much of the live dots shows, next to the page's own ones. */
  let alive = 1;
  /** The answer on the first screen counts along with the check. Not when the reader has already seen it. */
  let counting = false;
  /** A ride to one of the three stops, after a press on its count. */
  let ride: { from: number; to: number; since: number; takes: number } | null = null;

  /** Where the story should be for this scroll position. */
  const wanted = (y: number) => ({
    near: clamp(y / now!.caseTop),
    through: clamp((y - now!.caseTop) / now!.caseLength),
    walked: grounds ? walkedAt(y, grounds) : 0,
    back: !grounds ? 1 : outOfSight(y, grounds) ? backAt(y, grounds) : 0,
  });
  const settle = () => {
    if (!now) return;
    const at = wanted(window.scrollY);
    moment.near = at.near;
    through = at.through;
    walked = at.walked;
    back = at.back;
  };

  let shown = -1;
  let words = '';
  const say = (el: HTMLElement, count: number) => {
    const text = count.toLocaleString('en-US');
    if (el.textContent !== text) el.textContent = text;
  };
  /** The words that go with the picture, and which count is lit. They turn as soon as the picture does: all threads stand at 0.1. */
  const tell = () => {
    const view = moment.rest > 0.16 ? 2 : moment.rings > 0.1 ? 1 : 0;
    if (view !== shown) {
      shown = view;
      parts.caption.forEach((el, i) => el.classList.toggle('cap--on', i === view));
      parts.count.forEach((el, i) => el.setAttribute('aria-pressed', String(i === view)));
      parts.counts.dataset.view = String(view);
    }
    // They wait until the reader scrolls: before that they would show under the phone's own toolbar.
    const opacity = clamp((moment.near - 0.1) * 3.4).toFixed(2);
    if (opacity !== words) parts.captions.style.opacity = words = opacity;
  };

  /** How far the check has come over the crowd. */
  const lineAt = (at: number) => startOf(order) - Math.max(0, at - SCAN_AFTER) * SCAN_SPEED;

  const paint = (time: number) => {
    frame = 0;
    if (!now || !renderer) return;
    const seconds = (time - last) / 1000;
    const dt = clamp(seconds, 0, 0.34);
    last = time;
    if (ride) {
      const done = clamp((time - ride.since) / ride.takes);
      window.scrollTo({ top: mix(ride.from, ride.to, easeInOut(done)), behavior: 'instant' });
      if (done === 1) ride = null;
    }
    const y = window.scrollY;
    const to = wanted(y);
    const follow = 1 - Math.exp(-dt / 0.085);
    const near = (a: number, b: number) => (Math.abs(a - b) < 1e-4 ? b : mix(a, b, follow));
    moment.near = near(moment.near, to.near);
    through = near(through, to.through);
    walked = near(walked, to.walked);
    back = near(back, to.back);
    moment.rings = ringsAt(through);
    moment.rest = restAt(through);
    const quiet = !ride && time - touchedAt > QUIET && lineAt(moment.time) < order.at(-1)! - 1;
    pace = mix(pace, quiet ? 0 : 1, 1 - Math.exp(-dt / 0.5));
    if (quiet && pace < 0.02) pace = 0;
    moment.time += dt * pace;
    arrival = Math.min(1, arrival + dt / 1.3);

    // The last screen asks the same question over the same crowd, and leaves it open: no check, nothing red.
    const ending = y > now.afterTop && (grounds ? back > 0 && outOfSight(y, grounds) : y + now.screen > now.endTop - 60);
    const plain = flat || ending;
    const passed = moment.time - SCAN_AFTER;
    const line = lineAt(moment.time);
    const scan = { at: ending ? 9 : line, light: ending || passed < 0 ? 0 : flat ? 1 : 1 - clamp(moment.near * 2.6) };
    if (counting && passed > 0) {
      const found = foundAt(order, line);
      say(parts.found, found);
      page.dataset.answer = 'counts';
      counting = found < order.length;
    }
    if (!flat) tell();

    // Where they have landed, the page's own dots take over. Those scroll with the page: live ones trail it by a frame.
    const landed = [1, 2].some((stop) => Math.abs(walked - stop) < 0.02);
    alive = clamp(alive + (landed ? -dt : dt) / HANDOVER);
    page.toggleAttribute('data-landed', walked > 1.98);

    // Out of sight it is drawn once more, empty, so nothing stays behind the words.
    const inSight = ending || (grounds ? !outOfSight(y, grounds) : y < now.afterTop + 40);
    if (inSight || !empty) {
      empty = !inSight;
      if (pacer.took(seconds)) {
        resize();
        page.toggleAttribute('data-plain', !pacer.quality.streaks);
      }
      const scene = plain ? { ...moment, rings: 0, rest: 0 } : moment;
      const look = { halfWidth: crowd.halfWidth, gap: crowd.gap, count: field.count };
      const shot = shoot(now, look, scene, { y, end: ending });
      renderer.draw(
        { ...shot, moment: scene, scan, arrival, walked: ending ? 0 : walked, scrolled: y, shown: empty ? 0 : ending && grounds ? back : alive },
        pacer.quality,
      );
    }
    // Where the dots stand still on the page, or are out of sight, or nobody has moved for a while, it rests.
    const moves = (pace > 0 || !quiet) && (ending || walked < 1 || walked === 3);
    const settled = moment.near === to.near && through === to.through && walked === to.walked && back === to.back && alive === (landed ? 0 : 1);
    if ((inSight && moves) || ride || !settled) kick();
  };
  const kick = () => {
    if (!frame && renderer && !document.hidden) frame = requestAnimationFrame(paint);
  };
  const wake = () => {
    if (!frame) last = performance.now();
    kick();
  };
  /** Somebody is there. */
  const stir = () => {
    touchedAt = performance.now();
    if (!pace) wake();
  };

  const rideTo = (stop: number) => {
    if (!now) return;
    const from = window.scrollY;
    const to = now.caseTop + stop * now.caseLength;
    const takes = clamp((Math.abs(to - from) / now.screen) * 900, 900, 2400);
    ride = { from, to, since: performance.now(), takes };
    wake();
  };

  /* ── Without motion ─────────────────────────────────────────────────── */

  const standStill = () => {
    still = true;
    setFlat(true);
    const beside = getComputedStyle(page).getPropertyValue('--shape').trim() === 'wide';
    const clear = beside
      ? { right: parts.heroText.getBoundingClientRect().right }
      : { below: lastOfHero(parts).getBoundingClientRect().bottom + window.scrollY };
    drawBackdrop(canvas, crowdFor(0.85, 9), field.trades, clear);
    page.dataset.still = '';
    say(parts.found, order.length);
  };

  /* ── What the page does ─────────────────────────────────────────────── */

  /** The width is new: lay everything out again. Only the height, or something on the page opened: measure again. */
  const relay = () => {
    if (printing) return;
    const turned = windowWidth() !== width;
    width = windowWidth();
    // A phone's keyboard makes the window small for a while. That is no reason to change the page under it.
    const typing = document.activeElement instanceof HTMLInputElement || keyboardIsUp(page);
    if (turned || !typing) holdToWhatShows(page);
    if (still) {
      if (!turned) return;
      standStill();
      place.find();
      return;
    }
    const tiny = isTiny(parts);
    const anew = turned || (tiny !== flat && !typing);
    if (anew) setFlat(tiny);
    const was = now?.screen ?? 0;
    measureAll();
    // The first screen and the case are as high as the window: a new height moves everything below them.
    const higher = Math.abs(now!.screen - was) > (window.matchMedia('(pointer: coarse)').matches ? TOOLBAR : 0);
    if (anew || (higher && !typing)) {
      place.find();
      settle();
    }
    wake();
  };
  /** Nothing can be pinned on paper: the case is stacked for as long as the page is printed. */
  let printing = false;
  const toPaper = () => {
    printing = true;
    if (flat) return;
    place.note();
    setFlat(true);
  };
  const fromPaper = () => {
    printing = false;
    if (still) return;
    setFlat(isTiny(parts));
    measureAll();
    place.find();
    settle();
    wake();
  };
  let soon: ReturnType<typeof setTimeout> | undefined;
  const relaySoon = () => {
    clearTimeout(soon);
    soon = setTimeout(relay, 120);
  };
  let rest: ReturnType<typeof setTimeout> | undefined;
  const onScroll = () => {
    stir();
    wake();
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (windowWidth() === width && !document.querySelector('dialog[open]')) place.note();
    }, 140);
  };
  /** The reader takes over from a ride. A press on a count ends one too, and its click starts the next. */
  const onTouch = () => {
    ride = null;
  };

  const passive = { signal, passive: true };
  window.addEventListener('scroll', onScroll, passive);
  window.addEventListener('resize', relaySoon, { signal });
  window.addEventListener('pageshow', wake, { signal });
  window.addEventListener('pointermove', stir, passive);
  window.addEventListener('beforeprint', toPaper, { signal });
  window.addEventListener('afterprint', fromPaper, { signal });
  document.addEventListener('visibilitychange', wake, { signal });
  for (const type of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.addEventListener(type, onTouch, passive);
  page.addEventListener('focusin', (e) => e.target instanceof HTMLInputElement && holdForKeyboard(page), { signal });
  page.addEventListener('focusout', relaySoon, { signal });
  parts.count.forEach((el, i) => el.addEventListener('click', () => rideTo(VIEW_AT[i]!), { signal }));
  parts.peekLink.addEventListener(
    'click',
    (e) => {
      if (flat) return; // the link itself leads there
      e.preventDefault();
      rideTo(VIEW_AT[1]);
    },
    { signal },
  );
  // A form that opens or an answer that unfolds moves everything below it. The forms count for themselves:
  // where the screen has room to spare they grow without their section growing.
  const sized = new ResizeObserver(relaySoon);
  for (const el of [parts.hero, parts.heroWords, parts.after, parts.last, parts.lastWords]) sized.observe(el);

  const begin = () => {
    holdToWhatShows(page);
    canvas.remove();
    canvas = document.createElement('canvas');
    parts.stage.append(canvas);
    renderer = calm || losses > 3 ? null : createRenderer(canvas, field);
    if (renderer) {
      renderer.load(crowd);
      canvas.addEventListener('webglcontextlost', lose, { signal, once: true });
      // On a slow connection the page was already laid out without the field, and somebody may be reading it.
      const late = page.dataset.field === 'flat';
      if (late) place.note();
      setFlat(isTiny(parts));
      measureAll();
      if (late && !flat) place.find();
      settle();
      place.note();
      if (moment.near > 0.3) arrival = 1;
      // Too late to count: the page has shown its own number by now (home.css), and it is the right one.
      counting = !flat && getComputedStyle(parts.peekLink).opacity === '0';
      if (counting) page.dataset.answer = 'waits';
      else say(parts.found, order.length);
      last = touchedAt = performance.now();
      kick();
    } else {
      // A canvas that was asked for WebGL can't be drawn on any other way.
      canvas.replaceWith((canvas = document.createElement('canvas')));
      onceAtRest(() => {
        place.note();
        standStill();
        place.find();
      }, signal);
    }
    parts.stage.classList.add('stage--on');
  };
  /** Phones take the graphics context away from a page in the background. The field starts over once it is seen again. */
  let losses = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  const lose = () => {
    renderer = null;
    page.removeAttribute('data-walk'); // the page's own drawings come back until the dots do
    losses += 1;
    const retry = () => {
      if (document.hidden) document.addEventListener('visibilitychange', retry, { signal, once: true });
      else again = setTimeout(begin, 300);
    };
    retry();
  };
  begin();

  return () => {
    over.abort();
    sized.disconnect();
    for (const timer of [soon, rest, again]) clearTimeout(timer);
    cancelAnimationFrame(frame);
    renderer?.free();
    canvas.remove();
  };
}
