import type { Server } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * The Cloudflare tunnel (and Traefik) keep a quiet connection for 90 s and use it again.
 * Node hangs up after 5 s by default, sometimes just as a request is on its way: a 502 for
 * the caller. Whoever waits longer never hangs up first.
 */
export const KEEP_ALIVE_MS = 95_000;

let draining = false;
/** True once this process is on its way out: a request that would wait for something should answer now. */
export const isDraining = () => draining;

/**
 * Stop taking connections and let the requests already open finish.
 *
 * Kubernetes sends SIGTERM on every deploy. Without this the process was killed
 * with requests still open, so a visitor's form could be cut off mid-send.
 *
 * First comes a farewell of `farewellMs`: everything is still answered, and every
 * answer says `Connection: close`, so whoever reuses connections lets go of them
 * between two requests. Closing them from here at once cut off a request that was
 * already on its way (login smoke of 2026-12-31, 3 ms after SIGTERM).
 *
 * Keep-alive connections never close by themselves, so idle ones are then swept until
 * the server is empty. Resolves false when `limitMs` ran out first.
 */
export async function drain(server: Server, limitMs: number, farewellMs = 0): Promise<boolean> {
  draining = true;
  if (farewellMs > 0) {
    server.prependListener('request', (_req, res) => res.setHeader('Connection', 'close'));
    await sleep(farewellMs);
  }
  return new Promise((resolve) => {
    const sweep = setInterval(() => server.closeIdleConnections(), 100);
    const finish = (clean: boolean) => {
      clearInterval(sweep);
      clearTimeout(limit);
      resolve(clean);
    };
    const limit = setTimeout(() => finish(false), limitMs);
    server.close(() => finish(true));
    server.closeIdleConnections();
  });
}
