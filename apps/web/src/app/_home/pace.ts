/**
 * A phone that can't keep up gets a simpler drawing: fewer pixels first, then no glow, then no threads.
 * When a step doesn't make it faster, the browser itself holds the frame rate back (low power mode), so
 * the step is taken back and that's the end of it.
 */

import type { Quality } from './renderer';

const STEPS: Quality[] = [
  { ratio: 2, streaks: true, glow: true },
  { ratio: 1.5, streaks: true, glow: true },
  { ratio: 1.15, streaks: true, glow: false },
  { ratio: 1, streaks: false, glow: false },
];

/** Frames to look at before deciding, and the seconds per frame that are too slow (under 41 a second). */
const LOOK = 45;
const SLOW = 0.0245;
/** Where the first step already takes the threads away, everyone sees it. So not for a browser that holds pages at 30 a second. */
const SLOW_ENOUGH_TO_SEE = 0.036;

/** `most` is how many pixels per CSS pixel the drawing gets here at best: a step that only asks for more is left out. */
export function createPacer(most = 2) {
  const steps = STEPS.filter((s, i) => i === 0 || !s.streaks || s.ratio < most);
  const slow = steps[1]!.streaks ? SLOW : SLOW_ENOUGH_TO_SEE;
  let step = 0;
  let frames = 0;
  let total = 0;
  let before = 0;
  let settled = false;
  return {
    get quality(): Quality {
      return steps[step]!;
    },
    /** Tells it how long the last frame took, in seconds. True when the quality has changed. */
    took(seconds: number): boolean {
      // A longer pause is a tab in the background, not a slow phone.
      if (settled || seconds <= 0 || seconds > 0.2) return false;
      total += seconds;
      frames += 1;
      if (frames < LOOK) return false;
      const each = total / frames;
      frames = 0;
      total = 0;
      if (before && each > before * 0.9) {
        settled = true;
        step -= 1;
        return true;
      }
      if (each <= slow || step === steps.length - 1) {
        before = 0;
        return false;
      }
      before = each;
      step += 1;
      return true;
    },
  };
}
