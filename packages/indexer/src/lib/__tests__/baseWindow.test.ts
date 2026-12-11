import { describe, expect, it } from 'vitest';
import { baseTimeOfBlock } from '@chainward/common';
import {
  ACP_TRACE_WINDOW_DAYS,
  BACKFILL_WINDOW_DAYS,
  REGISTRY_SCOUT_INITIAL_DAYS,
  REGISTRY_SCOUT_MAX_LAG_DAYS,
  baseLookbackStart,
  registryScoutStart,
} from '../baseWindow.js';

const DAY = 86_400;
const HEAD = 60_000_000n; // ~15 days of 200 ms blocks after the switch, 2 s blocks before

function spanSeconds(from: bigint, head: bigint): number {
  return baseTimeOfBlock(Number(head)) - baseTimeOfBlock(Number(from));
}

describe('baseLookbackStart', () => {
  it('starts a 30-day window at the block that is truly 30 days back', () => {
    const span = spanSeconds(baseLookbackStart(HEAD, 30), HEAD);
    expect(span).toBeGreaterThanOrEqual(30 * DAY);
    expect(span - 30 * DAY).toBeLessThan(2);
  });

  it('is 432,000 blocks for a day of 200 ms blocks', () => {
    expect(baseLookbackStart(HEAD, 1)).toBe(HEAD - 432_000n);
  });

  it('never goes below block 0', () => {
    expect(baseLookbackStart(1_000n, 30)).toBe(0n);
  });

  it('gives each indexer window its length', () => {
    expect(BACKFILL_WINDOW_DAYS).toBe(30);
    expect(ACP_TRACE_WINDOW_DAYS).toBe(30);
    expect(REGISTRY_SCOUT_INITIAL_DAYS).toBe(1);
    expect(baseLookbackStart(HEAD, REGISTRY_SCOUT_INITIAL_DAYS)).toBe(HEAD - 432_000n);
    expect(spanSeconds(baseLookbackStart(HEAD, BACKFILL_WINDOW_DAYS), HEAD)).toBeGreaterThanOrEqual(30 * DAY);
  });
});

describe('registryScoutStart', () => {
  const floor = baseLookbackStart(HEAD, REGISTRY_SCOUT_MAX_LAG_DAYS);

  it('starts a first run a day back', () => {
    expect(registryScoutStart(null, HEAD)).toEqual({ from: HEAD - 432_000n, gap: null });
  });

  it('continues from the cursor while it is at most 3 days behind', () => {
    expect(registryScoutStart(HEAD - 100n, HEAD)).toEqual({ from: HEAD - 99n, gap: null });
    expect(registryScoutStart(floor - 1n, HEAD)).toEqual({ from: floor, gap: null });
  });

  it('skips a cursor more than 3 days behind to 3 days back and returns the skipped blocks', () => {
    expect(floor).toBe(HEAD - 3n * 432_000n);
    expect(registryScoutStart(floor - 2n, HEAD)).toEqual({ from: floor, gap: { from: floor - 1n, to: floor - 1n } });
    // Production on 2026-12-11: cursor 50,892,809 (2026-09-05), head 69.17M
    const head = 69_170_000n;
    const { from, gap } = registryScoutStart(50_892_809n, head);
    expect(from).toBe(head - 1_296_000n);
    expect(gap).toEqual({ from: 50_892_810n, to: head - 1_296_001n });
  });

  it('keeps the lag limit well inside the ~31 days of logs the keyless RPC serves', () => {
    expect(REGISTRY_SCOUT_MAX_LAG_DAYS).toBe(3);
    expect(spanSeconds(floor, HEAD)).toBe(REGISTRY_SCOUT_MAX_LAG_DAYS * DAY);
  });
});
