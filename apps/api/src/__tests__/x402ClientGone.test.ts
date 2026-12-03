import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';

vi.mock('../lib/logger.js', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { x402NoSettleForGoneClient } from '../middleware/x402ClientGone.js';

// The middleware relies on the server adapter aborting the request's signal when
// the connection closes before the response is written. This runs the real
// adapter over a real socket, so an adapter upgrade that drops that behaviour
// fails here and not silently in production.
describe('x402NoSettleForGoneClient behind the Node server adapter', () => {
  let server: ServerType | undefined;
  afterEach(() => {
    server?.close();
    server = undefined;
  });

  /** An app whose outer middleware records the status the payment middleware would see. */
  function listen(handler: (signal: AbortSignal) => Promise<void>) {
    let seen!: (status: number) => void;
    const statusSeen = new Promise<number>((r) => (seen = r));
    const app = new Hono();
    app.use('/check', async (c, next) => {
      await next();
      seen(c.res.status);
    });
    app.use('/check', x402NoSettleForGoneClient);
    app.get('/check', async (c) => {
      await handler(c.req.raw.signal);
      return c.json({ ok: true });
    });
    return new Promise<{ port: number; statusSeen: Promise<number> }>((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) => resolve({ port: info.port, statusSeen }));
    });
  }

  it('turns the answer into a 499 when the buyer closed the connection while the handler ran', async () => {
    let started!: () => void;
    const handlerStarted = new Promise<void>((r) => (started = r));
    // The handler finishes only once the adapter has reported the closed connection.
    const { port, statusSeen } = await listen(
      (signal) =>
        new Promise<void>((done) => {
          signal.addEventListener('abort', () => done(), { once: true });
          started();
        }),
    );
    const req = http.get({ host: '127.0.0.1', port, path: '/check' });
    req.on('error', () => undefined);
    await handlerStarted;
    req.destroy();
    expect(await statusSeen).toBe(499);
  });

  it('leaves the answer alone when the buyer is still connected', async () => {
    const { port, statusSeen } = await listen(async () => undefined);
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path: '/check' }, (res) => {
          let text = '';
          res.on('data', (d: Buffer) => (text += d.toString()));
          res.on('end', () => resolve(`${res.statusCode} ${text}`));
        })
        .on('error', reject);
    });
    expect(await statusSeen).toBe(200);
    expect(body).toBe('200 {"ok":true}');
  });
});
