/**
 * Where every wallet stands in the home page's live field: once in an open crowd and, for the ones
 * that pay each other, once on a ring. How many there are, which group each is in and who paid whom
 * are the data (field.ts). The places are made up, and the same on every visit.
 *
 * The field is measured in halves of its own height: y runs from -1 to 1, x from -halfWidth to halfWidth.
 *
 * On a slow phone this is half a second of arithmetic. It is written in steps, a `yield` after each, so
 * the page can react to a finger in between.
 */

import { BETWEEN, CIRCLES, ORDINARY, seeded, type WalletField } from './field';

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export interface Wallet {
  group: number;
  /** 0 to 1, from its number of jobs. */
  busy: number;
  /** A number of its own, so no two wallets move alike. */
  chance: number;
  /** Its place in the crowd. */
  x: number;
  y: number;
  /** The ring it is pulled into: middle, radius (0 for the ones that stay), its angle, and how fast the ring turns. */
  ringX: number;
  ringY: number;
  ringR: number;
  angle: number;
  turn: number;
}

export interface Crowd {
  /** Width over height it was laid out for. */
  aspect: number;
  halfWidth: number;
  /** In the order of the data, so the numbers in `trades` point into it. */
  wallets: Wallet[];
  /** The space between two neighbours on the largest ring. */
  gap: number;
  /** When each one goes, earliest first: the ones that pay each other, and the ordinary ones. */
  leaving: { circles: number[]; ordinary: number[] };
}

interface Spot {
  x: number;
  y: number;
  taken: boolean;
}

interface Ring {
  size: number;
  x: number;
  y: number;
  r: number;
  members: Wallet[];
}

type Random = () => number;
type Steps<T> = Generator<void, T>;

function shuffle<T>(list: T[], random: Random): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** How far out a point is: 1 on the field's rounded edge. */
const outward = (x: number, y: number, halfWidth: number) => Math.abs(x / halfWidth) ** 3 + Math.abs(y) ** 3;

/** The wallets that pay each other, those with a payment between them kept together. */
function families(field: WalletField, wallets: Wallet[]): { joined: Wallet[][]; single: Wallet[] } {
  const parent = Int32Array.from(wallets, (_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]!]!;
      at = parent[at]!;
    }
    return at;
  };
  for (let i = 0; i < field.trades.length; i += 2) parent[root(field.trades[i]!)] = root(field.trades[i + 1]!);

  const traded = new Set(field.trades);
  const byRoot = new Map<number, Wallet[]>();
  const single: Wallet[] = [];
  wallets.forEach((wallet, i) => {
    if (wallet.group !== CIRCLES) return;
    if (!traded.has(i)) {
      single.push(wallet);
      return;
    }
    const family = byRoot.get(root(i));
    if (family) family.push(wallet);
    else byRoot.set(root(i), [wallet]);
  });
  return { joined: [...byRoot.values()], single };
}

/** Many small rings and a few large ones, enough for everyone. */
function ringSizes(total: number, random: Random): number[] {
  const sizes: number[] = [];
  for (let left = total; left > 0; ) {
    let size = Math.round(15 + 250 * random() ** 2.6);
    if (left - size < 15) size = left;
    sizes.push(size);
    left -= size;
  }
  return sizes.sort((a, b) => b - a);
}

/** Pushes the rings apart until they only interlock, like chain mail, then scales the field to height 2. */
function* packRings(sizes: number[], aspect: number, random: Random): Steps<{ rings: Ring[]; halfWidth: number }> {
  const overlap = 0.6;
  const rings = sizes.map((size): Ring => ({ size, x: 0, y: 0, r: size / TAU, members: [] }));
  const area = rings.reduce((sum, g) => sum + Math.PI * (g.r * overlap + 0.4) ** 2, 0);
  const halfHeight = Math.sqrt(area / 0.86 / (3.53 * aspect));
  const halfWidth = halfHeight * aspect;
  for (const g of rings) {
    let x: number;
    let y: number;
    do {
      x = random() * 2 - 1;
      y = random() * 2 - 1;
    } while (outward(x, y, 1) > 1);
    g.x = x * halfWidth * 0.92;
    g.y = y * halfHeight * 0.92;
  }
  for (let round = 0; round < 240; round++) {
    rings.forEach((a, i) => {
      for (let j = i + 1; j < rings.length; j++) {
        const b = rings[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const rest = (a.r + b.r) * overlap + 0.8;
        const near = dx * dx + dy * dy;
        if (near >= rest * rest) continue;
        const apart = Math.sqrt(near) || 0.01;
        const push = ((rest - apart) / apart) * 0.5;
        const share = b.size / (a.size + b.size);
        a.x -= dx * push * share;
        a.y -= dy * push * share;
        b.x += dx * push * (1 - share);
        b.y += dy * push * (1 - share);
      }
      const roomX = Math.max(1, halfWidth - a.r * 0.55);
      const roomY = Math.max(1, halfHeight - a.r * 0.55);
      const out = Math.abs(a.x / roomX) ** 3 + Math.abs(a.y / roomY) ** 3;
      if (out > 1) {
        const back = 1 + (out ** (-1 / 3) - 1) * 0.6;
        a.x *= back;
        a.y *= back;
      }
      a.x *= 0.9985;
      a.y *= 0.9985;
    });
    yield;
  }
  const left = Math.min(...rings.map((g) => g.x - g.r));
  const right = Math.max(...rings.map((g) => g.x + g.r));
  const top = Math.min(...rings.map((g) => g.y - g.r));
  const bottom = Math.max(...rings.map((g) => g.y + g.r));
  const scale = 2 / (bottom - top);
  for (const g of rings) {
    g.x = (g.x - (left + right) / 2) * scale;
    g.y = (g.y - (top + bottom) / 2) * scale;
    g.r *= scale;
  }
  return { rings, halfWidth: ((right - left) / 2) * scale };
}

/** One place per wallet: an even field with a slightly ragged edge, over the same ground as the rings. */
function* openCrowd(count: number, halfWidth: number, random: Random): Steps<Spot[]> {
  let spots: Spot[] = [];
  let step = Math.sqrt((3.53 * halfWidth) / (count * 1.05) / 0.866);
  for (let tries = 0; tries < 6 && spots.length < count; tries++, step *= 0.985) {
    spots = [];
    for (let row = 0, y = -1.02; y < 1.02; y += step * 0.866, row++) {
      for (let x = -halfWidth * 1.02 + (row % 2 ? step / 2 : 0); x < halfWidth * 1.02; x += step) {
        const sx = x + (random() - 0.5) * step * 0.9;
        const sy = y + (random() - 0.5) * step * 0.9;
        if (outward(sx / 1.015, sy / 1.015, halfWidth) <= 1) spots.push({ x: sx, y: sy, taken: false });
      }
      yield;
    }
  }
  spots = shuffle(spots, random).slice(0, count);
  while (spots.length < count) {
    spots.push({ x: (random() * 2 - 1) * halfWidth * 0.7, y: (random() * 2 - 1) * 0.7, taken: false });
  }
  for (const spot of spots) {
    const out = outward(spot.x, spot.y, halfWidth);
    if (out <= 0.6) continue;
    const drift = 1 + (out - 0.6) * random() ** 2 * 1.25;
    spot.x *= drift;
    spot.y *= drift;
  }
  return spots;
}

function take(wallet: Wallet, spot: Spot): void {
  spot.taken = true;
  wallet.x = spot.x;
  wallet.y = spot.y;
}

/** The ordinary wallets stand well apart, so each can be seen alone at the end. The rest in between go anywhere. */
function* placeStaying(wallets: Wallet[], spots: Spot[], halfWidth: number, random: Random): Steps<void> {
  const any = (): Spot => spots[Math.floor(random() * spots.length)]!;
  const free = (): Spot => {
    let spot = any();
    while (spot.taken) spot = any();
    return spot;
  };
  const placed: Wallet[] = [];
  for (const wallet of wallets.filter((w) => w.group === ORDINARY)) {
    let best: Spot | null = null;
    let most = -1;
    for (let tries = 0; tries < 4; tries++) {
      const spot = any();
      if (spot.taken) continue;
      let room = 1e9;
      for (const other of placed) room = Math.min(room, (other.x - spot.x) ** 2 + (other.y - spot.y) ** 2);
      room *= 0.35 + 0.65 * Math.min(1, (1 - outward(spot.x, spot.y, halfWidth)) * 9);
      if (room > most) {
        most = room;
        best = spot;
      }
    }
    take(wallet, best ?? free());
    placed.push(wallet);
    yield;
  }
  for (const wallet of wallets.filter((w) => w.group === BETWEEN)) take(wallet, free());
}

/** Fills the rings, whole families first, so the light between two wallets has a short way to go. */
function fillRings(rings: Ring[], waiting: Wallet[][], alone: Wallet[], random: Random): void {
  const count = waiting.reduce((sum, family) => sum + family.length, 0);
  const share = count / (count + alone.length);
  let family = 0;
  let one = 0;
  for (const ring of rings) {
    const seats: Wallet[][] = [];
    let filled = 0;
    const seatFamilies = (upTo: number) => {
      for (let next = waiting[family]; next && filled < upTo && filled + next.length <= ring.size; next = waiting[++family]) {
        filled += next.length;
        seats.push(next);
      }
    };
    seatFamilies(Math.round(ring.size * share));
    for (; filled < ring.size && one < alone.length; one++, filled++) seats.push([alone[one]!]);
    seatFamilies(ring.size);
    ring.members = shuffle(seats, random).flat();
  }
  const left = [...waiting.slice(family).flat(), ...alone.slice(one)];
  for (const ring of rings) while (ring.members.length < ring.size && left.length) ring.members.push(left.pop()!);

  rings.forEach((ring, i) => {
    const from = random() * TAU;
    // Every ring's rim moves at the same speed, so small rings turn faster; neighbours turn opposite ways.
    const turn = (i % 2 ? 1 : -1) * Math.min(0.5, 0.03 / ring.r);
    ring.members.forEach((wallet, seat) => {
      Object.assign(wallet, { ringX: ring.x, ringY: ring.y, ringR: ring.r, angle: from + (seat / ring.size) * TAU, turn });
    });
  });
}

/** A place's position along a curve that visits the whole field: what is close on it is close on the field. */
function alongHilbert(x: number, y: number, halfWidth: number): number {
  let cx = clamp(Math.floor((x / halfWidth / 2 + 0.5) * 1023), 0, 1023);
  let cy = clamp(Math.floor((y / 2 + 0.5) * 1023), 0, 1023);
  let at = 0;
  for (let size = 512; size > 0; size >>= 1) {
    const right = (cx & size) > 0;
    const low = (cy & size) > 0;
    at += size * size * ((right ? 3 : 0) ^ (low ? 1 : 0));
    if (low) continue;
    if (right) {
      cx = 1023 - cx;
      cy = 1023 - cy;
    }
    [cx, cy] = [cy, cx];
  }
  return at;
}

const seatX = (w: Wallet) => w.ringX + w.ringR * Math.cos(w.angle);
const seatY = (w: Wallet) => w.ringY + w.ringR * Math.sin(w.angle);

/** Gives each wallet with a ring a place in the crowd near it, so nobody has to cross the whole field. */
function* placeLeaving(rings: Ring[], spots: Spot[], halfWidth: number): Steps<void> {
  const leaving = rings
    .flatMap((ring) => ring.members)
    .map((wallet) => ({ wallet, x: seatX(wallet), y: seatY(wallet), at: 0 }));
  yield;
  for (const one of leaving) one.at = alongHilbert(one.x, one.y, halfWidth);
  yield;
  leaving.sort((a, b) => a.at - b.at);
  yield;
  const free = spots.filter((spot) => !spot.taken).map((spot) => ({ spot, at: alongHilbert(spot.x, spot.y, halfWidth) }));
  yield;
  free.sort((a, b) => a.at - b.at);
  yield;
  leaving.forEach(({ wallet }, i) => take(wallet, free[i]!.spot));

  // The longest walks get shorter where two wallets are both better off with the other's place.
  type Leaving = (typeof leaving)[number];
  const walk = (one: Leaving, from: Wallet) => (one.x - from.x) ** 2 + (one.y - from.y) ** 2;
  for (let round = 1; round <= 3; round++) {
    yield;
    leaving.forEach((a, i) => {
      for (let step = 1; step <= 6; step++) {
        const b = leaving[i + step * round * ((i + step) % 2 ? 1 : -1)];
        if (!b || walk(a, b.wallet) + walk(b, a.wallet) >= walk(a, a.wallet) + walk(b, b.wallet)) continue;
        const { x, y } = a.wallet;
        a.wallet.x = b.wallet.x;
        a.wallet.y = b.wallet.y;
        b.wallet.x = x;
        b.wallet.y = y;
      }
    });
  }
}

/** Lays the whole field out for a stage of this shape (width over height), in one go. */
export function layOut(field: WalletField, aspect: number): Crowd {
  const steps = layOutInSteps(field, aspect);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function* layOutInSteps(field: WalletField, aspect: number): Steps<Crowd> {
  const random = seeded(20261230);
  const wallets = Array.from(field.groups, (group, i): Wallet => {
    return { group, busy: field.sizes[i]! / 15, chance: 0, x: 0, y: 0, ringX: 0, ringY: 0, ringR: 0, angle: 0, turn: 0 };
  });
  yield;
  const { joined, single } = families(field, wallets);
  shuffle(joined, random);
  shuffle(single, random);
  yield;
  const circles = wallets.filter((w) => w.group === CIRCLES);
  const { rings, halfWidth } = yield* packRings(ringSizes(circles.length, random), aspect, random);
  const spots = yield* openCrowd(field.count, halfWidth, random);
  yield* placeStaying(wallets, spots, halfWidth, random);
  fillRings(rings, joined, single, random);
  yield* placeLeaving(rings, spots, halfWidth);
  for (const wallet of wallets) wallet.chance = random();
  yield;
  const times = (group: number) =>
    wallets
      .filter((w) => w.group === group)
      .map(leavesAt)
      .sort((a, b) => a - b);
  return {
    aspect,
    halfWidth,
    wallets,
    gap: (TAU * rings[0]!.r) / rings[0]!.size,
    leaving: { circles: times(CIRCLES), ordinary: times(ORDINARY) },
  };
}

/* ── When they go ────────────────────────────────────────────────────── */

/** A wave sorts them, from the bottom of the field to its top. Chance blurs its edge. */
export const WAVE = 0.8;
export const CHANCE = 0.2;
/** How much of the wave's way one wallet takes. */
export const BAND = 0.34;

export const leavesAt = (w: Pick<Wallet, 'y' | 'chance'>) => clamp((1 - w.y) / 2) * WAVE + w.chance * CHANCE;

/** How many have gone when the wave is `t` (0 to 1) of the way: the number the page shows. */
export function goneBy(times: number[], t: number): number {
  const now = t * (1 + BAND) - BAND / 2;
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < now) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
