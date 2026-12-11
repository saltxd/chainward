import { beforeEach, describe, expect, it, vi } from 'vitest';

// The digest's ACP revenue and jobs are week-over-week diffs of Virtuals' cumulative
// totals. Virtuals' API froze on 2026-09-29, the diffs went to exactly zero, and nine
// digests in a row said agents earned "$0" across "0 jobs". A zero diff now means the
// week was not reported: revenue, jobs and profit are null, and the headline carries
// the last week the figures moved.
vi.mock('bullmq', () => ({ Queue: vi.fn(), Worker: vi.fn() }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/redis.js', () => ({ getRedis: () => ({}) }));

/** Concatenated SQL text of a Drizzle sql`` query, with "?" for bound values. */
function sqlText(query: unknown): string {
  const chunks = (query as { queryChunks?: unknown[] }).queryChunks ?? [];
  return chunks
    .map((c) => {
      const v = (c as { value?: unknown } | null)?.value;
      return Array.isArray(v) ? v.join('') : '?';
    })
    .join('');
}

interface Week {
  revenueDiff: string;
  jobsDiff: string;
  earlier: Array<{ week_start: string; total_revenue: string | null; total_jobs: string | null }>;
  priorHeadline: Record<string, unknown> | null;
}
const week: Week = { revenueDiff: '0', jobsDiff: '0', earlier: [], priorHeadline: null };

const db = {
  execute: vi.fn(async (query: unknown) => {
    const text = sqlText(query);
    if (text.includes("headline->>'totalRevenue'")) return week.earlier;
    if (text.includes('SELECT headline FROM weekly_digests')) return week.priorHeadline ? [{ headline: week.priorHeadline }] : [];
    if (text.includes('agents_with_revenue')) return [{ total_revenue: week.revenueDiff, agents_with_revenue: '0' }];
    if (text.includes('AS cnt FROM acp_agent_snapshots')) return [{ cnt: '43111' }];
    if (text.includes('AS total_jobs')) return [{ total_jobs: week.jobsDiff }];
    if (text.includes('AS total_gas')) return [{ total_gas: '16.97' }];
    if (text.includes('AS active_agents')) return [{ active_agents: '81' }];
    if (text.includes('AS new_agents')) return [{ new_agents: '0' }];
    throw new Error(`unexpected query: ${text.slice(0, 120)}`);
  }),
};
vi.mock('../../lib/db.js', () => ({ getDb: () => db }));

import { buildHeadline, buildSocialSnippets } from '../digestGenerator.js';

// weekly_digests as stored on 2026-12-11 (headline->>'totalRevenue', headline->>'totalJobs').
const STORED = [
  { week_start: '2026-09-21', total_revenue: '25.46', total_jobs: '2546' },
  { week_start: '2026-09-28', total_revenue: '0.87', total_jobs: '87' },
  { week_start: '2026-10-05', total_revenue: '0', total_jobs: '0' },
  { week_start: '2026-11-23', total_revenue: '0', total_jobs: '0' },
];
const LEGACY_PRIOR = {
  totalRevenue: 0,
  totalGas: 2.45,
  netProfit: -2.45,
  activeAgents: 83,
  totalJobs: 0,
  newAgents: 0,
  wow: { revenueChange: null, gasChange: null, profitChange: null, activeAgentsChange: null, jobsChange: null },
};

const emptyBoards = { mostProfitable: [], mostEfficient: [], biggestMovers: { gainers: [], decliners: [] } };
const quickStats = { busiestHour: null, mostExpensiveTx: null, longestIdleAgent: null, highestRevenue: null };

beforeEach(() => {
  Object.assign(week, { revenueDiff: '0', jobsDiff: '0', earlier: STORED, priorHeadline: LEGACY_PRIOR });
});

describe('buildHeadline', () => {
  it('marks a week with no change in Virtuals totals as not reported, never $0 and 0 jobs', async () => {
    const h = await buildHeadline('2026-11-30', '2026-12-07', '2026-11-23');
    expect(h.totalRevenue).toBeNull();
    expect(h.totalJobs).toBeNull();
    expect(h.netProfit).toBeNull();
    expect(h.acp).toEqual({ reported: false, lastChangedWeekStart: '2026-09-28' });
    expect(h.wow.revenueChange).toBeNull();
    expect(h.wow.profitChange).toBeNull();
    expect(h.wow.jobsChange).toBeNull();
    // What we measure ourselves is untouched.
    expect(h.totalGas).toBe(16.97);
    expect(h.activeAgents).toBe(81);
  });

  it('keeps the figures of a week that moved, with week-over-week change', async () => {
    week.revenueDiff = '25.46';
    week.jobsDiff = '2546';
    week.priorHeadline = { ...LEGACY_PRIOR, totalRevenue: 0.87, totalJobs: 87, netProfit: -1.58 };
    const h = await buildHeadline('2026-09-21', '2026-09-28', '2026-09-14');
    expect(h.totalRevenue).toBe(25.46);
    expect(h.totalJobs).toBe(2546);
    expect(h.acp).toEqual({ reported: true, lastChangedWeekStart: '2026-09-21' });
    expect(h.wow.jobsChange).toBe(2826.4);
  });

  it('shows no change against a prior week that was not reported', async () => {
    week.revenueDiff = '12.5';
    week.jobsDiff = '40';
    week.priorHeadline = { ...LEGACY_PRIOR, totalRevenue: null, totalJobs: null, netProfit: null };
    const h = await buildHeadline('2026-12-07', '2026-12-14', '2026-11-30');
    expect(h.acp.reported).toBe(true);
    expect(h.wow.revenueChange).toBeNull();
    expect(h.wow.jobsChange).toBeNull();
  });
});

describe('buildSocialSnippets', () => {
  it('posts the as-of note instead of "earned $0 this week across 0 jobs"', async () => {
    const h = await buildHeadline('2026-11-30', '2026-12-07', '2026-11-23');
    const boards = {
      ...emptyBoards,
      mostProfitable: [{ name: 'Luna', walletAddress: '0xe7f4', slug: null, revenue: 700385.34, gasCost: 0, profit: 700385.34 }],
    };
    const spotlight = {
      name: 'Ethy AI', walletAddress: '0xfc9f', revenue: 572787.33, gasCost: 0, profit: 572787.33, margin: 100,
      jobs: 1139030, successRate: 99.2, uniqueHirers: 7496, topProtocols: [], healthScore: null, notable: '',
    };
    const snippets = buildSocialSnippets(h, boards, spotlight, quickStats, [], '2026-11-30');
    expect(snippets[0]).toContain('81 AI agents active on Base this week');
    expect(snippets[0]).toContain('week of Sep 28, 2026');
    expect(snippets.join('\n')).not.toMatch(/earned \$0|0 jobs/);
    // Lifetime leaderboard and spotlight figures are not posted as this week's earnings.
    expect(snippets.join('\n')).not.toContain('Luna');
    expect(snippets.join('\n')).not.toContain('Ethy AI');
  });

  it('keeps the revenue post for a reported week', async () => {
    week.revenueDiff = '25.46';
    week.jobsDiff = '2546';
    const h = await buildHeadline('2026-09-21', '2026-09-28', '2026-09-14');
    const [first] = buildSocialSnippets(h, emptyBoards, null, quickStats, [], '2026-09-21');
    expect(first).toContain('AI agents on Base earned $25 this week across 2.5K jobs.');
  });
});
