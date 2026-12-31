import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { parseScreenRequest, screenRequestPayload } from '../lib/screenRequest.js';

const used = vi.hoisted(() => new Map<string, Set<string>>());
vi.mock('../lib/redis.js', () => {
  const bucket = (key: string) => used.get(key) ?? used.set(key, new Set()).get(key)!;
  const redis = {
    zrem: async (key: string, member: string) => bucket(key).delete(member),
    pipeline: () => {
      const queued: Array<() => unknown> = [];
      const p = {
        zremrangebyscore: () => (queued.push(() => 0), p),
        zcard: (key: string) => (queued.push(() => bucket(key).size), p),
        zadd: (key: string, _score: number, member: string) => (queued.push(() => bucket(key).add(member)), p),
        expire: () => (queued.push(() => 1), p),
        exec: async () => queued.map((q) => [null, q()]),
      };
      return p;
    },
  };
  return { getRedis: () => redis };
});

const store = vi.hoisted(() => ({ keep: vi.fn(), told: vi.fn() }));
vi.mock('../lib/screenRequestStore.js', () => ({ keepScreenRequest: store.keep, markScreenRequestTold: store.told }));

const { screenRequests } = await import('../routes/screenRequests.js');
const { handleError } = await import('../middleware/errorHandler.js');

const app = new Hono();
app.onError(handleError);
app.route('/api/screen/requests', screenRequests);

const ID = '123456789012345678';
const good = { program: 'Example Points', contact: 'ops@example.org', website: '' };
const ask = (body: unknown, ip = '203.0.113.7') =>
  app.request('/api/screen/requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const discord = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const sent = () => JSON.parse(String(discord.mock.calls.at(-1)![1].body)) as { content: string; allowed_mentions: unknown };

beforeEach(() => {
  used.clear();
  discord.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  store.keep.mockReset().mockResolvedValue({ id: 7, missed: 0 });
  store.told.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', discord);
  vi.stubEnv('DIGEST_DISCORD_WEBHOOK', 'https://discord.test/hook');
  vi.stubEnv('LEAD_DISCORD_USER_ID', ID);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('POST /api/screen/requests', () => {
  it('delivers a request to the ops channel and pings the one configured person', async () => {
    const res = await ask(good);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(sent().content).toContain('`Example Points`');
    expect(sent().content).toContain('`ops@example.org`');
    expect(sent().allowed_mentions).toEqual({ parse: [], users: [ID] });
  });

  it.each([
    ['t.me/example_ops', '`t.me/example_ops` _(Telegram)_'],
    ['https://x.com/example_ops', '`x.com/example_ops` _(X)_'],
    ['@example_ops', '`@example_ops` _(X or Telegram, they did not say'],
  ])('says where to answer %s', async (contact, line) => {
    expect((await ask({ ...good, contact })).status).toBe(200);
    expect(sent().content).toContain(line);
  });

  it.each([
    ['no program', { ...good, program: ' ' }, 'program'],
    ['a program that is too long', { ...good, program: 'x'.repeat(201) }, 'program'],
    ['a contact nobody can answer', { ...good, contact: 'call me' }, 'contact'],
    ['a missing contact', { program: 'Example' }, 'contact'],
    ['a body that is not JSON', 'nope', 'program'],
  ])('refuses %s and sends nothing', async (_name, body, field) => {
    const res = await ask(body);
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain(`"field":"${field}"`);
    expect(discord).not.toHaveBeenCalled();
  });

  it('answers a bot as if it worked, and sends nothing', async () => {
    const res = await ask({ ...good, website: 'https://spam.example' });
    expect(res.status).toBe(200);
    expect(discord).not.toHaveBeenCalled();
  });

  // The page only says "we have it" on a 200, and shows the email address otherwise.
  it.each([
    ['Discord refuses it', () => discord.mockResolvedValue(new Response(null, { status: 500 }))],
    ['Discord is unreachable', () => discord.mockRejectedValue(new Error('timeout'))],
    ['no webhook is configured', () => vi.stubEnv('DIGEST_DISCORD_WEBHOOK', '')],
  ])('says it failed when %s, and does not use up the visitor’s allowance', async (_name, fail) => {
    fail();
    for (let i = 0; i < 6; i++) expect((await ask(good)).status).toBe(502);
  });

  it('stops one client after five in an hour, and lets others through', async () => {
    for (let i = 0; i < 5; i++) expect((await ask(good)).status).toBe(200);
    expect((await ask(good)).status).toBe(429);
    expect((await ask(good, '203.0.113.8')).status).toBe(200);
    expect(discord).toHaveBeenCalledTimes(6);
  });

  it('stops everyone together after forty in an hour', async () => {
    for (let i = 0; i < 40; i++) expect((await ask(good, `198.51.100.${i}`)).status).toBe(200);
    // The page tells this visitor that it is us and not them, and none of it counts against them.
    for (let i = 0; i < 6; i++) {
      const res = await ask(good, '198.51.100.99');
      expect(res.status).toBe(429);
      expect(await res.json()).toMatchObject({ error: { code: 'ASKS_USED_UP' } });
    }
    expect(discord).toHaveBeenCalledTimes(40);
    used.delete('screen:ask:global');
    expect((await ask(good, '198.51.100.99')).status).toBe(200);
  });
});

describe('our own copy', () => {
  it('is saved before anybody is told, and marked once Discord took it', async () => {
    discord.mockImplementation(async () => {
      expect(store.keep).toHaveBeenCalledWith({ program: 'Example Points', contact: 'ops@example.org', contactMethod: 'email' });
      expect(store.told).not.toHaveBeenCalled();
      return new Response(null, { status: 204 });
    });
    expect((await ask(good)).status).toBe(200);
    expect(store.told).toHaveBeenCalledWith({ id: 7, missed: 0 });
    expect(sent().content).not.toContain('⚠️');
  });

  it('stays unmarked when Discord refuses the message', async () => {
    discord.mockResolvedValue(new Response(null, { status: 500 }));
    expect((await ask(good)).status).toBe(502);
    expect(store.keep).toHaveBeenCalledTimes(1);
    expect(store.told).not.toHaveBeenCalled();
  });

  it('missing does not cost us the request: the message says it is the only one', async () => {
    store.keep.mockResolvedValue(null);
    expect((await ask(good)).status).toBe(200);
    expect(sent().content).toContain('`Example Points`');
    expect(sent().content).toContain('this message is the only copy');
    expect(store.told).not.toHaveBeenCalled();
  });

  it('says how many earlier ones nobody was told about', async () => {
    store.keep.mockResolvedValue({ id: 8, missed: 2 });
    await ask(good);
    expect(sent().content).toContain('2 earlier never reached this channel');
  });

  it('holds no bots and no refused requests', async () => {
    await ask({ ...good, website: 'https://spam.example' });
    await ask({ ...good, program: ' ' });
    expect(store.keep).not.toHaveBeenCalled();
  });
});

describe('what else they asked about', () => {
  it('reaches us with the request', async () => {
    expect((await ask({ ...good, about: 'watch' })).status).toBe(200);
    expect(sent().content).toContain('**Also asked about:** monitoring after the payout');
    await ask({ ...good, about: 'full' });
    expect(sent().content).toContain('**Also asked about:** the full check');
  });

  it('never costs us the request when it makes no sense', async () => {
    expect((await ask({ ...good, about: '@everyone' })).status).toBe(200);
    expect(sent().content).toContain('`Example Points`');
    expect(sent().content).not.toContain('Also asked about');
  });
});

describe('screen request message', () => {
  it('keeps what a visitor typed inside code spans, with no way to ping anyone', () => {
    const parsed = parseScreenRequest({ program: '@everyone `x`\n**now** <@1>', contact: 'a_b_c_d' });
    if (parsed.kind !== 'request') throw new Error('refused');
    const p = screenRequestPayload(parsed.request);
    expect(p.allowed_mentions).toEqual({ parse: [] });
    expect(p.content.replace(/`[^`\n]*`/g, '')).not.toMatch(/@|\*\*now\*\*/);
  });

  it('ignores a mention id that is not one', () => {
    const request = { program: 'Example', contact: 'a@b.co', contactMethod: 'email' as const };
    expect(screenRequestPayload(request, '@everyone')).toEqual(screenRequestPayload(request));
  });
});
