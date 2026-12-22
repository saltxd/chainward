import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invitedProgram, readContact, sendAsk } from '../ask';
import { BETWEEN, CIRCLES, layoutField, ORDINARY, parseField, STRIDE } from '../field';
import { sceneAt } from '../ring';
import { threadPath } from '../thread';

describe('contact field', () => {
  it.each([
    ['ops@example.org', 'ops@example.org'],
    [' ops@example.org ', 'ops@example.org'],
    ['@example_ops', '@example_ops'],
    ['https://t.me/example_ops', 'example_ops'],
    ['telegram.me/example_ops', null],
    ['call me', null],
    ['ops@', null],
    ['', null],
  ])('reads %j as %j', (typed, read) => expect(readContact(typed)).toBe(read));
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
