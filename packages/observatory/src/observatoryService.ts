import { sql } from 'drizzle-orm';
import type { Database } from '@chainward/db';
import { isCurrentAcpRow, joinAcpObservatoryPage } from './acpLink.js';
import type IORedis from 'ioredis';
import { agentPages } from './limit.js';
import { airdropDustTokensSql, publicRowsSql as publicRows, walletPublicRows } from './spamFilter.js';
import { walletRows } from './walletRows.js';
import { movedValueSql as movedValue } from './contractCalls.js';
import { diversifyFeed, type FeedItem } from './feed.js';
import { summarizeRoster, type RosterRow, type RosterSummary } from './roster.js';

export class ObservatoryService {
  constructor(
    private db: Database,
    private redis: IORedis,
  ) {}

  // ── Cache helper ──────────────────────────────────────────────────────

  /** What is being computed right now, by cache key: a second request for it waits for the first's answer. */
  private readonly computing = new Map<string, Promise<unknown>>();

  private async cached<T>(
    key: string,
    ttlSeconds: number,
    fn: () => Promise<T>,
    force = false,
  ): Promise<T> {
    if (!force) {
      const hit = await this.redis.get(key);
      if (hit) return JSON.parse(hit);
      const running = this.computing.get(key);
      if (running) return running as Promise<T>;
    }
    const run = (async () => {
      const data = await fn();
      await this.redis.setex(key, ttlSeconds, JSON.stringify(data));
      return data;
    })();
    this.computing.set(key, run);
    try {
      return await run;
    } finally {
      if (this.computing.get(key) === run) this.computing.delete(key);
    }
  }

  /** Tokens whose unsolicited arrivals are airdrop dust, for walletPublicRows. Kept warm by refreshAll. */
  async getDustTokens(opts: { force?: boolean } = {}): Promise<string[]> {
    return this.cached('obs:dust-tokens:v1', 900, async () => {
      const rows = await this.db.execute(airdropDustTokensSql);
      return (rows as unknown as Array<{ token_address: string }>).map((r) => r.token_address);
    }, opts.force);
  }

  // ── Private: the wallets the public pages count and list ──────────────

  /** Shown observatory wallets: named, or moved money in the last 30 days
   * (spam-token dust and contract calls don't count). See roster.ts. */
  private async getRoster(): Promise<RosterSummary> {
    // Versioned key: the old `obs:wallets` held a plain address list.
    return this.cached('obs:roster:v1', 300, async () => {
      const rows = await this.db.execute(sql`
        WITH active AS (
          SELECT DISTINCT wallet_address
          FROM transactions
          WHERE timestamp >= NOW() - INTERVAL '30 days'
            ${publicRows('transactions')}
            ${movedValue}
        )
        SELECT
          a.wallet_address,
          a.registry_source,
          (a.agent_name IS NOT NULL AND btrim(a.agent_name) <> ''
            AND a.slug !~ '^agent-[0-9a-f]{8}$') AS named,
          (act.wallet_address IS NOT NULL) AS active_30d
        FROM agent_registry a
        LEFT JOIN active act ON act.wallet_address = a.wallet_address
        WHERE a.is_observatory = true AND a.is_public = true
        ORDER BY a.id
      `);
      return summarizeRoster(rows as unknown as RosterRow[]);
    });
  }

  private async getObservatoryWallets(): Promise<string[]> {
    return (await this.getRoster()).wallets;
  }

  // ── 1. Overview ───────────────────────────────────────────────────────

  async getOverview(opts: { force?: boolean } = {}) {
    // v2: counts exclude unnamed idle wallets; adds named/by-source/30d fields.
    return this.cached('obs:overview:v2', 300, async () => {
      const roster = await this.getRoster();
      const wallets = roster.wallets;
      const agentsTracked = wallets.length;
      const rosterFields = {
        namedAgents: roster.named,
        agentsBySource: roster.bySource,
      };

      if (agentsTracked === 0) {
        return {
          agentsTracked: 0,
          ...rosterFields,
          transactions24h: 0,
          transactions7d: 0,
          transactions30d: 0,
          gasBurned24h: { eth: 0, usd: 0 },
          gasBurned7d: { eth: 0, usd: 0 },
          gasBurned30d: { eth: 0, usd: 0 },
          totalPortfolioValue: 0,
          activeAgents24h: 0,
          activeAgents7d: 0,
          activeAgents30d: 0,
          totalAgents: 0,
          updatedAt: new Date().toISOString(),
        };
      }

      const now = new Date();
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const walletArray = `{${wallets.join(',')}}`;

      // Tx counts + gas at three horizons (single query)
      const statsRows = await this.db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE timestamp >= ${dayAgo}::timestamptz) AS tx_24h,
          COUNT(*) FILTER (WHERE timestamp >= ${weekAgo}::timestamptz) AS tx_7d,
          COUNT(*) AS tx_30d,
          COALESCE(SUM(CAST(gas_cost_native AS numeric)) FILTER (WHERE timestamp >= ${dayAgo}::timestamptz), 0) AS gas_eth_24h,
          COALESCE(SUM(CAST(gas_cost_usd AS numeric))    FILTER (WHERE timestamp >= ${dayAgo}::timestamptz), 0) AS gas_usd_24h,
          COALESCE(SUM(CAST(gas_cost_native AS numeric)) FILTER (WHERE timestamp >= ${weekAgo}::timestamptz), 0) AS gas_eth_7d,
          COALESCE(SUM(CAST(gas_cost_usd AS numeric))    FILTER (WHERE timestamp >= ${weekAgo}::timestamptz), 0) AS gas_usd_7d,
          COALESCE(SUM(CAST(gas_cost_native AS numeric)), 0) AS gas_eth_30d,
          COALESCE(SUM(CAST(gas_cost_usd AS numeric)),    0) AS gas_usd_30d,
          COUNT(DISTINCT wallet_address) FILTER (WHERE timestamp >= ${dayAgo}::timestamptz) AS active_24h,
          COUNT(DISTINCT wallet_address) FILTER (WHERE timestamp >= ${weekAgo}::timestamptz) AS active_7d,
          COUNT(DISTINCT wallet_address) AS active_30d
        FROM transactions
        WHERE wallet_address = ANY(${walletArray}::text[])
          AND timestamp >= ${monthAgo}::timestamptz
          ${publicRows('transactions')}
      `);

      const s = (statsRows as unknown as Array<Record<string, string>>)[0] ?? {};

      // Latest native balance per wallet
      const balanceRows = await this.db.execute(sql`
        SELECT DISTINCT ON (wallet_address) wallet_address, balance_usd
        FROM balance_snapshots
        WHERE wallet_address = ANY(${walletArray}::text[])
          AND token_address IS NULL
        ORDER BY wallet_address, timestamp DESC
      `);

      let totalPortfolioValue = 0;
      for (const row of balanceRows as unknown as Array<{ balance_usd: string | null }>) {
        totalPortfolioValue += parseFloat(String(row.balance_usd ?? '0'));
      }

      return {
        agentsTracked,
        ...rosterFields,
        transactions24h: parseInt(s.tx_24h ?? '0', 10),
        transactions7d: parseInt(s.tx_7d ?? '0', 10),
        transactions30d: parseInt(s.tx_30d ?? '0', 10),
        gasBurned24h: { eth: parseFloat(s.gas_eth_24h ?? '0'), usd: parseFloat(s.gas_usd_24h ?? '0') },
        gasBurned7d: { eth: parseFloat(s.gas_eth_7d ?? '0'), usd: parseFloat(s.gas_usd_7d ?? '0') },
        gasBurned30d: { eth: parseFloat(s.gas_eth_30d ?? '0'), usd: parseFloat(s.gas_usd_30d ?? '0') },
        totalPortfolioValue,
        activeAgents24h: parseInt(s.active_24h ?? '0', 10),
        activeAgents7d: parseInt(s.active_7d ?? '0', 10),
        activeAgents30d: parseInt(s.active_30d ?? '0', 10),
        totalAgents: agentsTracked,
        updatedAt: now.toISOString(),
      };
    }, opts.force);
  }

  // ── 2. Feed ───────────────────────────────────────────────────────────

  async getFeed(opts: { force?: boolean } = {}): Promise<FeedItem[]> {
    // v2: one row per transaction, at most two per agent, carries the slug.
    return this.cached('obs:feed:v2', 300, async () => {
      const wallets = await this.getObservatoryWallets();
      if (wallets.length === 0) return [];

      const walletArray = `{${wallets.join(',')}}`;

      // Over-fetch, then diversify: one busy agent's multi-token swaps would
      // otherwise fill every row.
      const rows = await this.db.execute(sql`
        SELECT
          t.timestamp,
          COALESCE(a.agent_name, t.wallet_address) AS agent_name,
          a.slug,
          t.wallet_address,
          t.direction,
          t.token_symbol,
          t.amount_usd,
          COALESCE(t.gas_cost_usd, 0) AS gas_cost_usd,
          t.tx_hash,
          t.tx_type,
          t.status
        FROM transactions t
        LEFT JOIN agent_registry a ON a.wallet_address = t.wallet_address
          AND a.is_observatory = true AND a.is_public = true
        WHERE t.wallet_address = ANY(${walletArray}::text[])
          AND (t.amount_usd IS NULL OR CAST(t.amount_usd AS numeric) >= 0)
          ${publicRows('t')}
          ${movedValue}
        ORDER BY t.timestamp DESC
        LIMIT 200
      `);

      const items = (rows as unknown as Array<Record<string, unknown>>).map((r) => ({
        timestamp: String(r.timestamp),
        agentName: String(r.agent_name),
        slug: r.slug != null ? String(r.slug) : null,
        walletAddress: String(r.wallet_address),
        direction: String(r.direction),
        tokenSymbol: r.token_symbol != null ? String(r.token_symbol) : null,
        // null = no price for this token (e.g. tokenized stocks), not a zero-value transfer
        amountUsd: r.amount_usd != null ? parseFloat(String(r.amount_usd)) : null,
        gasCostUsd: parseFloat(String(r.gas_cost_usd ?? '0')),
        txHash: String(r.tx_hash),
        txType: String(r.tx_type ?? 'unknown'),
        status: String(r.status),
      }));

      return diversifyFeed(items, { perAgent: 2, limit: 10 });
    }, opts.force);
  }

  // ── 3. Leaderboard ────────────────────────────────────────────────────

  async getLeaderboard(opts: { force?: boolean } = {}) {
    return this.cached('obs:leaderboard', 900, async () => {
      const wallets = await this.getObservatoryWallets();
      if (wallets.length === 0) {
        return { mostActive: [], highestGas: [], largestPortfolio: [], healthiest: [] };
      }

      const walletArray = `{${wallets.join(',')}}`;
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      // Most active — top 10 by tx count (7d), with the gas those rows carry
      const mostActiveRows = await this.db.execute(sql`
        SELECT
          t.wallet_address,
          COALESCE(a.agent_name, t.wallet_address) AS agent_name,
          a.agent_framework,
          a.slug,
          COUNT(*) AS tx_count,
          COALESCE(SUM(CAST(t.gas_cost_usd AS numeric)), 0) AS gas_usd
        FROM transactions t
        LEFT JOIN agent_registry a ON a.wallet_address = t.wallet_address
          AND a.is_observatory = true AND a.is_public = true
        WHERE t.wallet_address = ANY(${walletArray}::text[])
          AND t.timestamp >= ${weekAgo}::timestamptz
          ${publicRows('t')}
        GROUP BY t.wallet_address, a.agent_name, a.agent_framework, a.slug
        ORDER BY tx_count DESC
        LIMIT 10
      `);

      const mostActive = (mostActiveRows as unknown as Array<Record<string, unknown>>).map((r, i) => ({
        walletAddress: String(r.wallet_address),
        agentName: String(r.agent_name),
        agentFramework: r.agent_framework != null ? String(r.agent_framework) : null,
        slug: String(r.slug),
        txCount: parseInt(String(r.tx_count), 10),
        gasUsd: parseFloat(String(r.gas_usd ?? '0')),
        rank: i + 1,
      }));

      // Highest gas — top 10 by gas spend (7d)
      const highestGasRows = await this.db.execute(sql`
        SELECT
          t.wallet_address,
          COALESCE(a.agent_name, t.wallet_address) AS agent_name,
          a.agent_framework,
          a.slug,
          COALESCE(SUM(CAST(t.gas_cost_usd AS numeric)), 0) AS gas_spend_usd
        FROM transactions t
        LEFT JOIN agent_registry a ON a.wallet_address = t.wallet_address
          AND a.is_observatory = true AND a.is_public = true
        WHERE t.wallet_address = ANY(${walletArray}::text[])
          AND t.timestamp >= ${weekAgo}::timestamptz
          ${publicRows('t')}
        GROUP BY t.wallet_address, a.agent_name, a.agent_framework, a.slug
        ORDER BY gas_spend_usd DESC
        LIMIT 10
      `);

      const highestGas = (highestGasRows as unknown as Array<Record<string, unknown>>).map((r, i) => ({
        walletAddress: String(r.wallet_address),
        agentName: String(r.agent_name),
        agentFramework: r.agent_framework != null ? String(r.agent_framework) : null,
        slug: String(r.slug),
        gasSpendUsd: parseFloat(String(r.gas_spend_usd ?? '0')),
        rank: i + 1,
      }));

      // Largest portfolio — top 10 by latest native balance
      const portfolioRows = await this.db.execute(sql`
        SELECT
          bs.wallet_address,
          COALESCE(a.agent_name, bs.wallet_address) AS agent_name,
          a.agent_framework,
          a.slug,
          COALESCE(CAST(bs.balance_usd AS numeric), 0) AS portfolio_value_usd
        FROM (
          SELECT DISTINCT ON (wallet_address) wallet_address, balance_usd
          FROM balance_snapshots
          WHERE wallet_address = ANY(${walletArray}::text[])
            AND token_address IS NULL
          ORDER BY wallet_address, timestamp DESC
        ) bs
        LEFT JOIN agent_registry a ON a.wallet_address = bs.wallet_address
          AND a.is_observatory = true AND a.is_public = true
        ORDER BY portfolio_value_usd DESC
        LIMIT 10
      `);

      const largestPortfolio = (portfolioRows as unknown as Array<Record<string, unknown>>).map((r, i) => ({
        walletAddress: String(r.wallet_address),
        agentName: String(r.agent_name),
        agentFramework: r.agent_framework != null ? String(r.agent_framework) : null,
        slug: String(r.slug),
        portfolioValueUsd: parseFloat(String(r.portfolio_value_usd ?? '0')),
        rank: i + 1,
      }));

      // Healthiest — top 10 by latest health score
      const healthRows = await this.db.execute(sql`
        SELECT
          h.agent_id,
          a.wallet_address,
          COALESCE(a.agent_name, a.wallet_address) AS agent_name,
          a.agent_framework,
          a.slug,
          h.score AS health_score,
          h.uptime_pct,
          h.gas_efficiency,
          h.failure_rate,
          h.consistency
        FROM daily_agent_health h
        JOIN agent_registry a ON a.id = h.agent_id
        WHERE a.wallet_address = ANY(${walletArray}::text[])
          AND a.is_observatory = true AND a.is_public = true
          AND h.date = (SELECT MAX(date) FROM daily_agent_health)
        ORDER BY h.score DESC
        LIMIT 10
      `);

      const healthiest = (healthRows as unknown as Array<Record<string, unknown>>).map((r, i) => ({
        walletAddress: String(r.wallet_address),
        agentName: String(r.agent_name),
        agentFramework: r.agent_framework != null ? String(r.agent_framework) : null,
        slug: String(r.slug),
        healthScore: parseInt(String(r.health_score), 10),
        uptimePct: parseFloat(String(r.uptime_pct ?? '0')),
        gasEfficiency: parseFloat(String(r.gas_efficiency ?? '0')),
        failureRate: parseFloat(String(r.failure_rate ?? '0')),
        consistency: parseFloat(String(r.consistency ?? '0')),
        rank: i + 1,
      }));

      return { mostActive, highestGas, largestPortfolio, healthiest };
    }, opts.force);
  }

  // ── 4. Trends ─────────────────────────────────────────────────────────

  async getTrends(opts: { force?: boolean } = {}) {
    return this.cached('obs:trends', 1800, async () => {
      const wallets = await this.getObservatoryWallets();
      if (wallets.length === 0) {
        return {
          dailyTxCount: [],
          dailyGasSpend: [],
          dailyActiveAgents: [],
          avgTxPerAgentPerDay: 0,
        };
      }

      const walletArray = `{${wallets.join(',')}}`;
      const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const rows = await this.db.execute(sql`
        SELECT
          time_bucket('1 day', timestamp) AS day,
          COUNT(*) AS tx_count,
          COALESCE(SUM(CAST(gas_cost_usd AS numeric)), 0) AS gas_usd,
          COUNT(DISTINCT wallet_address) AS active_agents
        FROM transactions
        WHERE wallet_address = ANY(${walletArray}::text[])
          AND timestamp >= ${monthAgo}::timestamptz
          ${publicRows('transactions')}
        GROUP BY day
        ORDER BY day ASC
      `);

      const typed = rows as unknown as Array<{
        day: string;
        tx_count: string;
        gas_usd: string;
        active_agents: string;
      }>;

      const dailyTxCount = typed.map((r) => ({
        date: String(r.day),
        count: parseInt(r.tx_count, 10),
      }));

      const dailyGasSpend = typed.map((r) => ({
        date: String(r.day),
        gasUsd: parseFloat(r.gas_usd),
      }));

      const dailyActiveAgents = typed.map((r) => ({
        date: String(r.day),
        count: parseInt(r.active_agents, 10),
      }));

      // Average tx per agent per day
      const totalTx = dailyTxCount.reduce((acc, d) => acc + d.count, 0);
      const days = dailyTxCount.length || 1;
      const agentCount = wallets.length || 1;
      const avgTxPerAgentPerDay = parseFloat((totalTx / days / agentCount).toFixed(2));

      return { dailyTxCount, dailyGasSpend, dailyActiveAgents, avgTxPerAgentPerDay };
    }, opts.force);
  }

  // ── 5. Alert activity ─────────────────────────────────────────────────

  async getAlertActivity(opts: { force?: boolean } = {}) {
    return this.cached('obs:alerts', 900, async () => {
      const wallets = await this.getObservatoryWallets();
      if (wallets.length === 0) {
        return { alertsFiredThisWeek: 0, alertsByType: [] };
      }

      const walletArray = `{${wallets.join(',')}}`;
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const rows = await this.db.execute(sql`
        SELECT
          alert_type,
          COUNT(*) AS cnt
        FROM alert_events
        WHERE wallet_address = ANY(${walletArray}::text[])
          AND timestamp >= ${weekAgo}::timestamptz
        GROUP BY alert_type
        ORDER BY cnt DESC
      `);

      const typed = rows as unknown as Array<{ alert_type: string; cnt: string }>;

      const alertsByType = typed.map((r) => ({
        alertType: r.alert_type,
        count: parseInt(r.cnt, 10),
      }));

      const alertsFiredThisWeek = alertsByType.reduce((acc, r) => acc + r.count, 0);

      return { alertsFiredThisWeek, alertsByType };
    }, opts.force);
  }

  // ── 6. Agent detail ───────────────────────────────────────────────────

  async getAgentDetail(slug: string, opts: { force?: boolean } = {}) {
    return this.cached(`obs:agent:${slug}`, 120, () => agentPages(async () => {
      // 1. Resolve slug → agent
      const agentRows = await this.db.execute(sql`
        SELECT id, wallet_address, slug, agent_name, agent_framework,
               twitter_handle, project_url, registry_source, acp_agent_id, first_seen_at
        FROM agent_registry
        WHERE chain = 'base' AND slug = ${slug} AND is_observatory = true AND is_public = true
        LIMIT 1
      `);
      const agent = (agentRows as unknown as Array<Record<string, unknown>>)[0];
      if (!agent) return null;

      const wallet = String(agent.wallet_address);
      const agentId = Number(agent.id);
      // A constant, not NOW(): the planner then skips the older chunks (about 300) instead of opening each.
      const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const dustTokens = await this.getDustTokens();

      // 2-5. Once the agent is resolved, the four downstream queries are
      // independent — run them concurrently to cut detail-page latency.
      const [healthRows, balanceRows, txRows, acpRows] = await Promise.all([
        // 2. Latest health score + breakdown
        this.db.execute(sql`
          SELECT score, uptime_pct, gas_efficiency, failure_rate, consistency, date
          FROM daily_agent_health
          WHERE agent_id = ${agentId}
          ORDER BY date DESC
          LIMIT 1
        `),

        // 3. 30-day daily balance series: total USD across ETH and every tracked
        // token, per snapshot, then averaged per day. Snapshots taken before the
        // observatory poll read tokens (2026-11-07) hold ETH only.
        this.db.execute(sql`
          SELECT day, AVG(total)::float AS balance_usd
          FROM (
            SELECT
              time_bucket('1 day', timestamp) AS day,
              timestamp,
              SUM(CAST(balance_usd AS numeric)) AS total
            FROM balance_snapshots
            WHERE ${walletRows(wallet)}
              AND timestamp >= ${monthAgo}::timestamptz
            GROUP BY day, timestamp
          ) per_snapshot
          GROUP BY day
          ORDER BY day ASC
        `),

        // 4. Last 50 transactions, spam and airdrop dust left out like every other public list
        this.db.execute(sql`
          WITH ${walletPublicRows(wallet, dustTokens, {
            columns: ['token_symbol', 'gas_cost_usd', 'tx_type', 'status'],
          })}
          SELECT timestamp, direction, token_symbol, amount_usd, gas_cost_usd,
                 tx_hash, tx_type, status
          FROM shown
          ORDER BY timestamp DESC
          LIMIT 50
        `),

        // 5. ACP economics (if linked). acp_agent_id is an acp_id, which an
        // agent that moved wallet has more than one row for: show the row at
        // this page's wallet if there is one, else the latest synced.
        agent.acp_agent_id
          ? this.db.execute(sql`
              SELECT name, symbol, role, profile_pic, has_graduated, is_online,
                     revenue, gross_agentic_amount AS agdp,
                     successful_job_count AS jobs, success_rate, unique_buyer_count
              FROM acp_agent_data
              WHERE acp_id = ${agent.acp_agent_id}
              ORDER BY (LOWER(wallet_address) = LOWER(${wallet})) DESC, last_synced_at DESC, id DESC
              LIMIT 1
            `)
          : Promise.resolve([] as unknown as ReturnType<typeof this.db.execute>),
      ]);

      const health = (healthRows as unknown as Array<Record<string, unknown>>)[0] ?? null;
      const acp = (acpRows as unknown as Array<Record<string, unknown>>)[0] ?? null;

      return {
        slug: String(agent.slug),
        walletAddress: wallet,
        agentName: agent.agent_name != null ? String(agent.agent_name) : null,
        agentFramework: agent.agent_framework != null ? String(agent.agent_framework) : null,
        twitterHandle: agent.twitter_handle != null ? String(agent.twitter_handle) : null,
        projectUrl: agent.project_url != null ? String(agent.project_url) : null,
        registrySource: String(agent.registry_source),
        firstSeenAt: String(agent.first_seen_at),
        health: health ? {
          score: Number(health.score),
          uptimePct: parseFloat(String(health.uptime_pct ?? '0')),
          gasEfficiency: parseFloat(String(health.gas_efficiency ?? '0')),
          failureRate: parseFloat(String(health.failure_rate ?? '0')),
          consistency: parseFloat(String(health.consistency ?? '0')),
          date: String(health.date),
        } : null,
        balanceSeries: (balanceRows as unknown as Array<Record<string, unknown>>).map((r) => ({
          date: String(r.day),
          balanceUsd: r.balance_usd != null ? Number(r.balance_usd) : null,
        })),
        transactions: (txRows as unknown as Array<Record<string, unknown>>).map((r) => ({
          timestamp: String(r.timestamp),
          direction: String(r.direction),
          tokenSymbol: r.token_symbol != null ? String(r.token_symbol) : null,
          amountUsd: r.amount_usd != null ? parseFloat(String(r.amount_usd)) : null,
          gasCostUsd: parseFloat(String(r.gas_cost_usd ?? '0')),
          txHash: String(r.tx_hash),
          txType: r.tx_type != null ? String(r.tx_type) : 'unknown',
          status: String(r.status),
        })),
        acp: acp ? {
          name: String(acp.name ?? ''),
          symbol: acp.symbol != null ? String(acp.symbol) : null,
          role: acp.role != null ? String(acp.role) : null,
          profilePic: acp.profile_pic != null ? String(acp.profile_pic) : null,
          hasGraduated: Boolean(acp.has_graduated),
          isOnline: Boolean(acp.is_online),
          revenue: parseFloat(String(acp.revenue ?? '0')),
          agdp: parseFloat(String(acp.agdp ?? '0')),
          jobs: Number(acp.jobs ?? 0),
          successRate: parseFloat(String(acp.success_rate ?? '0')),
          uniqueBuyers: Number(acp.unique_buyer_count ?? 0),
        } : null,
      };
    }), opts.force);
  }

  // ── 7. ACP economics ──────────────────────────────────────────────────

  async getEconomics(opts: { force?: boolean } = {}) {
    return this.cached('obs:economics', 600, async () => {
      const ecoRows = await this.db.execute(sql`
        SELECT total_agdp, total_revenue, total_jobs, total_unique_wallets, captured_at
        FROM acp_ecosystem_metrics ORDER BY captured_at DESC LIMIT 1
      `);
      const eco = (ecoRows as unknown as Array<Record<string, unknown>>)[0] ?? null;

      const agentRows = await this.db.execute(sql`
        SELECT
          acp.name,
          acp.wallet_address AS acp_wallet,
          ar.wallet_address AS obs_wallet,
          acp.symbol,
          acp.has_graduated,
          acp.role,
          acp.profile_pic,
          COALESCE(acp.revenue, 0) AS revenue,
          COALESCE(acp.gross_agentic_amount, 0) AS agdp,
          COALESCE(acp.successful_job_count, 0) AS jobs,
          COALESCE(acp.success_rate, 0) AS success_rate,
          COALESCE(acp.unique_buyer_count, 0) AS unique_buyers,
          COALESCE(acp.is_online, false) AS is_online,
          COALESCE((
            SELECT SUM(CAST(t.gas_cost_usd AS numeric))
            FROM transactions t
            WHERE LOWER(t.wallet_address) = LOWER(ar.wallet_address)
              AND t.timestamp >= NOW() - INTERVAL '30 days'
          ), 0) AS gas_cost_30d,
          -- acp.revenue is lifetime; 30-day revenue is on-chain value received
          COALESCE((
            SELECT SUM(CAST(t.amount_usd AS numeric))
            FROM transactions t
            WHERE LOWER(t.wallet_address) = LOWER(ar.wallet_address)
              AND t.timestamp >= NOW() - INTERVAL '30 days'
              AND t.direction = 'in'
              AND t.status <> 'failed'
          ), 0) AS revenue_30d
        FROM acp_agent_data acp
        ${joinAcpObservatoryPage()}
        WHERE acp.successful_job_count IS NOT NULL AND acp.successful_job_count > 0
          -- one row per ACP agent: an old row left at a previous wallet is not listed
          AND ${isCurrentAcpRow()}
        ORDER BY COALESCE(acp.revenue, 0) DESC
        LIMIT 50
      `);

      return {
        ecosystem: eco ? {
          totalAgdp: parseFloat(String(eco.total_agdp ?? '0')),
          totalRevenue: parseFloat(String(eco.total_revenue ?? '0')),
          totalJobs: Number(eco.total_jobs ?? 0),
          totalUniqueWallets: Number(eco.total_unique_wallets ?? 0),
          capturedAt: String(eco.captured_at),
        } : null,
        topAgents: (agentRows as unknown as Array<Record<string, unknown>>).map((r) => {
          const revenue30d = parseFloat(String(r.revenue_30d ?? '0'));
          const gasCost30d = parseFloat(String(r.gas_cost_30d ?? '0'));
          return {
            name: String(r.name ?? ''),
            walletAddress: String(r.acp_wallet ?? ''),
            obsWalletAddress: r.obs_wallet != null ? String(r.obs_wallet) : null,
            symbol: r.symbol != null ? String(r.symbol) : null,
            hasGraduated: Boolean(r.has_graduated),
            role: r.role != null ? String(r.role) : null,
            profilePic: r.profile_pic != null ? String(r.profile_pic) : null,
            revenue: parseFloat(String(r.revenue ?? '0')),
            agdp: parseFloat(String(r.agdp ?? '0')),
            jobs: Number(r.jobs ?? 0),
            successRate: parseFloat(String(r.success_rate ?? '0')),
            uniqueBuyers: Number(r.unique_buyers ?? 0),
            isOnline: Boolean(r.is_online),
            revenue30d,
            gasCost30d,
            profit30d: revenue30d - gasCost30d,
          };
        }),
      };
    }, opts.force);
  }

  // ── 8. Ecosystem report ───────────────────────────────────────────────

  async getReport(opts: { force?: boolean } = {}) {
    // v2: holds the ACP part only; the observatory part is read below.
    const acp = await this.cached('obs:report:v2', 3600, async () => {
      const earners = await this.db.execute(sql`
        SELECT name, wallet_address, COALESCE(revenue, 0) AS revenue,
               COALESCE(successful_job_count, 0) AS jobs, COALESCE(success_rate, 0) AS success_rate
        FROM acp_agent_data
        WHERE revenue IS NOT NULL AND CAST(revenue AS numeric) > 0
        ORDER BY CAST(revenue AS numeric) DESC LIMIT 10
      `);

      const eco = await this.db.execute(sql`
        SELECT total_agdp, total_revenue, total_jobs, total_unique_wallets
        FROM acp_ecosystem_metrics ORDER BY captured_at DESC LIMIT 1
      `);

      const ecoRow = (eco as unknown as Array<Record<string, unknown>>)[0] ?? {};

      return {
        generatedAt: new Date().toISOString(),
        period: '7d',
        ecosystem: {
          totalAgdp: parseFloat(String(ecoRow.total_agdp ?? '0')),
          totalRevenue: parseFloat(String(ecoRow.total_revenue ?? '0')),
          totalJobs: Number(ecoRow.total_jobs ?? 0),
          totalUniqueWallets: Number(ecoRow.total_unique_wallets ?? 0),
        },
        topEarners: (earners as unknown as Array<Record<string, unknown>>).map((r) => ({
          name: String(r.name ?? ''),
          walletAddress: String(r.wallet_address),
          revenue: parseFloat(String(r.revenue ?? '0')),
          jobs: Number(r.jobs ?? 0),
          successRate: parseFloat(String(r.success_rate ?? '0')),
        })),
      };
    }, opts.force);

    // The observatory numbers and Most Active are the ones /base shows, read
    // from the same cached overview and leaderboard, so the report cannot
    // disagree with the page (it counted every wallet, spam and non-observatory
    // ones included).
    const overview = await this.getOverview();
    const { mostActive } = await this.getLeaderboard();
    return {
      generatedAt: acp.generatedAt,
      period: acp.period,
      ecosystem: acp.ecosystem,
      observatory: {
        activeAgents7d: overview.activeAgents7d,
        transactions7d: overview.transactions7d,
        gasBurned7d: overview.gasBurned7d.usd,
      },
      topEarners: acp.topEarners,
      mostActive: mostActive.map((r) => ({
        name: r.agentName,
        walletAddress: r.walletAddress,
        txCount: r.txCount,
        gasUsd: r.gasUsd,
      })),
    };
  }

  // ── Sitemap: agent pages worth indexing ───────────────────────────────

  /** Named observatory agents that moved money in the last 30 days. Unnamed
   * agents carry a placeholder `agent-<8 hex>` slug and a near-empty page, and an
   * agent idle for a month is a page with nothing new on it, so both stay out. */
  async getSitemapAgents(opts: { force?: boolean } = {}) {
    // v2: active-in-30-days only; adds lastActiveAt.
    return this.cached('obs:sitemap-agents:v2', 3600, async () => {
      const rows = await this.db.execute(sql`
        SELECT a.slug, MAX(t.timestamp) AS last_active_at
        FROM agent_registry a
        JOIN transactions t ON t.wallet_address = a.wallet_address
          AND t.timestamp >= NOW() - INTERVAL '30 days'
          ${publicRows('t')}
        WHERE a.chain = 'base' AND a.is_observatory = true AND a.is_public = true
          AND a.agent_name IS NOT NULL AND a.slug !~ '^agent-[0-9a-f]{8}$'
        GROUP BY a.slug
        ORDER BY a.slug
      `);
      return (rows as unknown as Array<{ slug: string; last_active_at: string | Date }>).map((r) => {
        const lastActiveAt = new Date(r.last_active_at).toISOString();
        // updatedAt kept for older readers of this endpoint.
        return { slug: r.slug, lastActiveAt, updatedAt: lastActiveAt };
      });
    }, opts.force);
  }

  // ── Old slugs ─────────────────────────────────────────────────────────

  /** The current slug of an agent whose slug was rewritten (agent_slug_redirects,
   * migration 0025), so old /base/<slug> links can 301. null when the slug is
   * unknown, or when the table isn't there yet. */
  async getSlugRedirect(slug: string): Promise<string | null> {
    try {
      const rows = await this.db.execute(sql`
        SELECT a.slug
        FROM agent_slug_redirects r
        JOIN agent_registry a ON a.id = r.agent_id
        WHERE r.chain = 'base' AND r.old_slug = ${slug}
          AND a.is_observatory = true AND a.is_public = true
        LIMIT 1
      `);
      const row = (rows as unknown as Array<{ slug: string }>)[0];
      return row && row.slug !== slug ? row.slug : null;
    } catch {
      return null;
    }
  }

  // ── Cache warmer entry point ──────────────────────────────────────────

  async refreshAll(): Promise<void> {
    // Warm all routes the public observatory pages hit. Run SEQUENTIALLY —
    // running these in parallel saturates the postgres pool (max=10) for
    // 30-48s every cycle, which starves /api/health's SELECT 1 and trips the
    // external prober. Serial execution holds at most 1 connection at a time,
    // leaving 9 for live request traffic.
    await this.getDustTokens({ force: true });
    await this.getOverview({ force: true });
    await this.getFeed({ force: true });
    await this.getLeaderboard({ force: true });
    await this.getTrends({ force: true });
    await this.getAlertActivity({ force: true });
    await this.getEconomics({ force: true });
    await this.getReport({ force: true });
  }
}
