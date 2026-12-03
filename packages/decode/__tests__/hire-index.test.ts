import { describe, expect, it, vi } from 'vitest';
import {
  HIRE_INDEX_KEYS,
  HIRE_INDEX_MAX_LAG_BLOCKS,
  HIRE_INDEX_RESCAN_BLOCKS,
  HireIndexNotReadyError,
  cachedFundingGraph,
  hireIndexAsOf,
  hireIndexEntries,
  hireIndexInputs,
  readHireIndex,
  type HireIndexStore,
} from '../src/hire-index.js';
import { hireKey, type BoardHire } from '../src/set-and-earn-board.js';
import type { FundingGraph } from '../src/hire-check.js';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const OWNER = addr(0xaa);
const HIRER_A = addr(0x1);
const HIRER_B = addr(0x2);

/** The few Redis commands the index and the funding cache use, over plain maps. */
function fakeRedis() {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const sets = new Map<string, Set<string>>();
  const ttls = new Map<string, number>();
  const store: HireIndexStore & { sadd(key: string, ...members: string[]): Promise<number>; ttls: Map<string, number> } = {
    get: async (k) => strings.get(k) ?? null,
    set: async (k, v, _mode?: 'EX', seconds?: number) => {
      strings.set(k, v);
      if (seconds !== undefined) ttls.set(k, seconds);
      return 'OK';
    },
    hget: async (k, f) => hashes.get(k)?.get(f) ?? null,
    hset: async (k, f, v) => {
      if (!hashes.has(k)) hashes.set(k, new Map());
      hashes.get(k)!.set(f, v);
      return 1;
    },
    hmget: async (k, ...fields) => fields.map((f) => hashes.get(k)?.get(f) ?? null),
    smembers: async (k) => [...(sets.get(k) ?? [])],
    sadd: async (k, ...members) => {
      if (!sets.has(k)) sets.set(k, new Set());
      for (const m of members) sets.get(k)!.add(m);
      return members.length;
    },
    ttl: async (k) => ttls.get(k) ?? -1,
    expire: async (k, s) => {
      ttls.set(k, s);
      return 1;
    },
    ttls,
  };
  return store;
}

const hire = (over: Partial<BoardHire>): BoardHire => ({
  source: 'termix_escrow',
  hirer: HIRER_A,
  block: 125_100_000,
  tx: '0xt1',
  log_index: 0,
  contract: '0xe1',
  job: '0x' + '11'.repeat(32),
  agent_id: 332962,
  provider: null,
  ...over,
});

async function seed(redis: ReturnType<typeof fakeRedis>, hires: BoardHire[], cursor: number | null, ready = true) {
  for (const h of hires) await redis.hset(HIRE_INDEX_KEYS.hires, hireKey(h), JSON.stringify(h));
  for (const [key, member] of hireIndexEntries(hires)) await redis.sadd(key, member);
  if (cursor !== null) await redis.set(HIRE_INDEX_KEYS.cursor, String(cursor));
  if (ready) await redis.set(HIRE_INDEX_KEYS.ready, '1');
}

describe('hireIndexEntries', () => {
  it('lists a TermiX hire under its agent and an ERC-8183 job under its provider', () => {
    const termix = hire({ tx: '0xt1', log_index: 3 });
    const job = hire({ source: 'erc8183_shared', tx: '0xt2', log_index: 7, agent_id: null, provider: OWNER.toUpperCase().replace('0X', '0x') });
    expect(hireIndexEntries([termix, job])).toEqual([
      [HIRE_INDEX_KEYS.agent(332962), '0xt1:3'],
      [HIRE_INDEX_KEYS.provider(OWNER), '0xt2:7'],
    ]);
  });
});

describe('hireIndexAsOf', () => {
  it('stops short of the cursor by the blocks the next scan reads again', async () => {
    // The scanner re-reads its last 2,000 blocks on the next run because a node behind the
    // head can return them short. Until then they are not counted, and as_of does not claim them.
    const redis = fakeRedis();
    await seed(redis, [hire({})], 136_946_262);
    expect(HIRE_INDEX_RESCAN_BLOCKS).toBe(2_000);
    expect(await hireIndexAsOf(redis)).toBe(136_946_262 - 2_000);
  });
  it('is null until the per-agent lists are built, and when nothing was scanned', async () => {
    const notReady = fakeRedis();
    await seed(notReady, [hire({})], 136_946_262, false);
    expect(await hireIndexAsOf(notReady)).toBeNull();
    const noCursor = fakeRedis();
    await seed(noCursor, [], null);
    expect(await hireIndexAsOf(noCursor)).toBeNull();
  });
});

describe('readHireIndex', () => {
  it("returns the agent's TermiX hires and its providers' ERC-8183 jobs inside the window, oldest first", async () => {
    const redis = fakeRedis();
    await seed(
      redis,
      [
        hire({ tx: '0xa', block: 125_300_000, hirer: HIRER_B }),
        hire({ tx: '0xb', block: 125_100_000 }),
        // Another agent, a job for another provider, and a hire before the window.
        hire({ tx: '0xc', agent_id: 999 }),
        hire({ tx: '0xd', source: 'erc8183_shared', agent_id: null, provider: addr(0xbb) }),
        hire({ tx: '0xe', block: 124_000_000 }),
        hire({ tx: '0xf', source: 'erc8183_shared', agent_id: null, provider: OWNER, block: 125_200_000, hirer: HIRER_B }),
      ],
      125_600_000,
    );
    const events = await readHireIndex(redis, { agentIds: [332962], providers: [OWNER], fromBlock: 125_000_755, toBlock: 125_600_000 });
    expect(events).toEqual([
      { source: 'termix_escrow', hirer: HIRER_A, block: 125_100_000, tx: '0xb' },
      { source: 'erc8183_shared', hirer: HIRER_B, block: 125_200_000, tx: '0xf' },
      { source: 'termix_escrow', hirer: HIRER_B, block: 125_300_000, tx: '0xa' },
    ]);
  });

  it('returns nothing for an agent with no stored hires', async () => {
    const redis = fakeRedis();
    await seed(redis, [hire({ agent_id: 999 })], 125_600_000);
    expect(await readHireIndex(redis, { agentIds: [332962], providers: [OWNER], fromBlock: 0, toBlock: 125_600_000 })).toEqual([]);
  });

  it('fails rather than return a short count when a listed hire is not stored', async () => {
    const redis = fakeRedis();
    await seed(redis, [hire({})], 125_600_000);
    await redis.sadd(HIRE_INDEX_KEYS.agent(332962), '0xmissing:1');
    await expect(readHireIndex(redis, { agentIds: [332962], providers: [], fromBlock: 0, toBlock: 125_600_000 })).rejects.toThrow(/listed but not stored/);
  });
});

describe('cachedFundingGraph', () => {
  const base = (): FundingGraph => ({
    firstFunder: vi.fn(async () => ({ from: OWNER, block: 7 })),
    hasTransfer: vi.fn(async () => false),
    isHub: vi.fn(async () => true),
    isContract: vi.fn(async () => false),
  });

  it('answers from the stored trace without asking the source again', async () => {
    const redis = fakeRedis();
    const first = base();
    const g1 = cachedFundingGraph(first, redis);
    expect(await g1.firstFunder('native', HIRER_A.toUpperCase().replace('0X', '0x'))).toEqual({ from: OWNER, block: 7 });
    expect(await g1.isHub(HIRER_A)).toBe(true);
    expect(await g1.isContract(HIRER_A)).toBe(false);
    expect(await g1.hasTransfer(HIRER_A, OWNER)).toBe(false);

    const second = base();
    const g2 = cachedFundingGraph(second, redis);
    expect(await g2.firstFunder('native', HIRER_A)).toEqual({ from: OWNER, block: 7 });
    expect(await g2.isHub(HIRER_A)).toBe(true);
    expect(await g2.isContract(HIRER_A)).toBe(false);
    expect(await g2.hasTransfer(HIRER_A, OWNER)).toBe(false);
    expect(second.firstFunder).not.toHaveBeenCalled();
    expect(second.isHub).not.toHaveBeenCalled();
    expect(second.isContract).not.toHaveBeenCalled();
    expect(second.hasTransfer).not.toHaveBeenCalled();
  });

  it('does not store "no funder yet", and keeps a trace for 30 days from its first lookup', async () => {
    const redis = fakeRedis();
    const none: FundingGraph = { ...base(), firstFunder: vi.fn(async () => null) };
    await cachedFundingGraph(none, redis).firstFunder('stable', HIRER_B);
    await cachedFundingGraph(none, redis).firstFunder('stable', HIRER_B);
    expect(none.firstFunder).toHaveBeenCalledTimes(2);

    await cachedFundingGraph(base(), redis).firstFunder('native', HIRER_B);
    expect(redis.ttls.get(`set-and-earn:funder:${HIRER_B}`)).toBe(30 * 86_400);
  });

  it('counts lookups and cache hits, and paces only the Alchemy-backed ones', async () => {
    const redis = fakeRedis();
    const counters = { alchemy_lookups: 0, funding_cache_hits: 0 };
    const paced: string[] = [];
    const pace = async <T>(fn: () => Promise<T>) => {
      paced.push('x');
      return fn();
    };
    const g = cachedFundingGraph(base(), redis, { pace, counters });
    await g.firstFunder('native', HIRER_A);
    await g.isHub(HIRER_A);
    await g.isContract(HIRER_A);
    await g.hasTransfer(HIRER_A, OWNER);
    expect(counters).toEqual({ alchemy_lookups: 3, funding_cache_hits: 0 });
    expect(paced).toHaveLength(3);

    const again = cachedFundingGraph(base(), redis, { pace, counters });
    await again.firstFunder('native', HIRER_A);
    expect(counters).toEqual({ alchemy_lookups: 3, funding_cache_hits: 1 });
  });
});

describe('hireIndexInputs', () => {
  it('gives the hire check the stored hires as of the index block, and the shared trace cache', async () => {
    const redis = fakeRedis();
    await seed(redis, [hire({ tx: '0xb' })], 125_600_000);
    const inputs = await hireIndexInputs(redis, 125_600_000 + 190_000);
    expect(inputs.index!.asOfBlock).toBe(125_600_000 - HIRE_INDEX_RESCAN_BLOCKS);
    expect(await inputs.index!.events({ agentIds: [332962], providers: [], fromBlock: 0, toBlock: 125_600_000 })).toEqual([
      { source: 'termix_escrow', hirer: HIRER_A, block: 125_100_000, tx: '0xb' },
    ]);

    const live: FundingGraph = {
      firstFunder: vi.fn(async () => ({ from: OWNER, block: 7 })),
      hasTransfer: vi.fn(async () => false),
      isHub: vi.fn(async () => false),
      isContract: vi.fn(async () => false),
    };
    await inputs.wrapGraph!(live).firstFunder('native', HIRER_A);
    await inputs.wrapGraph!(live).firstFunder('native', HIRER_A);
    expect(live.firstFunder).toHaveBeenCalledTimes(1);
  });

  it('refuses while the index is not built', async () => {
    const redis = fakeRedis();
    await seed(redis, [hire({})], 125_600_000, false);
    await expect(hireIndexInputs(redis, 125_600_100)).rejects.toBeInstanceOf(HireIndexNotReadyError);
  });

  it('refuses when the index trails the head by more than two daily refreshes', async () => {
    const redis = fakeRedis();
    await seed(redis, [hire({})], 125_600_000);
    const asOf = 125_600_000 - HIRE_INDEX_RESCAN_BLOCKS;
    await expect(hireIndexInputs(redis, asOf + HIRE_INDEX_MAX_LAG_BLOCKS)).resolves.toBeTruthy();
    await expect(hireIndexInputs(redis, asOf + HIRE_INDEX_MAX_LAG_BLOCKS + 1)).rejects.toThrow(/behind/);
  });
});
