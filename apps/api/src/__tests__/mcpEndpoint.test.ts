import { afterEach, describe, expect, it, vi } from 'vitest';
const limiterKeys = vi.hoisted(() => [] as string[]);
/** Requests the limiter has already counted for a caller. */
const counted = vi.hoisted(() => ({ requests: 0 }));
vi.mock('../lib/redis.js', () => ({
  getRedis: () => ({
    get: async () => null,
    set: async () => 'OK',
    pipeline: () => {
      const p = {
        zremrangebyscore: (key: string) => (limiterKeys.push(key), p),
        zcard: () => p,
        zadd: () => p,
        expire: () => p,
        exec: async () => [
          [null, 0],
          [null, counted.requests],
          [null, 1],
          [null, 1],
        ],
      };
      return p;
    },
  }),
}));

import { createApp } from '../app.js';

// api.chainward.ai/mcp: the MCP server over Streamable HTTP, so agent
// marketplaces (Dolphin probes an ERC-8004 agent's MCP endpoint before listing
// it) and MCP clients can connect by URL instead of installing the npm package.
const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

async function rpc(body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
  const app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: null });
  const res = await app.request('/mcp', { method: 'POST', headers: { ...HEADERS, ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  // A stream answer carries the JSON-RPC message on a "data:" line.
  const payload = text.startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data: ')) ?? 'data: null').slice(6);
  return { status: res.status, json: JSON.parse(payload) };
}

describe('POST /mcp', () => {
  it('answers initialize as the chainward MCP server', async () => {
    const { status, json } = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '0' } },
    });
    expect(status).toBe(200);
    expect(json.result.serverInfo.name).toBe('chainward');
    expect(json.result.capabilities.tools).toBeDefined();
  });

  it('lists its tools without a session, as a marketplace probe does', async () => {
    const { status, json } = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    expect(status).toBe(200);
    const names = json.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(['check_counterparty', 'lookup_agent']));
  });

  // The API's own limit never sees a handshake or a tool list.
  it('stops one caller after 300 requests in a minute, and not at the 100 that one person may use', async () => {
    const list = (id: number) => rpc({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }, { 'cf-connecting-ip': '203.0.113.9' });
    try {
      counted.requests = 299;
      expect((await list(1)).status).toBe(200);
      counted.requests = 300;
      expect((await list(2)).status).toBe(429);
    } finally {
      counted.requests = 0;
    }
  });
});

// The tools called https://api.chainward.ai over the internet, so every hosted user
// counted as this server's one IP and shared its free checks.
describe('a hosted tool call', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is answered in-process and counted against the caller', async () => {
    const outside = vi.fn(() => Promise.reject(new Error('left the process')));
    vi.stubGlobal('fetch', outside);
    limiterKeys.length = 0;

    const { status, json } = await rpc(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_decodes', arguments: {} } },
      { 'cf-connecting-ip': '203.0.113.9' },
    );

    expect(status).toBe(200);
    expect(json.result.isError).toBeUndefined();
    expect(JSON.parse(json.result.content[0].text)[0]).toHaveProperty('slug');
    expect(outside).not.toHaveBeenCalled();
    expect(limiterKeys.length).toBeGreaterThan(0);
    expect(limiterKeys.every((k) => k.includes('203.0.113.9'))).toBe(true);
  });

  it.each(['GET', 'DELETE'])('%s answers 405: no stream to open, no session to end', async (method) => {
    const app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: null });
    const res = await app.request('/mcp', { method, headers: { accept: 'text/event-stream' } });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });

  it('sends a browser to the page that says how to add it, and nobody else', async () => {
    const app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: null });
    const get = (accept?: string) => app.request('/mcp', { headers: accept ? { accept } : {} });
    const page = await get('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
    expect(page.status).toBe(302);
    expect(page.headers.get('location')).toBe('https://chainward.ai/mcp');
    expect(page.headers.get('cache-control')).toBe('no-store');
    for (const accept of [undefined, '*/*', 'application/json, text/event-stream']) expect((await get(accept)).status).toBe(405);
  });
});
