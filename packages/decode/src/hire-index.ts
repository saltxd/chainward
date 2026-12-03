// ─── Hire index: stored hire events, read per agent ───────────────────────────
//
// The Set and Earn board worker (packages/indexer) keeps every TermiX
// OrderCreated and ERC-8183 JobCreated since the campaign's first block in one
// Redis hash and moves a cursor forward as it scans. The paid hire check reads
// those stored events as of the cursor instead of scanning its 30-day window
// itself: public BSC RPCs cap eth_getLogs at 1,000 to 5,000 blocks, the window
// is 5.76M blocks, and a buyer waits about 20 seconds.
//
// Each hire is also listed under its agent (TermiX) or its provider address
// (ERC-8183), so one check reads a few small sets and not the whole hash. The
// worker writes the hash first, then the lists, and lists every stored hire
// again at the start of each run, so a hire left unlisted is repaired there.
//
// A check counts hires up to HIRE_INDEX_RESCAN_BLOCKS below the cursor: the
// worker reads those last blocks again on its next run before they count.

import type { FirstFunder, FundingGraph, HireEvent } from './hire-check.js';
import type { RunHireCheckInput } from './hire-sources.js';
import { SELLER_BLOCKS_PER_DAY } from './seller-demand.js';
import { hireKey, type BoardHire } from './set-and-earn-board.js';

export const HIRE_INDEX_KEYS = {
  /** Hash: `${tx}:${logIndex}` → BoardHire JSON. */
  hires: 'set-and-earn:hires',
  /** Last block the stored hires cover. */
  cursor: 'set-and-earn:cursor:hires',
  /** Set once the per-agent and per-provider lists cover every stored hire. */
  ready: 'set-and-earn:hire-index:ready',
  /** Set of hire keys: TermiX hires of this agent. */
  agent: (id: number) => `set-and-earn:hire-index:agent:${id}`,
  /** Set of hire keys: ERC-8183 jobs naming this address as provider. */
  provider: (address: string) => `set-and-earn:hire-index:provider:${address.toLowerCase()}`,
} as const;

const funderKey = (address: string) => `set-and-earn:funder:${address}`;
/** A direct transfer between two wallets, per direction: 'found' lasts 30 days, 'none yet' is re-asked after a day. */
const pairKey = (from: string, to: string) => `set-and-earn:pair:${from}:${to}`;
const FUNDER_TTL_SEC = 30 * 86_400;
const PAIR_NONE_TTL_SEC = 86_400;
const HMGET_BATCH = 500;
/**
 * Blocks under the cursor that each scan reads again on its next run (~15 min):
 * a pool node behind the head can return a range short without an error. The
 * worker's rescan and the block a check answers as of both use this number.
 */
export const HIRE_INDEX_RESCAN_BLOCKS = 2_000;
/** How far the index may trail the head before a check refuses to answer: two daily refreshes and an hour. */
export const HIRE_INDEX_MAX_LAG_BLOCKS = 2 * SELLER_BLOCKS_PER_DAY.bsc + 8_000;

/** The index is not built yet, or its last refresh is too old to answer from. */
export class HireIndexNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HireIndexNotReadyError';
  }
}

/** The Redis commands the index and the funding cache use (ioredis satisfies it). */
export interface HireIndexStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  set(key: string, value: string): Promise<unknown>;
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<unknown>;
  hmget(key: string, ...fields: string[]): Promise<Array<string | null>>;
  smembers(key: string): Promise<string[]>;
  ttl(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

/** Where each hire is listed: [set key, hire key]. */
export function hireIndexEntries(hires: BoardHire[]): Array<[string, string]> {
  return hires.flatMap((h): Array<[string, string]> => {
    if (h.agent_id !== null) return [[HIRE_INDEX_KEYS.agent(h.agent_id), hireKey(h)]];
    return h.provider ? [[HIRE_INDEX_KEYS.provider(h.provider), hireKey(h)]] : [];
  });
}

/**
 * The last block a check may count hires up to: the cursor less the blocks the
 * next scan reads again. Null while the index is not built.
 */
export async function hireIndexAsOf(redis: Pick<HireIndexStore, 'get'>): Promise<number | null> {
  const [ready, cursor] = await Promise.all([redis.get(HIRE_INDEX_KEYS.ready), redis.get(HIRE_INDEX_KEYS.cursor)]);
  const block = cursor === null ? NaN : Number(cursor) - HIRE_INDEX_RESCAN_BLOCKS;
  return ready !== null && Number.isInteger(block) && block > 0 ? block : null;
}

/**
 * Stored hires of these agents (TermiX) and these provider addresses (ERC-8183)
 * in [fromBlock, toBlock], oldest first. Throws when a listed hire is not
 * stored: a hire count is never returned short.
 */
export async function readHireIndex(
  redis: Pick<HireIndexStore, 'smembers' | 'hmget'>,
  q: { agentIds: number[]; providers: string[]; fromBlock: number; toBlock: number },
): Promise<HireEvent[]> {
  const keys = new Set<string>();
  for (const k of [...q.agentIds.map(HIRE_INDEX_KEYS.agent), ...q.providers.map(HIRE_INDEX_KEYS.provider)]) {
    for (const member of await redis.smembers(k)) keys.add(member);
  }
  const fields = [...keys];
  const hires: BoardHire[] = [];
  for (let i = 0; i < fields.length; i += HMGET_BATCH) {
    const batch = fields.slice(i, i + HMGET_BATCH);
    const rows = await redis.hmget(HIRE_INDEX_KEYS.hires, ...batch);
    rows.forEach((raw, j) => {
      if (raw === null) throw new Error(`hire index: ${batch[j]} is listed but not stored`);
      hires.push(JSON.parse(raw) as BoardHire);
    });
  }
  return hires
    .filter((h) => h.block >= q.fromBlock && h.block <= q.toBlock)
    .sort((a, b) => a.block - b.block || a.log_index - b.log_index)
    .map((h) => ({ source: h.source, hirer: h.hirer, block: h.block, tx: h.tx }));
}

export interface FundingCacheCounters {
  alchemy_lookups: number;
  funding_cache_hits: number;
}

/**
 * A funding graph behind the Redis trace cache the board and the paid check
 * share (30 days per address) and an in-run memo. First funders are stored as
 * {from, block} (the same-hub rule compares blocks); "no funder yet" is not
 * stored, since a later transfer would change it. `pace` spaces the lookups
 * that reach Alchemy.
 */
export function cachedFundingGraph(
  base: FundingGraph,
  redis: Pick<HireIndexStore, 'get' | 'set' | 'hget' | 'hset' | 'ttl' | 'expire'>,
  opts: { pace?: <T>(fn: () => Promise<T>) => Promise<T>; counters?: FundingCacheCounters } = {},
): FundingGraph {
  const pace = opts.pace ?? (<T>(fn: () => Promise<T>) => fn());
  const counters = opts.counters ?? { alchemy_lookups: 0, funding_cache_hits: 0 };
  const inflight = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    let p = inflight.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      inflight.set(key, p);
      // A failed lookup is retried on the next attempt, not replayed.
      p.catch(() => inflight.delete(key));
    }
    return p;
  };
  const lookup = async <T>(
    address: string,
    field: string,
    codec: { read: (raw: string) => T; write: (v: T) => string | null },
    compute: () => Promise<T>,
    alchemy: boolean,
  ): Promise<T> => {
    const key = funderKey(address);
    const raw = await redis.hget(key, field);
    if (raw !== null) {
      counters.funding_cache_hits += 1;
      return codec.read(raw);
    }
    if (alchemy) counters.alchemy_lookups += 1;
    const value = alchemy ? await pace(compute) : await compute();
    const stored = codec.write(value);
    if (stored !== null) {
      await redis.hset(key, field, stored);
      // 30 days from the address's first lookup; later fields don't extend it, so hub and contract flags age out too.
      if ((await redis.ttl(key)) < 0) await redis.expire(key, FUNDER_TTL_SEC);
    }
    return value;
  };
  const flag = { read: (r: string) => r === '1', write: (v: boolean) => (v ? '1' : '0') };
  const funder = {
    read: (r: string) => JSON.parse(r) as FirstFunder,
    write: (v: FirstFunder | null) => (v ? JSON.stringify({ from: v.from, block: v.block }) : null),
  };
  return {
    firstFunder: (kind, address) => {
      const a = address.toLowerCase();
      return once(`f:${kind}:${a}`, () => lookup(a, kind, funder, () => base.firstFunder(kind, a), true));
    },
    isHub: (address) => {
      const a = address.toLowerCase();
      return once(`h:${a}`, () => lookup(a, 'hub', flag, () => base.isHub(a), true));
    },
    isContract: (address) => {
      const a = address.toLowerCase();
      return once(`c:${a}`, () => lookup(a, 'contract', flag, () => base.isContract(a), false));
    },
    hasTransfer: (from, to) => {
      const f = from.toLowerCase();
      const t = to.toLowerCase();
      return once(`t:${f}>${t}`, async () => {
        const key = pairKey(f, t);
        const cached = await redis.get(key);
        if (cached !== null) {
          counters.funding_cache_hits += 1;
          return cached === '1';
        }
        counters.alchemy_lookups += 1;
        const found = await pace(() => base.hasTransfer(f, t));
        await redis.set(key, found ? '1' : '0', 'EX', found ? FUNDER_TTL_SEC : PAIR_NONE_TTL_SEC);
        return found;
      });
    },
  };
}

/**
 * The runHireCheck inputs that count hires from the stored index and keep
 * funding traces in the shared cache. Throws HireIndexNotReadyError while the
 * index is not built or trails `head` by more than HIRE_INDEX_MAX_LAG_BLOCKS.
 */
export async function hireIndexInputs(redis: HireIndexStore, head: number): Promise<Pick<RunHireCheckInput, 'index' | 'wrapGraph'>> {
  const asOfBlock = await hireIndexAsOf(redis);
  if (asOfBlock === null) throw new HireIndexNotReadyError('hire index is not built yet');
  if (head - asOfBlock > HIRE_INDEX_MAX_LAG_BLOCKS) {
    throw new HireIndexNotReadyError(`hire index is ${head - asOfBlock} blocks behind the head (as of block ${asOfBlock})`);
  }
  return {
    index: { asOfBlock, events: (q) => readHireIndex(redis, q) },
    wrapGraph: (graph) => cachedFundingGraph(graph, redis),
  };
}
