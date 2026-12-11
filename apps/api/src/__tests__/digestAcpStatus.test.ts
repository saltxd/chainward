import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

// Nine stored digests (weeks of 2026-10-05 to 2026-11-30) say "$0 revenue, 0 jobs"
// because Virtuals' ACP API stopped updating on 2026-09-29. The public routes mark
// such weeks as not reported, with the last week the figures moved, so the page
// shows the as-of date instead of $0. No stored row is rewritten.
const store = vi.hoisted(() => new Map<string, string>());
const redis = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => (store.set(key, value), 'OK')),
  pipeline: vi.fn(() => {
    const p = {
      zremrangebyscore: () => p,
      zcard: () => p,
      zadd: () => p,
      expire: () => p,
      exec: async () => [
        [null, 0],
        [null, 0],
        [null, 1],
        [null, 1],
      ],
    };
    return p;
  }),
}));

function headline(totalRevenue: number | null, totalJobs: number | null, extra: Record<string, unknown> = {}) {
  return {
    totalRevenue,
    totalGas: 16.97,
    netProfit: totalRevenue == null ? null : totalRevenue - 16.97,
    activeAgents: 81,
    totalJobs,
    newAgents: 0,
    wow: { revenueChange: null, gasChange: 592.6, profitChange: -592.6, activeAgentsChange: -2.4, jobsChange: null },
    ...extra,
  };
}

const ROWS: Record<string, Record<string, unknown>> = {
  // 2026-08-31 and 2026-09-14 were quiet weeks between weeks that moved.
  '2026-08-24': { week_start: '2026-08-24', week_end: '2026-08-31', headline: headline(0.05, 1) },
  '2026-08-31': { week_start: '2026-08-31', week_end: '2026-09-07', headline: headline(0, 0) },
  '2026-09-07': { week_start: '2026-09-07', week_end: '2026-09-14', headline: headline(0.01, 1) },
  '2026-09-14': { week_start: '2026-09-14', week_end: '2026-09-21', headline: headline(0, 0) },
  '2026-09-21': { week_start: '2026-09-21', week_end: '2026-09-28', headline: headline(25.46, 2546) },
  '2026-09-28': { week_start: '2026-09-28', week_end: '2026-10-05', headline: headline(0.87, 87) },
  '2026-10-05': { week_start: '2026-10-05', week_end: '2026-10-12', headline: headline(0, 0) },
  '2026-11-30': {
    week_start: '2026-11-30',
    week_end: '2026-12-07',
    headline: headline(0, 0),
    digest_data: { weekStart: '2026-11-30', headline: headline(0, 0) },
    social_snippets: ['draft'],
  },
};

/** Concatenated SQL text of a Drizzle sql`` query, with bound values as {value}. */
function sqlText(query: unknown): string {
  const chunks = (query as { queryChunks?: unknown[] }).queryChunks ?? [];
  return chunks
    .map((c) => {
      if (c == null || typeof c !== 'object') return `{${String(c)}}`;
      const v = (c as { value?: unknown }).value;
      return Array.isArray(v) ? v.join('') : `{${String(v)}}`;
    })
    .join('');
}

const queries: string[] = [];
const latest = { week: '2026-11-30' };
const db = {
  execute: vi.fn(async (query: unknown) => {
    const text = sqlText(query);
    queries.push(text);
    const sorted = Object.values(ROWS).sort((a, b) => String(b.week_start).localeCompare(String(a.week_start)));
    if (text.includes("headline->>'totalRevenue'")) {
      const before = /week_start < \{([\d-]+)\}/.exec(text)?.[1] ?? '';
      return sorted
        .filter((r) => String(r.week_start) < before)
        .map((r) => {
          const h = r.headline as { totalRevenue: number | null; totalJobs: number | null };
          return {
            week_start: r.week_start,
            total_revenue: h.totalRevenue == null ? null : String(h.totalRevenue),
            total_jobs: h.totalJobs == null ? null : String(h.totalJobs),
          };
        });
    }
    if (text.includes('ORDER BY week_start DESC LIMIT 1')) return [ROWS[latest.week]];
    if (text.includes('SELECT week_start, week_end, headline, generated_at')) {
      return sorted.map(({ week_start, week_end, headline: h }) => ({ week_start, week_end, headline: h }));
    }
    const week = /week_start = \{([\d-]+)\}/.exec(text)?.[1];
    if (week) return ROWS[week] ? [ROWS[week]] : [];
    throw new Error(`unexpected query: ${text.slice(0, 120)}`);
  }),
};
vi.mock('../lib/redis.js', () => ({ getRedis: () => redis }));
vi.mock('../lib/db.js', () => ({ getDb: () => db }));

import { acpNotReportedNote, type AcpWeekStatus } from '@chainward/common';
import { digest } from '../routes/digest.js';
import { handleError } from '../middleware/errorHandler.js';

function app(): Hono {
  const a = new Hono();
  a.onError(handleError);
  a.route('/api/digest', digest);
  return a;
}

async function data<T = Record<string, unknown>>(path: string): Promise<T> {
  const res = await app().request(path);
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: T }).data;
}

const NOT_REPORTED = { reported: false, lastChangedWeekStart: '2026-09-28' };

describe('digest routes: ACP week status', () => {
  beforeEach(() => {
    store.clear();
    queries.length = 0;
    latest.week = '2026-11-30';
  });

  it('GET /latest marks a frozen week not reported, in headline and digest_data', async () => {
    const d = await data<{ headline: Record<string, unknown>; digest_data: { headline: Record<string, unknown> } }>(
      '/api/digest/latest',
    );
    for (const h of [d.headline, d.digest_data.headline]) {
      expect(h).toMatchObject({ totalRevenue: null, totalJobs: null, netProfit: null, activeAgents: 81, acp: NOT_REPORTED });
      expect((h.wow as Record<string, unknown>).profitChange).toBeNull();
    }
  });

  it('caches the marked row, and marks rows cached before this change', async () => {
    await data('/api/digest/latest');
    expect(JSON.parse(store.get('digest:latest')!).headline.acp).toEqual(NOT_REPORTED);

    // A row an older API version cached, still saying $0.
    store.set('digest:latest', JSON.stringify(ROWS['2026-11-30']));
    const d = await data<{ headline: Record<string, unknown> }>('/api/digest/latest');
    expect(d.headline.acp).toEqual(NOT_REPORTED);
    expect(d.headline.totalRevenue).toBeNull();
  });

  it('GET /:weekStart marks a stored week the same way', async () => {
    const d = await data<{ headline: Record<string, unknown> }>('/api/digest/2026-10-05');
    expect(d.headline.acp).toEqual(NOT_REPORTED);
  });

  it('GET /:weekStart names only the last earlier change for a quiet week between moving ones', async () => {
    const d = await data<{ headline: { acp: AcpWeekStatus } }>('/api/digest/2026-08-31');
    expect(d.headline.acp).toEqual({ reported: false, lastChangedWeekStart: '2026-08-24' });
    expect(acpNotReportedNote(d.headline.acp)).toBe(
      "Virtuals' ACP revenue and job totals did not change this week; they last changed in the week of Aug 24, 2026.",
    );
  });

  it('leaves a week whose figures moved as it is, without reading earlier weeks', async () => {
    latest.week = '2026-09-28';
    const d = await data<{ headline: Record<string, unknown> }>('/api/digest/latest');
    expect(d.headline).toMatchObject({ totalRevenue: 0.87, totalJobs: 87, acp: { reported: true, lastChangedWeekStart: '2026-09-28' } });
    expect(queries.some((q) => q.includes("headline->>'totalRevenue'"))).toBe(false);
  });

  it('leaves a row the indexer already marked untouched', async () => {
    const marked = { reported: false, lastChangedWeekStart: '2026-09-21' };
    ROWS['2026-12-07'] = { week_start: '2026-12-07', week_end: '2026-12-14', headline: headline(null, null, { acp: marked }) };
    latest.week = '2026-12-07';
    try {
      const d = await data<{ headline: Record<string, unknown> }>('/api/digest/latest');
      expect(d.headline.acp).toEqual(marked);
      expect(queries.some((q) => q.includes("headline->>'totalRevenue'"))).toBe(false);
    } finally {
      delete ROWS['2026-12-07'];
    }
  });

  it('GET /archive marks each week from the weeks listed', async () => {
    const rows = await data<Array<{ week_start: string; headline: Record<string, unknown> }>>('/api/digest/archive');
    const byWeek = Object.fromEntries(rows.map((r) => [r.week_start, r.headline]));
    expect(byWeek['2026-09-21']!.acp).toEqual({ reported: true, lastChangedWeekStart: '2026-09-21' });
    expect(byWeek['2026-09-28']!.acp).toEqual({ reported: true, lastChangedWeekStart: '2026-09-28' });
    expect(byWeek['2026-08-31']!.acp).toEqual({ reported: false, lastChangedWeekStart: '2026-08-24' });
    expect(byWeek['2026-09-14']!.acp).toEqual({ reported: false, lastChangedWeekStart: '2026-09-07' });
    expect(byWeek['2026-10-05']).toMatchObject({ totalRevenue: null, acp: NOT_REPORTED });
    expect(byWeek['2026-11-30']).toMatchObject({ totalJobs: null, acp: NOT_REPORTED });
  });
});
