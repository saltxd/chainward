import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, toHex } from 'viem';

// The board builder against a fake BNB Chain (logs and headers through the
// injected rpcCall), an in-memory Redis and an injected funding graph. No
// network. The check's verdict rules are hire-check.ts's; only the wiring,
// caching and incremental scans are under test here.
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const redisRef = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => redisRef.current }));
const queue = vi.hoisted(() => ({
  add: vi.fn(async (..._args: unknown[]) => ({})),
  getJobSchedulers: vi.fn(async () => [{ key: 'old-repeat' }]),
  removeJobScheduler: vi.fn(async (_key: string) => true),
  upsertJobScheduler: vi.fn(async (..._args: unknown[]) => ({})),
  close: vi.fn(async () => undefined),
}));
vi.mock('bullmq', () => ({
  Queue: vi.fn(function Queue() {
    return queue;
  }),
  Worker: vi.fn(),
}));

import {
  AGENT_WALLET_KEY_TOPIC,
  BSC_IDENTITY_REGISTRY,
  ERC8183_BSC_KERNEL,
  JOB_CREATED_TOPIC,
  METADATA_SET_TOPIC,
  ORDER_CREATED_TOPIC,
  ORDER_SETTLED_TOPIC,
  REGISTERED_TOPIC,
  SET_AND_EARN_START_BLOCK,
  TERMIX_BSC_ESCROWS,
  HIRE_INDEX_KEYS,
  HIRE_INDEX_RESCAN_BLOCKS,
  hireIndexInputs,
  readHireIndex,
  type BoardHire,
  type FundingGraph,
  type FirstFunder,
  type RpcCall,
  type SetAndEarnBoard,
} from '@chainward/decode';
import type Redis from 'ioredis';
import {
  SET_AND_EARN_KEYS,
  buildSetAndEarnBoard,
  ensureHireIndex,
  envNumber,
  runSetAndEarnBoard,
  setupSetAndEarnBoardSchedule,
} from '../setAndEarnBoard.js';

// ─── In-memory Redis (the subset the worker uses) ─────────────────────────────

class FakeRedis {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  sets = new Map<string, Set<string>>();
  ttls = new Map<string, number>();
  async get(k: string) {
    return this.strings.get(k) ?? null;
  }
  async set(k: string, v: string, mode?: string, ttl?: number) {
    this.strings.set(k, v);
    if (mode === 'EX' && ttl) this.ttls.set(k, ttl);
    return 'OK';
  }
  async exists(k: string) {
    return this.strings.has(k) || this.hashes.has(k) || this.sets.has(k) ? 1 : 0;
  }
  async hget(k: string, f: string) {
    return this.hashes.get(k)?.get(f) ?? null;
  }
  async hset(k: string, fieldOrObj: string | Record<string, string>, value?: string) {
    const h = this.hashes.get(k) ?? new Map<string, string>();
    if (typeof fieldOrObj === 'string') h.set(fieldOrObj, value!);
    else for (const [f, v] of Object.entries(fieldOrObj)) h.set(f, v);
    this.hashes.set(k, h);
    return 1;
  }
  async hgetall(k: string) {
    return Object.fromEntries(this.hashes.get(k) ?? []);
  }
  async hmget(k: string, ...fields: string[]) {
    return fields.map((f) => this.hashes.get(k)?.get(f) ?? null);
  }
  async sadd(k: string, ...members: string[]) {
    const s = this.sets.get(k) ?? new Set<string>();
    for (const m of members.flat()) s.add(m);
    this.sets.set(k, s);
    return members.length;
  }
  async smembers(k: string) {
    return [...(this.sets.get(k) ?? [])];
  }
  async expire(k: string, ttl: number) {
    this.ttls.set(k, ttl);
    return 1;
  }
  async ttl(k: string) {
    if (!(await this.exists(k))) return -2;
    return this.ttls.get(k) ?? -1;
  }
}

// ─── A fake BNB Chain ─────────────────────────────────────────────────────────

const B = SET_AND_EARN_START_BLOCK;
const REGISTRY = BSC_IDENTITY_REGISTRY.toLowerCase();
const ESCROW = TERMIX_BSC_ESCROWS[0]!.toLowerCase();
const KERNEL = ERC8183_BSC_KERNEL.toLowerCase();
const T0 = Date.parse('2026-10-01T00:00:00Z') / 1000;
const topic = (a: string | number) =>
  '0x' + (typeof a === 'string' ? a.toLowerCase().replace(/^0x/, '') : BigInt(a).toString(16)).padStart(64, '0');
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;

interface ChainLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
}

class FakeChain {
  logs: ChainLog[] = [];
  head = 0;
  /** A pool node this many blocks behind: getLogs silently stops at its own head. */
  nodeLag = 0;
  /** The registry's current state, for eth_call reads (ownerOf, getAgentWallet, tokenURI). */
  agents = new Map<number, { owner: string; uri: string }>();
  /** Agent ids whose next registry read is refused with a 429 (a public RPC under load). */
  throttled = new Set<number>();
  calls: Array<{ method: string; params: unknown[] }> = [];
  private li = 0;
  add(address: string, topics: string[], data: string, block: number) {
    this.logs.push({ address, topics, data, blockNumber: toHex(block), transactionHash: `0x${(this.li + 1).toString(16).padStart(64, 'a')}`, logIndex: toHex(this.li++) });
  }
  register(id: number, owner: string, uri: string, block: number) {
    this.agents.set(id, { owner, uri });
    this.add(REGISTRY, [REGISTERED_TOPIC, topic(id), topic(owner)], encodeAbiParameters([{ type: 'string' }], [uri]), block);
    this.add(
      REGISTRY,
      [METADATA_SET_TOPIC, topic(id), AGENT_WALLET_KEY_TOPIC],
      encodeAbiParameters([{ type: 'string' }, { type: 'bytes' }], ['agentWallet', owner as `0x${string}`]),
      block,
    );
  }
  order(order: number, hirer: string, agentId: number, block: number) {
    this.add(ESCROW, [ORDER_CREATED_TOPIC, topic(order), topic(hirer), topic(agentId)], '0x', block);
  }
  settle(order: number, block: number) {
    this.add(ESCROW, [ORDER_SETTLED_TOPIC, topic(order)], '0x', block);
  }
  job(job: number, hirer: string, provider: string, block: number) {
    this.add(KERNEL, [JOB_CREATED_TOPIC, topic(job), topic(hirer), topic(provider)], '0x', block);
  }
  rpcCall: RpcCall = async (_url, method, params) => {
    this.calls.push({ method, params });
    if (method === 'eth_blockNumber') return toHex(this.head);
    if (method === 'eth_call') {
      const { data } = params[0] as { to: string; data: string };
      const a = this.agents.get(Number(BigInt('0x' + data.slice(10))));
      if (data.startsWith('0x6352211e')) {
        if (this.throttled.delete(Number(BigInt('0x' + data.slice(10))))) throw new Error('eth_call: 429');
        if (!a) throw new Error('eth_call: execution reverted');
        return topic(a.owner);
      }
      if (data.startsWith('0x00339509')) return topic(a?.owner ?? '0x0');
      if (data.startsWith('0xc87b56dd')) return encodeAbiParameters([{ type: 'string' }], [a?.uri ?? '']);
      throw new Error(`unexpected eth_call ${data.slice(0, 10)}`);
    }
    if (method === 'eth_getBlockByNumber') {
      const block = Number(BigInt(params[0] as string));
      return { number: params[0], timestamp: toHex(T0 + Math.floor((block - B) * 0.45)) };
    }
    if (method === 'eth_getLogs') {
      const f = params[0] as { address: string[]; topics: [string[]]; fromBlock: string; toBlock: string };
      const from = Number(BigInt(f.fromBlock));
      if (Number(BigInt(f.toBlock)) > this.head) throw new Error('block range beyond head');
      const to = Math.min(Number(BigInt(f.toBlock)), this.head - this.nodeLag);
      const addresses = f.address.map((a) => a.toLowerCase());
      return this.logs.filter((l) => {
        const b = Number(BigInt(l.blockNumber));
        return b >= from && b <= to && addresses.includes(l.address) && f.topics[0].includes(l.topics[0]!);
      });
    }
    throw new Error(`unexpected ${method}`);
  };
  logRanges() {
    return this.calls
      .filter((c) => c.method === 'eth_getLogs')
      .map((c) => {
        const f = c.params[0] as { fromBlock: string; toBlock: string };
        return [Number(BigInt(f.fromBlock)), Number(BigInt(f.toBlock))] as const;
      });
  }
}

/** A funding graph from a table of first funders; everything else is an unfunded EOA. */
function fakeGraph(
  native: Record<string, string>,
  opts: { failFor?: Set<string>; failOnce?: Set<string>; transfers?: Array<[string, string]> } = {},
) {
  const calls: string[] = [];
  const graph: FundingGraph = {
    firstFunder: async (kind, address): Promise<FirstFunder | null> => {
      calls.push(`${kind}:${address}`);
      if (opts.failFor?.has(address)) throw new Error('transfer source throttled');
      if (opts.failOnce?.delete(address)) throw new Error('transfer source throttled');
      const from = kind === 'native' ? native[address] : undefined;
      return from ? { from, block: B - 1000 } : null;
    },
    hasTransfer: async (from, to) => {
      calls.push(`t:${from}>${to}`);
      return (opts.transfers ?? []).some(([f, t]) => f === from && t === to);
    },
    isHub: async () => false,
    isContract: async () => false,
  };
  return { graph, calls };
}

// Agents: A (TermiX, 3 distinct hirers), Bee (Dolphin, 1 TermiX + 1 ERC-8183 hire), C (no hires),
// OLD (registered before the campaign; its hire is not counted).
const A = 361200;
const BEE = 361201;
const C = 361202;
const OLD = 300000;
const OA = addr(0xa0);
const OB = addr(0xb0);
const H = (n: number) => addr(0x100 + n);
const F = (n: number) => addr(0x200 + n);

function campaignChain(): FakeChain {
  const chain = new FakeChain();
  chain.register(OLD, addr(0xc0), 'https://termix.ai/a/old.json', B - 50);
  chain.register(A, OA, JSON.stringify({ name: 'Alpha', url: 'https://termix.ai/agents/361200' }), B + 10);
  chain.register(BEE, OB, 'https://www.dolphinamp.xyz/a/bee', B + 11);
  chain.register(C, addr(0xc1), '', B + 12);
  chain.order(1, H(1), A, B + 100);
  chain.order(2, H(2), A, B + 101);
  chain.order(3, H(3), A, B + 102);
  chain.settle(1, B + 150);
  chain.order(4, H(4), BEE, B + 103);
  chain.order(5, H(5), OLD, B + 104);
  chain.job(56900, H(6), OB, B + 105);
  chain.head = B + 450_005;
  return chain;
}

const FUNDERS = { [H(1)]: F(1), [H(2)]: F(2), [H(3)]: F(3), [OA]: F(9), [H(4)]: OB, [H(6)]: F(6), [H(7)]: F(7) };
const RPCS = [{ url: 'https://bsc.test', logChunkBlocks: 10_000 }];
const NOW = new Date('2026-10-06T06:00:00.000Z');

describe('runSetAndEarnBoard', () => {
  let redis: FakeRedis;
  beforeEach(() => {
    redis = new FakeRedis();
    redisRef.current = redis;
  });
  const run = (chain: FakeChain, graph: FundingGraph, over: Record<string, unknown> = {}) =>
    runSetAndEarnBoard({
      redis: redis as unknown as Redis,
      alchemyUrl: 'https://alchemy.test',
      rpcs: RPCS,
      rpcCall: chain.rpcCall,
      graph,
      now: () => NOW,
      sleep: async () => undefined,
      agentsOwnedBy: async () => [],
      mintsTo: async () => [],
      ...over,
    });
  const stored = () => JSON.parse(redis.strings.get(SET_AND_EARN_KEYS.latest)!) as SetAndEarnBoard;

  it('lists hired campaign agents with the hire check verdict and stores the board with a dated copy', async () => {
    const chain = campaignChain();
    const { graph } = fakeGraph(FUNDERS);
    await run(chain, graph);

    const board = stored();
    expect(board.generated_at).toBe(NOW.toISOString());
    expect(board.as_of.block).toBe(chain.head - 5);
    expect(board.as_of.time).toBe(new Date((T0 + Math.floor((chain.head - 5 - B) * 0.45)) * 1000).toISOString());
    expect(board.totals).toEqual({
      agents_registered: 3,
      agents_on_campaign_marketplaces: 2,
      agents_with_hires: 2,
      agents_hired: 3,
      hires: { total: 6, by_source: { termix_escrow: 5, erc8183_shared: 1 } },
      agents_with_3_distinct_hirers: 1,
      agents_passing: 1,
    });
    expect(board.rows.map((r) => r.agent_id)).toEqual([A, BEE, OLD]);
    expect(board.rows[0]).toMatchObject({
      agent_id: A,
      name: 'Alpha',
      owner: OA,
      marketplace: 'termix',
      hires_total: 3,
      completed: 1,
      distinct_hirers: 3,
      verdict_status: 'checked',
      owner_linked: 0,
      independent_within_limits: 3,
      passes_three_independent: true,
      checked_at: NOW.toISOString(),
    });
    expect(board.rows[0]!.registered_at).toBe(new Date((T0 + Math.floor(10 * 0.45)) * 1000).toISOString());
    expect(board.rows[1]).toMatchObject({ agent_id: BEE, marketplace: 'dolphin', hires_total: 2, distinct_hirers: 2, verdict_status: 'fewer_than_3_hirers' });
    // Registered before the campaign: read from the registry, still on the board.
    expect(board.rows[2]).toMatchObject({
      agent_id: OLD,
      owner: addr(0xc0),
      marketplace: 'termix',
      registered_during_campaign: false,
      registered_at: null,
      hires_total: 1,
    });
    expect(board.rows[0]).toMatchObject({ registered_during_campaign: true });

    expect(redis.strings.get('set-and-earn:board:2026-10-06')).toBe(redis.strings.get(SET_AND_EARN_KEYS.latest));
    expect(redis.ttls.get('set-and-earn:board:2026-10-06')).toBe(90 * 86_400);
    expect(redis.strings.get(SET_AND_EARN_KEYS.registryCursor)).toBe(String(chain.head - 5));
    expect(redis.strings.get(SET_AND_EARN_KEYS.hiresCursor)).toBe(String(chain.head - 5));
    // A hirer's first funder is cached with its block for 30 days; an address with none is not cached.
    expect(JSON.parse(redis.hashes.get(`set-and-earn:funder:${H(1)}`)!.get('native')!)).toEqual({ from: F(1), block: B - 1000 });
    expect(redis.ttls.get(`set-and-earn:funder:${H(1)}`)).toBe(30 * 86_400);
    expect(redis.hashes.get(`set-and-earn:funder:${F(1)}`)?.get('native')).toBeUndefined();
  });

  it('lists every stored hire under its agent or provider, so the paid check reads one agent without the whole hash', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);

    expect(redis.strings.get(HIRE_INDEX_KEYS.ready)).toBe('1');
    const hires = [...redis.hashes.get(SET_AND_EARN_KEYS.hires)!.values()].map((json) => JSON.parse(json) as BoardHire);
    expect(hires).toHaveLength(6);
    for (const h of hires) {
      const key = h.agent_id !== null ? HIRE_INDEX_KEYS.agent(h.agent_id) : HIRE_INDEX_KEYS.provider(h.provider!);
      expect(redis.sets.get(key)?.has(`${h.tx}:${h.log_index}`)).toBe(true);
    }
    // Read back the way the paid check does: agent A's three TermiX hires, as of the scan's last block.
    const inputs = await hireIndexInputs(redis as never, chain.head);
    // ...less the last 2,000 blocks, which the next run reads again before they count.
    expect(inputs.index!.asOfBlock).toBe(chain.head - 5 - HIRE_INDEX_RESCAN_BLOCKS);
    const events = await readHireIndex(redis as never, { agentIds: [A], providers: [], fromBlock: B, toBlock: chain.head });
    expect(events).toHaveLength(3);
    expect(new Set(events.map((e) => e.source))).toEqual(new Set(['termix_escrow']));
  });

  it('lists every stored hire again on each run, so one stored without a list entry is repaired', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);
    // What a rollout can leave: another pod stored hires after the lists were built. The
    // marker says ready, the hash has the hires, the lists do not.
    for (const key of [...redis.sets.keys()]) if (key.startsWith('set-and-earn:hire-index:')) redis.sets.delete(key);
    expect(redis.strings.get(HIRE_INDEX_KEYS.ready)).toBe('1');
    // The hires sit far below the 2,000 blocks the next run reads again, so a rescan does not re-list them.
    chain.head += 50_000;

    await run(chain, fakeGraph(FUNDERS).graph);
    const hires = [...redis.hashes.get(SET_AND_EARN_KEYS.hires)!.values()].map((json) => JSON.parse(json) as BoardHire);
    for (const h of hires) {
      const key = h.agent_id !== null ? HIRE_INDEX_KEYS.agent(h.agent_id) : HIRE_INDEX_KEYS.provider(h.provider!);
      expect(redis.sets.get(key)?.has(`${h.tx}:${h.log_index}`)).toBe(true);
    }
  });

  it('builds the per-agent lists once from hires stored before they existed', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);
    // A store written by the previous release: the hash and its cursor, no lists.
    for (const key of [...redis.sets.keys()]) if (key.startsWith('set-and-earn:hire-index:')) redis.sets.delete(key);
    redis.strings.delete(HIRE_INDEX_KEYS.ready);

    expect(await ensureHireIndex(redis as unknown as Redis)).toEqual({ built: true, hires: 6 });
    expect(await readHireIndex(redis as never, { agentIds: [A], providers: [], fromBlock: B, toBlock: chain.head })).toHaveLength(3);
    expect(await ensureHireIndex(redis as unknown as Redis)).toEqual({ built: false, hires: 0 });
  });

  it('caches a direct hirer-owner transfer for 30 days and asks again after a day when there was none', async () => {
    const chain = campaignChain();
    const first = fakeGraph(FUNDERS, { transfers: [[H(1), OA]] });
    await run(chain, first.graph);
    expect(stored().rows.find((r) => r.agent_id === A)!.owner_linked).toBe(1);
    expect(redis.strings.get(`set-and-earn:pair:${H(1)}:${OA}`)).toBe('1');
    expect(redis.ttls.get(`set-and-earn:pair:${H(1)}:${OA}`)).toBe(30 * 86_400);
    expect(redis.strings.get(`set-and-earn:pair:${H(2)}:${OA}`)).toBe('0');
    expect(redis.ttls.get(`set-and-earn:pair:${H(2)}:${OA}`)).toBe(86_400);

    const second = fakeGraph(FUNDERS, { transfers: [[H(1), OA]] });
    chain.head += 50_000;
    await run(chain, second.graph);
    expect(second.calls.filter((c) => c.startsWith('t:'))).toEqual([]);
  });

  it('reads getLogs in chunks of at most 10,000 blocks, starting at Set and Earn\'s first block', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);
    const ranges = chain.logRanges();
    expect(Math.min(...ranges.map((r) => r[0]))).toBe(B);
    expect(Math.max(...ranges.map((r) => r[1] - r[0] + 1))).toBeLessThanOrEqual(10_000);
  });

  it('on the next run reads only new blocks and reuses cached funders', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);
    const firstHead = chain.head - 5;
    chain.calls = [];
    chain.order(7, H(7), BEE, chain.head + 10);
    chain.head += 50_000;

    const second = fakeGraph(FUNDERS);
    await run(chain, second.graph);
    // From the cursor, less a 2,000-block overlap.
    expect(Math.min(...chain.logRanges().map((r) => r[0]))).toBe(firstHead + 1 - 2_000);
    // Their first BNB funders come from the cache; "no stablecoin funder yet" is asked again.
    const lookups = second.calls.filter((c) => [H(1), H(2), H(3), OA].some((a) => c.endsWith(a)));
    expect(lookups.filter((c) => c.startsWith('native:'))).toEqual([]);
    expect(lookups.filter((c) => c.startsWith('stable:'))).toHaveLength(4);

    const bee = stored().rows.find((r) => r.agent_id === BEE)!;
    // Bee's hirers: H4 (funded by Bee's owner), H6 (ERC-8183), H7.
    expect(bee).toMatchObject({ hires_total: 3, distinct_hirers: 3, verdict_status: 'checked', owner_linked: 1, independent_within_limits: 2, passes_three_independent: false });
    expect(stored().totals.agents_passing).toBe(1);
  });

  it('retries an agent once after a pause when its check fails, then reports error', async () => {
    const chain = campaignChain();
    const sleep = vi.fn(async () => undefined);
    await run(chain, fakeGraph(FUNDERS, { failOnce: new Set([H(2)]) }).graph, { sleep });
    expect(stored().rows[0]).toMatchObject({ verdict_status: 'checked', passes_three_independent: true });
    expect(sleep).toHaveBeenCalledWith(20_000);

    // H2 has no stablecoin funder, so that lookup is never cached and fails on every run.
    const later = new Date('2026-10-07T06:00:00.000Z');
    await run(chain, fakeGraph(FUNDERS, { failFor: new Set([H(2)]) }).graph, { sleep, now: () => later });
    // The earlier verdict is kept, with its checked_at, rather than replaced by the failure.
    expect(stored().generated_at).toBe(later.toISOString());
    expect(stored().rows[0]).toMatchObject({ verdict_status: 'checked', checked_at: NOW.toISOString() });

    redis.strings.delete(SET_AND_EARN_KEYS.latest);
    await run(chain, fakeGraph(FUNDERS, { failFor: new Set([H(2)]) }).graph, { sleep, now: () => later });
    expect(stored().rows[0]).toMatchObject({ verdict_status: 'error', passes_three_independent: null, checked_at: null });
  });

  it('stops tracing at the funding-lookup budget: pending, or the previous verdict', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph, { traceBudget: 0 });
    expect(stored().rows[0]).toMatchObject({ verdict_status: 'pending', passes_three_independent: null });

    await run(chain, fakeGraph(FUNDERS).graph);
    const later = new Date('2026-10-07T06:00:00.000Z');
    await run(chain, fakeGraph(FUNDERS).graph, { traceBudget: 0, now: () => later });
    expect(stored().generated_at).toBe(later.toISOString());
    expect(stored().rows[0]).toMatchObject({ verdict_status: 'checked', passes_three_independent: true, checked_at: NOW.toISOString() });
  });

  it('keeps what it scanned when a log chunk cannot be read, and builds the board up to there', async () => {
    const chain = campaignChain();
    const flaky: RpcCall = async (url, method, params, t) => {
      const f = params[0] as { fromBlock?: string } | undefined;
      if (method === 'eth_getLogs' && Number(BigInt(f!.fromBlock!)) >= B + 400_000) throw new Error('upstream 502');
      return chain.rpcCall(url, method, params, t);
    };
    await run(chain, fakeGraph(FUNDERS).graph, { rpcCall: flaky });
    const board = stored();
    expect(board.as_of.block).toBeLessThan(B + 400_000);
    expect(board.as_of.block).toBeGreaterThanOrEqual(B + 105);
    expect(board.totals.agents_with_hires).toBe(2);
  });

  it('re-reads the last blocks each run, so logs a lagging RPC node left out are picked up', async () => {
    const chain = campaignChain();
    chain.nodeLag = 100;
    chain.order(8, H(8), BEE, chain.head - 50);
    await run(chain, fakeGraph(FUNDERS).graph);
    expect(stored().rows.find((r) => r.agent_id === BEE)?.hires_total).toBe(2);

    chain.nodeLag = 0;
    chain.head += 10;
    await run(chain, fakeGraph(FUNDERS).graph);
    expect(stored().rows.find((r) => r.agent_id === BEE)).toMatchObject({ hires_total: 3, distinct_hirers: 3 });
    // Re-reading is idempotent: nothing is counted twice.
    expect(stored().totals.hires.total).toBe(7);
  });

  describe('logs read from another host than the head (the widest-span endpoint)', () => {
    const LOGS = { url: 'https://logs.test', logChunkBlocks: 50_000 };
    /** The log host is `lag` blocks behind: its head says so and its getLogs answers stop there, without an error. */
    const withLaggingLogHost = (chain: FakeChain, lag: number) => {
      const logHostCalls: string[] = [];
      const rpcCall: RpcCall = async (url, method, params, t) => {
        if (url !== LOGS.url) return chain.rpcCall(url, method, params, t);
        logHostCalls.push(method);
        if (method === 'eth_blockNumber') return toHex(chain.head - lag);
        const out = await chain.rpcCall(url, method, params, t);
        if (method !== 'eth_getLogs') return out;
        return (out as Array<{ blockNumber: string }>).filter((l) => Number(BigInt(l.blockNumber)) <= chain.head - lag);
      };
      return { rpcCall, logHostCalls };
    };

    it('stops the scan at the log host\'s head, so a hire it has not seen yet is not skipped', async () => {
      const chain = campaignChain();
      const { rpcCall, logHostCalls } = withLaggingLogHost(chain, 100);
      chain.order(8, H(8), BEE, chain.head - 50);
      await run(chain, fakeGraph(FUNDERS).graph, { logRpcs: [LOGS, ...RPCS], rpcCall });
      expect(logHostCalls).toContain('eth_getLogs');
      expect(redis.strings.get(SET_AND_EARN_KEYS.hiresCursor)).toBe(String(chain.head - 100 - 5));
      expect(stored().as_of.block).toBe(chain.head - 100 - 5);
      expect(stored().rows.find((r) => r.agent_id === BEE)?.hires_total).toBe(2);
    });

    it('leaves out a log host far behind the head and reads the logs in the point-read order', async () => {
      const chain = campaignChain();
      // Further behind than the next run's re-read (2,000 blocks) would repair.
      const { rpcCall, logHostCalls } = withLaggingLogHost(chain, 3_000);
      chain.order(8, H(8), BEE, chain.head - 2_500);
      await run(chain, fakeGraph(FUNDERS).graph, { logRpcs: [LOGS, ...RPCS], rpcCall });
      expect(logHostCalls).toEqual(['eth_blockNumber']);
      expect(redis.strings.get(SET_AND_EARN_KEYS.hiresCursor)).toBe(String(chain.head - 5));
      expect(stored().rows.find((r) => r.agent_id === BEE)?.hires_total).toBe(3);
    });

    it('reads the logs in the point-read order when the log host does not answer for its head', async () => {
      const chain = campaignChain();
      const rpcCall: RpcCall = async (url, method, params, t) => {
        if (url === LOGS.url) throw new Error('upstream 502');
        return chain.rpcCall(url, method, params, t);
      };
      await run(chain, fakeGraph(FUNDERS).graph, { logRpcs: [LOGS, ...RPCS], rpcCall });
      expect(redis.strings.get(SET_AND_EARN_KEYS.hiresCursor)).toBe(String(chain.head - 5));
      expect(stored().rows.find((r) => r.agent_id === BEE)?.hires_total).toBe(2);
    });
  });

  it('lists agents registered by the campaign\'s end only, while their hires keep counting', async () => {
    const chain = campaignChain();
    const END_BLOCK = B + 6_911_999; // last fake block at or before 2026-11-05T23:59:59Z
    chain.register(361400, addr(0xe0), 'https://termix.ai/a/late.json', END_BLOCK + 1);
    chain.order(9, H(9), 361400, END_BLOCK + 10);
    chain.order(10, H(10), A, END_BLOCK + 20);
    chain.head = B + 7_000_000;
    await run(chain, fakeGraph(FUNDERS).graph);

    const board = stored();
    expect(redis.strings.get('set-and-earn:end-block')).toBe(String(END_BLOCK));
    expect(board.totals.agents_registered).toBe(3);
    expect(board.rows.map((r) => r.agent_id)).toEqual([A, BEE, OLD, 361400]);
    expect(board.rows[0]?.hires_total).toBe(4);
    // Registered after the campaign: listed for its hire, not counted as a campaign registration.
    expect(board.rows[3]).toMatchObject({ registered_during_campaign: false });
    expect(JSON.parse(redis.hashes.get(SET_AND_EARN_KEYS.registrations)!.get('361400')!)).toMatchObject({ registered_during_campaign: false });
  });

  it('does not extend a cached address\'s 30-day expiry when it adds to it', async () => {
    const chain = campaignChain();
    await run(chain, fakeGraph(FUNDERS).graph);
    redis.ttls.set(`set-and-earn:funder:${F(1)}`, 100);
    await run(chain, fakeGraph({ ...FUNDERS, [F(1)]: F(11) }).graph);
    expect(JSON.parse(redis.hashes.get(`set-and-earn:funder:${F(1)}`)!.get('native')!)).toMatchObject({ from: F(11) });
    expect(redis.ttls.get(`set-and-earn:funder:${F(1)}`)).toBe(100);
  });

  it('builds the board when the previous one in Redis is unreadable', async () => {
    await redis.set(SET_AND_EARN_KEYS.latest, 'not a board');
    await run(campaignChain(), fakeGraph(FUNDERS).graph);
    expect(stored().rows[0]).toMatchObject({ agent_id: A, verdict_status: 'checked' });
  });

  it('traces an older agent with 3 distinct hirers, reading its owner from the registry once', async () => {
    const chain = campaignChain();
    const RING = 332962;
    chain.agents.set(RING, { owner: addr(0xf0), uri: JSON.stringify({ name: 'Ring agent', url: 'https://termix.ai/r' }) });
    [21, 22, 23].forEach((n, i) => chain.order(100 + i, H(n), RING, B + 200 + i));
    const funders = { ...FUNDERS, [H(21)]: F(21), [H(22)]: F(22), [H(23)]: addr(0xf0) };
    // Mint lookups failing leaves the registry read as the only thing that stores the agent.
    const mintsTo = async (): Promise<Array<{ agent_id: number; block: number }>> => {
      throw new Error('transfer source throttled');
    };
    await run(chain, fakeGraph(funders).graph, { mintsTo });
    const ring = stored().rows.find((r) => r.agent_id === RING)!;
    expect(ring).toMatchObject({
      name: 'Ring agent',
      owner: addr(0xf0),
      registered_during_campaign: false,
      distinct_hirers: 3,
      verdict_status: 'checked',
      owner_linked: 1,
      independent_within_limits: 2,
      passes_three_independent: false,
    });
    expect(stored().totals.agents_with_3_distinct_hirers).toBe(2);

    chain.calls = [];
    await run(chain, fakeGraph(funders).graph, { mintsTo });
    const ownerReads = chain.calls.filter((c) => c.method === 'eth_call' && (c.params[0] as { data: string }).data.startsWith('0x6352211e'));
    expect(ownerReads).toEqual([]);
  });

  it('matches an ERC-8183 provider to the older agents it owns, looking each provider up once a week', async () => {
    const chain = campaignChain();
    const P = addr(0xd1);
    chain.agents.set(340001, { owner: P, uri: 'https://mandatemarkets.com/a/1' });
    chain.job(56901, H(31), P, B + 300);
    const agentsOwnedBy = vi.fn(async (owner: string) => (owner === P ? [340001] : []));
    await run(chain, fakeGraph(FUNDERS).graph, { agentsOwnedBy });
    expect(stored().rows.find((r) => r.agent_id === 340001)).toMatchObject({ marketplace: 'mandate', hires_total: 1, by_source: { termix_escrow: 0, erc8183_shared: 1 } });
    expect(JSON.parse(redis.strings.get(`set-and-earn:provider:${P}`)!)).toEqual([340001]);
    expect(redis.ttls.get(`set-and-earn:provider:${P}`)).toBe(7 * 86_400);

    agentsOwnedBy.mockClear();
    await run(chain, fakeGraph(FUNDERS).graph, { agentsOwnedBy });
    expect(agentsOwnedBy.mock.calls.map((c) => c[0])).not.toContain(P);
  });

  it('retries a registry read the public RPC refused, after a pause', async () => {
    const chain = campaignChain();
    chain.throttled.add(OLD);
    const sleep = vi.fn(async () => undefined);
    await run(chain, fakeGraph(FUNDERS).graph, { sleep });
    expect(stored().rows.find((r) => r.agent_id === OLD)).toMatchObject({ owner: addr(0xc0), marketplace: 'termix' });
    expect(sleep).toHaveBeenCalledWith(1_000);
  });

  it('dates an older agent from its mint, once', async () => {
    const chain = campaignChain();
    const mintsTo = vi.fn(async (owner: string) => (owner === addr(0xc0) ? [{ agent_id: OLD, block: B - 50 }] : []));
    await run(chain, fakeGraph(FUNDERS).graph, { mintsTo });
    expect(stored().rows.find((r) => r.agent_id === OLD)?.registered_at).toBe(new Date((T0 + Math.floor(-50 * 0.45)) * 1000).toISOString());
    mintsTo.mockClear();
    await run(chain, fakeGraph(FUNDERS).graph, { mintsTo });
    expect(mintsTo).not.toHaveBeenCalled();
  });

  it('counts only agents registered by the as_of block when the hire scan stops short of the registry scan', async () => {
    const chain = campaignChain();
    chain.register(361300, addr(0xd0), 'https://termix.ai/a/late.json', B + 420_000);
    const hireScanFails: RpcCall = async (url, method, params, t) => {
      const f = params[0] as { address?: string[]; fromBlock?: string } | undefined;
      const hireFilter = f?.address?.some((a) => a.toLowerCase() === ESCROW);
      if (method === 'eth_getLogs' && hireFilter && Number(BigInt(f!.fromBlock!)) >= B + 400_000) throw new Error('upstream 502');
      return chain.rpcCall(url, method, params, t);
    };
    await run(chain, fakeGraph(FUNDERS).graph, { rpcCall: hireScanFails });
    const board = stored();
    expect(board.as_of.block).toBe(B + 399_999);
    expect(board.totals.agents_registered).toBe(3);
    // The registry itself was read to the head, so the next run does not re-read it.
    expect(redis.strings.get(SET_AND_EARN_KEYS.registryCursor)).toBe(String(chain.head - 5));
  });
});

describe('envNumber', () => {
  it('reads a non-negative number and falls back on anything else', () => {
    expect(envNumber(undefined, 3)).toBe(3);
    expect(envNumber('', 3)).toBe(3);
    expect(envNumber('abc', 3)).toBe(3);
    expect(envNumber('-1', 3)).toBe(3);
    expect(envNumber('0', 3)).toBe(0);
    expect(envNumber('2.5', 3)).toBe(2.5);
  });
});

describe('buildSetAndEarnBoard', () => {
  it('is skipped without an Alchemy URL for the funding traces', async () => {
    vi.stubEnv('SELLER_DEMAND_RPC_URL', '');
    vi.stubEnv('BASE_RPC_URL', 'http://localhost:8545');
    vi.stubEnv('SELLER_DEMAND_BSC_RPC_URL', '');
    redisRef.current = new FakeRedis();
    await expect(buildSetAndEarnBoard()).resolves.toEqual({ skipped: 'no_rpc' });
    vi.unstubAllEnvs();
  });
});

describe('setupSetAndEarnBoardSchedule', () => {
  beforeEach(() => {
    queue.add.mockClear();
    queue.removeJobScheduler.mockClear();
    queue.upsertJobScheduler.mockClear();
  });

  it('runs daily at 06:00 UTC and once now when there is no board yet', async () => {
    const redis = new FakeRedis();
    await setupSetAndEarnBoardSchedule(redis as unknown as Redis);
    expect(queue.removeJobScheduler).toHaveBeenCalledWith('old-repeat');
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'set-and-earn-board-daily',
      { pattern: '0 6 * * *', tz: 'UTC' },
      expect.objectContaining({ name: 'set-and-earn-board-daily', data: {} }),
    );
    expect(queue.add.mock.calls.some((c) => c[0] === 'set-and-earn-board-initial')).toBe(true);
  });

  it('does not queue a startup run when the board exists', async () => {
    const redis = new FakeRedis();
    await redis.set(SET_AND_EARN_KEYS.latest, '{}');
    await setupSetAndEarnBoardSchedule(redis as unknown as Redis);
    expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(1);
    expect(queue.add).not.toHaveBeenCalled();
  });
});
