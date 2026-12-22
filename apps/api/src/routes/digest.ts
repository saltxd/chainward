import { Hono, type Context } from 'hono';
import { sql } from 'drizzle-orm';
import {
  acpFiguresChanged,
  acpWeekFiguresFromRows,
  acpWeekStatus,
  applyAcpWeekStatus,
  toWeekStart,
  type AcpWeekFigures,
} from '@chainward/common';
import { getDb } from '../lib/db.js';
import { getRedis } from '../lib/redis.js';
import { AppError } from '../middleware/errorHandler.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { requireApiKeyOrSession } from '../middleware/apiKeyAuth.js';
import { extractSessionToken, verifyJwt } from '../lib/auth.js';
import type { AppVariables } from '../types.js';

const digest = new Hono<{ Variables: AppVariables }>();

// Public endpoints — 60 req/min per IP, no auth required
digest.use('*', rateLimit({ max: 60, windowSec: 60, prefix: 'rl:digest' }));

/**
 * The digest as the caller may see it. Social snippets are behind sign-in
 * (/latest/snippets), so signed-out callers get the digest without them. A
 * signed-in session keeps them: the snippets dashboard reads /latest.
 */
async function forCaller(c: Context, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = extractSessionToken(c);
  if (token && (await verifyJwt(token))) return data;
  const { social_snippets: _snippets, ...rest } = data;
  return rest;
}

type DigestRow = Record<string, unknown>;
type Headline = Record<string, unknown>;

function asObject(v: unknown): Headline | null {
  return v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Headline) : null;
}

function figure(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * The row with its ACP week status. Digests generated before the indexer marked
 * unreported weeks say "$0 revenue, 0 jobs" for weeks Virtuals' API did not update
 * (every week from 2026-10-05); they are marked here from the weeks on record, so
 * their revenue and jobs read as unknown rather than zero. Rows that already carry
 * a status are returned as they are.
 */
function withAcpStatus(row: DigestRow, weeks: readonly AcpWeekFigures[]): DigestRow {
  const h = asObject(row.headline);
  if (!h || 'acp' in h) return row;
  const status = acpWeekStatus(
    { weekStart: toWeekStart(row.week_start), totalRevenue: figure(h.totalRevenue), totalJobs: figure(h.totalJobs) },
    weeks,
  );
  const headline = applyAcpWeekStatus(h, status);
  const out: DigestRow = { ...row, headline };
  const full = asObject(row.digest_data);
  if (full && asObject(full.headline)) out.digest_data = { ...full, headline };
  return out;
}

/** withAcpStatus for one row, reading the earlier weeks only when the row needs them. */
async function withAcpStatusFromDb(row: DigestRow): Promise<DigestRow> {
  const h = asObject(row.headline);
  if (!h || 'acp' in h) return row;
  if (acpFiguresChanged({ totalRevenue: figure(h.totalRevenue), totalJobs: figure(h.totalJobs) })) {
    return withAcpStatus(row, []);
  }
  const db = getDb();
  const earlier = await db.execute(sql`
    SELECT week_start, headline->>'totalRevenue' AS total_revenue, headline->>'totalJobs' AS total_jobs
    FROM weekly_digests
    WHERE week_start < ${toWeekStart(row.week_start)}::date
  `);
  return withAcpStatus(row, acpWeekFiguresFromRows(earlier as unknown as DigestRow[]));
}

// GET /api/digest/latest — most recent weekly digest full payload
digest.get('/latest', async (c) => {
  const redis = getRedis();
  const cached = await redis.get('digest:latest');
  if (cached) {
    const row = await withAcpStatusFromDb(JSON.parse(cached) as DigestRow);
    return c.json({ success: true, data: await forCaller(c, row) });
  }

  const db = getDb();
  const rows = await db.execute(sql`
    SELECT * FROM weekly_digests ORDER BY week_start DESC LIMIT 1
  `);

  const stored = (rows as unknown as Array<Record<string, unknown>>)[0] ?? null;
  if (!stored) return c.json({ success: true, data: null });
  const data = await withAcpStatusFromDb(stored);

  // The cache keeps the full row; /latest/snippets reads it too.
  await redis.set('digest:latest', JSON.stringify(data), 'EX', 300); // 5 min cache
  return c.json({ success: true, data: await forCaller(c, data) });
});

// GET /api/digest/latest/snippets — auth required (internal content dashboard)
digest.get('/latest/snippets', requireApiKeyOrSession(), async (c) => {
  const redis = getRedis();
  const cached = await redis.get('digest:latest');

  let data: Record<string, unknown> | null = null;
  if (cached) {
    data = JSON.parse(cached) as Record<string, unknown>;
  } else {
    const db = getDb();
    const rows = await db.execute(sql`
      SELECT * FROM weekly_digests ORDER BY week_start DESC LIMIT 1
    `);
    data = (rows as unknown as Array<Record<string, unknown>>)[0] ?? null;
    if (data) {
      await redis.set('digest:latest', JSON.stringify(data), 'EX', 300);
    }
  }

  if (!data) return c.json({ success: true, data: [] });

  const snippets = data.social_snippets ?? [];
  return c.json({ success: true, data: snippets });
});

// GET /api/digest/archive — list of all digests with headline numbers only
digest.get('/archive', async (c) => {
  const db = getDb();
  const rows = (await db.execute(sql`
    SELECT week_start, week_end, headline, generated_at
    FROM weekly_digests ORDER BY week_start DESC LIMIT 52
  `)) as unknown as DigestRow[];
  const weeks = rows.map((r) => {
    const h = asObject(r.headline);
    return { weekStart: toWeekStart(r.week_start), totalRevenue: figure(h?.totalRevenue), totalJobs: figure(h?.totalJobs) };
  });
  return c.json({ success: true, data: rows.map((r) => withAcpStatus(r, weeks)) });
});

/** YYYY-MM-DD and a real day: Postgres throws on 2026-99-99 or 2026-02-30. */
function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// GET /api/digest/:weekStart — digest for a specific week (YYYY-MM-DD of Monday)
digest.get('/:weekStart', async (c) => {
  const weekStart = c.req.param('weekStart');

  if (!isCalendarDate(weekStart)) {
    throw new AppError(400, 'INVALID_WEEK', 'weekStart must be a date in YYYY-MM-DD format');
  }

  const db = getDb();
  const rows = await db.execute(sql`
    SELECT * FROM weekly_digests WHERE week_start = ${weekStart}
  `);

  const stored = (rows as unknown as Array<Record<string, unknown>>)[0] ?? null;
  if (!stored) throw new AppError(404, 'DIGEST_NOT_FOUND', 'No digest for this week');

  return c.json({ success: true, data: await forCaller(c, await withAcpStatusFromDb(stored)) });
});

export { digest };
