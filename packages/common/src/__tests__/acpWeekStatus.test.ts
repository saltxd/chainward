import { describe, expect, it } from 'vitest';
import {
  acpFiguresChanged,
  acpNotReportedNote,
  acpWeekFiguresFromRows,
  acpWeekStatus,
  applyAcpWeekStatus,
  formatAcpWeek,
  toWeekStart,
  type AcpWeekFigures,
} from '../acpWeekStatus.js';
import { renderDigestThread, type DigestSummary } from '../digestThread.js';

// The production digest headlines (weekly_digests, read 2026-12-11): Virtuals' ACP API
// froze on 2026-09-29, and every digest since printed "$0 revenue, 0 jobs".
const PRODUCTION: AcpWeekFigures[] = [
  { weekStart: '2026-09-14', totalRevenue: 0, totalJobs: 0 },
  { weekStart: '2026-09-21', totalRevenue: 25.46, totalJobs: 2546 },
  { weekStart: '2026-09-28', totalRevenue: 0.87, totalJobs: 87 },
  { weekStart: '2026-10-05', totalRevenue: 0, totalJobs: 0 },
  { weekStart: '2026-10-12', totalRevenue: 0, totalJobs: 0 },
  { weekStart: '2026-11-23', totalRevenue: 0, totalJobs: 0 },
  { weekStart: '2026-11-30', totalRevenue: 0, totalJobs: 0 },
];

describe('acpWeekStatus', () => {
  it('reports a week whose figures moved, as its own last change', () => {
    expect(acpWeekStatus(PRODUCTION[2]!, PRODUCTION)).toEqual({ reported: true, lastChangedWeekStart: '2026-09-28' });
  });

  it('marks a frozen week not reported, with the last week the figures moved', () => {
    expect(acpWeekStatus(PRODUCTION[6]!, PRODUCTION)).toEqual({ reported: false, lastChangedWeekStart: '2026-09-28' });
  });

  it('ignores later weeks and the week itself', () => {
    // 2026-09-14 was quiet; the weeks after it moved, but they cannot be its "last change".
    expect(acpWeekStatus(PRODUCTION[0]!, PRODUCTION)).toEqual({ reported: false, lastChangedWeekStart: null });
  });

  it('counts jobs alone, or revenue alone, as movement', () => {
    expect(acpFiguresChanged({ totalRevenue: 0, totalJobs: 3 })).toBe(true);
    expect(acpFiguresChanged({ totalRevenue: 0.01, totalJobs: 0 })).toBe(true);
    expect(acpFiguresChanged({ totalRevenue: null, totalJobs: undefined })).toBe(false);
  });

  it('treats an already-marked week (null figures) as no movement', () => {
    const weeks = [
      { weekStart: '2026-09-28', totalRevenue: 0.87, totalJobs: 87 },
      { weekStart: '2026-12-07', totalRevenue: null, totalJobs: null },
    ];
    expect(acpWeekStatus({ weekStart: '2026-12-14', totalRevenue: 0, totalJobs: 0 }, weeks).lastChangedWeekStart).toBe(
      '2026-09-28',
    );
  });
});

describe('applyAcpWeekStatus', () => {
  const headline = {
    totalRevenue: 0,
    totalGas: 16.97,
    netProfit: -16.97,
    activeAgents: 81,
    totalJobs: 0,
    newAgents: 0,
    wow: { revenueChange: null, gasChange: 592.6, profitChange: -592.6, activeAgentsChange: -2.4, jobsChange: null },
  };

  it('blanks revenue, jobs and profit (and their changes) for a week not reported', () => {
    const out = applyAcpWeekStatus(headline, { reported: false, lastChangedWeekStart: '2026-09-28' });
    expect(out).toMatchObject({ totalRevenue: null, totalJobs: null, netProfit: null, totalGas: 16.97, activeAgents: 81 });
    expect(out.wow).toEqual({ revenueChange: null, gasChange: 592.6, profitChange: null, activeAgentsChange: -2.4, jobsChange: null });
    expect(out.acp).toEqual({ reported: false, lastChangedWeekStart: '2026-09-28' });
  });

  it('keeps a reported week as it is, with its status', () => {
    const reported = { ...headline, totalRevenue: 25.46, totalJobs: 2546, netProfit: 8.49 };
    const out = applyAcpWeekStatus(reported, { reported: true, lastChangedWeekStart: '2026-09-21' });
    expect(out).toEqual({ ...reported, acp: { reported: true, lastChangedWeekStart: '2026-09-21' } });
  });
});

describe('row parsing and wording', () => {
  it('reads weekly_digests rows (dates, numeric strings, nulls)', () => {
    const rows = [
      { week_start: '2026-09-28', total_revenue: '0.87', total_jobs: '87' },
      { week_start: new Date('2026-10-05T00:00:00Z'), total_revenue: '0', total_jobs: '0' },
      { week_start: '2026-12-07', total_revenue: null, total_jobs: null },
    ];
    expect(acpWeekFiguresFromRows(rows)).toEqual([
      { weekStart: '2026-09-28', totalRevenue: 0.87, totalJobs: 87 },
      { weekStart: '2026-10-05', totalRevenue: 0, totalJobs: 0 },
      { weekStart: '2026-12-07', totalRevenue: null, totalJobs: null },
    ]);
    expect(toWeekStart('2026-11-30T00:00:00.000Z')).toBe('2026-11-30');
  });

  it('names the last week the figures changed', () => {
    expect(formatAcpWeek('2026-09-28')).toBe('Sep 28, 2026');
    expect(acpNotReportedNote({ reported: false, lastChangedWeekStart: '2026-09-28' })).toBe(
      "Virtuals' ACP revenue and job figures last changed in the week of Sep 28, 2026; its API has reported the same totals since.",
    );
    expect(acpNotReportedNote({ reported: false, lastChangedWeekStart: null })).toMatch(/no change/);
  });
});

describe('renderDigestThread', () => {
  const base: DigestSummary = {
    weekStart: '2026-11-30',
    weekEnd: '2026-12-07',
    ecosystem: { totalRevenue: null, totalJobs: null, activeAgents: 81 },
    acp: { reported: false, lastChangedWeekStart: '2026-09-28' },
    topEarners: [{ name: 'Luna', slug: 'luna', revenue: 700385.34 }],
    movers: [],
  };

  it('never prints "0 jobs" or "$0 revenue" for a week Virtuals did not report', () => {
    const [first, second] = renderDigestThread(base);
    expect(first).not.toMatch(/\b0 jobs|\$0 revenue/);
    expect(first).toContain('ACP revenue and jobs: not reported.');
    expect(first).toContain('week of Sep 28, 2026');
    expect(first!.length).toBeLessThanOrEqual(280);
    expect(second).toContain('lifetime revenue');
    expect(second).not.toContain('this week');
  });

  it('prints the figures for a reported week', () => {
    const [first] = renderDigestThread({
      ...base,
      ecosystem: { totalRevenue: 25.46, totalJobs: 2546, activeAgents: 146 },
      acp: { reported: true, lastChangedWeekStart: '2026-09-21' },
    });
    expect(first).toContain('2,546 jobs');
    expect(first).toContain('$25 revenue');
  });
});
