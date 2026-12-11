import { baseBlockAt, baseBlocksBack, baseTimeOfBlock } from '@chainward/common';

/** Days of history a new agent's backfill reads. */
export const BACKFILL_WINDOW_DAYS = 30;
/** Days of an ACP wallet's transfers the wallet tracer reads. */
export const ACP_TRACE_WINDOW_DAYS = 30;
/** How far back the registry scout starts on its first run. */
export const REGISTRY_SCOUT_INITIAL_DAYS = 1;

/**
 * The Base block a look-back window of `days` starts at, counted from `head`.
 * Base's block time changed from 2 s to 200 ms on 2026-11-05, so a day is not a
 * fixed number of blocks: this walks the real schedule.
 */
export function baseLookbackStart(head: bigint, days: number): bigint {
  return BigInt(baseBlocksBack(Number(head), days * 86_400));
}

/**
 * How far behind the head the registry scout may fall before it skips ahead. The keyless RPC it reads
 * (publicnode) serves eth_getLogs for about the last 31 days only and refuses older ranges ("Archive requests
 * require a personal token"), and a run gains 6 hours on the head, so a 3-day lag stays readable and clears in
 * 3 days. A cursor older than this once wedged the scout: every run failed on its first chunk from 2026-10-21.
 */
export const REGISTRY_SCOUT_MAX_LAG_DAYS = 3;

/**
 * Where a registry scout run starts, given the saved cursor (the last block scanned) and the head. No cursor:
 * REGISTRY_SCOUT_INITIAL_DAYS back. A cursor more than REGISTRY_SCOUT_MAX_LAG_DAYS behind: that many days back,
 * with the blocks skipped returned as `gap` so the caller can log and record them.
 */
export function registryScoutStart(
  cursor: bigint | null,
  head: bigint,
): { from: bigint; gap: { from: bigint; to: bigint } | null } {
  if (cursor === null) return { from: baseLookbackStart(head, REGISTRY_SCOUT_INITIAL_DAYS), gap: null };
  const next = cursor + 1n;
  const floor = baseLookbackStart(head, REGISTRY_SCOUT_MAX_LAG_DAYS);
  if (next >= floor) return { from: next, gap: null };
  return { from: floor, gap: { from: next, to: floor - 1n } };
}

/** How often the registry scout runs. */
export const REGISTRY_SCOUT_INTERVAL_SEC = 6 * 3_600;
/** Blocks per eth_getLogs call: public RPCs refuse ranges much over this. */
export const REGISTRY_SCOUT_CHUNK_BLOCKS = 10_000n;

/**
 * The block ranges one registry scout run scans, oldest first, contiguous, each at most
 * REGISTRY_SCOUT_CHUNK_BLOCKS blocks, up to the head. A run covers twice the run interval in time (by the
 * Base block schedule, so 216,000 blocks on 200 ms blocks) so a short outage or late run catches up.
 */
export function registryScoutChunks(fromBlock: bigint, head: bigint): Array<{ from: bigint; to: bigint }> {
  const runEnd = BigInt(baseBlockAt(baseTimeOfBlock(Number(fromBlock)) + 2 * REGISTRY_SCOUT_INTERVAL_SEC));
  const end = runEnd < head ? runEnd : head;
  const chunks: Array<{ from: bigint; to: bigint }> = [];
  for (let from = fromBlock; from <= end; from += REGISTRY_SCOUT_CHUNK_BLOCKS) {
    const to = from + REGISTRY_SCOUT_CHUNK_BLOCKS - 1n;
    chunks.push({ from, to: to < end ? to : end });
  }
  return chunks;
}
