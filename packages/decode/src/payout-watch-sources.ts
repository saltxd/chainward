// ─── Payout watch: live sources ───────────────────────────────────────────────
//
// Plain eth_getLogs with the listed wallets as the sender filter, from keyless
// public nodes: the live site's Alchemy key is not used.

import type { RiskChainRpc } from '@chainward/common';
import { TRANSFER_TOPIC, addressTopic, isBlockRangeCapMessage, type RpcLog } from './data-fetch.js';
import type { Destination, Gathering, WatchToken, WatchTransfer } from './payout-watch.js';
import { planLogChunks, type LogChunk, type RpcCall } from './rpc-fixtures.js';

/** Senders in one log filter. Measured 2026-12-29: 4,000 answer in under a second. */
export const SENDERS_PER_CALL = 1_000;
/** Block ranges read at the same time; the nodes are free ones. */
const READ_AT_ONCE = 3;
const RPC_TIMEOUT_MS = 20_000;
const TRIES = 4;
const MIN_SPAN = 50;
/** The start of a delegated wallet's code (EIP-7702): still a person's wallet, not a contract. */
const DELEGATED = '0xef0100';

type WatchLog = RpcLog & { data: string };

const hex = (n: number): string => `0x${n.toString(16)}`;
/** The node refused the size of the question, not the question. */
const tooWide = (err: unknown): boolean => err instanceof Error && (isBlockRangeCapMessage(err.message) || /response size|too (many|large)|timed? ?out/i.test(err.message));
const fromTopic = (topic: string): string => `0x${topic.slice(-40).toLowerCase()}`;

/** A small range first, then wider ones: a busy address shows that it is one in the first few hundred blocks. */
export function growing(from: number, to: number, widest: number): LogChunk[] {
  const chunks: LogChunk[] = [];
  for (let start = from, size = Math.min(200, widest); start <= to; ) {
    chunks.push({ from: start, to: Math.min(to, start + size - 1) });
    start += size;
    size = Math.min(widest, size * 3);
  }
  return chunks;
}

export interface WatchSource {
  head(): Promise<number>;
  timeOf(block: number): Promise<number>;
  /** The first block at or after this moment (unix seconds). */
  blockAt(at: number): Promise<number>;
  token(address: string): Promise<WatchToken>;
  /** What the listed wallets sent, oldest first. Throws rather than leave a hole. */
  sentBy(wallets: string[], tokens: WatchToken[], from: number, to: number): Promise<WatchTransfer[]>;
  /** Looks from a margin of seconds before the first payment to the same after the last, but not past `end`. */
  destination(g: Gathering, listed: ReadonlySet<string>, tokens: WatchToken[], marginSec: number, end: number): Promise<Destination>;
}

export function payoutWatchSource(opts: { rpcs: RiskChainRpc[]; rpcCall: RpcCall; pause?: (ms: number) => Promise<void> }): WatchSource {
  const pause = opts.pause ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));

  /** Each node in turn, then all of them again after a pause. "Too many blocks" won't get better by asking again. */
  async function ask<T>(method: string, params: unknown[]): Promise<T> {
    let last: unknown;
    for (let i = 0; i < TRIES; i++) {
      for (const rpc of opts.rpcs) {
        try {
          const res = await opts.rpcCall(rpc.url, method, params, RPC_TIMEOUT_MS);
          if (res === null || res === undefined) throw new Error(`${method}: empty answer`);
          return res as T;
        } catch (err) {
          last = tooWide(last) ? last : err;
        }
      }
      if (tooWide(last)) break;
      if (i < TRIES - 1) await pause(1_000 * (i + 1));
    }
    throw last instanceof Error ? last : new Error(String(last));
  }

  /** The widest span first; a refused range is read in halves. */
  async function logs(chunk: LogChunk, address: string[], topics: (string | string[] | null)[]): Promise<WatchLog[]> {
    try {
      const res = await ask<WatchLog[]>('eth_getLogs', [{ fromBlock: hex(chunk.from), toBlock: hex(chunk.to), address, topics }]);
      if (!Array.isArray(res)) throw new Error('eth_getLogs: not a list');
      return res;
    } catch (err) {
      const span = chunk.to - chunk.from + 1;
      if (span <= MIN_SPAN || !tooWide(err)) throw err;
      const middle = chunk.from + Math.floor(span / 2) - 1;
      return [...(await logs({ from: chunk.from, to: middle }, address, topics)), ...(await logs({ from: middle + 1, to: chunk.to }, address, topics))];
    }
  }

  const timeOf = async (block: number): Promise<number> => Number(BigInt((await ask<{ timestamp: string }>('eth_getBlockByNumber', [hex(block), false])).timestamp));
  const head = async (): Promise<number> => Number(BigInt(await ask<string>('eth_blockNumber', [])));
  const spanBlocks = opts.rpcs[0]!.logChunkBlocks;
  const secondsPerBlock = async (block: number): Promise<number> => {
    const back = Math.min(1_000, block - 1);
    return (((await timeOf(block)) - (await timeOf(block - back))) / back) || 1;
  };

  return {
    head,
    timeOf,
    async blockAt(at) {
      let low = 1;
      let high = await head();
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if ((await timeOf(mid)) < at) low = mid + 1;
        else high = mid;
      }
      return low;
    },
    async token(address) {
      const read = (data: string) => ask<string>('eth_call', [{ to: address, data }, 'latest']);
      const [symbol, decimals] = [await read('0x95d89b41'), await read('0x313ce567')];
      const text = Buffer.from(symbol.slice(2), 'hex').toString('utf8').replace(/[^\x21-\x7e]/g, '');
      return { address: address.toLowerCase(), symbol: text || address.slice(0, 10), decimals: Number(BigInt(decimals)), usd: false };
    },
    async sentBy(wallets, tokens, from, to) {
      const read = async (chunk: LogChunk): Promise<WatchTransfer[]> => {
        const found: WatchLog[] = [];
        for (let i = 0; i < wallets.length; i += SENDERS_PER_CALL) {
          const senders = wallets.slice(i, i + SENDERS_PER_CALL).map(addressTopic);
          found.push(...(await logs(chunk, tokens.map((t) => t.address), [TRANSFER_TOPIC, senders])));
        }
        if (found.length === 0) return [];
        // Block times run evenly inside one span, so its two ends date everything between them.
        const [a, b] = [await timeOf(chunk.from), await timeOf(chunk.to)];
        const each = chunk.to > chunk.from ? (b - a) / (chunk.to - chunk.from) : 0;
        return found.map((l) => {
          const block = Number(BigInt(l.blockNumber));
          return {
            from: fromTopic(l.topics[1]!),
            to: fromTopic(l.topics[2]!),
            token: l.address.toLowerCase(),
            raw: BigInt(l.data).toString(),
            tx: l.transactionHash.toLowerCase(),
            logIndex: Number(BigInt(l.logIndex)),
            block,
            at: Math.round(a + (block - chunk.from) * each),
          };
        });
      };
      const chunks = planLogChunks(from, to, spanBlocks).reverse();
      const out: WatchTransfer[] = [];
      for (let i = 0; i < chunks.length; i += READ_AT_ONCE) out.push(...(await Promise.all(chunks.slice(i, i + READ_AT_ONCE).map(read))).flat());
      return out;
    },
    async destination(g, listed, tokens, marginSec, end) {
      const others = new Set<string>();
      const [first, last] = [g.transfers[0]!.block, g.transfers.at(-1)!.block];
      const margin = Math.ceil(marginSec / (await secondsPerBlock(last)));
      const [from, to] = [Math.max(1, first - margin), Math.min(end, last + margin)];
      for (const chunk of [...growing(first, to, spanBlocks), ...growing(from, first - 1, spanBlocks)]) {
        for (const l of await logs(chunk, tokens.map((t) => t.address), [TRANSFER_TOPIC, null, addressTopic(g.to)])) {
          const sender = fromTopic(l.topics[1]!);
          if (!listed.has(sender) && BigInt(l.data) > 0n) others.add(sender);
        }
        if (others.size >= g.wallets.length) break;
      }
      const code = await ask<string>('eth_getCode', [g.to, 'latest']);
      return { isContract: code !== '0x' && !code.startsWith(DELEGATED), otherSenders: others.size };
    },
  };
}
