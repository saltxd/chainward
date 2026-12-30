import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Database } from '@chainward/db';

const TEST_DB_URL = process.env.TEST_DB_URL;
const MIGRATION = readFileSync(new URL('../../../../packages/db/src/migrations/0029_screen_requests.sql', import.meta.url), 'utf8');

const held = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../lib/db.js', () => ({ getDb: () => held.db }));
const logged = vi.hoisted(() => vi.fn());
vi.mock('../lib/logger.js', () => ({ logger: { error: logged, info: logged, warn: logged } }));

const { keepScreenRequest, markScreenRequestTold } = await import('../lib/screenRequestStore.js');

const asked = { program: 'Example Points', contact: 'ops@example.org', contactMethod: 'email' as const };

describe.skipIf(!TEST_DB_URL)('screen_requests', () => {
  const name = `screen_requests_${Date.now()}_${process.pid}`;
  let admin: Database;
  let db: Database;
  const rows = async () => (await db.execute(sql`SELECT * FROM screen_requests ORDER BY id`)) as unknown as Record<string, unknown>[];
  const age = (id: number, ago: string) => db.execute(sql`UPDATE screen_requests SET created_at = now() - ${ago}::interval WHERE id = ${id}`);

  beforeAll(async () => {
    admin = createDb(TEST_DB_URL!);
    await admin.execute(sql.raw(`CREATE DATABASE ${name}`));
    const url = new URL(TEST_DB_URL!);
    url.pathname = `/${name}`;
    held.db = db = createDb(url.toString());
    await db.execute(sql.raw(MIGRATION));
    await db.execute(sql.raw(MIGRATION)); // the runner may run it twice
  });
  afterAll(async () => {
    await db.$client.end();
    await admin.execute(sql.raw(`DROP DATABASE ${name}`));
    await admin.$client.end();
  });
  beforeEach(async () => {
    logged.mockReset();
    await db.execute(sql`TRUNCATE screen_requests`);
  });

  it('keeps what was asked, and when the ops channel took it', async () => {
    const kept = await keepScreenRequest({ ...asked, about: 'watch' });
    expect(kept).toEqual({ id: expect.any(Number), missed: 0 });
    expect(await rows()).toMatchObject([{ program: 'Example Points', contact: 'ops@example.org', contact_method: 'email', about: 'watch', told_at: null }]);
    await markScreenRequestTold(kept!);
    expect((await rows())[0]!.told_at).not.toBeNull();
  });

  it('counts the ones nobody was told about, once', async () => {
    const lost = await keepScreenRequest(asked);
    await age(lost!.id, '2 hours');
    const next = await keepScreenRequest(asked);
    expect(next!.missed).toBe(1);
    await markScreenRequestTold(next!);
    expect((await rows()).every((r) => r.told_at !== null)).toBe(true);
    expect((await keepScreenRequest(asked))!.missed).toBe(0);
  });

  it('leaves alone one that is still on its way', async () => {
    await keepScreenRequest(asked);
    const next = await keepScreenRequest(asked);
    expect(next!.missed).toBe(0);
    await markScreenRequestTold(next!);
    expect((await rows()).map((r) => r.told_at !== null)).toEqual([false, true]);
  });

  it('drops a contact after a year', async () => {
    const old = await keepScreenRequest({ ...asked, program: 'Old' });
    await age(old!.id, '366 days');
    const younger = await keepScreenRequest({ ...asked, program: 'Younger' });
    await age(younger!.id, '300 days');
    await keepScreenRequest({ ...asked, program: 'New' });
    expect((await rows()).map((r) => r.program)).toEqual(['Younger', 'New']);
  });
});

describe('a database that is no help', () => {
  const broken = (work: () => Promise<never>) => ({ insert: () => ({ values: () => ({ returning: work }) }) });

  it('answers null when it fails, and logs nothing a visitor typed', async () => {
    const before = held.db;
    held.db = broken(async () => Promise.reject(new Error('insert failed: ops@example.org')));
    expect(await keepScreenRequest(asked)).toBeNull();
    held.db = before;
    expect(JSON.stringify(logged.mock.calls)).toContain('not saved');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('example.org');
  });

  it('answers null when it hangs, after three seconds', async () => {
    const before = held.db;
    held.db = broken(() => new Promise<never>(() => {}));
    vi.useFakeTimers();
    const answer = keepScreenRequest(asked);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await answer).toBeNull();
    vi.useRealTimers();
    held.db = before;
  });
});
