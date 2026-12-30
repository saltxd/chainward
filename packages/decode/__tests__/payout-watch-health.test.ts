import { describe, expect, it } from 'vitest';
import { OUTAGE_SEC, WatchHealth } from '../src/payout-watch-health.js';

const MIN = 60;

describe('WatchHealth', () => {
  it('speaks up once after 30 minutes without a read, and once when it reads again', () => {
    const h = new WatchHealth();
    expect(OUTAGE_SEC).toBe(30 * MIN);
    h.begin(0);
    h.fail(1 * MIN);
    expect(h.due(29 * MIN)).toBe(false);
    expect(h.due(30 * MIN)).toBe(true);
    h.tell(30 * MIN);
    h.begin(31 * MIN);
    h.fail(32 * MIN);
    expect(h.due(300 * MIN)).toBe(false);
    h.begin(301 * MIN);
    expect(h.read(302 * MIN)).toBe(true);
    expect(h.read(303 * MIN)).toBe(false);
  });

  it('counts from the last read, not from the last failure', () => {
    const h = new WatchHealth();
    for (let m = 0; m < 30; m += 5) {
      h.begin(m * MIN);
      h.fail(m * MIN + 30);
    }
    expect(h.due(30 * MIN)).toBe(true);
  });

  it('starts over after every piece that was read', () => {
    const h = new WatchHealth();
    h.begin(0);
    h.read(25 * MIN);
    h.fail(40 * MIN);
    expect(h.due(54 * MIN)).toBe(false);
    expect(h.due(55 * MIN)).toBe(true);
  });

  it('notices a look that hangs', () => {
    const h = new WatchHealth();
    h.begin(0);
    expect(h.due(30 * MIN)).toBe(true);
  });

  it('does not take a long read for a hang, but does take reading without getting anywhere for an outage', () => {
    const h = new WatchHealth();
    h.begin(0);
    for (let m = 1; m <= 50; m++) h.alive(m * MIN);
    expect(h.due(51 * MIN)).toBe(false);
    h.fail(51 * MIN);
    expect(h.due(51 * MIN)).toBe(true);
  });

  it('does not take the wait between two looks for an outage', () => {
    const h = new WatchHealth();
    h.begin(0);
    h.read(1 * MIN);
    h.finish();
    expect(h.due(600 * MIN)).toBe(false);
  });

  it('keeps counting when the process is started again', () => {
    const first = new WatchHealth();
    first.begin(0);
    first.fail(1 * MIN);
    const second = new WatchHealth(JSON.parse(JSON.stringify(first.state)));
    second.begin(31 * MIN);
    expect(second.due(31 * MIN)).toBe(false);
    second.fail(32 * MIN);
    expect(second.due(32 * MIN)).toBe(true);
  });
});
