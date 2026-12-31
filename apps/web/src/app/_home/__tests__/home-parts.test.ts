import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invitedProgram, readContact, sendAsk } from '../ask';
import { getAsked, getInvited, onAsked, setAsked, setInvited } from '../asked';
import { restAt, ringsAt, shoot, VIEW_AT, type Measures } from '../camera';
import { layOut } from '../crowd';
import { CLEAN, LINKED, READ } from '../december';
import { BETWEEN, CIRCLES, ORDINARY, parseField } from '../field';
import { createPacer } from '../pace';
import { heldScreen } from '../viewport';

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

  it('does not tell a visitor that they asked too often when others did', async () => {
    const refused = (code: string) => vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, error: { code } }), { status: 429 }));
    vi.stubGlobal('fetch', refused('ASKS_USED_UP'));
    expect(await sendAsk(input)).toEqual({ ok: false, message: 'We are getting a lot of requests right now. Please write to hello@chainward.ai instead.' });
    vi.stubGlobal('fetch', refused('RATE_LIMITED'));
    expect(await sendAsk(input)).toMatchObject({ ok: false, message: expect.stringContaining('a few requests from you') });
  });

  it('does the same when the network is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await sendAsk(input)).toMatchObject({ ok: false, message: expect.stringContaining('hello@chainward.ai') });
  });
});

describe('the wallets in the picture', () => {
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

  const crowd = layOut(field, 1.6);

  it('gives every wallet a place in the field, or a little outside it, and the same one on every visit', () => {
    expect(crowd.wallets).toHaveLength(field.count);
    expect(crowd.wallets.every((w) => Number.isFinite(w.x + w.y + w.ringX + w.ringY + w.angle + w.turn))).toBe(true);
    const outside = crowd.wallets.filter((w) => Math.abs(w.x) > crowd.halfWidth * 1.05 || Math.abs(w.y) > 1.05);
    expect(outside.length).toBeLessThan(field.count / 10); // its loose edge
    expect(outside.every((w) => Math.abs(w.x) < crowd.halfWidth * 1.7 && Math.abs(w.y) < 1.7)).toBe(true);
    expect(layOut(field, 1.6)).toEqual(crowd);
  });

  it('puts exactly the wallets that pay each other on rings', () => {
    crowd.wallets.forEach((w, i) => expect(w.ringR > 0).toBe(field.groups[i] === CIRCLES));
  });
});

describe('the picture follows the scroll', () => {
  // The three counts lead to 0.02, 0.5 and 0.985 of the pinned case.
  it('pulls the rings together first, holds them, and then takes them away', () => {
    expect([ringsAt(VIEW_AT[0]), restAt(VIEW_AT[0])]).toEqual([0, 0]);
    expect([ringsAt(VIEW_AT[1]), restAt(VIEW_AT[1])]).toEqual([1, 0]);
    expect([ringsAt(VIEW_AT[2]), restAt(VIEW_AT[2])]).toEqual([1, 1]);
  });

  const phone: Measures = {
    width: 402,
    height: 956,
    screen: 756,
    shape: 'tall',
    flat: false,
    dial: { x: 0, y: 214, w: 402, h: 425 },
    fit: 190,
    caseTop: 756,
    caseLength: 3_000,
    afterTop: 4_600,
    endTop: 9_000,
    footTop: 9_700,
    caption: { top: 68, bottom: 214, right: 382 },
    countsTop: 640,
    hero: { bottom: 520, right: 382 },
    ask: { bottom: 9_500, right: 382 },
  };

  it('keeps the picture dark behind the words of the first screen, and clear below them', () => {
    const start = shoot(phone, { halfWidth: 0.95, gap: 0.01, count: 19_900 }, { near: 0, rings: 0, rest: 0, time: 1 }, { y: 0, end: false });
    const [dark, clear] = start.veil.fromTop;
    expect(dark).toBeGreaterThan(phone.hero.bottom - 60);
    expect(clear).toBeGreaterThan(dark);
    expect(clear).toBeLessThan(phone.screen);
  });

  it('puts the rings in the middle of the space left for them', () => {
    const y = phone.caseTop + 0.5 * phone.caseLength;
    const { camera } = shoot(phone, { halfWidth: 0.95, gap: 0.01, count: 19_900 }, { near: 1, rings: 1, rest: 0, time: 9 }, { y, end: false });
    expect(camera.x).toBeCloseTo(phone.dial.x + phone.dial.w / 2, -1);
    expect(camera.y).toBeCloseTo(phone.dial.y + phone.dial.h / 2, -1);
    expect(camera.scale * 0.95).toBeLessThanOrEqual(phone.width / 2);
  });
});

describe('a phone that cannot keep up', () => {
  const run = (pacer: ReturnType<typeof createPacer>, seconds: number, frames = 45) => {
    for (let i = 0; i < frames; i++) pacer.took(seconds);
    return pacer.quality;
  };

  it('keeps the full picture on a phone that can', () => {
    expect(run(createPacer(), 1 / 60, 600)).toEqual({ ratio: 2, streaks: true, glow: true });
  });

  it('draws less as long as that helps', () => {
    const pacer = createPacer();
    expect(run(pacer, 0.06).ratio).toBe(1.5);
    expect(run(pacer, 0.04).ratio).toBe(1.15);
    // The payments are what the page is about, so the glow goes first.
    expect(run(pacer, 0.016)).toEqual({ ratio: 1.15, streaks: true, glow: false });
  });

  // On an ordinary screen fewer pixels than two per pixel is no less. That step made nothing faster, and the search ended.
  it('leaves out the steps that would change nothing on this screen', () => {
    expect(run(createPacer(1), 0.06)).toEqual({ ratio: 1, streaks: false, glow: false });
    expect(run(createPacer(1.5), 0.06)).toEqual({ ratio: 1.15, streaks: true, glow: false });
  });

  // Low power mode holds every page at 30 frames a second. Drawing less can't change that.
  it('goes back to the better picture when drawing less makes nothing faster', () => {
    const pacer = createPacer();
    expect(run(pacer, 1 / 30).ratio).toBe(1.5);
    expect(run(pacer, 1 / 30).ratio).toBe(2);
    expect(run(pacer, 1 / 30, 500).ratio).toBe(2);
  });

  // On an ordinary screen the first step takes the threads away. A browser that holds pages at 30 a second gained
  // nothing from it, so they went out and came back a second and a half later, in the middle of the count.
  it('does not take the threads away from a browser that only holds the frame rate back', () => {
    expect(run(createPacer(1), 1 / 30, 500)).toEqual({ ratio: 2, streaks: true, glow: true });
    expect(run(createPacer(1), 1 / 20).streaks).toBe(false);
  });

  it('takes a tab in the background for what it is', () => {
    expect(run(createPacer(), 3).ratio).toBe(2);
  });
});

// Seen in iPhone Safari on 2026-12-30, in 5 of about 60 openings: 100svh was the whole screen for as long as the page
// was open, and the three counts of the pinned case lay under the toolbar.
describe('a browser that forgets its own toolbar', () => {
  it('is believed as long as its screen fits into what shows', () => {
    expect(heldScreen(756, 756)).toBeNull();
    expect(heldScreen(756, 796)).toBeNull(); // the toolbar has folded away
    expect(heldScreen(756, 755.4)).toBeNull(); // zoomed in and rounded
  });

  it('gets the height that shows, and keeps it when the toolbar folds away', () => {
    const held = heldScreen(874, 756)!;
    expect(held).toEqual({ claimed: 874, to: 756 });
    expect(heldScreen(874, 796, held)).toEqual(held);
  });

  it('is believed again once it knows better, and asked anew after a turn', () => {
    const held = heldScreen(874, 756)!;
    expect(heldScreen(756, 756, held)).toBeNull();
    const turned = heldScreen(402, 282, held)!;
    expect(turned).toEqual({ claimed: 402, to: 282 });
    expect(heldScreen(874, 756, turned)).toEqual(held);
  });

  it('is left alone while nothing sensible shows, as in a tab opened in the background', () => {
    expect(heldScreen(874, 0)).toBeNull();
    const held = heldScreen(874, 756)!;
    expect(heldScreen(874, 0, held)).toEqual(held);
  });
});

describe('two forms on one page', () => {
  it('tells the other form that the request is in, and when it is over', () => {
    const heard = vi.fn();
    const stop = onAsked(heard);
    expect(getAsked()).toBeNull();
    setAsked({ program: 'Example', shown: 'ops@example.org' });
    expect(getAsked()).toEqual({ program: 'Example', shown: 'ops@example.org' });
    setAsked(null);
    stop();
    setAsked(null);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(getAsked()).toBeNull();
  });

  it('keeps the project a link named for the form further down', () => {
    setInvited('Example');
    expect(getInvited()).toBe('Example');
    setInvited('');
  });
});

describe('the projects we read', () => {
  it('are the ones with linked wallets and the ones with nothing found, and no others', () => {
    expect([LINKED, CLEAN, READ]).toEqual([15, 8, 23]);
  });
});
