import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  ChainWardClient,
  ChainWardApiError,
  type AgentEconomics,
  type AgentProfile,
  type ChainWardClientOptions,
  type DecodeRef,
  type LookupResult,
} from './client.js';
import { NOT_FOR, NO_SEAL, RULES, STRANGERS_WORDS } from './rules.js';
import { offersByName, shortName, withShortNames } from './strangers.js';
import { VERSION } from './version.js';

const walletSchema = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, 'Wallet must be a 0x-prefixed 40-hex-character address');

const chainSchema = z
  .enum(['base', 'bsc'])
  .default('base')
  .describe("Chain the address is on: 'base' (default) or 'bsc' (BNB Chain)");

function asTextContent(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function asError(err: unknown) {
  if (err instanceof ChainWardApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `ChainWard API error (${err.status}): ${err.message}`,
        },
      ],
    };
  }
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: `Unexpected error: ${(err as Error)?.message ?? String(err)}`,
      },
    ],
  };
}

export interface CreateServerOptions {
  baseUrl?: string;
  apiKey?: string;
  /** Sends the API requests; see ChainWardClientOptions. */
  fetch?: ChainWardClientOptions['fetch'];
  /** Delay between polls of a queued check. Tests pass 0. */
  checkPollMs?: number;
  /** Polls before handing the check id back instead of waiting longer. */
  checkPollTries?: number;
  /** Turns true when the process is about to stop: the check id is then handed back at once. */
  stopWaiting?: () => boolean;
}

/** The fields of a risk report this server reads; the whole report is passed on. */
interface RiskReport {
  verdict?: unknown;
  freshness?: { generated_at?: string; ttl_state?: string };
  attestation?: { attested_at?: string | null; from_previous_report?: boolean };
}

/** What POST /api/risk/check and GET /api/risk/check/:id answer with. */
type CheckState =
  | { status: 'ready' | 'stale'; report: RiskReport }
  | { status: 'queued'; check_id: string }
  | { status: 'pending' }
  | { status: 'no_history' }
  | { status: 'teaser'; teaser: unknown }
  | { status: 'failed'; error?: string };

/** How a fresh check ended. */
type FreshCheck =
  | { done: true; report: RiskReport }
  | { done: false; why: 'no_history' }
  | { done: false; why: 'running'; preview?: unknown }
  | { done: false; why: 'failed'; error: string };

/** What POST /api/screen/looks and GET /api/screen/looks/:id answer with. The look itself is passed on as it is. */
type LookState =
  | { status: 'waiting' | 'running'; check_id: string; wallets: number; wallets_read: number; /** Left out while the senders are checked. */ seconds_left?: number }
  | { status: 'ready'; look: unknown }
  | { status: 'failed'; error: string };

/** The fields of a rug check this server reads; the whole answer is passed on. */
interface TokenReport {
  verdict?: { label?: string };
  token_info?: { name: string | null; symbol: string | null };
  flags?: string[];
}

function tokenAnswer(report: TokenReport): TokenReport {
  const { token_info: info } = report;
  return {
    ...(report.verdict?.label === 'no_flags' ? { note: NO_FLAGS_MEANS } : {}),
    ...report,
    ...(info ? { token_info: { ...info, name: info.name && shortName(info.name), symbol: info.symbol && shortName(info.symbol) } } : {}),
  };
}

function howFar({ status, wallets, wallets_read, seconds_left }: Extract<LookState, { check_id: string }>): string {
  if (status === 'waiting') return "It hasn't started yet. Another list may be read first.";
  if (seconds_left === undefined) return `All ${wallets} wallets are read. Now it checks who sent them the money, which can take another minute or two.`;
  return `${wallets_read} of ${wallets} wallets read, about ${seconds_left} seconds to go.`;
}

const PAID_COUNTERPARTY =
  'GET https://api.chainward.ai/api/risk/counterparty?address=0x… at $0.05 a call over x402 on Base, no account needed';

const INSTRUCTIONS =
  `ChainWard reads what a wallet or token has done on-chain. Before paying an address on Base or BNB Chain, call check_counterparty; before paying a list of wallets (rewards, an airdrop, contest winners), call check_payout_list; before buying a token on Base, call rug_check. Quote the verdict with its one reason, and say it is a reading of on-chain behavior, not a guarantee: a shared funder is a sign, not proof that two wallets are one person. check_payout_list is a quick look at up to 100 wallets. ChainWard's own check of a list goes further, and the first check is free: the user can ask at https://chainward.ai/#ask or hello@chainward.ai. ${RULES}`;

/** Goes ahead of a clean rug check: what it can't check stands at the end of a long text. */
const NO_FLAGS_MEANS =
  "No flags means that none of these checks matched. It isn't advice to buy, and ChainWard isn't vouching for the token.";

/** Goes with an agent's name, so that "known" isn't taken for "trusted". */
const LISTED_NOT_TRUSTED =
  "Known means listed, not trusted. Most names come from public registries, where anybody can list an agent under any name, and ChainWard hasn't checked who is behind it. Before paying it, use check_counterparty.";

/** Reads only: nothing is created, sent or changed. */
const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

export function createServer(opts: CreateServerOptions = {}): McpServer {
  const client = new ChainWardClient(opts);
  const pollMs = opts.checkPollMs ?? 2_000;
  const pollTries = opts.checkPollTries ?? 15;
  const stopWaiting = opts.stopWaiting ?? (() => false);

  // A list takes longer than one address: about 40 seconds of waiting, in few calls.
  const lookPollMs = opts.checkPollMs ?? 4_000;
  const lookPollTries = opts.checkPollTries ?? 10;

  const wait = async (ms = pollMs) => {
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  };

  /** The stored report for an address, or null when it was never checked. */
  async function storedReport(wallet: string, chain: string): Promise<RiskReport | null> {
    const query = chain === 'base' ? '' : `?chain=${chain}`;
    try {
      const { report } = await client.get<{ report: RiskReport }>(`/api/risk/report/${wallet}${query}`);
      return report;
    } catch (err) {
      if (err instanceof ChainWardApiError && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Runs a fresh check and waits for its report. A re-check answers with a check id
   * to poll; a first check answers with a preview that carries no verdict, and its
   * report appears at /report when it is done.
   */
  async function runFreshCheck(wallet: string, chain: string, recheck: boolean): Promise<FreshCheck> {
    const state = await client.post<CheckState>('/api/risk/check', {
      target: wallet,
      chain,
      ...(recheck ? { force_recheck: true } : {}),
    });
    if (state.status === 'ready') return { done: true, report: (await storedReport(wallet, chain)) ?? state.report };
    if (state.status === 'no_history') return { done: false, why: 'no_history' };
    if (state.status === 'failed') return { done: false, why: 'failed', error: state.error ?? 'the check failed' };
    // A re-check asked for inside ten minutes of another gets the old report back.
    if (state.status === 'stale') return { done: false, why: 'running' };

    for (let i = 0; i < pollTries && !stopWaiting(); i += 1) {
      await wait();
      if (state.status === 'queued') {
        const poll = await client.get<CheckState>(`/api/risk/check/${state.check_id}`);
        if (poll.status === 'failed') return { done: false, why: 'failed', error: poll.error ?? 'the check failed' };
        if (poll.status === 'ready') return { done: true, report: (await storedReport(wallet, chain)) ?? poll.report };
        continue;
      }
      const report = await storedReport(wallet, chain);
      if (report) return { done: true, report };
    }
    return { done: false, why: 'running', ...(state.status === 'teaser' ? { preview: state.teaser } : {}) };
  }

  /** The answer an agent reads: the verdict first, then what it rests on. */
  function reportAnswer(wallet: string, chain: string, report: RiskReport, notes: string[] = []) {
    const { attestation } = report;
    const attested = Boolean(attestation) && attestation?.from_previous_report !== true;
    if (attestation?.from_previous_report) {
      notes.push(
        `The on-chain attestation is for an earlier report (${attestation.attested_at ?? 'date unknown'}) and can say something else than this verdict.`,
      );
    }
    return asTextContent({
      verdict: report.verdict,
      checked_at: report.freshness?.generated_at,
      ...(notes.length > 0 ? { notes } : {}),
      attested_on_chain: attested,
      ...(attestation ? { attestation_record: `https://api.chainward.ai/api/risk/attestation/${wallet}` } : {}),
      report_page: `https://chainward.ai/report/${wallet.toLowerCase()}${chain === 'base' ? '' : `?chain=${chain}`}`,
      report,
    });
  }

  const freeChecksUsedUp = (message: string) =>
    `ChainWard's free checks are used up for now (${message}). The same check is ${PAID_COUNTERPARTY}.`;

  /** A report past its day, when a fresh check didn't come back: why, and how old it is. */
  function staleNote(report: RiskReport, why: string): string {
    return `This report is from ${report.freshness?.generated_at ?? 'an earlier date'}, over a day old, and the wallet may have changed since. ${why}`;
  }

  const server = new McpServer({ name: 'chainward', version: VERSION }, { instructions: INSTRUCTIONS });

  // ── Tool 1: lookup_agent ────────────────────────────────────────────────────
  server.registerTool(
    'lookup_agent',
    {
      title: 'Look up an agent wallet',
      description:
        'Look up an Ethereum address on Base to see if ChainWard labels it as a known AI agent. Returns the label (name, framework), any ACP profile data, and pointers to published Decodes that mention this address. Use this to learn what an unfamiliar address is; known means listed, not trusted, so before paying it use check_counterparty. ' +
        STRANGERS_WORDS,
      inputSchema: { wallet: walletSchema },
      annotations: READ_ONLY,
    },
    async ({ wallet }) => {
      try {
        const data = await client.get<LookupResult>(`/api/observatory/lookup/${wallet}`);
        return asTextContent({ ...(data.isKnownAgent ? { note: LISTED_NOT_TRUSTED } : {}), ...(withShortNames(data) as LookupResult) });
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 2: get_agent_profile ───────────────────────────────────────────────
  server.registerTool(
    'get_agent_profile',
    {
      title: 'Agent profile',
      description:
        'Fetch a full profile for a labeled agent on Base: identity, 24h/7d transaction stats, 7-day balance history (hourly buckets), 30-day gas history (daily), the most recent 20 transactions, and any related published Decodes. Returns 404 if ChainWard does not label this address. Heavier than lookup_agent: use it when the user wants detail. ' +
        STRANGERS_WORDS,
      inputSchema: { wallet: walletSchema },
      annotations: READ_ONLY,
    },
    async ({ wallet }) => {
      try {
        const data = await client.get<AgentProfile>(`/api/public/agents/${wallet}`);
        return asTextContent({ note: LISTED_NOT_TRUSTED, ...(withShortNames(data) as AgentProfile) });
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 3: get_agent_economics ─────────────────────────────────────────────
  server.registerTool(
    'get_agent_economics',
    {
      title: 'Agent revenue and gas',
      description:
        'Fetch economics for an ACP agent. From ACP (lifetime): revenue, agentic gross dollar product (aGDP), job count, success rate, unique buyer count. From the chain (last 30 days): revenue30d (USD value the wallet received), gasCost30d, txCount30d, profit30d (revenue30d minus gasCost30d) and gasEfficiency (revenue30d / gasCost30d). Do not compare lifetime revenue with 30-day gas. Use when the user asks about agent revenue, profitability, or whether on-chain activity justifies a market cap. Also what it sells, by name and price. ' +
        STRANGERS_WORDS,
      inputSchema: { wallet: walletSchema },
      annotations: READ_ONLY,
    },
    async ({ wallet }) => {
      try {
        const { offerings, profilePic: _link, ...data } = await client.get<AgentEconomics>(`/api/observatory/economics/${wallet}`);
        return asTextContent({ note: LISTED_NOT_TRUSTED, ...(withShortNames(data) as typeof data), offerings: offersByName(offerings) });
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 4: get_observatory_overview ────────────────────────────────────────
  server.registerTool(
    'get_observatory_overview',
    {
      title: 'Ecosystem stats',
      description:
        'Ecosystem-wide stats: total tracked agents, 24h transaction volume across all agents, gas burned, active-agent count, total portfolio value. Use when the user asks broad questions like "how active is the AI agent economy on Base?".',
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const data = await client.get<unknown>('/api/observatory');
        return asTextContent(data);
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 5: get_top_agents ──────────────────────────────────────────────────
  server.registerTool(
    'get_top_agents',
    {
      title: 'Top agents',
      description:
        'Ranked leaderboard of agents on Base by transaction volume / revenue / activity. Use when the user asks "who are the top agents?" or "show me the most active agents". ' +
        STRANGERS_WORDS,
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const data = await client.get<unknown>('/api/observatory/leaderboard');
        return asTextContent(withShortNames(data));
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 6: get_activity_feed ───────────────────────────────────────────────
  server.registerTool(
    'get_activity_feed',
    {
      title: 'Latest agent activity',
      description:
        'Recent labeled-agent activity across the ecosystem. Use when the user asks "what is happening right now?" or wants a live feed. ' +
        STRANGERS_WORDS,
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const data = await client.get<unknown>('/api/observatory/feed');
        return asTextContent(withShortNames(data));
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 7: list_decodes ────────────────────────────────────────────────────
  server.registerTool(
    'list_decodes',
    {
      title: 'Published Decodes',
      description:
        'List every published ChainWard Decode (investigative article on agent on-chain behavior), newest first. Each entry includes title, subtitle, date, URL, and the addresses that decode mentions.',
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const data = await client.get<DecodeRef[]>('/api/public/decodes');
        return asTextContent(data);
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool 8: find_decodes_for_address ────────────────────────────────────────
  server.registerTool(
    'find_decodes_for_address',
    {
      title: 'Decodes about an address',
      description:
        'Find every published ChainWard Decode that references a given Ethereum address. Returns an array (possibly empty) of decode metadata + URL. Use when the user asks "has ChainWard written about 0x...?".',
      inputSchema: { wallet: walletSchema },
      annotations: READ_ONLY,
    },
    async ({ wallet }) => {
      try {
        const data = await client.get<DecodeRef[]>(`/api/public/decodes/lookup/${wallet}`);
        return asTextContent(data);
      } catch (err) {
        return asError(err);
      }
    },
  );

  // ── Tool: check_counterparty ────────────────────────────────────────────────
  server.registerTool(
    'check_counterparty',
    {
      title: 'Check an address before paying it',
      description:
        "Before paying or trusting an address on Base or BNB Chain, get ChainWard's verdict on it (the `verdict` field): a machine label pay / hold / unknown, a human text (Pay, Hold, Inactive, No track record, Couldn't check or Payer hidden), the one reason it rests on, and its limits. The flags in the report under it are the evidence, and `checked_at` says when it was read. Pass chain: 'bsc' for a BNB Chain address (default 'base'). On Base, also the EAS attestation (uid + explorer link) when ChainWard has published one, so anyone can check that ChainWard said it (BNB Chain reports are not attested). Read from on-chain behavior only: Pay means nothing was found against paying, not a guarantee. When there is no report from the last 24 hours, this runs a fresh check and waits for it, up to about 30 seconds; its report is then public on chainward.ai. Fresh checks are free up to an hourly budget, and once it is spent the reply names the paid route. " +
        `${NOT_FOR} ${NO_SEAL}`,
      inputSchema: { wallet: walletSchema, chain: chainSchema },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ wallet, chain }) => {
      let stored: RiskReport | null = null;
      try {
        stored = await storedReport(wallet, chain);
        if (stored && stored.freshness?.ttl_state !== 'stale') return reportAnswer(wallet, chain, stored);

        const fresh = await runFreshCheck(wallet, chain, stored !== null);
        if (fresh.done) return reportAnswer(wallet, chain, fresh.report);
        if (stored) {
          const why = {
            failed: `A fresh check failed${fresh.why === 'failed' ? ` (${fresh.error})` : ''}.`,
            running: 'A fresh check is running: ask again in a minute.',
            no_history: 'A fresh check found no on-chain history to read.',
          }[fresh.why];
          return reportAnswer(wallet, chain, stored, [staleNote(stored, why)]);
        }
        if (fresh.why === 'no_history') {
          return asTextContent(
            `ChainWard checked ${wallet} on ${chain} and found no on-chain history for it: no transactions to read, so there is nothing to judge it on. Treat it as an unknown counterparty, not a cleared one.`,
          );
        }
        if (fresh.why === 'failed') return asTextContent(`ChainWard could not finish a check of ${wallet}: ${fresh.error}.`);
        return asTextContent({
          verdict: null,
          notes: [
            `ChainWard is running the first check of ${wallet}; it is still running, so there is no verdict yet. Ask again in a minute: the finished report is stored, so the next call answers at once.`,
          ],
          ...(fresh.preview ? { preview: fresh.preview } : {}),
        });
      } catch (err) {
        const spent = err instanceof ChainWardApiError && err.status === 429;
        // An old report still beats no answer, as long as it says how old it is.
        if (stored) {
          return reportAnswer(wallet, chain, stored, [
            staleNote(stored, spent ? freeChecksUsedUp(err.message) : `A fresh check could not be run (${(err as Error).message}).`),
          ]);
        }
        if (spent) return { isError: true, content: [{ type: 'text' as const, text: freeChecksUsedUp(err.message) }] };
        return asError(err);
      }
    },
  );

  // ── Tool: check_payout_list ─────────────────────────────────────────────────
  server.registerTool(
    'check_payout_list',
    {
      title: 'Look at a payout list before paying it',
      description:
        "Before a project pays a list of wallets on Base or BNB Chain (rewards, an airdrop, contest winners), get a quick look at which of them look linked. Send the list as text, 2 to 100 wallets, one on each line with its amount after it. It reads who sent each wallet its first money and answers with how many wallets look linked and what they would get, the three clearest groups with the transactions behind them, and any wallet on the US sanctions list. Linked is a sign, not proof that one person holds the wallets: say it that way, show the transactions, and don't tell the user to leave anybody out on this alone. No links found isn't an all-clear either. It takes about a second a wallet; when it isn't done after about 40 seconds you get a check_id to call again with. For this quick look the list goes to ChainWard's server, isn't published, and is deleted there within a day (https://chainward.ai/privacy). Free, five lists a day. Don't cut a longer list into pieces: links between them would be missed. For a longer list, or a check that goes further, the user can ask ChainWard, and the first check is free: https://chainward.ai/#ask. For a single address, use check_counterparty. " +
        `${NOT_FOR} ${NO_SEAL}`,
      inputSchema: {
        list: z
          .string()
          .optional()
          .describe('One wallet on each line, then its amount if there is one, as a plain number without thousands separators: "0x…, 1250.50". Nothing else: no names, no email addresses. Copy every address exactly. Leave it out when you pass check_id.'),
        chain: chainSchema.describe("Chain the wallets are paid on: 'base' (default) or 'bsc' (BNB Chain)"),
        check_id: z.string().optional().describe('From an earlier call that was still reading: pass only this, and the list is not read a second time.'),
      },
      annotations: READ_ONLY,
    },
    async ({ list, chain, check_id }) => {
      const problem = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });
      const follow = (id: string) => client.get<LookState>(`/api/screen/looks/${encodeURIComponent(id)}`);
      if (!list && !check_id) return problem('Pass the list: one wallet on each line, with its amount after it. Or pass the check_id of a look that was still reading.');
      if (list && check_id) return problem('Pass either the list, to start a new look, or the check_id, to follow one that was still reading. Not both.');
      try {
        let state = check_id ? await follow(check_id) : await client.post<LookState>('/api/screen/looks', { list, chain });
        for (let i = 0; i < lookPollTries && !stopWaiting() && (state.status === 'waiting' || state.status === 'running'); i += 1) {
          const before = state;
          await wait(lookPollMs);
          // One failed question must not lose the id of a look that goes on.
          state = await follow(before.check_id).catch((err: unknown) => {
            if (err instanceof ChainWardApiError && err.status === 404) throw err;
            return before;
          });
        }
        if (state.status === 'ready') return asTextContent(state.look);
        if (state.status === 'failed') return problem(state.error);
        return asTextContent({
          status: 'not finished: there is no result yet',
          check_id: state.check_id,
          progress: howFar(state),
          next: "Call check_payout_list again with only this check_id. Don't send the list again: that would start a second look.",
        });
      } catch (err) {
        // The API words its refusals for whoever sent the list: what to change, or where to go instead.
        if (err instanceof ChainWardApiError && err.status < 500) return problem(err.message);
        return asError(err);
      }
    },
  );

  // ── Tool: rug_check ─────────────────────────────────────────────────────────
  server.registerTool(
    'rug_check',
    {
      title: 'Rug check a Base token',
      description:
        "Before buying a token on Base, get ChainWard's rug check: a verdict (hold / review / no_flags), the one reason it rests on, and the launch facts it read from the chain: the launch transaction and the wallet that launched it, whether that wallet sent out its launch tokens, mints after launch, whether it pulled the liquidity it added to the token's pool, supply still vesting to it, and the launch wallet's sanctions status, age at launch and first funder. On Hold, don't buy and quote the reason; on Review, ask the user. No flags means none of the checks matched, not a guarantee: there is no honeypot or sell simulation and no holder-concentration check. Free here, up to 20 fresh checks an hour (repeat answers are cached); for volume, the paid route is GET https://api.chainward.ai/api/risk/rugcheck?address=0x… at $0.02 a call over x402. For a wallet rather than a token, use check_counterparty. " +
        `${NO_SEAL} ${STRANGERS_WORDS}`,
      inputSchema: { address: walletSchema.describe('The token contract address on Base') },
      annotations: READ_ONLY,
    },
    async ({ address }) => {
      try {
        const data = tokenAnswer(await client.get<TokenReport>(`/api/risk/token-report/${address}`));
        const notToken = data.flags?.find((f) => f === 'not_a_token' || f === 'not_a_contract');
        if (notToken) {
          return asTextContent(
            `${JSON.stringify(data, null, 2)}\n\n${address} is not a token on Base (${notToken}). To check a wallet before paying it, use check_counterparty.`,
          );
        }
        return asTextContent(data);
      } catch (err) {
        if (err instanceof ChainWardApiError && err.status === 429) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `ChainWard's free rug checks are used up for now (${err.message}). The same check is GET https://api.chainward.ai/api/risk/rugcheck?address=${address} at $0.02 a call over x402 on Base, no account needed.`,
              },
            ],
          };
        }
        if (err instanceof ChainWardApiError && err.status === 504) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `The rug check for ${address} is still running. Try again in a minute; the finished answer is cached.`,
              },
            ],
          };
        }
        return asError(err);
      }
    },
  );

  return server;
}
