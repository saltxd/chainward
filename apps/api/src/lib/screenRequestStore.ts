// Our own copy of what visitors ask for. The message to the ops channel is how we hear
// of a request; this is what is left when that message is missed or never arrives.
import { and, count, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { screenRequests } from '@chainward/db';
import { getDb } from './db.js';
import { logger } from './logger.js';
import type { ScreenRequest } from './screenRequest.js';

/** A visitor doesn't wait longer than this for our copy. */
const PATIENCE_MS = 3_000;
/** A request this young may still be on its way to the ops channel. */
const ON_ITS_WAY = sql`now() - interval '1 minute'`;
/** A contact is personal data. */
const KEPT_FOR = sql`now() - interval '1 year'`;

export interface Kept {
  id: number;
  /** Earlier requests the ops channel never took. */
  missed: number;
}

/** The database may be slow or down: that must not cost us the request. The error's text can hold the row, so only its name is logged. */
async function orNull<T>(what: string, work: () => Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('late')), PATIENCE_MS);
  });
  try {
    return await Promise.race([work(), late]);
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : 'unknown' }, `screen request: ${what}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Saves a request before anybody is told. Null when that failed. */
export async function keepScreenRequest(request: ScreenRequest): Promise<Kept | null> {
  const { program, contact, contactMethod, about } = request;
  const rows = await orNull('not saved', () =>
    getDb()
      .insert(screenRequests)
      .values({ program, contact, contactMethod, about: about ?? null })
      .returning({ id: screenRequests.id }),
  );
  const id = rows?.[0]?.id;
  if (id === undefined) return null;
  const earlier = await orNull('earlier ones not looked up', async () => {
    await getDb().delete(screenRequests).where(lt(screenRequests.createdAt, KEPT_FOR));
    return getDb()
      .select({ n: count() })
      .from(screenRequests)
      .where(and(isNull(screenRequests.toldAt), lt(screenRequests.createdAt, ON_ITS_WAY)));
  });
  return { id, missed: earlier?.[0]?.n ?? 0 };
}

/** The ops channel took it, and with it the word that earlier ones were missed. */
export async function markScreenRequestTold({ id }: Kept): Promise<void> {
  await orNull('not marked as told', () =>
    getDb()
      .update(screenRequests)
      .set({ toldAt: sql`now()` })
      .where(and(isNull(screenRequests.toldAt), or(eq(screenRequests.id, id), lt(screenRequests.createdAt, ON_ITS_WAY)))),
  );
}
