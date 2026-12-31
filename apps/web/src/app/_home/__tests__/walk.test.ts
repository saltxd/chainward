import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layOut } from '../crowd';
import { CIRCLES, ORDINARY, parseField } from '../field';
import { foundAt, inOrderOfCheck, startOf } from '../check';
import {
  PER_COLUMN,
  PER_LINE,
  PER_STAND,
  ROWS,
  STOPS,
  backAt,
  legOf,
  outOfSight,
  partOf,
  walkedAt,
  waysFor,
  type Grounds,
} from '../walk';

const file = readFileSync(join(process.cwd(), 'public/story/termix-field.bin'));
const field = parseField(new Uint8Array(file).buffer);
const crowd = layOut(field, 1.6);

const group = {
  x: 100,
  y: 5_000,
  w: 1_240,
  h: 806,
  account: { x: 140, y: 5_400 },
  wallets: Array.from({ length: 326 }, (_, i) => ({ x: 370 + (i % 17) * 40, y: 5_020 + Math.floor(i / 17) * 20, cashed: i % 4 === 0 })),
  dot: 9,
};
const [DOT, GAP] = [4, 21];
const wide = ROWS.map((n) => Math.ceil(n / PER_COLUMN) * DOT);
const laptop: Grounds = {
  screen: 860,
  afterTop: 4_300,
  endTop: 11_000,
  drawing: group,
  rows: wide.map((w, i) => ({ x: 100 + wide.slice(0, i).reduce((a, b) => a + b + GAP, 0), y: 6_400, w, h: PER_COLUMN * DOT, columns: true })),
  mark: { x: 160, y: 7_900, r: 60, line: { x: 100, y: 7_840, w: 1_240, h: 120 } },
};
const phone: Grounds = {
  screen: 760,
  afterTop: 3_800,
  endTop: 12_100,
  drawing: { ...group, x: 20, w: 350, h: 620, y: 4_050 },
  rows: ROWS.map((n, i) => ({ x: 20, y: [6_100, 6_500, 7_050, 7_200][i]!, w: 350, h: Math.ceil(n / PER_LINE) * 2.5, columns: false })),
  mark: { x: 70, y: 8_600, r: 50, line: { x: 20, y: 8_550, w: 350, h: 100 } },
};

/** Where each dot of a way starts or ends: x, y, light and size. */
const dots = (stand: Float32Array) =>
  crowd.wallets.map((_, i) => {
    const at = i * PER_STAND;
    return { x: stand[at]! + stand[at + 2]!, y: stand[at + 1]! + stand[at + 3]!, light: stand[at + 5]!, size: stand[at + 6]! };
  });

describe('the dots walk down the page', () => {
  it('has a place on the sheet for every wallet, in the numbers it prints', () => {
    const parts = partOf(crowd.wallets);
    expect(ROWS.map((_, part) => parts.filter((p) => p === part).length)).toEqual([...ROWS]);
    crowd.wallets.forEach((w, i) => {
      if (w.group === ORDINARY) expect(parts[i]).toBe(3);
      if (parts[i]! < 2) expect(w.group).toBe(CIRCLES);
    });
  });

  it.each([
    ['laptop', laptop],
    ['phone', phone],
  ])('puts every dot inside its part of the sheet on a %s, no two on one place', (_, grounds) => {
    const parts = partOf(crowd.wallets);
    const { to } = waysFor(crowd.wallets, grounds)[1]!;
    const taken = new Set<string>();
    dots(to).forEach(({ x, y, light, size }, i) => {
      const box = grounds.rows[parts[i]!]!;
      expect(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h).toBe(true);
      expect(light).toBeGreaterThan(0.2);
      expect(size).toBeGreaterThan(0.5);
      taken.add(`${x.toFixed(2)} ${y.toFixed(2)}`);
    });
    expect(taken.size).toBe(field.count);
  });

  // Text stands on plain black. A dot that travels may only cross the drawings, so it sets out in the dark next to them.
  it('lets the dots come in from the dark, never through the words above the sheet', () => {
    for (const grounds of [laptop, phone]) {
      for (const { from } of waysFor(crowd.wallets, grounds)) expect(dots(from).every(({ light }) => light === 0)).toBe(true);
    }
    const [, sheet] = waysFor(crowd.wallets, laptop);
    expect(dots(sheet!.from).every(({ y }) => y > laptop.rows[0]!.y + laptop.rows[0]!.h)).toBe(true);
    // On a phone the parts have words above and below them: there every dot stays on its own line.
    const [, column] = waysFor(crowd.wallets, phone);
    const ends = dots(column!.to);
    dots(column!.from).forEach(({ x, y }, i) => {
      expect(y).toBeCloseTo(ends[i]!.y, 2);
      expect(x).toBeLessThan(phone.rows[0]!.x);
    });
  });

  it('sends one dot to each wallet of the drawing, and leaves the others in the field', () => {
    const [threads] = waysFor(crowd.wallets, laptop);
    const sent = dots(threads!.to).filter(({ size }) => size > 0);
    expect(sent).toHaveLength(group.wallets.length);
    expect(new Set(sent.map(({ x, y }) => `${x} ${y}`))).toEqual(new Set(group.wallets.map(({ x, y }) => `${x} ${y}`)));
  });

  it('ends as one mark, no larger than its place in the row', () => {
    const { x, y, r } = laptop.mark;
    dots(waysFor(crowd.wallets, laptop)[2]!.to).forEach((dot, i) => {
      // A few single wallets stand just outside the rings, as they do in the large picture.
      const room = crowd.wallets[i]!.group === CIRCLES ? r + 0.5 : r * 1.3;
      expect(Math.max(Math.abs(dot.x - x), Math.abs(dot.y - y))).toBeLessThanOrEqual(room);
    });
  });

  it.each([
    ['laptop', laptop],
    ['phone', phone],
  ])('stands at each drawing while it is read on a %s, and never goes back on the way down', (_, grounds) => {
    const { screen, afterTop, drawing, rows, mark } = grounds;
    const at = (y: number) => walkedAt(y, grounds);
    expect(at(0)).toBe(0);
    expect(at(afterTop - screen)).toBe(0); // the case still fills the screen
    // Each place in the middle of the window: the dots have arrived and not yet left.
    expect([at(drawing.y - 0.3 * screen), at(rows[0]!.y - 0.3 * screen), at(mark.y - 0.4 * screen)]).toEqual([1, 2, 3]);
    let before = 0;
    for (let y = 0; y < grounds.endTop; y += 40) {
      expect(at(y)).toBeGreaterThanOrEqual(before);
      before = at(y);
    }
    expect(before).toBe(STOPS);
  });

  it('knows which way the dots are on, and stays at its end until the next one begins', () => {
    expect(legOf(0)).toEqual({ leg: 0, along: 0 });
    expect(legOf(0.4)).toEqual({ leg: 0, along: 0.4 });
    expect(legOf(1)).toEqual({ leg: 0, along: 1 });
    expect(legOf(1.25)).toEqual({ leg: 1, along: 0.25 });
    expect(legOf(3)).toEqual({ leg: 2, along: 1 });
  });

  it('draws nothing between the mark and the form, where the page is only words', () => {
    for (const grounds of [laptop, phone]) {
      const { mark, screen, endTop } = grounds;
      expect(outOfSight(mark.y - 100, grounds)).toBe(false);
      const words = mark.y + 0.5 * screen;
      expect([outOfSight(words, grounds), backAt(words, grounds)]).toEqual([true, 0]);
      expect(backAt(endTop - screen, grounds)).toBe(0); // the last section is still below the window
      expect(backAt(endTop, grounds)).toBe(1);
    }
  });
});

describe('the check on the first screen', () => {
  it('counts along with the check, from nobody to the published number', () => {
    const order = inOrderOfCheck(crowd, -0.43);
    expect(foundAt(order, 9)).toBe(0);
    expect(foundAt(order, -9)).toBe(18_862);
    let before = 0;
    // It starts where the crowd does, with a few hundred of them, and runs from its first moment on.
    expect(foundAt(order, startOf(order))).toBeLessThan(500);
    expect(foundAt(order, startOf(order) - 0.2)).toBeGreaterThan(900);
    for (let line = 1.6; line > -1.6; line -= 0.05) {
      const found = foundAt(order, line);
      expect(found).toBeGreaterThanOrEqual(before);
      before = found;
    }
  });
});
