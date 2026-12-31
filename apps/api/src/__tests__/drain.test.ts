import { Agent, createServer, get, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { drain, isDraining } from '../lib/drain.js';

let server: Server | undefined;
afterEach(() => server?.closeAllConnections());

/** A server that answers after `ms`, and the promise that a request reached it. */
async function slowServer(ms: number): Promise<{ port: number; reached: Promise<void> }> {
  let arrived = () => {};
  const reached = new Promise<void>((resolve) => (arrived = resolve));
  server = createServer((_req, res) => {
    arrived();
    setTimeout(() => res.end('done'), ms);
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, reached };
}

function ask(port: number, agent?: Agent): Promise<string> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, agent }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });
}

describe('drain', () => {
  it('lets an open request finish, then refuses new ones', async () => {
    const { port, reached } = await slowServer(300);
    const open = ask(port, new Agent({ keepAlive: true }));
    await reached;
    expect(isDraining()).toBe(false);
    const drained = drain(server!, 5_000);
    // What waits for something else can now answer instead.
    expect(isDraining()).toBe(true);
    await expect(open).resolves.toBe('done');
    await expect(drained).resolves.toBe(true);
    await expect(ask(port)).rejects.toThrow(/ECONNREFUSED/);
  });

  it('does not wait for a connection that is only being kept alive', async () => {
    const { port } = await slowServer(0);
    await ask(port, new Agent({ keepAlive: true }));
    const started = Date.now();
    await expect(drain(server!, 5_000)).resolves.toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('gives up at the limit', async () => {
    const { port, reached } = await slowServer(2_000);
    ask(port).catch(() => {});
    await reached;
    await expect(drain(server!, 100)).resolves.toBe(false);
  });
});
