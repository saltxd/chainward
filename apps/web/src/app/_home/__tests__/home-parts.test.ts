import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invitedProgram, readContact, sendAsk } from '../ask';
import { AT_START, FEWEST, MOST, parseEnds, seat, sizeAt, START, tally } from '../ends';
import { BETWEEN, CIRCLES, layoutField, ORDINARY, parseField, STRIDE } from '../field';
import { CIRCLED, peoplePath, READ, STRAIGHT, threadThrough } from '../queues';
import { sceneAt } from '../ring';
import { threadPath } from '../thread';

describe('contact field', () => {
  it.each([
    [' ops@example.org ', { to: 'ops@example.org', shown: 'ops@example.org' }],
    ['https://t.me/example_ops', { to: 't.me/example_ops', shown: '@example_ops on Telegram' }],
    ['x.com/example_ops', { to: 'x.com/example_ops', shown: '@example_ops on X' }],
    ['@example_ops', 'which'],
    ['call me', null],
    ['ops@', null],
    ['', null],
  ])('reads %j as %j', (typed, read) => expect(readContact(typed)).toEqual(read));

  it('takes the network the visitor picked for a bare name, and only for that', () => {
    expect(readContact('@example_ops', 'x')).toEqual({ to: 'x.com/example_ops', shown: '@example_ops on X' });
    expect(readContact('example_ops', 'telegram')).toEqual({ to: 't.me/example_ops', shown: '@example_ops on Telegram' });
    expect(readContact('ops@example.org', 'x')).toEqual({ to: 'ops@example.org', shown: 'ops@example.org' });
    expect(readContact('t.me/example_ops', 'x')).toMatchObject({ to: 't.me/example_ops' });
  });
});

describe('a link that names the program', () => {
  it.each([
    ['?p=Example', 'Example'],
    ['?p=Example%20Rewards&x=1', 'Example Rewards'],
    ['?p=%20a%0A%0Ab%00c%20', 'a b c'],
    [`?p=${'x'.repeat(300)}`, 'x'.repeat(60)],
    ['?p=', ''],
    ['', ''],
  ])('reads %j', (search, name) => expect(invitedProgram(search)).toBe(name));
});

describe('sending the ask', () => {
  afterEach(() => vi.unstubAllGlobals());
  const input = { program: 'Example', contact: 'ops@example.org', website: '' };

  it('reports success only when the API took it', async () => {
    const fetched = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetched);
    expect(await sendAsk(input)).toEqual({ ok: true });
    expect(fetched.mock.calls[0]![0]).toBe('/api/screen/requests');
    expect(JSON.parse(fetched.mock.calls[0]![1].body)).toEqual(input);
  });

  it.each([400, 429, 500, 502])('gives the visitor an address to write to on a %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })));
    const res = await sendAsk(input);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.message).toContain('hello@chainward.ai');
  });

  it('does the same when the network is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await sendAsk(input)).toMatchObject({ ok: false, message: expect.stringContaining('hello@chainward.ai') });
  });
});

describe('the wallets in the ring', () => {
  const file = readFileSync(join(process.cwd(), 'public/story/termix-field.bin'));
  const field = parseField(new Uint8Array(file).buffer);
  const of = (group: number) => field.groups.filter((g) => g === group).length;

  // The page prints these counts next to the points it draws.
  it('has one point per wallet of the investigation, in its published groups', () => {
    expect(field.count).toBe(19_900);
    expect(of(CIRCLES)).toBe(18_862);
    expect(of(ORDINARY)).toBe(488);
    expect(of(BETWEEN)).toBe(550);
  });

  it('draws trades between wallets that go in circles', () => {
    expect(field.trades.length).toBeGreaterThan(1000);
    expect([...field.trades].every((w) => w < field.count && field.groups[w] === CIRCLES)).toBe(true);
  });

  it('refuses a file cut short', () => {
    expect(() => parseField(new Uint8Array(file).buffer.slice(0, -4))).toThrow('wrong size');
  });

  it('lays them out the same way every time', () => {
    const a = layoutField(field);
    expect(a).toHaveLength(field.count * STRIDE);
    expect(a.every(Number.isFinite)).toBe(true);
    expect(layoutField(field)).toEqual(a);
  });
});

describe('the scene follows the scroll', () => {
  it('goes from the picture to the crowd, the ring and the rest', () => {
    expect(sceneAt(0)).toEqual({ photo: 1, show: 0, burst: 0, bind: 0, rest: 0 });
    expect(sceneAt(1)).toEqual({ photo: 0, show: 1, burst: 1, bind: 0, rest: 0 });
    expect(sceneAt(2)).toEqual({ photo: 0, show: 1, burst: 1, bind: 1, rest: 0 });
    expect(sceneAt(3)).toEqual({ photo: 0, show: 1, burst: 1, bind: 1, rest: 1 });
  });
});

describe('the thread', () => {
  it('runs through its knots, straight down at each one', () => {
    expect(threadPath([[0.5, 0], [0.2, 0.5], [0.8, 1]], 100, 200)).toBe(
      'M50.0 0.0 C50.0 50.0 20.0 50.0 20.0 100.0 C20.0 150.0 80.0 150.0 80.0 200.0',
    );
  });
});

describe('a link has two ends', () => {
  const file = readFileSync(join(process.cwd(), 'public/story/two-ends.bin'));
  const ends = parseEnds(new Uint8Array(file).buffer);

  it('starts on the numbers the page is served with', () => {
    expect(sizeAt(START)).toBe(AT_START.checked);
    expect(tally(ends, AT_START.checked)).toEqual(AT_START);
  });

  it('shows a wallet only once a wallet it traded with has come in', () => {
    const checked = 300;
    const byHand = new Set<number>();
    for (let i = 0; i < ends.pairs.length; i += 2) {
      const [a, b] = [ends.pairs[i]!, ends.pairs[i + 1]!];
      expect(a).toBeLessThan(b);
      if (b < checked) byHand.add(a).add(b);
    }
    expect(tally(ends, checked).showing).toBe(byHand.size);
    for (const wallet of byHand) expect(ends.linked[wallet]).toBe(1);
  });

  it('misses most of them in a small check and few in a big one', () => {
    const share = (n: number) => tally(ends, n).showing / tally(ends, n).linked;
    expect(share(50)).toBeLessThan(0.15);
    expect(share(MOST)).toBeGreaterThan(0.94);
    // As many linked wallets as the whole program has: 18,862 of 19,900.
    expect(tally(ends, MOST).linked / MOST).toBeCloseTo(18_862 / 19_900, 1);
  });

  it('pulls from the fewest to the most, never backwards', () => {
    const sizes = Array.from({ length: 101 }, (_, step) => sizeAt(step));
    expect([sizes[0], sizes[100]]).toEqual([FEWEST, MOST]);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });

  it('keeps every wallet inside the disc', () => {
    for (let i = 0; i < 200; i++) expect(Math.hypot(...seat(i, 200))).toBeLessThan(1);
  });

  it('refuses a cut-off file', () => {
    expect(() => parseEnds(new Uint8Array(file).buffer.slice(0, -2))).toThrow('wrong size');
  });
});

describe('the projects we read, as queues', () => {
  const points = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]) + 0, Number(m[2]) + 0] as const);

  it('draws one mark per project and fills its rows once the empty place is added', () => {
    expect(READ).toMatch(/^[o|]+$/);
    expect([CIRCLED, STRAIGHT, READ.length]).toEqual([15, 8, 23]);
    expect((READ.length + 1) % 6).toBe(0); // desktop columns
    expect((READ.length + 1) % 4).toBe(0); // phone columns
  });

  it('starts as a straight queue and ends as a closed circle around the same middle', () => {
    expect(new Set(points(threadThrough(0)).map(([, y]) => y))).toEqual(new Set([0]));
    const ring = points(threadThrough(1));
    expect(ring[0]).toEqual(ring.at(-1));
    for (const [x, y] of ring) expect(Math.hypot(x, y)).toBeCloseTo(21, 0);
    for (const t of [0, 0.3, 0.7, 1]) {
      const people = points(peoplePath(t));
      expect(people).toHaveLength(9);
      for (const axis of [0, 1] as const) {
        expect(Math.abs(people.reduce((sum, p) => sum + p[axis], 0) / 9)).toBeLessThan(2);
      }
      for (const [x, y] of people) expect(Math.max(Math.abs(x) - 50, Math.abs(y) - 27)).toBeLessThan(-1);
    }
  });
});
