import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { ObservatoryService } from '@chainward/observatory';
import { getDb } from '../lib/db.js';
import { getRedis } from '../lib/redis.js';
import { readJson } from '../lib/readJson.js';
import { AppError } from '../middleware/errorHandler.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { requireOpsKey } from '../middleware/opsKey.js';
import { findDecodesForAddress } from '../lib/decodeManifest.js';
import { SYSTEM_USER_ID } from '../lib/systemUser.js';
import type { AppVariables } from '../types.js';

let _service: ObservatoryService | null = null;
function getService(): ObservatoryService {
  if (!_service) _service = new ObservatoryService(getDb(), getRedis());
  return _service;
}

const observatory = new Hono<{ Variables: AppVariables }>();

// Public endpoints — 60 req/min per IP, no auth required
observatory.use('*', rateLimit({ max: 60, windowSec: 60, prefix: 'rl:observatory' }));

observatory.get('/', async (c) => {
  const data = await getService().getOverview();
  return c.json({ success: true, data });
});

observatory.get('/feed', async (c) => {
  const data = await getService().getFeed();
  return c.json({ success: true, data });
});

observatory.get('/leaderboard', async (c) => {
  const data = await getService().getLeaderboard();
  return c.json({ success: true, data });
});

observatory.get('/trends', async (c) => {
  const data = await getService().getTrends();
  return c.json({ success: true, data });
});

observatory.get('/alerts', async (c) => {
  const data = await getService().getAlertActivity();
  return c.json({ success: true, data });
});

// ═══════════════════════════════════════════════════════════════════════════════
// ACP Economics — enriched data combining ACP revenue with on-chain ops
// ═══════════════════════════════════════════════════════════════════════════════

observatory.get('/economics', async (c) => {
  const data = await getService().getEconomics();
  return c.json({ success: true, data });
});

observatory.get('/economics/:wallet', async (c) => {
  const db = getDb();
  const wallet = c.req.param('wallet');

  // Validate Ethereum address format
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    throw new AppError(400, 'INVALID_WALLET', 'Invalid wallet address format');
  }

  const rows = await db.execute(sql`
    SELECT
      acp.name, acp.wallet_address, acp.symbol, acp.role, acp.profile_pic,
      acp.has_graduated, acp.is_online, acp.twitter_handle,
      COALESCE(acp.revenue, 0) AS revenue,
      COALESCE(acp.gross_agentic_amount, 0) AS agdp,
      COALESCE(acp.successful_job_count, 0) AS jobs,
      COALESCE(acp.success_rate, 0) AS success_rate,
      COALESCE(acp.unique_buyer_count, 0) AS unique_buyers,
      acp.offerings, acp.last_active_at
    FROM acp_agent_data acp
    WHERE LOWER(acp.wallet_address) = LOWER(${wallet})
    LIMIT 1
  `);

  if (!rows || (rows as unknown[]).length === 0) {
    throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found in ACP data');
  }

  const r = (rows as unknown as Array<Record<string, unknown>>)[0]!;

  // On-chain, last 30 days: gas paid, and value received (ACP's own revenue
  // figure is lifetime, so it can't be netted against 30 days of gas).
  const gasRows = await db.execute(sql`
    SELECT
      COALESCE(SUM(CAST(gas_cost_usd AS numeric)), 0) AS gas_30d,
      COALESCE(SUM(CAST(amount_usd AS numeric)) FILTER (WHERE direction = 'in' AND status <> 'failed'), 0) AS revenue_30d,
      COUNT(*) AS tx_count_30d,
      COUNT(*) FILTER (WHERE status = 'failed') AS failed_tx_30d
    FROM transactions
    WHERE LOWER(wallet_address) = LOWER(${wallet})
      AND timestamp >= NOW() - INTERVAL '30 days'
  `);
  const gas = (gasRows as unknown as Array<Record<string, unknown>>)[0] ?? {};

  const revenue = parseFloat(String(r.revenue ?? '0'));
  const revenue30d = parseFloat(String(gas.revenue_30d ?? '0'));
  const gasCost = parseFloat(String(gas.gas_30d ?? '0'));

  return c.json({
    success: true,
    data: {
      name: String(r.name ?? ''),
      walletAddress: String(r.wallet_address),
      symbol: r.symbol != null ? String(r.symbol) : null,
      role: r.role != null ? String(r.role) : null,
      profilePic: r.profile_pic != null ? String(r.profile_pic) : null,
      hasGraduated: Boolean(r.has_graduated),
      isOnline: Boolean(r.is_online),
      twitterHandle: r.twitter_handle != null ? String(r.twitter_handle) : null,
      // ACP data
      revenue,
      agdp: parseFloat(String(r.agdp ?? '0')),
      jobs: Number(r.jobs ?? 0),
      successRate: parseFloat(String(r.success_rate ?? '0')),
      uniqueBuyers: Number(r.unique_buyers ?? 0),
      offerings: r.offerings,
      lastActiveAt: r.last_active_at != null ? String(r.last_active_at) : null,
      // On-chain data, last 30 days
      revenue30d,
      gasCost30d: gasCost,
      txCount30d: Number(gas.tx_count_30d ?? 0),
      failedTx30d: Number(gas.failed_tx_30d ?? 0),
      // 30-day P&L: on-chain revenue minus gas over the same window
      profit30d: revenue30d - gasCost,
      gasEfficiency: gasCost > 0 ? revenue30d / gasCost : null,
    },
  });
});

// Lightweight "is this a known agent?" lookup — combines our internal label,
// ACP-known agents, and any published Decodes covering the address. Designed
// for the MCP plugin and external integrators that just need a yes/no + label.
observatory.get('/lookup/:wallet', async (c) => {
  const wallet = c.req.param('wallet');

  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    throw new AppError(400, 'INVALID_WALLET', 'Invalid wallet address format');
  }

  const lower = wallet.toLowerCase();
  const db = getDb();

  const [registryRow, acpRow] = await Promise.all([
    db.execute(sql`
      SELECT wallet_address, agent_name, agent_framework, chain, is_public
      FROM agent_registry
      WHERE LOWER(wallet_address) = ${lower} AND is_public = true
        -- Only ChainWard-curated rows. Any user can register any address with any
        -- name, so a user row here would let them label a wallet as a known agent.
        AND user_id = ${SYSTEM_USER_ID}
      LIMIT 1
    `),
    db.execute(sql`
      SELECT wallet_address, name, symbol, role, twitter_handle, has_graduated
      FROM acp_agent_data
      WHERE LOWER(wallet_address) = ${lower}
      LIMIT 1
    `),
  ]);

  const registry = (registryRow as unknown as Array<Record<string, unknown>>)[0];
  const acp = (acpRow as unknown as Array<Record<string, unknown>>)[0];
  const decodes = findDecodesForAddress(lower);

  const isKnown = Boolean(registry) || Boolean(acp);

  return c.json({
    success: true,
    data: {
      walletAddress: wallet,
      isKnownAgent: isKnown,
      sources: {
        chainward: registry
          ? {
              name: registry.agent_name != null ? String(registry.agent_name) : null,
              framework: registry.agent_framework != null ? String(registry.agent_framework) : null,
              chain: registry.chain != null ? String(registry.chain) : 'base',
            }
          : null,
        acp: acp
          ? {
              name: acp.name != null ? String(acp.name) : null,
              symbol: acp.symbol != null ? String(acp.symbol) : null,
              role: acp.role != null ? String(acp.role) : null,
              twitterHandle: acp.twitter_handle != null ? String(acp.twitter_handle) : null,
              hasGraduated: Boolean(acp.has_graduated),
            }
          : null,
      },
      decodes,
    },
  });
});

observatory.get('/report', async (c) => {
  const data = await getService().getReport();
  return c.json({ success: true, data });
});

// Slugs for the web sitemap: named agents that moved money in 30 days (see getSitemapAgents).
observatory.get('/sitemap', async (c) => {
  const data = await getService().getSitemapAgents();
  return c.json({ success: true, data });
});

observatory.get('/agent/:slug', async (c) => {
  const slug = c.req.param('slug');

  if (!/^[a-z0-9][a-z0-9-]{0,59}$/i.test(slug)) {
    throw new AppError(400, 'INVALID_SLUG', 'Invalid agent slug');
  }

  const data = await getService().getAgentDetail(slug);
  if (!data) {
    // An old slug (e.g. a mangled one fixed by migration 0025) moves permanently.
    const movedTo = await getService().getSlugRedirect(slug);
    if (movedTo) {
      c.header('Location', `/api/observatory/agent/${movedTo}`);
      return c.json({ success: false, error: { code: 'AGENT_MOVED', message: `This agent is now ${movedTo}` }, movedTo }, 301);
    }
    throw new AppError(404, 'AGENT_NOT_FOUND', 'Agent not found');
  }

  return c.json({ success: true, data });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Candidates — operator only (ops key), for reviewing ERC-8004 scout results.
// A user session or self-minted API key is not enough: any signed-in user could
// otherwise dismiss candidates and stop auto-promotion.
// ═══════════════════════════════════════════════════════════════════════════════

observatory.get('/candidates', requireOpsKey, async (c) => {
  const db = getDb();
  const rawStatus = c.req.query('status') ?? 'pending';
  const validStatuses = ['pending', 'approved', 'dismissed'] as const;
  const status = validStatuses.includes(rawStatus as typeof validStatuses[number])
    ? rawStatus
    : 'pending';

  const rows = await db.execute(sql`
    SELECT id, chain, wallet_address, agent_name, registry_token_id,
           registry_owner, token_uri, tx_count, balance_eth, status, notes, discovered_at
    FROM observatory_candidates
    WHERE status = ${status}
    ORDER BY tx_count DESC
    LIMIT 100
  `);

  return c.json({ success: true, data: rows });
});

observatory.patch('/candidates/:id', requireOpsKey, async (c) => {
  const db = getDb();
  const id = Number(c.req.param('id'));
  if (Number.isNaN(id)) {
    throw new AppError(400, 'INVALID_ID', 'id must be a number');
  }
  const body = (await readJson(c)) as { status: 'approved' | 'dismissed'; notes?: string };

  if (!['approved', 'dismissed'].includes(body.status)) {
    throw new AppError(400, 'INVALID_STATUS', 'status must be approved or dismissed');
  }

  await db.execute(sql`
    UPDATE observatory_candidates
    SET status = ${body.status},
        notes = COALESCE(${body.notes ?? null}, notes),
        reviewed_at = NOW()
    WHERE id = ${id}
  `);

  return c.json({ success: true });
});

export { observatory };
