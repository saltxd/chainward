import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index';

/** Called when a query starts with its statement; returns what to call when it is done. */
export type QueryObserver = (statement: string) => (failed: boolean) => void;

export function createDb(connectionString: string, observe?: QueryObserver) {
  const client = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  if (observe) observeQueries(client, observe);

  return drizzle(client, { schema });
}

/**
 * Drizzle sends every query outside a transaction through `unsafe`. The query runs when it is first awaited, so that is
 * where its time starts.
 */
function observeQueries(client: postgres.Sql, observe: QueryObserver): void {
  const unsafe = client.unsafe.bind(client);
  client.unsafe = ((...args: Parameters<typeof unsafe>) => {
    const query = unsafe(...args);
    const then = query.then.bind(query);
    let done: ((failed: boolean) => void) | undefined;
    query.then = ((ok: Parameters<typeof then>[0], bad: Parameters<typeof then>[1]) => {
      if (done) return then(ok, bad);
      done = observe(args[0]);
      const finished = done;
      return then(
        (rows) => {
          finished(false);
          return ok ? ok(rows) : rows;
        },
        (error) => {
          finished(true);
          if (bad) return bad(error);
          throw error;
        },
      );
    }) as typeof query.then;
    return query;
  }) as typeof client.unsafe;
}

export type Database = ReturnType<typeof createDb>;

export * from './schema/index';
