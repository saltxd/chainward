/**
 * A random draw of 2,000 TermiX wallets, the closest to average of 300 (see
 * scripts/story/build-two-ends.py): which of them are linked, and which pairs paid each
 * other. A linked wallet shows only once its other end has been checked too.
 */

export interface Ends {
  count: number;
  /** 1 for a wallet the decode counts among the 18,862. */
  linked: Uint8Array;
  /** Two wallets per pair, the later one second, ordered by it. */
  pairs: Uint16Array;
  /** For each wallet, how many must be checked before it shows; 0 if it never does in this draw. */
  showsAt: Uint16Array;
}

export interface Tally {
  checked: number;
  linked: number;
  showing: number;
}

export const FEWEST = 10;
export const MOST = 2000;
/** Where the slider starts, and what the file says there. The server renders these; a test compares them. */
export const START = 30;
export const AT_START: Tally = { checked: 50, linked: 48, showing: 6 };

export function parseEnds(buf: ArrayBuffer): Ends {
  const head = new DataView(buf);
  const count = head.getUint32(0, true);
  const pairCount = head.getUint32(4, true);
  if (buf.byteLength !== 8 + count + pairCount * 4) throw new Error('two ends: wrong size');
  const pairs = new Uint16Array(buf.slice(8 + count));
  const showsAt = new Uint16Array(count);
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i]!;
    const b = pairs[i + 1]!;
    // Ordered by the later wallet, so the first pair a wallet is in is the first one to show it.
    if (!showsAt[a]) showsAt[a] = b + 1;
    if (!showsAt[b]) showsAt[b] = b + 1;
  }
  return { count, linked: new Uint8Array(buf, 8, count), pairs, showsAt };
}

export function tally(ends: Ends, checked: number): Tally {
  let linked = 0;
  let showing = 0;
  for (let i = 0; i < checked; i++) {
    linked += ends.linked[i]!;
    if (ends.showsAt[i] && ends.showsAt[i]! <= checked) showing++;
  }
  return { checked, linked, showing };
}

/** The slider runs 0 to 100; each step adds the same share of wallets, so the early ones can be felt. */
export function sizeAt(step: number): number {
  const raw = FEWEST * (MOST / FEWEST) ** (step / 100);
  const round = raw < 100 ? 5 : raw < 500 ? 10 : raw < 1000 ? 50 : 100;
  return Math.min(MOST, Math.max(FEWEST, Math.round(raw / round) * round));
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Wallet `i` of `checked`, in a disc of radius 1 that stays evenly full as more come in. */
export function seat(i: number, checked: number): [x: number, y: number] {
  const r = Math.sqrt((i + 0.5) / checked);
  return [Math.cos(i * GOLDEN) * r, Math.sin(i * GOLDEN) * r];
}
