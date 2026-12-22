import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import diagnosticsChannel from 'node:diagnostics_channel';
import type { MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import type { Redis } from 'ioredis';

/**
 * Where a request spends its time: one span for the request, one for each database query, Redis command and call to an
 * outside service it makes, sent as OTLP (OpenTelemetry's format) to a collector. Off unless TRACING_ENDPOINT is set; then
 * nothing below wraps, subscribes or sends.
 *
 * What a span may say is a short list on purpose. Customers ask about wallets, and our RPC addresses carry the
 * provider's key in their path, so a span never holds a URL, a path as it was asked for, a query, a parameter, a header or
 * an error's text. It holds the route's pattern (/api/risk/:address), a verb and a table, a command's name, a host.
 *
 * Not the OpenTelemetry SDK: drizzle-orm names @opentelemetry/api as an optional peer, so adding it here gives this app a
 * second copy of drizzle-orm beside packages/db's, and the two do not accept each other's queries.
 */
const SERVER = 2;
const CLIENT = 3;
const MOST_WAITING = 2048;
const SEND_EVERY_MS = 5000;

type Attributes = Record<string, string | number>;

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  start: number;
  end: number;
  attributes: Attributes;
  failed: boolean;
}

export interface TracingOptions {
  endpoint: string | undefined;
  /** Share of requests that are traced, 0 to 1. */
  sample: number;
  version: string | undefined;
}

const active = new AsyncLocalStorage<Span>();
let keep: ((span: Span) => void) | null = null;
let share = 0;

const now = () => performance.timeOrigin + performance.now();

function begin(name: string, kind: number, attributes: Attributes, parent?: Span): Span {
  return {
    traceId: parent?.traceId ?? randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    parentSpanId: parent?.spanId,
    name,
    kind,
    start: now(),
    end: 0,
    attributes,
    failed: false,
  };
}

function finish(span: Span, failed: boolean): void {
  if (span.end) return;
  span.end = now();
  span.failed = failed;
  keep?.(span);
}

/** A child of the request that is being served, or nothing: work outside a traced request leaves no spans. */
function child(name: string, attributes: Attributes): Span | null {
  const parent = active.getStore();
  return parent && keep ? begin(name, CLIENT, attributes, parent) : null;
}

export function startTracing({ endpoint, sample, version }: TracingOptions): boolean {
  if (!endpoint) return false;
  const waiting: Span[] = [];
  let sending = false;
  // Full, or the collector is away: spans are thrown away. A request never waits for its trace.
  const send = async () => {
    if (sending || waiting.length === 0) return;
    sending = true;
    try {
      const body = JSON.stringify(toOtlp(waiting.splice(0), version));
      const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(3000) });
      await res.body?.cancel();
    } catch {
      // Nothing to do and nobody to tell: the collector's own monitoring says that it is down.
    } finally {
      sending = false;
    }
  };
  setInterval(() => void send(), SEND_EVERY_MS).unref();
  traceWith((span) => waiting.length < MOST_WAITING && waiting.push(span), sample);
  return true;
}

/** The second half of startTracing, on its own so a test can keep the spans. null switches it off again. */
export function traceWith(take: ((span: Span) => void) | null, sample = 1): void {
  if (take && !keep) watchOutsideCalls();
  keep = take;
  share = sample;
}

export function toOtlp(spans: Span[], version: string | undefined) {
  const attributes = (all: Attributes) =>
    Object.entries(all).map(([key, value]) => ({ key, value: typeof value === 'number' ? { intValue: String(value) } : { stringValue: value } }));
  const nanos = (ms: number) => String(BigInt(Math.round(ms * 1000)) * 1000n);
  return {
    resourceSpans: [
      {
        resource: { attributes: attributes({ 'service.name': 'chainward-api', ...(version ? { 'service.version': version } : {}) }) },
        scopeSpans: [
          {
            scope: { name: 'chainward-api' },
            spans: spans.map((s) => ({
              traceId: s.traceId,
              spanId: s.spanId,
              ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
              name: s.name,
              kind: s.kind,
              startTimeUnixNano: nanos(s.start),
              endTimeUnixNano: nanos(s.end),
              attributes: attributes(s.attributes),
              status: s.failed ? { code: 2 } : {},
            })),
          },
        ],
      },
    ],
  };
}

/** One span per request, named by its route's pattern. Register it after the liveness probes. */
export const traceRequests: MiddlewareHandler = async (c, next) => {
  // Always a trace of our own: what a caller sends as traceparent is a stranger's word.
  if (!keep || Math.random() >= share || active.getStore()) return next();
  const span = begin(c.req.method, SERVER, { 'http.request.method': c.req.method });
  let failed = true;
  try {
    await active.run(span, next);
    failed = c.res.status >= 500;
    span.attributes['http.response.status_code'] = c.res.status;
  } finally {
    const route = routePath(c, -1);
    span.name = `${c.req.method} ${route}`;
    span.attributes['http.route'] = route;
    finish(span, failed);
  }
};

/** "select transactions": enough to find the query, and nothing that was asked about. */
export function summarize(statement: string): string {
  const verb = /^\s*(\w+)/.exec(statement)?.[1]?.toLowerCase() ?? 'query';
  const table = (verb === 'update' ? /^\s*update\s+(?:"?\w+"?\.)?"?(\w+)"?/i : /\b(?:from|into)\s+(?:only\s+)?(?:"?\w+"?\.)?"?([a-z_]\w*)"?/i).exec(statement)?.[1];
  return table ? `${verb} ${table}` : verb;
}

/** For createDb: called when a query starts, returns what to call when it is done. */
export function traceQuery(statement: string): (failed: boolean) => void {
  const span = child('', { 'db.system.name': 'postgresql' });
  if (!span) return () => {};
  span.name = span.attributes['db.query.summary'] = summarize(statement);
  return (failed) => finish(span, failed);
}

export function traceRedis(redis: Redis): Redis {
  if (!keep) return redis;
  const send = redis.sendCommand.bind(redis);
  redis.sendCommand = ((...args: Parameters<typeof send>) => {
    const { name, promise } = args[0];
    const span = child(`redis ${name}`, { 'db.system.name': 'redis', 'db.operation.name': name });
    if (span)
      promise.then(
        () => finish(span, false),
        () => finish(span, true),
      );
    return send(...args);
  }) as typeof redis.sendCommand;
  return redis;
}

interface OutsideCall {
  request: { origin?: unknown; method?: string };
  response?: { statusCode?: number };
}

/** fetch() announces every request it makes on these channels, so nothing has to be patched. Only the host is read. */
let watching = false;
function watchOutsideCalls(): void {
  if (watching) return;
  watching = true;
  const spans = new WeakMap<object, Span>();
  const listen = (name: string, take: (message: OutsideCall) => void) =>
    diagnosticsChannel.subscribe(`undici:request:${name}`, (message) => {
      try {
        take(message as OutsideCall);
      } catch {
        // A span is never worth a failed request.
      }
    });
  listen('create', ({ request }) => {
    const host = new URL(String(request.origin)).hostname;
    const span = child(`${request.method ?? 'GET'} ${host}`, { 'server.address': host });
    if (span) spans.set(request, span);
  });
  listen('headers', ({ request, response }) => {
    const span = spans.get(request);
    if (span && response?.statusCode) span.attributes['http.response.status_code'] = response.statusCode;
  });
  const end = (failed: boolean) => (message: OutsideCall) => {
    const span = spans.get(message.request);
    if (span) finish(span, failed);
  };
  listen('trailers', end(false));
  listen('error', end(true));
}
