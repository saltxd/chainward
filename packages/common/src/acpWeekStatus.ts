// Whether a weekly digest week's ACP revenue and job figures were reported at all.
//
// The digest's ACP revenue and jobs for a week are the change in Virtuals' cumulative
// per-agent totals (acpx.virtuals.io) between two weekly snapshots. When that API stops
// updating, the change is exactly zero, and the digest printed "$0 revenue, 0 jobs" as
// if agents had earned nothing. A zero change means Virtuals reported nothing new, not
// that agents earned $0: from 2026-09-29 the API returned the same totals every day
// while ACP v2 kept settling jobs on-chain. Such a week is "not reported", and its
// revenue, jobs and profit are unknown rather than zero.

export interface AcpWeekStatus {
  /** False when Virtuals' figures did not change this week, so revenue and jobs are unknown. */
  reported: boolean;
  /** Monday (YYYY-MM-DD) of the latest digest week whose figures changed, or null if none is on record. */
  lastChangedWeekStart: string | null;
}

export interface AcpWeekFigures {
  /** Monday of the digest week, YYYY-MM-DD. */
  weekStart: string;
  totalRevenue: number | null | undefined;
  totalJobs: number | null | undefined;
}

/** True when the week's snapshot diff moved: some revenue or some jobs. */
export function acpFiguresChanged(f: Pick<AcpWeekFigures, 'totalRevenue' | 'totalJobs'>): boolean {
  return (f.totalRevenue ?? 0) !== 0 || (f.totalJobs ?? 0) !== 0;
}

/**
 * The status of one digest week, given that week's figures and the digest weeks on
 * record (any order; later weeks and the week itself are ignored).
 */
export function acpWeekStatus(week: AcpWeekFigures, otherWeeks: readonly AcpWeekFigures[]): AcpWeekStatus {
  if (acpFiguresChanged(week)) return { reported: true, lastChangedWeekStart: week.weekStart };
  let last: string | null = null;
  for (const w of otherWeeks) {
    if (w.weekStart < week.weekStart && acpFiguresChanged(w) && (last === null || w.weekStart > last)) {
      last = w.weekStart;
    }
  }
  return { reported: false, lastChangedWeekStart: last };
}

interface AcpHeadlineFields {
  totalRevenue?: number | null;
  totalJobs?: number | null;
  netProfit?: number | null;
  wow?: Record<string, number | null> | null;
}

/**
 * The headline with its status attached. For a week that was not reported, revenue,
 * jobs and profit (and their week-over-week changes) become null: unknown, not zero.
 */
export function applyAcpWeekStatus<H extends AcpHeadlineFields>(
  headline: H,
  status: AcpWeekStatus,
): H & { acp: AcpWeekStatus } {
  if (status.reported) return { ...headline, acp: status };
  return {
    ...headline,
    totalRevenue: null,
    totalJobs: null,
    netProfit: null,
    wow: headline.wow ? { ...headline.wow, revenueChange: null, profitChange: null, jobsChange: null } : headline.wow,
    acp: status,
  };
}

/** A date or date string as YYYY-MM-DD. */
export function toWeekStart(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function toFigure(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * weekly_digests rows selected as
 * `week_start, headline->>'totalRevenue' AS total_revenue, headline->>'totalJobs' AS total_jobs`.
 */
export function acpWeekFiguresFromRows(rows: ReadonlyArray<Record<string, unknown>>): AcpWeekFigures[] {
  return rows.map((r) => ({
    weekStart: toWeekStart(r['week_start']),
    totalRevenue: toFigure(r['total_revenue']),
    totalJobs: toFigure(r['total_jobs']),
  }));
}

/** "Sep 28, 2026" for a YYYY-MM-DD week start. */
export function formatAcpWeek(weekStart: string): string {
  return new Date(`${weekStart}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * One sentence for a week that was not reported, naming the last earlier week the
 * figures changed. It says nothing about later weeks: the note is stored with the
 * week's headline, and a claim like "the same totals since" turns false as soon as a
 * later week moves (2026-08-31 and 2026-09-14 were quiet weeks between moving ones).
 */
export function acpNotReportedNote(status: AcpWeekStatus): string {
  const thisWeek = `Virtuals' ACP revenue and job totals did not change this week`;
  return status.lastChangedWeekStart
    ? `${thisWeek}; they last changed in the week of ${formatAcpWeek(status.lastChangedWeekStart)}.`
    : `${thisWeek}.`;
}
