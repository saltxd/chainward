/**
 * Runs at most `max` jobs at once; the rest wait their turn, first come first served.
 * Per process: two API pods with a limit of 2 run at most 4 between them.
 */
export function limit(max: number) {
  let running = 0;
  const waiting: Array<() => void> = [];

  return async function run<T>(job: () => Promise<T>): Promise<T> {
    // A finished job hands its place to the next in line, so `running` only grows for a free place.
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/**
 * The pages about one agent. A crawler asks for dozens in the same minute, and every new
 * database connection first loads the details of all 91 daily chunks of `transactions`: about
 * 1 s of CPU, and 30 MB it keeps while open. With no limit, 27 to 67 such pages in a minute ran
 * Postgres out of memory four times (2026-12-20 to 12-25). Two at a time reuse a few warm connections.
 */
export const agentPages = limit(2);
