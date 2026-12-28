import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import { summarize, toOtlp, traceQuery, traceRedis, traceRequests, traceWith, type Span } from '../lib/tracing.js';

const WALLET = '0x1111111111111111111111111111111111111111';
const KEY = 'provider-key-in-the-path';

function app(handler: () => unknown) {
  const hono = new Hono();
  hono.get('/livez', (c) => c.text('ok'));
  hono.use('*', traceRequests);
  hono.get('/api/risk/:address', async (c) => {
    await handler();
    return c.json({ ok: true });
  });
  hono.get('/api/broken', () => {
    throw new Error(`secret detail about ${WALLET}`);
  });
  return hono;
}

function collect(sample = 1): Span[] {
  const spans: Span[] = [];
  traceWith((s) => spans.push(s), sample);
  return spans;
}

afterEach(() => traceWith(null));

describe('tracing', () => {
  it('names a request by its pattern and keeps the wallet, the RPC key and the error to itself', async () => {
    const outside = createServer((_, res) => res.end('{}')).listen(0);
    const port = (outside.address() as AddressInfo).port;
    const spans = collect();
    const hono = app(async () => {
      const done = traceQuery(`select "hash" from "transactions" where "address" = '${WALLET}'`);
      await new Promise((r) => setTimeout(r, 5));
      done(false);
      await (await fetch(`http://localhost:${port}/v2/${KEY}?a=${WALLET}`, { method: 'POST', body: '{}' })).text();
    });
    expect((await hono.request(`/api/risk/${WALLET}?token=t0ps3cret`)).status).toBe(200);
    expect((await hono.request('/api/broken')).status).toBe(500);
    outside.close();

    expect(spans.map((s) => s.name)).toEqual(['select transactions', 'POST localhost', 'GET /api/risk/:address', 'GET /api/broken']);
    const [query, call, request, broken] = spans as [Span, Span, Span, Span];
    expect([query.parentSpanId, call.parentSpanId]).toEqual([request.spanId, request.spanId]);
    expect(new Set([query.traceId, call.traceId, request.traceId]).size).toBe(1);
    expect(query.end - query.start).toBeGreaterThan(3);
    expect(call.attributes).toEqual({ 'server.address': 'localhost', 'http.response.status_code': 200 });
    expect([request.failed, broken.failed]).toEqual([false, true]);
    const sent = JSON.stringify(toOtlp(spans, 'abc'));
    for (const secret of [WALLET, KEY, 't0ps3cret', 'secret detail']) expect(sent).not.toContain(secret);
  });

  it('leaves the probes, unsampled requests and work outside a request alone', async () => {
    const spans = collect(0);
    const hono = app(() => traceQuery('select 1')(false));
    await hono.request('/livez');
    await hono.request(`/api/risk/${WALLET}`);
    traceWith((s) => spans.push(s), 1);
    traceQuery('select 1')(false);
    expect(spans).toEqual([]);
  });

  it('does not mix up two requests that are served at the same time', async () => {
    const spans = collect();
    const hono = app(async () => {
      const done = traceQuery('select 1');
      await new Promise((r) => setTimeout(r, Math.random() * 10));
      done(false);
    });
    await Promise.all(Array.from({ length: 20 }, () => hono.request(`/api/risk/${WALLET}`)));
    const requests = new Map(spans.filter((s) => s.kind === 2).map((s) => [s.traceId, s.spanId]));
    expect(requests.size).toBe(20);
    for (const s of spans.filter((x) => x.kind === 3)) expect(s.parentSpanId).toBe(requests.get(s.traceId));
  });

  it('times a Redis command by its name only, and passes its answer and its error on', async () => {
    const spans = collect();
    const redis = traceRedis({
      sendCommand: (command: { promise: Promise<unknown> }) => command.promise,
    } as never) as unknown as { sendCommand(c: object): Promise<unknown> };
    let answer: unknown;
    let error: unknown;
    await app(async () => {
      answer = await redis.sendCommand({ name: 'get', args: [WALLET], promise: Promise.resolve('v') });
      error = await redis.sendCommand({ name: 'incr', promise: Promise.reject(new Error('down')) }).catch((e: Error) => e.message);
    }).request(`/api/risk/${WALLET}`);
    expect([answer, error]).toEqual(['v', 'down']);
    expect(spans.map((s) => [s.name, s.failed])).toEqual([['redis get', false], ['redis incr', true], ['GET /api/risk/:address', false]]);
  });

  it.each([
    ['select "id" from "agent_registry" where "id" = $1', 'select agent_registry'],
    ['insert into "public"."alerts" ("a") values ($1)', 'insert alerts'],
    ['update "agent_registry" set "label" = $1', 'update agent_registry'],
    ['WITH recent AS (SELECT 1 FROM transactions) SELECT * FROM recent', 'with transactions'],
    ["SELECT time_bucket('1h', time) FROM balance_snapshots", 'select balance_snapshots'],
    ['select 1', 'select'],
  ])('sums up %s', (statement, summary) => expect(summarize(statement)).toBe(summary));
});
