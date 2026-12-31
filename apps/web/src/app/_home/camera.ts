/**
 * Where the camera stands over the live field, for every scroll position on every screen: low over the
 * crowd on the first screen, higher as the case begins, straight above the rings, and low again over
 * the few that are left. Also what to keep dark, so the picture never runs into the words.
 * Plain arithmetic: it knows no page and no GPU.
 */

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** The page as measured, in CSS pixels. Positions are on the page, or in the pinned box where it says so. */
export interface Measures {
  /** The canvas. It is taller than the window, because phones show the page behind their own bars. */
  width: number;
  height: number;
  /** One screen, as high as the window is with the browser's bars open. */
  screen: number;
  /** Words above the picture, beside it, or beside it on a phone held sideways. */
  shape: 'tall' | 'wide' | 'low';
  /** The case can't be pinned: its pictures stand still, and only the first and last screen are live. */
  flat: boolean;
  /** Where the picture belongs during the case, in the pinned box, and the scale that fits the field in there. */
  dial: { x: number; y: number; w: number; h: number };
  fit: number;
  /** How far down the case begins, and how long it stays pinned. */
  caseTop: number;
  caseLength: number;
  afterTop: number;
  endTop: number;
  footTop: number;
  /** In the pinned box: the words of the case, and the counts below the picture. */
  caption: { top: number; bottom: number; right: number };
  countsTop: number;
  /** The words of the first and the last screen. */
  hero: { bottom: number; right: number };
  ask: { bottom: number; right: number };
}

/** How far the story has got. */
export interface Moment {
  /** 0 on the first screen, 1 once the case is pinned. */
  near: number;
  /** 0 to 1: the wallets that pay each other move into their rings. */
  rings: number;
  /** 0 to 1: the rings go, and the ordinary wallets are left. */
  rest: number;
  /** Seconds since the field came up. */
  time: number;
}

/** The two movements, by how far the reader is through the pinned case (0 to 1). */
export const ringsAt = (through: number) => clamp((through - 0.07) / 0.36);
export const restAt = (through: number) => clamp((through - 0.56) / 0.33);

export interface Camera {
  /** Where the middle of the field stands on the canvas, and pixels per field unit. */
  x: number;
  y: number;
  scale: number;
  yaw: number;
  tilt: number;
  /** How much larger what is near looks. */
  depth: number;
  /** What is far fades: size of a dot where it is gone, size where it is clear, and how much of it. */
  fog: [far: number, near: number, strength: number];
  /** Size of a dot, and light of the rings and of the crowd. */
  dot: number;
  ringLight: number;
  crowdLight: number;
  streak: { width: number; light: number };
  glow: number;
}

/** Where the picture is dark, in CSS pixels on the canvas: each pair runs from dark to clear, or back. */
export interface Veil {
  dim: number;
  fromTop: [number, number];
  toBottom: [number, number];
  fromLeft: [number, number];
  /** A band behind the words of the case. */
  words: [number, number];
}

interface Pose {
  tilt: number;
  yaw: number;
  scale: number;
  x: number;
  y: number;
  depth: number;
}

function between(a: Pose, b: Pose, t: number): Pose {
  return {
    tilt: mix(a.tilt, b.tilt, t),
    yaw: mix(a.yaw, b.yaw, t),
    scale: mix(a.scale, b.scale, t),
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    depth: mix(a.depth, b.depth, t),
  };
}

const NOWHERE: [number, number] = [-2, -1];

/** How far through the pinned case its three views stand: just begun, all in rings, only the ordinary ones left. */
export const VIEW_AT = [0.02, 0.5, 0.985] as const;

export function shoot(
  page: Measures,
  field: { halfWidth: number; gap: number; count: number },
  moment: Moment,
  /** How far the page is scrolled, and whether that is the last screen. */
  scroll: { y: number; end: boolean },
): { camera: Camera; veil: Veil } {
  const { y, end } = scroll;
  const { width, screen, fit, dial, shape, flat } = page;
  const beside = shape !== 'tall';
  const low = shape === 'low';
  const wide = shape === 'wide';
  const plain = flat || end; // only the crowd, no case
  const midX = dial.x + dial.w / 2;
  const midY = dial.y + dial.h / 2;

  const first: Pose = wide
    ? { tilt: 1.08, yaw: end ? 0.42 : -0.4, scale: fit * 2.05, x: width * 0.6, y: screen * 0.5, depth: 0.5 }
    : {
        tilt: 1.03,
        yaw: end ? 0.5 : -0.46,
        scale: fit * (width < 560 ? 3.1 : 2.5) * (low ? 1.25 : 1),
        x: width * 0.5,
        y: screen * 0.5,
        depth: 0.56,
      };
  const crowd: Pose = {
    tilt: 0.74,
    yaw: -0.3,
    scale: fit * (low ? 1.16 : wide ? 1.36 : 1.5),
    x: midX + (low ? dial.w * 0.05 : 0),
    y: midY + dial.h * 0.02,
    depth: 0.46,
  };
  const above: Pose = { tilt: 0, yaw: 0, scale: fit, x: midX, y: midY, depth: 0.3 };
  // Low over the crowd again, as on the first screen: the same places, and few of them lit.
  const rest: Pose = {
    tilt: beside ? 1 : 0.86,
    yaw: -0.3,
    scale: fit * (low ? 1.2 : beside ? 1.42 : 1.5),
    x: midX,
    y: midY + dial.h * 0.02,
    depth: 0.5,
  };
  const toCrowd = easeInOut(clamp(((plain ? 0 : moment.near) - 0.06) / 0.9));
  const toRings = easeInOut(clamp(moment.rings * 1.2));
  const toRest = easeInOut(clamp(moment.rest * 1.15));
  const pose = between(between(between(first, crowd, toCrowd), above, toRings), rest, toRest);

  // Before the case is pinned its box is still below the screen's top, after it above.
  const caseEnd = page.caseTop + page.caseLength;
  const pinned = y < page.caseTop ? page.caseTop - y : Math.min(0, caseEnd - y);
  const gone = plain ? 0 : Math.min(0, pinned);
  const drift = end ? (page.endTop - y) * 0.12 : 0;
  const depth = pose.depth / Math.max(1, field.halfWidth * 0.82);
  const slope = Math.sin(pose.tilt);
  const reach = Math.hypot(field.halfWidth, 1) * 0.9 * slope * depth;
  const gap = field.gap * pose.scale;
  const ringLight = clamp(gap / 1.75, 0.34, 1);
  // The crowd is as bright on a small picture, where the dots touch, as on a big one, where they don't.
  const drawn = gap * 0.78 > 1.25 ? gap : 1.6;
  const full = (field.count * drawn * drawn) / (3 * field.halfWidth * crowd.scale ** 2 * Math.cos(crowd.tilt));

  const camera: Camera = {
    x: pose.x,
    y: pose.y - (1 - toCrowd) * Math.min(end ? 0 : y, screen) * 0.3 + gone + drift,
    scale: pose.scale,
    yaw: pose.yaw + 0.035 * Math.sin(moment.time * 0.23) * (1 - toRings + toRest),
    tilt: pose.tilt,
    depth,
    fog: [1 / (1 + reach) - 0.02, 1 / (1 + reach * 0.02), slope * mix(0.97, 0.5, toRest)],
    dot: clamp(gap * 0.78, 1.25, 3.3) * mix(1, 1.28, toCrowd * (1 - toRings)),
    ringLight,
    crowdLight: mix(1, clamp(0.62 / full, 0.55, 1.9), toCrowd * (1 - toRings)),
    streak: { width: mix(1.3, 1, toCrowd), light: mix(1, 0.85, toCrowd) * (1 - moment.rest) },
    glow: (mix(1.05, 0.8, toCrowd * (1 - toRest)) + toRest * 0.1) * mix(1, ringLight, toRings),
  };

  const veil: Veil = {
    dim: mix(0.15, 0.1, toCrowd),
    fromTop: NOWHERE,
    toBottom: [screen + 400, screen + 460],
    fromLeft: NOWHERE,
    words: [-9000, -9000],
  };
  if (end) {
    // Nothing at all behind the words, nor above the section.
    const [top, foot] = [page.endTop - y, page.footTop - y];
    veil.dim = 0;
    veil.toBottom = [foot - 46, foot + 18];
    if (beside) {
      veil.fromTop = [top, top + 200];
      veil.fromLeft = [page.ask.right, page.ask.right + 300];
    } else veil.fromTop = [page.ask.bottom - y - 6, page.ask.bottom - y + 80];
  } else if (beside) {
    // While the rings stand the shade keeps off their edge. The crowd before and after them reaches further.
    const crowd = 1 - toRings + clamp(6 * toRest);
    const counts = mix(screen + 400, page.countsTop - 20 - (low ? 46 * crowd : 0), toCrowd) + gone;
    const left = mix(page.hero.right - 90, page.caption.right - 30 - 70 * toRings, toCrowd);
    veil.toBottom = [counts, counts + 70];
    veil.fromLeft = [left, left + mix(340, 260, toCrowd)];
  } else {
    veil.fromTop = [page.hero.bottom - y, page.hero.bottom - y + 90];
    if (!flat) {
      veil.toBottom = [pinned + page.countsTop - 30, pinned + page.countsTop + 30];
      veil.words = [pinned + page.caption.top - 10, pinned + page.caption.bottom - 12];
    }
  }
  return { camera, veil };
}
