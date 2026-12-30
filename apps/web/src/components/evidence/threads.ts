/**
 * Where everything goes in the linked-wallets drawing. Every dot is a wallet and every line a
 * payment, so nothing here is decoration: change the data and the picture changes.
 *
 * Threads come in twins: wallets at the same place on two twin threads hired each other.
 */

/** Every drawing comes across the page, and down it for a phone. */
export type Shape = 'wide' | 'tall';

export interface Thread {
  wallets: number;
  /** Which of them, counted from the start of the thread, paid the collecting address. */
  cashed: number[];
}

export interface Frame {
  /** Along the threads: the account, the first wallet, one wallet to the next, the collecting address. */
  account: number;
  first: number;
  step: number;
  collector: number;
  /** Across them: the middle, the space between twins, and from one pair of twins to the next. */
  middle: number;
  twin: number;
  pair: number;
  /** Down the page instead of across it. */
  tall?: boolean;
}

export const WIDE = { width: 800, height: 520, account: 26, first: 176, step: 25.5, collector: 772, middle: 260, twin: 11, pair: 14.6 };
export const TALL = { width: 350, height: 600, account: 16, first: 104, step: 20.5, collector: 582, middle: 175, twin: 7, pair: 9.7, tall: true };

export interface Drawing {
  account: [number, number];
  collector: [number, number];
  /** SVG path data. Dots are zero-length strokes with round ends: one element however many wallets. */
  funded: string;
  passed: string;
  twins: string;
  cashed: string;
  wallets: string;
  cashedWallets: string;
  /** Where each wallet stands, thread by thread in the order the data lists them. */
  places: [number, number][][];
}

const r = (n: number) => Math.round(n * 10) / 10;

/** Longest pair of twins in the middle, shorter ones outwards on both sides, so the bundle has the shape of a spindle. */
export function spindle<T>(pairs: T[], size: (pair: T) => number): T[] {
  const out: T[] = [];
  [...pairs].sort((a, b) => size(b) - size(a)).forEach((p, i) => (i % 2 ? out.push(p) : out.unshift(p)));
  return out;
}

export function drawThreads(threads: Thread[], f: Frame): Drawing {
  const at = (along: number, across: number): string => (f.tall ? `${r(across)} ${r(along)}` : `${r(along)} ${r(across)}`);
  const pairs = threads.flatMap((t, i) => (i % 2 === 0 ? [[t, threads[i + 1]!] as const] : []));
  const order = spindle(pairs, ([a]) => a.wallets);
  const breadth = order.length * f.twin + (order.length - 1) * f.pair;

  const d = { funded: '', passed: '', twins: '', cashed: '', wallets: '', cashedWallets: '' };
  const places = threads.map((): [number, number][] => []);
  order.forEach((pair, i) => {
    const top = f.middle - breadth / 2 + i * (f.twin + f.pair);
    pair.forEach((thread, side) => {
      const across = top + side * f.twin;
      const half = (f.first - f.account) / 2;
      d.funded += `M${at(f.account, f.middle)}C${at(f.account + half, f.middle)} ${at(f.first - half, across)} ${at(f.first, across)}`;
      d.passed += `M${at(f.first, across)}L${at(f.first + (thread.wallets - 1) * f.step, across)}`;
      for (let k = 0; k < thread.wallets; k++) {
        const along = f.first + k * f.step;
        const hit = thread.cashed.includes(k);
        places[threads.indexOf(thread)]!.push(f.tall ? [r(across), r(along)] : [r(along), r(across)]);
        d[hit ? 'cashedWallets' : 'wallets'] += `M${at(along, across)}h.01`;
        if (side === 0) d.twins += `M${at(along, across)}L${at(along, across + f.twin)}`;
        if (hit) {
          const left = f.collector - along;
          d.cashed += `M${at(along, across)}C${at(along + left * 0.62, across)} ${at(f.collector - left * 0.2, f.middle)} ${at(f.collector, f.middle)}`;
        }
      }
    });
  });
  const point = (along: number): [number, number] => (f.tall ? [f.middle, along] : [along, f.middle]);
  return { ...d, places, account: point(f.account), collector: point(f.collector) };
}

/** Dots on a ring, spread evenly with a little give so it reads as a crowd. The same every time. */
export function ringOfWallets(wallets: number, radius: number, centre: number, spread: number): string {
  let d = '';
  for (let i = 0; i < wallets; i++) {
    const angle = (i / wallets) * 2 * Math.PI;
    // The golden ratio scatters neighbours without any randomness.
    const off = (((i * 0.618034) % 1) - 0.5) * spread;
    d += `M${r(centre + (radius + off) * Math.cos(angle))} ${r(centre + (radius + off) * Math.sin(angle))}h.01`;
  }
  return d;
}
