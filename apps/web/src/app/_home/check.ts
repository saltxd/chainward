/** The check that runs over the crowd on the first screen, and the count that goes with it. */

import type { Crowd } from './crowd';
import { CIRCLES } from './field';

/** The linked wallets by how early the check reaches them, seen from the first screen: the largest first. */
export function inOrderOfCheck(crowd: Crowd, yaw: number): number[] {
  return crowd.wallets
    .filter((w) => w.group === CIRCLES)
    .map((w) => w.x * Math.sin(yaw) + w.y * Math.cos(yaw))
    .sort((a, b) => b - a);
}

/**
 * Where it starts. A few wallets stand far out at the near edge, mostly below the screen: from the nearest one on the
 * count would creep for a second before anything shows. So it starts where the crowd does.
 */
export const startOf = (order: number[]): number => order[Math.round(order.length * 0.02)]!;

/** How many of them it has passed when it is at `line`. */
export function foundAt(order: number[], line: number): number {
  let lo = 0;
  let hi = order.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (order[mid]! > line) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
