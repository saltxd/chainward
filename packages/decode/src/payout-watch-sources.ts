// ─── Payout watch: live sources ───────────────────────────────────────────────
//
// Plain eth_getLogs with the listed wallets as the sender filter, from keyless
// public nodes: the live site's Alchemy key is not used. Free nodes give out, so
// calls are paced and shared between them, and a node that refuses is left alone
// for a while. Old blocks come from a copy of your own, where there is one.

import { TRANSFER_TOPIC, addressTopic, isBlockRangeCapMessage, type RpcLog } from './data-fetch.js';
import { countable, type Destination, type Gathering, type WatchToken, type WatchTransfer } from './payout-watch.js';
import { planLogChunks, type LogChunk, type RpcCall } from './rpc-fixtures.js';

export interface WatchNode {
  url: string;
  /** The widest range it answers. */
  logChunkBlocks: number;
  /** The most senders it takes in one filter. */
  senders: number;
  /** The least time between two calls it puts up with, when that is more than QUICK_GAP_MS. */
  gapMs?: number;
  /** So slow that it is only asked when none of the others can answer. */
  spare?: boolean;
}

/** A copy of your own that ends some days back: eth_blockNumber is its last block, and it refuses what it doesn't hold. It may leave out transfers of nothing. */
export interface WatchHistory extends WatchNode {
  /** The tokens it has. */
  tokens: string[];
}

/** Read this far behind the newest block, in seconds: a block that young can still be replaced. */
export const TIP_LAG_SEC = 120;
/** A node whose newest block is older than this has stopped following the chain. */
export const STALE_HEAD_SEC = 300;
/** Blocks the current block time is measured over. */
const RATE_SAMPLE_BLOCKS = 600;

/** Gap between calls to one node: short at first, longer once a catch-up has asked it this often in ten minutes. Tenderly refused after 1,883 calls at 6 a second (2026-12-29). */
export const QUICK_GAP_MS = 200;
export const SLOW_GAP_MS = 600;
export const QUICK_CALLS = 200;
const RECENT_MS = 600_000;
/** A node that says "too many requests" is left alone this long, twice as long each time it says so again. */
const REST_MS = 60_000;
const REST_MAX_MS = 600_000;
/** All nodes are tried this often before a read counts as failed. */
const ROUNDS = 4;

const RPC_TIMEOUT_MS = 20_000;
/** Block ranges read at the same time. */
const READ_AT_ONCE = 3;
const MIN_SPAN = 50;
/** Blocks in the first look at an address. */
const FIRST_LOOK = 200;
/** A timeout on a range wider than this may be the range's fault. */
const TIMEOUT_SPAN = 1_000;
/** The start of a delegated wallet's code (EIP-7702): still a person's wallet, not a contract. */
const DELEGATED = '0xef0100';

type WatchLog = RpcLog & { data: string; blockTimestamp?: string };

interface Filter {
  tokens: string[];
  /** Paid by one of these. */
  senders?: string[];
  /** Paid to one of these. */
  to?: string[];
}

const hex = (n: number): string => `0x${n.toString(16)}`;
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
/** The node refused the size of the question, not the question. */
const tooWide = (err: unknown): boolean => isBlockRangeCapMessage(messageOf(err)) || /response size|too (many (results|logs)|large)|more than \d+ results/i.test(messageOf(err));
const timedOut = (err: unknown): boolean => /timed? ?out/i.test(messageOf(err));
const refused = (err: unknown): boolean => !tooWide(err) && /\b429\b|rate.?limit|request limit|too many requests|capacity/i.test(messageOf(err));
const fromTopic = (topic: string): string => `0x${topic.slice(-40).toLowerCase()}`;

export interface Tip {
  /** The newest block old enough to read, and its time. */
  block: number;
  at: number;
  /** Measured just now, never assumed: Base went from 2 seconds to 0.2 on 2026-11-05. */
  secondsPerBlock: number;
}

export interface WatchSource {
  tip(): Promise<Tip>;
  timeOf(block: number): Promise<number>;
  /** The first block at or after this moment (unix seconds). */
  blockAt(at: number): Promise<number>;
  token(address: string): Promise<WatchToken>;
  /** What the listed wallets sent, oldest first. Throws rather than leave a hole. */
  sentBy(wallets: string[], tokens: WatchToken[], from: number, to: number): Promise<WatchTransfer[]>;
  /**
   * Who else paid these addresses, from a margin of seconds before the first payment to the same after the
   * last, but not past `end`. `theirs` are the listed wallets and their go-betweens. All in one pass.
   */
  destinations(gatherings: Gathering[], theirs: ReadonlySet<string>, tokens: WatchToken[], marginSec: number, end: number): Promise<Destination[]>;
  /** Calls made so far, by node. */
  calls(): Record<string, number>;
}

export interface WatchSourceOptions {
  nodes: WatchNode[];
  rpcCall: RpcCall;
  pause?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Called for every range of payments that was read. */
  onRead?: () => void;
  history?: WatchHistory;
  /** Told once when the history copy can't be used, and why. The live nodes read those blocks then. */
  onHistoryLost?: (why: string) => void;
}

export function payoutWatchSource(opts: WatchSourceOptions): WatchSource {
  const pause = opts.pause ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const started = (n: WatchNode, own = false) => ({ ...n, own, recent: [] as number[], next: 0, restUntil: 0, restMs: REST_MS, calls: 0, head: 0 });
  const nodes = opts.nodes.map((n) => started(n));
  const history = opts.history ? started(opts.history, true) : null;
  type Node = (typeof nodes)[number];

  const gapOf = (n: Node): number => (n.own ? 0 : Math.max(n.gapMs ?? 0, n.recent.length < QUICK_CALLS ? QUICK_GAP_MS : SLOW_GAP_MS));

  async function call<T>(node: Node, method: string, params: unknown[]): Promise<T> {
    const at = now();
    node.recent = node.recent.filter((t) => t > at - RECENT_MS);
    const slot = Math.max(at, node.next);
    node.next = slot + gapOf(node);
    node.recent.push(slot);
    node.calls += 1;
    if (slot > at) await pause(slot - at);
    try {
      const res = await opts.rpcCall(node.url, method, params, RPC_TIMEOUT_MS);
      if (res === null || res === undefined) throw new Error(`${method}: empty answer`);
      node.restMs = REST_MS;
      return res as T;
    } catch (err) {
      // Too many calls, or blocks it no longer has: either way the others are the ones to ask for now.
      if (!tooWide(err) && !timedOut(err)) {
        node.restUntil = now() + node.restMs;
        node.restMs = Math.min(REST_MAX_MS, node.restMs * 2);
      }
      throw err;
    }
  }

  /**
   * One read, from the node that has done the least for its pace in the last ten
   * minutes, so that no one of them carries a long catch-up alone. A resting node
   * is only asked when the others are resting too.
   */
  async function read<T>(task: (node: Node) => Promise<T>, callsAt: (node: Node) => number = () => 1): Promise<T> {
    const load = (n: Node): number => (n.recent.length + callsAt(n)) * gapOf(n);
    let last: unknown;
    for (let round = 0; round < ROUNDS; round++) {
      const awake = nodes.filter((n) => n.restUntil <= now());
      for (const node of (awake.length > 0 ? awake : [...nodes]).sort((a, b) => Number(a.spare ?? false) - Number(b.spare ?? false) || load(a) - load(b))) {
        try {
          return await task(node);
        } catch (err) {
          last = err;
        }
      }
      if (round < ROUNDS - 1) await pause(1_000 * 2 ** round * (refused(last) ? 8 : 1));
    }
    throw last instanceof Error ? last : new Error(String(last));
  }

  const ask = <T>(method: string, params: unknown[]): Promise<T> => read((node) => call<T>(node, method, params));

  /** One range from one node, in halves when it finds the range too wide. */
  async function range(node: Node, chunk: LogChunk, f: Filter): Promise<WatchLog[]> {
    const topics = [TRANSFER_TOPIC, f.senders?.map(addressTopic) ?? null, ...(f.to ? [f.to.map(addressTopic)] : [])];
    try {
      const res = await call<WatchLog[]>(node, 'eth_getLogs', [{ fromBlock: hex(chunk.from), toBlock: hex(chunk.to), address: f.tokens, topics }]);
      if (!Array.isArray(res)) throw new Error('eth_getLogs: not a list');
      opts.onRead?.();
      return res;
    } catch (err) {
      const span = chunk.to - chunk.from + 1;
      if (span <= MIN_SPAN || !(tooWide(err) || (timedOut(err) && span > TIMEOUT_SPAN))) throw err;
      const middle = chunk.from + Math.floor(span / 2) - 1;
      return [...(await range(node, { from: chunk.from, to: middle }, f)), ...(await range(node, { from: middle + 1, to: chunk.to }, f))];
    }
  }

  /** A node that has not got to a block yet answers "no payments" there, not "I don't know". */
  async function reaches(node: Node, block: number): Promise<void> {
    if (block <= node.head) return;
    node.head = Number(BigInt(await call<string>(node, 'eth_blockNumber', [])));
    if (block > node.head) throw new Error(`the node is only at block ${node.head}, not at ${block} yet`);
  }

  /** A whole range from one node, in the steps it takes. */
  async function whole(node: Node, chunk: LogChunk, f: Filter): Promise<WatchLog[]> {
    await reaches(node, chunk.to);
    const out: WatchLog[] = [];
    const senders = f.senders ?? [];
    for (const part of planLogChunks(chunk.from, chunk.to, node.logChunkBlocks).reverse()) {
      for (let i = 0; i < Math.max(1, senders.length); i += node.senders) {
        out.push(...(await range(node, part, f.senders ? { ...f, senders: senders.slice(i, i + node.senders) } : f)));
      }
    }
    return out;
  }

  /** Another node starts the range over, so nothing is read half from one and half from none. */
  const live = (chunk: LogChunk, f: Filter): Promise<WatchLog[]> =>
    read((node) => whole(node, chunk, f), (n) => Math.ceil((chunk.to - chunk.from + 1) / n.logChunkBlocks) * Math.ceil((f.senders?.length ?? 1) / n.senders));

  let lost = false;
  function historyFailed(err: unknown): void {
    if (!lost) opts.onHistoryLost?.(messageOf(err));
    lost = true;
  }

  /** The last block the history copy has. 0 without one, or while it is resting after a failure. */
  async function heldUntil(): Promise<number> {
    if (!history || history.restUntil > now()) return 0;
    try {
      history.head = Number(BigInt(await call<string>(history, 'eth_blockNumber', [])));
      return history.head;
    } catch (err) {
      historyFailed(err);
      return 0;
    }
  }

  /** From the history copy where it reaches (`held`), and from the live nodes for everything else. */
  async function logs(chunk: LogChunk, f: Filter, held: number): Promise<WatchLog[]> {
    const has = chunk.to <= held ? f.tokens.filter((t) => opts.history!.tokens.includes(t)) : [];
    const rest = f.tokens.filter((t) => !has.includes(t));
    const old = async (): Promise<WatchLog[]> => {
      const kept = { ...f, tokens: has };
      try {
        const found = await whole(history!, chunk, kept);
        lost = false;
        return found;
      } catch (err) {
        historyFailed(err);
        return inSteps(chunk, kept);
      }
    };
    const inSteps = async (c: LogChunk, g: Filter): Promise<WatchLog[]> => {
      const out: WatchLog[] = [];
      for (const part of planLogChunks(c.from, c.to, widest).reverse()) out.push(...(await live(part, g)));
      return out;
    };
    return [...(has.length > 0 ? await old() : []), ...(rest.length > 0 ? await inSteps(chunk, { ...f, tokens: rest }) : [])];
  }

  /** Newest first, cut where the history copy ends: wide steps before it, the live nodes' steps after. */
  const steps = (from: number, to: number, held: number): LogChunk[] => [
    ...(to > held ? planLogChunks(Math.max(from, held + 1), to, widest) : []),
    ...(from <= held ? planLogChunks(from, Math.min(to, held), history!.logChunkBlocks) : []),
  ];

  const times = new Map<number, Promise<number>>();
  const timeOf = (block: number): Promise<number> => {
    const known = times.get(block);
    if (known) return known;
    const time = ask<{ timestamp: string }>('eth_getBlockByNumber', [hex(block), false]).then((b) => Number(BigInt(b.timestamp)));
    times.set(block, time);
    time.catch(() => times.delete(block));
    return time;
  };
  /** A node dates its logs, or the block does. */
  const dateOf = (l: WatchLog): Promise<number> | number => Number(BigInt(l.blockTimestamp || '0x0')) || timeOf(Number(BigInt(l.blockNumber)));

  const newest = (): Promise<{ block: number; at: number }> =>
    read(async (node) => {
      const b = await call<{ number: string; timestamp: string }>(node, 'eth_getBlockByNumber', ['latest', false]);
      const at = Number(BigInt(b.timestamp));
      const age = Math.round(now() / 1000) - at;
      if (age > STALE_HEAD_SEC) throw new Error(`the node's newest block is ${Math.round(age / 60)} minutes old`);
      return { block: Number(BigInt(b.number)), at };
    });
  const secondsPerBlock = async (block: number): Promise<number> => {
    const back = Math.min(RATE_SAMPLE_BLOCKS, block - 1);
    return (((await timeOf(block)) - (await timeOf(block - back))) / back) || 1;
  };
  const widest = nodes[0]!.logChunkBlocks;

  return {
    timeOf,
    calls: () => Object.fromEntries([...(history ? [history] : []), ...nodes].map((n) => [new URL(n.url).host, n.calls])),
    async tip() {
      const head = await newest();
      const back = Math.min(RATE_SAMPLE_BLOCKS, head.block - 1);
      const perBlock = ((head.at - (await timeOf(head.block - back))) / back) || 1;
      let lag = Math.ceil(TIP_LAG_SEC / perBlock);
      // The rate can have changed inside the lag, so the block's own time has the last word.
      for (;;) {
        const block = Math.max(1, head.block - lag);
        const at = await timeOf(block);
        if (block === 1 || head.at - at >= TIP_LAG_SEC) return { block, at, secondsPerBlock: perBlock };
        lag = Math.ceil(lag * 1.5);
      }
    },
    async blockAt(at) {
      let [low, lowAt] = [1, await timeOf(1)];
      const head = await newest();
      let [high, highAt] = [head.block, head.at];
      if (at <= lowAt) return low;
      if (at > highAt) return high;
      // Guess from the times at both ends, and halve every other time in case the block time changed in between.
      for (let guess = true; high - low > 1; guess = !guess) {
        const mid = guess ? low + Math.round(((at - lowAt) / (highAt - lowAt)) * (high - low)) : Math.floor((low + high) / 2);
        const block = Math.min(high - 1, Math.max(low + 1, mid));
        const time = await timeOf(block);
        if (time < at) [low, lowAt] = [block, time];
        else [high, highAt] = [block, time];
      }
      return high;
    },
    async token(address) {
      const [symbol, decimals] = [await ask<string>('eth_call', [{ to: address, data: '0x95d89b41' }, 'latest']), await ask<string>('eth_call', [{ to: address, data: '0x313ce567' }, 'latest'])];
      const text = Buffer.from(symbol.slice(2), 'hex').toString('utf8').replace(/[^\x21-\x7e]/g, '');
      return { address: address.toLowerCase(), symbol: text || address.slice(0, 10), decimals: Number(BigInt(decimals)), usd: false };
    },
    async sentBy(wallets, tokens, from, to) {
      const f: Filter = { tokens: tokens.map((t) => t.address), senders: wallets };
      const held = await heldUntil();
      const chunks = steps(from, to, held).reverse();
      const out: WatchTransfer[] = [];
      for (let i = 0; i < chunks.length; i += READ_AT_ONCE) {
        for (const l of (await Promise.all(chunks.slice(i, i + READ_AT_ONCE).map((c) => logs(c, f, held)))).flat()) {
          out.push({
            from: fromTopic(l.topics[1]!),
            to: fromTopic(l.topics[2]!),
            token: l.address.toLowerCase(),
            raw: BigInt(l.data).toString(),
            tx: l.transactionHash.toLowerCase(),
            logIndex: Number(BigInt(l.logIndex)),
            block: Number(BigInt(l.blockNumber)),
            at: await dateOf(l),
          });
        }
      }
      return out;
    },
    async destinations(gatherings, theirs, tokens, marginSec, end) {
      if (gatherings.length === 0) return [];
      const margin = Math.ceil(marginSec / (await secondsPerBlock(gatherings[0]!.transfers.at(-1)!.block)));
      const looks = gatherings.map((g) => {
        const [first, last] = [g.transfers[0]!.block, g.transfers.at(-1)!.block];
        return { to: g.to, enough: g.wallets.length, first, from: Math.max(1, first - margin), until: Math.min(end, last + margin), others: new Set<string>() };
      });
      const held = await heldUntil();
      const look = async (chunk: LogChunk): Promise<void> => {
        const open = looks.filter((x) => x.others.size < x.enough && x.from <= chunk.to && x.until >= chunk.from);
        if (open.length === 0) return;
        const found = await logs(chunk, { tokens: tokens.map((t) => t.address), to: [...new Set(open.map((x) => x.to))] }, held);
        const paid = found.map((l) => ({ from: fromTopic(l.topics[1]!), to: fromTopic(l.topics[2]!), block: Number(BigInt(l.blockNumber)), token: l.address.toLowerCase(), raw: BigInt(l.data).toString() }));
        // Scammers send dust to any address that was just paid: no sign that other people use it.
        for (const p of countable(paid, tokens)) {
          if (theirs.has(p.from)) continue;
          for (const x of open) if (x.to === p.to && p.block >= x.from && p.block <= x.until) x.others.add(p.from);
        }
      };
      // A busy address shows that it is one in its first blocks, and is not asked about again.
      for (const x of looks) await look({ from: x.first, to: Math.min(x.until, x.first + FIRST_LOOK - 1) });
      const [low, start, high] = [Math.min(...looks.map((x) => x.from)), Math.min(...looks.map((x) => x.first)), Math.max(...looks.map((x) => x.until))];
      const chunks = [...steps(start, high, held).reverse(), ...steps(low, start - 1, held)];
      for (let i = 0; i < chunks.length; i += READ_AT_ONCE) await Promise.all(chunks.slice(i, i + READ_AT_ONCE).map(look));
      const codes = new Map<string, string>();
      for (const { to } of looks) if (!codes.has(to)) codes.set(to, await ask<string>('eth_getCode', [to, 'latest']));
      return looks.map((x) => ({ isContract: codes.get(x.to) !== '0x' && !codes.get(x.to)!.startsWith(DELEGATED), otherSenders: x.others.size }));
    },
  };
}
