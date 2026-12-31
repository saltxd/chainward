/**
 * Below the case the same dots walk on with the reader, from one drawing of the page to the next: some along the
 * threads of one group, then every one of them into the sheet a customer gets, and all together into one small mark
 * among the other projects we read. There they stay, and the rest of the page is only words until the crowd is back
 * beside the form. This says where each dot stands and which way it comes, in pixels on the page, and how far along
 * the reader is. A dot only ever stands or moves where the page has a drawing, never behind its words.
 * Plain arithmetic: it knows no page and no GPU.
 */

import { clamp } from './camera';
import type { Wallet } from './crowd';
import { CIRCLES, ORDINARY } from './field';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the page has room for, as measured. Everything is in pixels from the top left of the page. */
export interface Grounds {
  /** One screen. */
  screen: number;
  afterTop: number;
  endTop: number;
  /** The drawing of one group: the account that paid first, the wallets, and how large a dot is on it. */
  drawing: Box & { account: { x: number; y: number }; wallets: { x: number; y: number; cashed: boolean }[]; dot: number };
  /** The parts of the sheet, in the order of the sample: hold, look, unclear, pay. Filled line by line, or column by column. */
  rows: (Box & { columns: boolean })[];
  /** The place of this project among the others, and the line they stand on. */
  mark: { x: number; y: number; r: number; line: Box };
}

/** The sheet's grid: so many dots to a line on a phone, and to a column where there is room. The page draws the same one (sheet.tsx). */
export const PER_LINE = 140;
export const PER_COLUMN = 70;

/**
 * How many of the wallets stand in each part of the sheet (hold, look, unclear, pay): the decode's "Who paid the fees"
 * table, with its three small rows in one. They add up to 19,900.
 */
export const ROWS = [5_384, 13_417, 611, 488] as const;

/** Numbers per dot: middle (2), offset from it (2), red, light, size, and how fast it goes round the middle. Size 0: it stays in the field. */
export const PER_STAND = 8;

/** Where every dot sets out, in the dark, and where it arrives. */
export interface Way {
  from: Float32Array;
  to: Float32Array;
}

type Stand = [x: number, y: number, dx: number, dy: number, red: number, light: number, size: number, turn: number];
const STAYS: Stand = [0, 0, 0, 0, 0, 0, 0, 0];

function way(wallets: Wallet[], of: (wallet: Wallet, i: number) => { from: Stand; to: Stand }): Way {
  const made = { from: new Float32Array(wallets.length * PER_STAND), to: new Float32Array(wallets.length * PER_STAND) };
  wallets.forEach((wallet, i) => {
    const { from, to } = of(wallet, i);
    made.from.set(from, i * PER_STAND);
    made.to.set(to, i * PER_STAND);
  });
  return made;
}

/** A second number of its own for each wallet. */
const other = (chance: number) => (chance * 97.13) % 1;

/** Some of the wallets that paid each other leave the account of the drawing, as its money did. The rest stay in the field. */
function alongThreads(wallets: Wallet[], { drawing }: Grounds): Way {
  // Which of them the drawing shows isn't in the data file.
  const drawn = new Map<number, (typeof drawing.wallets)[number]>();
  for (let i = 0; i < wallets.length && drawn.size < drawing.wallets.length; i += 57) {
    if (wallets[i]!.group === CIRCLES) drawn.set(i, drawing.wallets[drawn.size]!);
  }
  const { account, dot } = drawing;
  return way(wallets, (_, i) => {
    const place = drawn.get(i);
    if (!place) return { from: STAYS, to: STAYS };
    const red = place.cashed ? 1 : 0;
    return { from: [account.x, account.y, 0, 0, red, 0, dot, 0], to: [place.x, place.y, 0, 0, red, 0.95, dot, 0] };
  });
}

/**
 * Every wallet comes into its part of the sheet. Where the parts stand side by side they rise from below the screen;
 * on a phone, with words above and below each part, they come in from the left edge, line by line. The parts are as
 * large as their numbers, so nobody has to take our word for them.
 */
function ontoSheet(wallets: Wallet[], { rows, screen }: Grounds): Way {
  const part = partOf(wallets);
  const filled = [0, 0, 0, 0];
  return way(wallets, (w, i) => {
    const p = part[i]!;
    const box = rows[p]!;
    const n = filled[p]!++;
    const per = box.columns ? PER_COLUMN : PER_LINE;
    const step = (box.columns ? box.h : box.w) / per;
    const [first, second] = [((n % per) + 0.5) * step, (Math.floor(n / per) + 0.5) * step];
    const [x, y] = box.columns ? [box.x + second, box.y + first] : [box.x + first, box.y + second];
    const red = p < 2 ? 1 : 0;
    const light = [1, 0.5, 0.34, 1.15][p]! * (0.86 + 0.14 * w.chance);
    const [fromX, fromY] = box.columns
      ? [x + (w.chance - 0.5) * 60, box.y + box.h + (0.1 + 0.6 * other(w.chance)) * screen]
      : [box.x - (0.1 + 0.9 * other(w.chance)) * box.w, y];
    return {
      from: [fromX, fromY, 0, 0, red, 0, step * 0.66, 0],
      to: [x, y, 0, 0, red, light, step * 0.66, 0],
    };
  });
}

/**
 * Which part of the sheet each wallet stands in. The data file knows who hires in circles, who looks ordinary and who
 * is in between. It doesn't say which of the circles the sheet holds and which it looks at: that split is only a count.
 */
export function partOf(wallets: Pick<Wallet, 'group' | 'chance'>[]): number[] {
  const circles = wallets.map((w, i) => ({ w, i })).filter(({ w }) => w.group === CIRCLES);
  circles.sort((a, b) => a.w.chance - b.w.chance);
  const parts = wallets.map((w): number => (w.group === ORDINARY ? 3 : 2));
  circles.forEach(({ i }, n) => {
    parts[i] = n < ROWS[0] ? 0 : n < ROWS[0] + ROWS[1] ? 1 : 2;
  });
  return parts;
}

/** The whole picture of the case, rings and all, drawn in along the line of the other projects until it is one mark. */
function intoMark(wallets: Wallet[], { mark }: Grounds): Way {
  const halfWidth = wallets.reduce((most, w) => Math.max(most, Math.abs(w.ringX) + w.ringR), 1);
  const scale = mark.r / halfWidth;
  return way(wallets, (w) => {
    const round = w.group === CIRCLES;
    const [x, y, r] = round ? [w.ringX, w.ringY, w.ringR * scale] : [w.x, w.y, 0];
    const red = round ? 1 : 0;
    const light = round ? 0.11 : w.group === ORDINARY ? 0.3 : 0.05;
    return {
      from: [mark.line.x + w.chance * mark.line.w, mark.y + (other(w.chance) - 0.5) * mark.r * 0.7, 0, 0, red, 0, 0.9, 0],
      to: [mark.x + x * scale, mark.y + y * scale, r * Math.cos(w.angle), r * Math.sin(w.angle), red, light, 0.9, round ? w.turn : 0],
    };
  });
}

const WAYS = [alongThreads, ontoSheet, intoMark];

/** How many stops there are below the case. */
export const STOPS = WAYS.length;

/** The ways of all the dots to each of them. */
export const waysFor = (wallets: Wallet[], grounds: Grounds): Way[] => WAYS.map((of) => of(wallets, grounds));

/**
 * How far the reader has walked: 0 in the case, 1 at the drawing, 2 at the sheet, 3 at the mark. The dots set out when
 * the next place comes up from below, and stand by the time it can be read.
 */
export function walkedAt(y: number, { screen, afterTop, drawing, rows, mark }: Grounds): number {
  const legs: [from: number, to: number][] = [
    [Math.max(afterTop - 0.7 * screen, drawing.y - screen), drawing.y - 0.4 * screen],
    [rows[0]!.y - 0.98 * screen, rows[0]!.y - 0.5 * screen],
    [mark.y - 0.96 * screen, mark.y - 0.55 * screen],
  ];
  let walked = 0;
  let before = -Infinity;
  for (const [from, to] of legs) {
    // Each leg starts after the one before it has ended, whatever the layout.
    const start = Math.max(from, before);
    const stop = Math.max(to, start + 0.2 * screen);
    walked += clamp((y - start) / (stop - start));
    before = stop;
  }
  return walked;
}

/** Which way the dots are on, and how far along it. They stand at its end until the next one begins. */
export function legOf(walked: number): { leg: number; along: number } {
  const leg = clamp(Math.ceil(walked) - 1, 0, STOPS - 1);
  return { leg, along: walked - leg };
}

/** How much of the crowd is back beside the last form, 0 to 1. */
export const backAt = (y: number, { screen, endTop }: Pick<Grounds, 'screen' | 'endTop'>) =>
  clamp((y - endTop + 0.85 * screen) / (0.6 * screen));

/** Below this nothing is drawn until the crowd is back. */
export const outOfSight = (y: number, { mark }: Pick<Grounds, 'mark'>) => y > mark.y + mark.r + 40;
