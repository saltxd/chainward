import { describe, expect, it } from 'vitest';
import type { Database } from '@chainward/db';
import type IORedis from 'ioredis';
import { limit } from '../limit.js';
import { ObservatoryService } from '../observatoryService.js';

const tick = () => new Promise((r) => setTimeout(r, 1));

describe('limit', () => {
  it('runs no more than its number at once, in order, and all of them', async () => {
    const run = limit(2);
    let now = 0;
    let most = 0;
    const started: number[] = [];
    const answers = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        run(async () => {
          started.push(i);
          most = Math.max(most, ++now);
          await tick();
          now--;
          return i;
        }),
      ),
    );
    expect(most).toBe(2);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(answers).toEqual(started);
  });

  it('gives the place back when a job fails', async () => {
    const run = limit(1);
    const failing = Array.from({ length: 3 }, () => run(async () => { throw new Error('no'); }));
    expect((await Promise.allSettled(failing)).every((r) => r.status === 'rejected')).toBe(true);
    await expect(run(async () => 'next')).resolves.toBe('next');
  });
});

/** A database that answers after a moment, and counts how many agent pages it is asked for at once. */
function slowDb(fail = false) {
  const seen = { slugQueries: 0, open: 0, most: 0 };
  const db = {
    execute: async () => {
      seen.slugQueries++;
      seen.most = Math.max(seen.most, ++seen.open);
      await tick();
      seen.open--;
      if (fail) throw new Error('database is starting up');
      return []; // no such agent: the page ends after this one query
    },
  };
  return { db: db as unknown as Database, seen };
}
const noCache = { get: async () => null, setex: async () => 'OK' } as unknown as IORedis;

describe('agent pages', () => {
  it('computes a page once for everyone who asks at the same moment', async () => {
    const { db, seen } = slowDb();
    const service = new ObservatoryService(db, noCache);
    await Promise.all([service.getAgentDetail('a'), service.getAgentDetail('a'), service.getAgentDetail('a')]);
    expect(seen.slugQueries).toBe(1);
    await service.getAgentDetail('a');
    expect(seen.slugQueries).toBe(2);
  });

  it('works through a crawler’s burst two pages at a time', async () => {
    const { db, seen } = slowDb();
    const service = new ObservatoryService(db, noCache);
    await Promise.all(Array.from({ length: 40 }, (_, i) => service.getAgentDetail(`agent-${i}`)));
    expect(seen).toMatchObject({ slugQueries: 40, most: 2 });
  });

  it('asks again after a failure instead of keeping it', async () => {
    const { db, seen } = slowDb(true);
    const service = new ObservatoryService(db, noCache);
    const both = await Promise.allSettled([service.getAgentDetail('a'), service.getAgentDetail('a')]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(service.getAgentDetail('a')).rejects.toThrow('starting up');
    expect(seen.slugQueries).toBe(2);
  });
});
