// ─── Payout watch: saying that it can't see ───────────────────────────────────
//
// A watcher that has stopped reading looks exactly like one with nothing to
// report. So it says once when it has read nothing for half an hour, and once
// when it reads again.

/** No successful read for this long is worth a message. */
export const OUTAGE_SEC = 1_800;

/** Kept on disk: a watcher that is restarted over and over must not start counting from zero each time. */
export interface HealthState {
  /** Unix seconds; null while reads succeed. */
  failingSince: number | null;
  /** The message about this outage went out. */
  told: boolean;
}

export const HEALTHY: HealthState = { failingSince: null, told: false };

export class WatchHealth {
  /** When the look now running last saved something, or began. Null between looks. */
  private busySince: number | null = null;
  /** When the look now running last got an answer. */
  private aliveAt = 0;

  constructor(private current: HealthState = HEALTHY) {}

  get state(): HealthState {
    return this.current;
  }

  begin(now: number): void {
    this.busySince = now;
    this.aliveAt = now;
  }

  /** A node answered. A long read is not a hang, but only a saved piece ends an outage: reading the same first half over and over is one. */
  alive(now: number): void {
    this.aliveAt = now;
  }

  /** Something was read and saved. True when an outage that was told is over. */
  read(now: number): boolean {
    const back = this.current.told;
    this.current = HEALTHY;
    this.busySince = now;
    this.aliveAt = now;
    return back;
  }

  /** The look ended well: waiting for the next one is not an outage. */
  finish(): void {
    this.busySince = null;
  }

  fail(now: number): void {
    this.current = { ...this.current, failingSince: this.current.failingSince ?? this.busySince ?? now };
    this.busySince = null;
  }

  /** Whether to say now that it can't see. A look that hangs counts as much as one that fails. */
  due(now: number): boolean {
    const since = this.busySince === null ? this.current.failingSince : this.aliveAt;
    return !this.current.told && since !== null && now - since >= OUTAGE_SEC;
  }

  tell(now: number): void {
    this.current = { failingSince: this.current.failingSince ?? this.busySince ?? now, told: true };
  }
}
