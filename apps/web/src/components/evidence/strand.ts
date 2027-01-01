import type { Point } from './view';

/** One token on the thread. */
export interface Bead {
  name: string;
  /** What was traded in it. Its name is set as large as that. */
  usd: number;
  /** How wide the name is at 100 px in the site's serif, measured once by the script that builds the case. */
  width: number;
  /** When the trading started. */
  at: string;
}

export interface StrandFrame {
  width: number;
  /** Room at the left and right for the thread to turn. */
  side: number;
  /** The least room between two names. */
  gap: number;
  /** Between a name and the thread. */
  air: number;
  small: number;
  large: number;
  /** Between two rows, beyond the letters. */
  lead: number;
  top: number;
  bottom: number;
}

export const STRAND_WIDE: StrandFrame = { width: 1000, side: 44, gap: 22, air: 4.5, small: 14.5, large: 34, lead: 10, top: 24, bottom: 20 };
export const STRAND_TALL: StrandFrame = { width: 390, side: 22, gap: 13.5, air: 3, small: 12.5, large: 23, lead: 7.2, top: 20, bottom: 16 };
/** Over a whole screen that lies on its side: the names as on the page, in a shape like the screen's, so all of it can be read at once. */
export const STRAND_ROOM: StrandFrame = { ...STRAND_WIDE, width: 1960 };
/** A piece of it beside other findings, as large as a stamp. */
export const STRAND_PIECE: StrandFrame = { width: 520, side: 30, gap: 18, air: 4, small: 19, large: 34, lead: 11, top: 20, bottom: 16 };

export interface Item {
  text: string;
  size: number;
  width: number;
  /** Its place in the list of tokens, or none for the name of a month. */
  bead?: number;
}

export interface Word extends Item {
  /** Where the letters start. */
  x: number;
  y: number;
  middle: Point;
}

export interface Strung {
  width: number;
  height: number;
  thread: string;
  /** Every name and every month, along the thread. */
  placed: Word[];
  words: Word[];
  months: Word[];
  start: Point;
  /** Where the thread stops, for now. */
  end: Point;
}

/** At 100 px, in the italic. */
const MONTH_WIDTH: Record<string, number> = { April: 203, May: 181, June: 177, July: 155, August: 265, September: 399, October: 303, November: 389, December: 377 };
// Made once: a new one for every token took longer than all the rest of the page.
const MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' });
const monthOf = (iso: string) => MONTH.format(new Date(iso));
const n = (v: number) => Number(v.toFixed(1));

/** What goes on the thread, in this order: every token, and every month before the first of its tokens. */
function itemsOf(beads: Bead[], f: StrandFrame): Item[] {
  const most = Math.max(...beads.map((b) => b.usd));
  const items: Item[] = [];
  beads.forEach((b, i) => {
    const month = monthOf(b.at);
    if (!i || month !== monthOf(beads[i - 1]!.at)) {
      const size = n(f.small * 1.5);
      items.push({ text: month, size, width: n((MONTH_WIDTH[month]! / 100) * size) });
    }
    const size = n(f.small + (f.large - f.small) * Math.sqrt(b.usd / most));
    items.push({ text: b.name, size, width: n((b.width / 100) * size), bead: i });
  });
  return items;
}

export const string = (beads: Bead[], f: StrandFrame): Strung => lay(itemsOf(beads, f), f);

/**
 * On one thread that runs to the edge, turns and comes back. In every second row it therefore runs
 * from right to left.
 */
export function lay(items: Item[], f: StrandFrame): Strung {
  const inner = f.width - 2 * f.side;
  const rows: Item[][] = [[]];
  let used = 0;
  for (const item of items) {
    const row = rows.at(-1)!;
    if (row.length && used + f.gap + item.width > inner) {
      rows.push([item]);
      used = item.width;
    } else {
      used += (row.length ? f.gap : 0) + item.width;
      row.push(item);
    }
  }

  const placed: Word[] = [];
  let thread = '';
  let y = f.top;
  let end: Point = [0, 0];
  const start: Point = [n(f.side - f.air * 3.4), 0];
  rows.forEach((row, r) => {
    const tallest = Math.max(...row.map((i) => i.size));
    y += tallest * 0.5;
    const back = r % 2 === 1;
    const last = r === rows.length - 1;
    const free = inner - row.reduce((a, i) => a + i.width, 0);
    const even = row.length > 1 ? free / (row.length - 1) : 0;
    const gap = last ? Math.min(f.gap * 1.6, even) : even;
    let x = back ? f.width - f.side : f.side;
    if (!r) {
      start[1] = n(y);
      thread = `M${n(start[0])} ${n(y)}`;
    }
    row.forEach((item, k) => {
      const [from, to] = back ? [x, x - item.width] : [x, x + item.width];
      const air = back ? -f.air : f.air;
      // Between two names it hangs a little, never twice the same. Behind a name it doesn't show.
      if (k) {
        const before = from - (back ? -gap : gap);
        const hang = Math.min(gap * 0.09, 4) * (0.55 + 0.45 * Math.sin(placed.length * 2.4));
        thread += `M${n(before + air)} ${n(y)}Q${n((before + from) / 2)} ${n(y + hang * 2)} ${n(from - air)} ${n(y)}`;
      } else if (!r) thread += `H${n(from - air)}`;
      const left = Math.min(from, to);
      placed.push({ ...item, x: n(left), y: n(y + item.size * 0.235), middle: [n(left + item.width / 2), n(y)] });
      x = back ? to - gap : to + gap;
      if (last && k === row.length - 1) end = [n(to), n(y)];
    });
    const down = tallest * 0.5 + f.lead;
    if (!last) {
      const next = Math.max(...rows[r + 1]!.map((i) => i.size)) * 0.5;
      const edge = back ? f.side : f.width - f.side;
      const out = back ? edge - f.side * 1.12 : edge + f.side * 1.12;
      const off = back ? -f.air : f.air;
      thread += `M${n(edge + off)} ${n(y)}C${n(out)} ${n(y)} ${n(out)} ${n(y + down + next)} ${n(edge + off)} ${n(y + down + next)}`;
    }
    y += down;
  });
  // The loose end: along the row if there is room, else down.
  const by = (rows.length - 1) % 2 === 1 ? -1 : 1;
  const [ex, ey] = [end[0] + by * f.air, end[1]];
  const room = (by < 0 ? ex : f.width - ex) - 4;
  const along = Math.min(f.gap * 3, room);
  const drop = along < f.gap * 3 ? f.gap * 1.5 : f.gap * 0.7;
  const tail: Point = [n(ex + by * along), n(ey + drop)];
  thread += `M${n(ex)} ${n(ey)}C${n(ex + by * along * 0.45)} ${n(ey - drop * 0.25)} ${n(ex + by * along * (drop > f.gap ? 1 : 0.55))} ${n(ey + drop * (drop > f.gap ? 0.2 : 1.5))} ${tail[0]} ${tail[1]}`;

  return {
    width: f.width,
    height: Math.round(Math.max(y - f.lead, tail[1]) + f.bottom),
    thread,
    placed,
    words: placed.filter((w) => w.bead !== undefined),
    months: placed.filter((w) => w.bead === undefined),
    start,
    end: tail,
  };
}
