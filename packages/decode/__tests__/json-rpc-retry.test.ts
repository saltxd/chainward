import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonRpcResult } from '../src/data-fetch.js';

const ok = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
const limited = () => new Response('rate limited', { status: 429 });
const rpcLimited = () =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'compute units exceeded' } }), { status: 200 });

describe('jsonRpcResult on a rate limit', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retries an HTTP 429 and returns the result once the provider answers', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(limited()).mockResolvedValueOnce(rpcLimited()).mockResolvedValueOnce(ok('0x10'));
    vi.stubGlobal('fetch', fetchMock);
    const pending = jsonRpcResult<string>('https://rpc.test', 'eth_getLogs', [], 5_000);
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toBe('0x10');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws "<method>: 429" after two retries, which the API answers as a 503 (not charged)', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => limited());
    vi.stubGlobal('fetch', fetchMock);
    const pending = jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000);
    const settled = pending.catch((e: Error) => e);
    await vi.runAllTimersAsync();
    expect(((await settled) as Error).message).toBe('eth_getLogs: 429');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws "<method>: 429" for a JSON-RPC 429 too, not the provider wording', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => rpcLimited());
    vi.stubGlobal('fetch', fetchMock);
    const pending = jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000);
    const settled = pending.catch((e: Error) => e);
    await vi.runAllTimersAsync();
    expect(((await settled) as Error).message).toBe('eth_getLogs: 429');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry other errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('bad gateway', { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(jsonRpcResult('https://rpc.test', 'eth_call', [], 5_000)).rejects.toThrow('eth_call: 502');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
