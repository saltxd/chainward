import type { Shape } from './threads';
import type { Point } from './view';

/**
 * Traders and who paid for them: every wallet that paid many is a star with one line for each payment. The traders nobody here
 * paid stand by themselves, without a line.
 */

interface CrowdFrame {
  width: number;
  height: number;
  /** The wallet it all goes back to, the one it trades with, and the ones in between. */
  owner: Point;
  second: Point;
  hubs: Point[];
  /** How far a star reaches. */
  reach: number;
  /** The others: where their rows start, how many stand in one, and the room between two. */
  loose: { top: number; across: number; step: number };
}

const FRAMES: Record<Shape, CrowdFrame> = {
  wide: { width: 800, height: 436, owner: [400, 262], second: [400, 112], hubs: [[176, 176], [624, 176]], reach: 168, loose: { top: 404, across: 35, step: 20 } },
  tall: { width: 350, height: 376, owner: [175, 232], second: [175, 58], hubs: [[80, 124], [270, 124]], reach: 78, loose: { top: 330, across: 24, step: 14 } },
};

export interface CrowdDrawing extends Pick<CrowdFrame, 'width' | 'height' | 'owner' | 'second' | 'hubs'> {
  /** From the owner to each wallet it paid itself. */
  threads: string;
  /** From the wallets in between to everybody they paid. */
  rays: string;
  paid: string;
  loose: string;
  /** The middle of the rows of others, and where the first one stands. */
  others: Point;
}

const r = (n: number) => Math.round(n * 10) / 10;

export function drawCrowd(paid: number[], others: number, shape: Shape): CrowdDrawing {
  const { width, height, owner, second, hubs, reach, loose } = FRAMES[shape];
  const [ox, oy] = owner;
  const d = { rays: '', paid: '', loose: '' };
  const threads = [second, ...hubs].map(([x, y]) => `M${ox} ${oy}L${x} ${y}`).join('');
  hubs.forEach(([x, y], side) => {
    const n = paid[side] ?? 0;
    // A star leaves the side open where its own money comes in, and the two turn towards each other.
    const [open, turn] = [0.5, side ? -1 : 1];
    const enters = Math.atan2(oy - y, ox - x);
    for (let i = 0; i < n; i += 1) {
      const angle = enters + turn * (open / 2 + ((i + 0.5) / n) * (2 * Math.PI - open));
      // The golden ratio scatters neighbours without any randomness.
      const out = reach * (0.6 + 0.4 * ((i * 0.618034) % 1));
      const at = (far: number, back: number) => `${r(x + far * Math.cos(angle - turn * back))} ${r(y + far * Math.sin(angle - turn * back))}`;
      d.rays += `M${at(reach * 0.07, 0.5)}Q${at(out * 0.55, 0.3)} ${at(out, 0)}`;
      d.paid += `M${at(out, 0)}h.01`;
    }
  });
  const rows = Math.ceil(others / loose.across);
  for (let i = 0; i < others; i += 1) {
    const row = Math.floor(i / loose.across);
    const inRow = row === rows - 1 ? others - row * loose.across : loose.across;
    d.loose += `M${r(width / 2 + ((i % loose.across) - (inRow - 1) / 2) * loose.step)} ${r(loose.top + row * loose.step)}h.01`;
  }
  return { width, height, owner, second, hubs, threads, ...d, others: [width / 2, loose.top] };
}
