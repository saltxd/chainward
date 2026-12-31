/**
 * Runs the home page's live field: measures the page, follows the scroll, moves the camera and draws.
 * It is fetched after the page, which reads the same without it, and `startField` returns the way to
 * stop it again.
 *
 * `data-field` on the page says which layout the case has: `live` pins it and lets the scroll tell the
 * story, `flat` stacks its three parts, each with a still picture.
 */

import { clamp, easeInOut, mix, restAt, ringsAt, shoot, type Measures, type Moment } from './camera';
import { goneBy, layOut, type Crowd } from './crowd';
import type { WalletField } from './field';
import { createPacer } from './pace';
import { findParts, isTiny, measure } from './parts';
import { keepPlace, onceAtRest } from './place';
import { createRenderer, SCAN_SPEED, type Renderer } from './renderer';
import { drawBackdrop, drawView, viewHeight, type View } from './stills';
import { holdForKeyboard, holdToWhatShows, keyboardIsUp, windowWidth } from './viewport';

/** Seconds between two passes of the scan line, and before the first. */
const SCAN_EVERY = 9.6;
const SCAN_AFTER = 0.9;
/** While the line's wake is lit, the first screen names what it shows. */
const NAMED: [from: number, to: number] = [1.05, 5.9];
/** Where in the pinned case the three counts lead: just begun, all in rings, only the ordinary ones left. */
const STOPS = [0.02, 0.5, 0.985] as const;
/** The canvas never gets more pixels than this. */
const MOST_PIXELS = 4.4e6;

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
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pacer = createPacer();

  let canvas = document.createElement('canvas');
  let renderer: Renderer | null = null;
  let crowd = first;
  /** The case is stacked, not pinned. */
  let flat = false;
  /** Nothing moves at all: no motion wanted, or no WebGL2. */
  let still = false;
  let now: Measures | null = null;
  let width = windowWidth();

  /** The field for this shape. A small change of shape keeps the one we have. */
  const crowdFor = (aspect: number, slack: number): Crowd => {
    if (Math.abs(crowd.aspect / aspect - 1) <= slack) return crowd;
    crowd = layOut(field, aspect);
    renderer?.load(crowd);
    return crowd;
  };

  /* ── Layout ─────────────────────────────────────────────────────────── */

  const place = keepPlace(page);

  const setFlat = (next: boolean) => {
    flat = next;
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
    resize();
  };

  /* ── The story, frame by frame ──────────────────────────────────────── */

  const moment: Moment = { near: 0, rings: 0, rest: 0, time: 0 };
  let through = 0;
  let arrival = 0;
  let last = 0;
  let frame = 0;
  /** A ride to one of the three stops, after a press on its count. */
  let ride: { from: number; to: number; since: number; takes: number } | null = null;

  /** Where the story should be for this scroll position. */
  const wanted = (y: number) => ({
    near: clamp(y / now!.caseTop),
    through: clamp((y - now!.caseTop) / now!.caseLength),
  });
  const settle = () => {
    if (!now) return;
    const at = wanted(window.scrollY);
    moment.near = at.near;
    through = at.through;
  };

  let shown = -1;
  let words = '';
  const say = (el: HTMLElement, count: number) => {
    const text = count.toLocaleString('en-US');
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.toggle('zero', count === 0);
  };
  /** The words and the counts that go with the picture. */
  const tell = () => {
    const view = moment.rest > 0.16 ? 2 : moment.rings > 0.16 ? 1 : 0;
    if (view !== shown) {
      shown = view;
      parts.caption.forEach((el, i) => el.classList.toggle('cap--on', i === view));
      parts.count.forEach((el, i) => el.setAttribute('aria-pressed', String(i === view)));
      parts.counts.dataset.view = String(view);
    }
    // They wait until the reader scrolls: before that they would show under the phone's own toolbar.
    const opacity = clamp((moment.near - 0.1) * 3.4).toFixed(2);
    if (opacity !== words) parts.captions.style.opacity = words = opacity;
    say(parts.inRings, goneBy(crowd.leaving.circles, moment.rings));
    say(parts.ordinary, goneBy(crowd.leaving.ordinary, moment.rest));
  };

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
    const end = y > now.afterTop && y + now.screen > now.endTop - 60;
    const plain = flat || end;
    const to = wanted(y);
    const follow = 1 - Math.exp(-dt / 0.085);
    const near = (a: number, b: number) => (Math.abs(a - b) < 1e-4 ? b : mix(a, b, follow));
    moment.near = near(moment.near, to.near);
    through = near(through, to.through);
    moment.rings = ringsAt(through);
    moment.rest = restAt(through);
    moment.time += dt;
    arrival = Math.min(1, arrival + dt / 1.3);

    const passed = (moment.time - SCAN_AFTER) % SCAN_EVERY;
    const scan = {
      at: passed < 0 ? 9 : 1.6 - passed * SCAN_SPEED,
      light: passed < 0 ? 0 : plain ? 1 : 1 - clamp(moment.near * 2.6),
    };
    parts.peek.classList.toggle('peek--named', !flat && passed > NAMED[0] && passed < NAMED[1] && moment.near < 0.2);
    if (!flat) tell();

    const inSight = y < now.afterTop + 40 || end;
    if (inSight) {
      if (pacer.took(seconds)) resize();
      const scene = plain ? { ...moment, rings: 0, rest: 0 } : moment;
      const look = { halfWidth: crowd.halfWidth, gap: crowd.gap, count: field.count };
      renderer.draw({ ...shoot(now, look, scene, { y, end }), moment: scene, scan, arrival }, pacer.quality);
    }
    // Out of sight it rests; scrolling back wakes it.
    if (inSight || ride || moment.near !== to.near || through !== to.through) kick();
  };
  const kick = () => {
    if (!frame && renderer && !document.hidden) frame = requestAnimationFrame(paint);
  };
  const wake = () => {
    if (!frame) last = performance.now();
    kick();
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
      : { below: parts.heroWords.getBoundingClientRect().bottom + window.scrollY };
    drawBackdrop(canvas, crowdFor(0.85, 9), clear);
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
    measureAll();
    if (anew) {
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
  window.addEventListener('beforeprint', toPaper, { signal });
  window.addEventListener('afterprint', fromPaper, { signal });
  document.addEventListener('visibilitychange', wake, { signal });
  for (const type of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.addEventListener(type, onTouch, passive);
  page.addEventListener('focusin', (e) => e.target instanceof HTMLInputElement && holdForKeyboard(page), { signal });
  page.addEventListener('focusout', relaySoon, { signal });
  parts.count.forEach((el, i) => el.addEventListener('click', () => rideTo(STOPS[i]!), { signal }));
  parts.peekLink.addEventListener(
    'click',
    (e) => {
      if (flat) return; // the link itself leads there
      e.preventDefault();
      rideTo(STOPS[1]);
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
      if (moment.near > 0.3) arrival = 1;
      last = performance.now();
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
