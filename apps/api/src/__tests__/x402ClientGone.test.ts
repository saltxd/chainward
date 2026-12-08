import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import { encodePaymentResponseHeader } from '@x402/core/http';

const warn = vi.hoisted(() => vi.fn());
vi.mock('../lib/logger.js', () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));
vi.mock('../lib/redis.js', () => ({ getRedis: () => ({}) }));
vi.mock('../lib/db.js', () => ({ getDb: () => ({}) }));

import { x402NoteChargedGoneClient } from '../middleware/x402ClientGone.js';
import { x402PublicUrl } from '../lib/x402.js';

const CHARGED_GONE = 'x402: charged, but the buyer had disconnected before the answer was sent';
const TX = `0x${'ab'.repeat(32)}`;
const PAYER = '0x1111111111111111111111111111111111111111';

// The log relies on the server adapter aborting the request's signal when the
// connection closes before the response is written, and on that signal surviving
// x402PublicUrl's rebuilt request. This runs the real adapter over a real socket
// with the production middleware order, so an adapter upgrade that drops the
// behaviour fails here and not silently in production.
describe('x402NoteChargedGoneClient behind the Node server adapter', () => {
  let server: ServerType | undefined;
  beforeEach(() => warn.mockReset());
  afterEach(() => {
    server?.close();
    server = undefined;
  });

  /** The paid-path order: the note, the public URL, a stand-in for the payment middleware, the handler. */
  function listen(handler: (signal: AbortSignal) => Promise<void>) {
    let finished!: () => void;
    const requestFinished = new Promise<void>((r) => (finished = r));
    const app = new Hono();
    app.use('/check', async (_c, next) => {
      await next();
      finished();
    });
    app.use('/check', x402NoteChargedGoneClient);
    app.use('/check', x402PublicUrl);
    app.use('/check', async (c, next) => {
      await next();
      // As the payment middleware does after a settlement: a new response carrying the receipt.
      const settled = new Response(c.res.body, c.res);
      settled.headers.set('PAYMENT-RESPONSE', encodePaymentResponseHeader({ success: true, transaction: TX, network: 'eip155:8453', payer: PAYER }));
      c.res = undefined;
      c.res = settled;
    });
    app.get('/check', async (c) => {
      await handler(c.req.raw.signal);
      return c.json({ ok: true });
    });
    return new Promise<{ port: number; requestFinished: Promise<void> }>((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) => resolve({ port: info.port, requestFinished }));
    });
  }

  it('logs the settlement when the buyer closed the connection while the handler ran', async () => {
    let started!: () => void;
    const handlerStarted = new Promise<void>((r) => (started = r));
    // The handler finishes only once the adapter has reported the closed connection.
    const { port, requestFinished } = await listen(
      (signal) =>
        new Promise<void>((done) => {
          signal.addEventListener('abort', () => done(), { once: true });
          started();
        }),
    );
    const req = http.get({ host: '127.0.0.1', port, path: '/check?address=0xabc' });
    req.on('error', () => undefined);
    await handlerStarted;
    req.destroy();
    await requestFinished;
    expect(warn.mock.calls).toEqual([[{ path: '/check?address=0xabc', tx: TX, payer: PAYER, network: 'eip155:8453' }, CHARGED_GONE]]);
  });

  it('logs nothing when the buyer is still connected, and the answer arrives', async () => {
    const { port, requestFinished } = await listen(async () => undefined);
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path: '/check?address=0xabc' }, (res) => {
          let text = '';
          res.on('data', (d: Buffer) => (text += d.toString()));
          res.on('end', () => resolve(`${res.statusCode} ${res.headers['payment-response'] ? 'receipt' : 'no receipt'} ${text}`));
        })
        .on('error', reject);
    });
    await requestFinished;
    expect(body).toBe('200 receipt {"ok":true}');
    expect(warn).not.toHaveBeenCalled();
  });

  it('logs nothing for a refused answer, even one that carries a receipt', async () => {
    const app = new Hono();
    app.use('/check', x402NoteChargedGoneClient);
    app.get('/check', (c) => {
      c.header('PAYMENT-RESPONSE', encodePaymentResponseHeader({ success: true, transaction: TX, network: 'eip155:8453', payer: PAYER }));
      return c.json({ ok: false }, 409);
    });
    const client = new AbortController();
    client.abort();
    const res = await app.request('/check', { signal: client.signal });
    expect(res.status).toBe(409);
    expect(warn).not.toHaveBeenCalled();
  });
});
