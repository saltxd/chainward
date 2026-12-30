import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBlockRangeCapMessage, jsonRpcResult } from '../src/data-fetch.js';
import { isRangeLimitError } from '../src/rpc-fixtures.js';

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

  it('reads a 429 that names a block-range cap as a range to split: thrown at once, in the provider\'s words', async () => {
    // Sentio's public BSC RPC, 2026-12-02: 1,001 blocks answers HTTP 429 with this body. Waiting does not help.
    const capped = () => new Response(JSON.stringify({ code: 8, message: 'public eth_getLogs is limited to 1000 blocks' }), { status: 429 });
    const fetchMock = vi.fn().mockImplementation(async () => capped());
    vi.stubGlobal('fetch', fetchMock);
    const err = (await jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000).catch((e: Error) => e)) as Error;
    expect(err.message).toBe('eth_getLogs: public eth_getLogs is limited to 1000 blocks');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The log scanners split on this message; they wait on a throttle.
    expect(isRangeLimitError(err.message)).toBe(true);
    expect(/rate|429|too many requests|capacity/i.test(err.message)).toBe(false);
  });

  it('reads the cap a node puts in the error data, and leaves revert data out', async () => {
    // Tenderly's Base node, 2026-12-29.
    const answer = (error: object) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error }), { status: 200 })));
    const message = async () => ((await jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000).catch((e: Error) => e)) as Error).message;
    answer({ code: -32602, message: 'invalid params', data: 'Query returned more than 20000 results. Try with this block range [0x49172e8, 0x491847b].' });
    const said = await message();
    expect(said).toContain('more than 20000 results');
    expect(isRangeLimitError(said)).toBe(true);
    answer({ code: 3, message: 'execution reverted', data: '0x08c379a0' });
    expect(await message()).toBe('eth_getLogs: execution reverted');
    answer({ code: -32000, message: 'odd', data: { nested: true } });
    expect(await message()).toBe('eth_getLogs: odd');
  });

  it('does the same for a JSON-RPC 429 whose message names a range cap', async () => {
    const capped = () =>
      new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'eth_getLogs is limited to 0 - 50 blocks range' } }), { status: 200 });
    const fetchMock = vi.fn().mockImplementation(async () => capped());
    vi.stubGlobal('fetch', fetchMock);
    await expect(jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000)).rejects.toThrow('eth_getLogs: eth_getLogs is limited to 0 - 50 blocks range');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still retries a 429 whose body is an error page, whatever words the page contains', async () => {
    vi.useFakeTimers();
    // A proxy's rate-limit page: its CSS says "block" and its text says "limited to".
    const page = () =>
      new Response('<html><style>.b{display: block}</style><body>Requests are limited to 10 a second.</body></html>', { status: 429 });
    const fetchMock = vi.fn().mockImplementation(async () => page());
    vi.stubGlobal('fetch', fetchMock);
    const settled = jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000).catch((e: Error) => e);
    await vi.runAllTimersAsync();
    expect(((await settled) as Error).message).toBe('eth_getLogs: 429');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('reads a range cap sent as short plain text', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('exceed maximum block range: 5000', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    const err = (await jsonRpcResult('https://rpc.test', 'eth_getLogs', [], 5_000).catch((e: Error) => e)) as Error;
    expect(err.message).toBe('eth_getLogs: exceed maximum block range: 5000');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry other errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('bad gateway', { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(jsonRpcResult('https://rpc.test', 'eth_call', [], 5_000)).rejects.toThrow('eth_call: 502');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('isBlockRangeCapMessage', () => {
  it('knows the range caps public BSC endpoints answered with on 2026-12-02', () => {
    for (const text of [
      'public eth_getLogs is limited to 1000 blocks', // rpc.sentio.xyz/bsc (HTTP 429)
      'exceed maximum block range 5000', // public-bsc.nownodes.io
      'ranges over 100 blocks are not supported on free plan', // bsc.drpc.org
      'eth_getLogs is limited to 0 - 50 blocks range', // 1rpc.io/bnb
      'Under the Free tier plan, you can make eth_getLogs requests with up to a 10 block range.', // Alchemy free tier
    ]) {
      expect(isBlockRangeCapMessage(text), text).toBe(true);
    }
  });
  it('does not take a throttle for a range cap', () => {
    for (const text of [
      'rate limited',
      'compute units exceeded',
      'limit exceeded', // bsc-dataseed.bnbchain.org
      'Too Many Requests',
      'Your app has exceeded its compute units per second capacity',
      '',
    ]) {
      expect(isBlockRangeCapMessage(text), text).toBe(false);
    }
  });
});
