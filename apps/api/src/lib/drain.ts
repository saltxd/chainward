import type { Server } from 'node:http';

let draining = false;
/** True once this process is on its way out: a request that would wait for something should answer now. */
export const isDraining = () => draining;

/**
 * Stop taking connections and let the requests already open finish.
 *
 * Kubernetes sends SIGTERM on every deploy. Without this the process was killed
 * with requests still open, so a visitor's form could be cut off mid-send.
 * Keep-alive connections never close by themselves, so idle ones are swept until
 * the server is empty. Resolves false when `limitMs` ran out first.
 */
export function drain(server: Server, limitMs: number): Promise<boolean> {
  draining = true;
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
