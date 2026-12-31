// ─── x402 seller demand check ─────────────────────────────────────────────────
//
// Where do a seller's buyers get their USDC? For an address that receives
// payments, sample its recent USDC inflows, then walk each top buyer's funding
// backward (largest funder per hop) to see whether the trail reaches the seller.
// Also: how much the seller sends back to its own buyers, and whether one
// wallet is the first funder of most buyers. Method and cases:
// chainward.ai/decodes/x402-on-base. Describes where money moved, never why.

import { baseBlocksBack } from '@chainward/common';
import { sellerVerdict, type SellerVerdictLabel, type Verdict } from './verdict.js';

export const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

export type SellerChain = 'base' | 'bsc';

/** The stablecoins x402 / agent-marketplace payments move in, per chain. */
export const SELLER_STABLECOINS: Record<SellerChain, string[]> = {
  base: [USDC_BASE],
  // BSC: Binance-Peg USDT and USDC (18 decimals; Alchemy scales `value` for us)
  bsc: ['0x55d398326f99059fF775485246999027B3197955', '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'],
};

/**
 * Blocks per day on chains with a fixed rate. BSC ~0.45 s after Maxwell (measured 2026-10-03, docs/BSC.md).
 * Base is not here: its block time changed from 2 s to 200 ms on 2026-11-05, so it has no single
 * blocks-per-day. Use sellerWindowStartBlock.
 */
export const SELLER_BLOCKS_PER_DAY: Record<Exclude<SellerChain, 'base'>, number> = { bsc: 192_000 };

/** The block a `days`-long look-back window starts at, counted back from `head`. */
export function sellerWindowStartBlock(chain: SellerChain, head: bigint, days: number): bigint {
  if (chain === 'base') return BigInt(baseBlocksBack(Number(head), days * 86_400));
  return head - BigInt(days * SELLER_BLOCKS_PER_DAY[chain]);
}

/**
 * The Alchemy RPC the seller check, the hire check and the boards built from
 * them use on a chain: SELLER_DEMAND_RPC_URL (else BASE_RPC_URL) for Base; for
 * BNB Chain SELLER_DEMAND_BSC_RPC_URL, else the Base URL with its host rewritten
 * (same key). alchemy_getAssetTransfers is Alchemy-only, so anything else is
 * undefined rather than a URL that would run the check on the wrong chain.
 */
export function sellerDemandRpcUrl(chain: SellerChain, env: Record<string, string | undefined>): string | undefined {
  const base = env.SELLER_DEMAND_RPC_URL ?? env.BASE_RPC_URL;
  if (!base || !/alchemy\.com/.test(base)) return undefined;
  if (chain === 'base') return base;
  if (env.SELLER_DEMAND_BSC_RPC_URL) return env.SELLER_DEMAND_BSC_RPC_URL;
  const derived = base.replace('base-mainnet', 'bnb-mainnet');
  return derived === base ? undefined : derived;
}
const MAX_HOPS = 4;
const TOP_BUYERS = 30;
/** An address with this many stablecoin inflows in the window is a hub (exchange,
 * router, custodian); walking past it says nothing about the seller. The seller
 * check counts only inflows of at least HUB_MIN_USD. */
export const HUB_INFLOWS = 1000;
/**
 * Inflows under a cent (sub-cent spam, address-poisoning dust) don't count toward
 * HUB_INFLOWS: one distributor collected 663 of them and stopped a trace. Alchemy
 * reports `value` in token units for 6- and 18-decimal stablecoins alike, so this is
 * 10,000 atomic units of USDC on Base and 1e16 of BSC's 18-decimal USDT/USDC.
 */
export const HUB_MIN_USD = 0.01;
/**
 * A wallet that got at least this share of its sampled stablecoin inflow from the seller
 * holds the seller's money, however busy it is: a trail that reaches it reaches the
 * seller one hop further. botpay's second payTo has 1,000+ inflows (its own buyers' payments)
 * but 90% of its money comes from the first payTo, and it funds the root of the buyers' tree.
 * An exchange's hot wallet holds mostly other people's money, so it still stops a trail.
 */
export const SELLER_MAJORITY = 0.5;
/** Transfers per alchemy_getAssetTransfers page (maxCount). Equal to HUB_INFLOWS. */
const TRANSFER_PAGE = 1000;
/** Pages the hub test, and the search for a first payment above a minimum, read past dust before they stop looking. */
const HUB_MAX_PAGES = 5;
export const DEMAND_WINDOW_DAYS = 30;

export interface UsdcTransfer {
  from: string;
  to: string;
  usd: number;
  /** Transaction hash, lowercase, when the source has it: proxied payments are matched to their payer by it. */
  hash?: string;
}

/** Only transfers of at least `minUsd`, read back past one page until `atLeast` are found. */
export interface TransferFilter {
  minUsd: number;
  atLeast: number;
}

/**
 * Newest-first stablecoin transfers into (`in`) or out of (`out`) an address, within
 * the window: one page (up to 1,000). With `filter`, only transfers of at least
 * `filter.minUsd`, reading further pages until `filter.atLeast` are found or the
 * window runs out.
 */
export type TransferSource = (direction: 'in' | 'out', address: string, filter?: TransferFilter) => Promise<UsdcTransfer[]>;

export interface DemandSignal {
  id: 'buyers_funded_by_seller' | 'money_flows_back' | 'common_funder' | 'concentrated_buyers';
  title: string;
  evidence: string;
}

export interface SellerDemandReport {
  address: string;
  window_days: number;
  sample: { inflow_transfers: number; buyers: number; capped: boolean };
  /** Share of inflow from high-throughput senders (facilitator proxies, exchanges):
   * the real payers behind them aren't traced. */
  via_intermediary_share: number | null;
  top_buyer_share: number | null;
  buyers_checked: number;
  seller_funded: { buyers: number; volume_share: number | null; hops: Record<string, number> };
  paid_back_share: number | null;
  common_first_funder: { address: string; buyer_share: number } | null;
  walk_stops: Record<string, number>;
  /** How the check works, in a paragraph. */
  method: string;
  /** Facilitator proxies among the senders, with the payers named behind them (empty when none or not resolved). */
  proxied_payers: ProxiedPayers[];
  signals: DemandSignal[];
  /** One line a buyer can act on; the numbers above are the evidence, `not_assessed` the limits. */
  verdict: Verdict<SellerVerdictLabel>;
  /** Caveats specific to this check (e.g. x402scan was down and payers came from a receipt sample). */
  notes: string[];
  not_assessed: string[];
  disclaimer: string;
}

/** Payers named behind one facilitator proxy that delivered payments to the seller. */
export interface ProxiedPayers {
  proxy: string;
  name: string;
  /** Distinct payers named behind the proxy's payments to the seller in the sample. */
  payers_resolved: number;
  /** Share of the proxy's sampled payments to the seller (by value) whose payer was named. */
  coverage_share: number;
  /** x402scan's recorded payer (verified on receipts), or on-chain receipts alone; null when nothing was resolved. */
  source: 'x402scan' | 'receipts' | null;
  /** Receipts read for this proxy, and how many named the payer (agreeing with x402scan when it was the source). */
  receipts: { read: number; matched: number };
  /** Of those payers, how many were among the checked top buyers, and how many of them trace back to the seller. */
  payers_checked: number;
  payers_funded_by_seller: number;
}

/**
 * Names payers behind facilitator proxies for one check (proxied-payers.ts builds it):
 * proxy deliveries in a transfer list come back re-attributed to the payer (inflows)
 * or the payee (the seller's outflows) where known.
 */
export interface ProxyResolver {
  seller(inflows: UsdcTransfer[], outflows: UsdcTransfer[]): Promise<{ inflows: UsdcTransfer[]; outflows: UsdcTransfer[] }>;
  inflows(address: string, rows: UsdcTransfer[]): Promise<UsdcTransfer[]>;
  /** The resolver's part of the report's method text. */
  readonly method: string;
  /** A facilitator proxy: it delivers other people's payments, so it is nobody's funder. */
  isProxy(address: string): boolean;
  /** After the walks: `checked` top buyers, `funded` those whose trail reached the seller. */
  summary(checked: string[], funded: Set<string>): { proxied_payers: ProxiedPayers[]; notes: string[] };
}

export interface SellerDemandOptions {
  /** A fresh ProxyResolver per check (proxiedPayerResolver); without it, proxies count as intermediaries. */
  proxies?: (seller: string) => ProxyResolver;
}

const fmt = (n: number) => n.toLocaleString('en-US');

const METHOD =
  `Samples the address's newest stablecoin inflows in the last ${DEMAND_WINDOW_DAYS} days (up to ${fmt(TRANSFER_PAGE)} transfers) and follows each of its top ${TOP_BUYERS} buyers' largest funder back up to ${MAX_HOPS} hops. ` +
  'A trail reaches the seller when the seller funded a wallet on it, or sent most of the money of the next wallet on it (one hop further, even when that wallet is busy, like a seller\'s second payTo). ' +
  `Trails stop at hubs: wallets with ${fmt(HUB_INFLOWS)}+ inflows of at least $${HUB_MIN_USD} in the window that the seller did not mostly fund. Exchanges stay opaque.`;

/** What the check does not see; payers behind proxies only when no resolver named them. */
function notAssessed(resolvesProxies: boolean): string[] {
  return [
    'Transfers older than the window or beyond the 1,000-transfer sample',
    'Funding trails past exchanges and other high-throughput hubs the seller did not mostly fund',
    resolvesProxies
      ? 'Payers behind exchanges and other high-throughput senders (Meridian and Fluxa proxies excepted)'
      : 'Payers behind facilitator proxies, exchanges and other high-throughput senders',
    'Anything but the largest funder at each hop',
    'Who controls any address, or why money moved',
    "Payments in tokens other than the chain's main stablecoins",
  ];
}

const DISCLAIMER =
  'Describes where stablecoins moved on this chain, not why. A common funder can be a legitimate faucet, exchange or custodian. Not a safety verdict.';

type WalkResult =
  | { buyer: string; reached: true; hops: number }
  | { buyer: string; reached: false; stop: 'no_funding' | 'hub' | 'max_hops' };

const round = (n: number) => Math.round(n * 1000) / 1000;

function sumBy(transfers: UsdcTransfer[], key: 'from' | 'to'): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of transfers) out.set(t[key], (out.get(t[key]) ?? 0) + t.usd);
  return out;
}

const countReal = (ts: UsdcTransfer[]) => ts.filter((t) => t.usd >= HUB_MIN_USD).length;

/**
 * The hub rule shared by the seller check and the hire check: HUB_INFLOWS+ stablecoin
 * inflows of at least HUB_MIN_USD in the window. `page` is the newest page of inflows;
 * when it is full but short on inflows that count, `readBack` reads further back for them.
 */
export async function isInflowHub(page: UsdcTransfer[], readBack: () => Promise<UsdcTransfer[]>): Promise<boolean> {
  if (countReal(page) >= HUB_INFLOWS) return true;
  // Less than a full page is the whole window, and it falls short.
  if (page.length < TRANSFER_PAGE) return false;
  // A full page that is part dust: read further back for inflows that count.
  return countReal(await readBack()) >= HUB_INFLOWS;
}

/** Promise.all over `items` with at most `limit` in flight; results keep input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

export async function analyzeSellerDemand(
  address: string,
  source: TransferSource,
  options: SellerDemandOptions = {},
): Promise<SellerDemandReport> {
  const seller = address.toLowerCase();
  const proxies = options.proxies?.(seller);
  const memo = new Map<string, Promise<UsdcTransfer[]>>();
  const get = (dir: 'in' | 'out', addr: string) => {
    const key = `${dir}:${addr}`;
    if (!memo.has(key)) memo.set(key, source(dir, addr));
    return memo.get(key)!;
  };

  const realInflows = (addr: string) => {
    const key = `real:${addr}`;
    if (!memo.has(key)) memo.set(key, source('in', addr, { minUsd: HUB_MIN_USD, atLeast: HUB_INFLOWS }));
    return memo.get(key)!;
  };
  const isHub = async (addr: string): Promise<boolean> => isInflowHub(await get('in', addr), () => realInflows(addr));

  // Payments a facilitator proxy delivered count as their payer's (and the seller's own
  // payments through a proxy as its payee's) when the resolver can name them.
  const [rawIn, rawOut] = await Promise.all([get('in', seller), get('out', seller)]);
  const { inflows, outflows } = proxies ? await proxies.seller(rawIn, rawOut) : { inflows: rawIn, outflows: rawOut };
  const bySender = sumBy(inflows.filter((t) => t.from !== seller), 'from');
  const totalIn = [...bySender.values()].reduce((a, b) => a + b, 0);

  // Exchanges, and proxies whose payers weren't named, deliver payments from their own
  // address, so a high-throughput sender is an intermediary, not a buyer. Classify the
  // largest senders; the lookups are the same ones the walk needs anyway.
  const intermediaries = new Set<string>();
  const top: string[] = [];
  for (const [sender] of [...bySender.entries()].sort((a, b) => b[1] - a[1])) {
    if (top.length >= TOP_BUYERS || top.length + intermediaries.size >= TOP_BUYERS * 2) break;
    if (await isHub(sender)) intermediaries.add(sender);
    else top.push(sender);
  }
  const byBuyer = new Map([...bySender].filter(([a]) => !intermediaries.has(a)));
  const total = [...byBuyer.values()].reduce((a, b) => a + b, 0);
  const viaIntermediary = [...intermediaries].reduce((a, i) => a + (bySender.get(i) ?? 0), 0);

  const funderMemo = new Map<string, Promise<Map<string, number>>>();
  const fundersOf = (addr: string): Promise<Map<string, number>> => {
    if (!funderMemo.has(addr)) {
      funderMemo.set(
        addr,
        (async () => {
          const rows = await get('in', addr);
          const resolved = proxies ? await proxies.inflows(addr, rows) : rows;
          return sumBy(resolved.filter((t) => t.from !== addr), 'from');
        })(),
      );
    }
    return funderMemo.get(addr)!;
  };
  // Reads the same page the hub test does, so it costs no extra call.
  const sellerMostlyFunds = async (addr: string): Promise<boolean> => {
    const funders = await fundersOf(addr);
    const total = [...funders.values()].reduce((a, b) => a + b, 0);
    return total > 0 && (funders.get(seller) ?? 0) / total >= SELLER_MAJORITY;
  };

  const walks = await mapLimit(top, 3, async (buyer): Promise<WalkResult> => {
    let node = buyer;
    const seen = new Set([buyer]);
    for (let hop = 1; hop <= MAX_HOPS; hop++) {
      const funders = await fundersOf(node);
      if (funders.size === 0) return { buyer, reached: false, stop: 'no_funding' };
      if (funders.has(seller)) return { buyer, reached: true, hops: hop };
      const [largest] = [...funders.entries()].sort((a, b) => b[1] - a[1])[0]!;
      if (seen.has(largest)) return { buyer, reached: false, stop: 'no_funding' };
      if (await sellerMostlyFunds(largest)) return { buyer, reached: true, hops: hop + 1 };
      if (await isHub(largest)) return { buyer, reached: false, stop: 'hub' };
      seen.add(largest);
      node = largest;
    }
    return { buyer, reached: false, stop: 'max_hops' };
  });

  const reached = walks.filter((w): w is Extract<WalkResult, { reached: true }> => w.reached);
  const sampledVolume = top.reduce((a, b) => a + (byBuyer.get(b) ?? 0), 0);
  const fundedVolume = reached.reduce((a, w) => a + (byBuyer.get(w.buyer) ?? 0), 0);
  const hops: Record<string, number> = {};
  for (const w of reached) hops[w.hops] = (hops[w.hops] ?? 0) + 1;
  const stops: Record<string, number> = {};
  for (const w of walks) if (!w.reached) stops[w.stop] = (stops[w.stop] ?? 0) + 1;

  const paidBack = outflows.filter((t) => byBuyer.has(t.to)).reduce((a, t) => a + t.usd, 0);

  const firstFunders = new Map<string, number>();
  await Promise.all(
    top.map(async (b) => {
      const funders = await fundersOf(b);
      const first = [...funders.entries()].filter(([a]) => !proxies?.isProxy(a)).sort((x, y) => y[1] - x[1])[0]?.[0];
      if (first) firstFunders.set(first, (firstFunders.get(first) ?? 0) + 1);
    }),
  );
  const [cfAddr, cfCount] = [...firstFunders.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const proxied = proxies?.summary(top, new Set(reached.map((w) => w.buyer))) ?? { proxied_payers: [], notes: [] };

  const report: SellerDemandReport = {
    address: seller,
    window_days: DEMAND_WINDOW_DAYS,
    sample: { inflow_transfers: inflows.length, buyers: byBuyer.size, capped: inflows.length >= HUB_INFLOWS },
    via_intermediary_share: totalIn > 0 ? round(viaIntermediary / totalIn) : null,
    top_buyer_share: total > 0 && byBuyer.size > 0 ? round(Math.max(...byBuyer.values()) / total) : null,
    buyers_checked: top.length,
    seller_funded: {
      buyers: reached.length,
      volume_share: sampledVolume > 0 ? round(fundedVolume / sampledVolume) : null,
      hops,
    },
    paid_back_share: total > 0 ? round(paidBack / total) : null,
    common_first_funder: top.length > 0 && cfAddr ? { address: cfAddr, buyer_share: round(cfCount / top.length) } : null,
    walk_stops: stops,
    method: proxies ? `${METHOD} ${proxies.method}` : METHOD,
    proxied_payers: proxied.proxied_payers,
    signals: [],
    verdict: { label: 'not_enough_data', text: 'Not enough data', reason: '', limits: '' },
    notes: proxied.notes,
    not_assessed: notAssessed(proxies !== undefined),
    disclaimer: DISCLAIMER,
  };
  report.signals = demandSignals(report);
  report.verdict = sellerVerdict(report);
  return report;
}

/** Neutral signals from the measured numbers. Thresholds are deliberately high. */
export function demandSignals(r: SellerDemandReport): DemandSignal[] {
  const out: DemandSignal[] = [];
  const checked = r.buyers_checked;
  if (checked > 0 && r.seller_funded.buyers / checked >= 0.5) {
    const maxHop = Math.max(...Object.keys(r.seller_funded.hops).map(Number));
    out.push({
      id: 'buyers_funded_by_seller',
      title: "Most checked buyers' stablecoins trace back to this address",
      evidence: `${r.seller_funded.buyers} of ${checked} top buyers reach this address within ${maxHop} hop${maxHop === 1 ? '' : 's'} of their largest funders (${Math.round((r.seller_funded.volume_share ?? 0) * 100)}% of their volume).`,
    });
  }
  if ((r.paid_back_share ?? 0) >= 0.25) {
    out.push({
      id: 'money_flows_back',
      title: 'Sends stablecoins back to its own buyers',
      evidence: `Stablecoins sent to its own buyers equal ${Math.round((r.paid_back_share ?? 0) * 100)}% of sampled inflow.`,
    });
  }
  // A shared funder means little on a handful of buyers.
  if (
    checked >= 5 &&
    r.common_first_funder &&
    r.common_first_funder.buyer_share >= 0.5 &&
    r.common_first_funder.address !== r.address
  ) {
    out.push({
      id: 'common_funder',
      title: 'One wallet funds most checked buyers',
      evidence: `${r.common_first_funder.address} is the largest funder of ${Math.round(r.common_first_funder.buyer_share * 100)}% of the top buyers checked.`,
    });
  }
  // Measured only on direct buyers; meaningless when most inflow arrives via intermediaries.
  if ((r.top_buyer_share ?? 0) >= 0.5 && (r.via_intermediary_share ?? 0) < 0.5) {
    out.push({
      id: 'concentrated_buyers',
      title: 'One buyer dominates',
      evidence: `The largest buyer is ${Math.round((r.top_buyer_share ?? 0) * 100)}% of sampled inflow.`,
    });
  }
  return out;
}

// ─── Alchemy transfer source ──────────────────────────────────────────────────

export interface AlchemyTransfer {
  /** 'external' for native coin sent directly, 'erc20' for a token. */
  category?: string;
  from: string;
  to: string | null;
  value: number | null;
  hash?: string;
  blockNum?: string;
  /** ERC-721 transfers only. */
  erc721TokenId?: string | null;
  /** `<txHash>:log:<logIndex>` for token transfers: unique per transfer. */
  uniqueId?: string;
  rawContract?: { address?: string | null };
  /** Present with `withMetadata: true`. */
  metadata?: { blockTimestamp?: string };
}

/** Handed down to every alchemy_getAssetTransfers call. */
export interface LookupHooks {
  warn: (msg: string) => void;
  /** Awaited before each request, retries included: wait here to pace the lookups, throw to stop them. */
  beforeCall?: () => Promise<void>;
}

/** One alchemy_getAssetTransfers call, with backoff for the free tier's compute-units-per-second limit. */
export async function alchemyAssetTransfers(
  rpcUrl: string,
  params: Record<string, unknown>,
  log?: LookupHooks,
): Promise<{ transfers: AlchemyTransfer[]; pageKey?: string }> {
  let internalErrors = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    await log?.beforeCall?.();
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'alchemy_getAssetTransfers', params: [params] }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { result?: never; error?: { code?: number; message?: string } } | null;
    const throttled = res.status === 429 || !body || body.error?.code === 429 || /rate|capacity|limit/i.test(body.error?.message ?? '');
    if (throttled) {
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      continue;
    }
    // A heavy query (a mints read on WBTC) can hit Alchemy's own time limit, then pass on a retry.
    if (/internal server error/i.test(body.error?.message ?? '') && internalErrors++ === 0) continue;
    if (body.error) throw new Error(`alchemy_getAssetTransfers: ${body.error.message}`);
    return body.result!;
  }
  log?.warn('sellerDemand: Alchemy still throttling after retries');
  throw new Error('transfer source throttled');
}

export type FundingKind = 'native' | 'stable';

export interface FirstFunding {
  from: string;
  hash: string;
  block: number;
}

/** The earliest incoming transfer of a kind into an address, over its whole history; null if none. */
export type FirstFunderSource = (kind: FundingKind, address: string) => Promise<FirstFunding | null>;

/**
 * First incoming native coin (top-level `external` transfers; Alchemy does not
 * report contract-internal BNB on BNB Chain) or first incoming stablecoin (the
 * given tokens), via alchemy_getAssetTransfers oldest-first. With `minStableUsd`,
 * the first stablecoin transfer of at least that much; it throws when only
 * smaller ones turn up in the first pages, so that is never read as "none".
 */
export function alchemyFirstFunderSource(
  rpcUrl: string,
  tokens: string[],
  log?: LookupHooks,
  opts: { minStableUsd?: number } = {},
): FirstFunderSource {
  return async (kind, address) => {
    const minUsd = kind === 'stable' ? (opts.minStableUsd ?? 0) : 0;
    let pageKey: string | undefined;
    for (let page = 0; page < HUB_MAX_PAGES; page++) {
      const result = await alchemyAssetTransfers(
        rpcUrl,
        {
          ...(kind === 'native' ? { category: ['external'] } : { category: ['erc20'], contractAddresses: tokens }),
          order: 'asc',
          maxCount: minUsd > 0 ? `0x${TRANSFER_PAGE.toString(16)}` : '0x1',
          excludeZeroValue: true,
          withMetadata: false,
          fromBlock: '0x0',
          toAddress: address.toLowerCase(),
          ...(pageKey ? { pageKey } : {}),
        },
        log,
      );
      const t = minUsd > 0 ? result.transfers.find((x) => Number(x.value ?? 0) >= minUsd) : result.transfers[0];
      if (t) return { from: t.from.toLowerCase(), hash: t.hash ?? '', block: t.blockNum ? Number(BigInt(t.blockNum)) : 0 };
      if (minUsd === 0 || !result.pageKey) return null;
      pageKey = result.pageKey;
    }
    throw new Error(`no stablecoin transfer of $${minUsd} or more in the first ${HUB_MAX_PAGES * TRANSFER_PAGE}`);
  };
}

/** What a wallet's newest 1,000 transfers out show. */
export interface Recipients {
  /** Different addresses paid, itself left out. */
  addresses: number;
  /** It has made older transfers than the ones read. */
  more: boolean;
  /** Days between the oldest and the newest of the 1,000; null when it has made fewer. */
  days: number | null;
}

const DAY_MS = 86_400_000;

/** How many different addresses a wallet has paid in native coin or the given stablecoins, and how fast, from one lookup of its newest 1,000 transfers out. */
export function alchemyRecipientsSource(
  rpcUrl: string,
  tokens: string[],
  log?: LookupHooks,
): (address: string) => Promise<Recipients> {
  return async (address) => {
    const result = await alchemyAssetTransfers(
      rpcUrl,
      {
        // One call covers both: contractAddresses only filters the token category.
        category: ['external', 'erc20'],
        contractAddresses: tokens,
        order: 'desc',
        maxCount: `0x${TRANSFER_PAGE.toString(16)}`,
        excludeZeroValue: true,
        // For the time of each transfer: block times differ by chain and have changed on both.
        withMetadata: true,
        fromBlock: '0x0',
        fromAddress: address.toLowerCase(),
      },
      log,
    );
    const { transfers } = result;
    const paid = new Set(transfers.flatMap((t) => (t.to ? [t.to.toLowerCase()] : [])));
    paid.delete(address.toLowerCase());
    let days: number | null = null;
    if (transfers.length >= TRANSFER_PAGE) {
      const time = (t: AlchemyTransfer) => Date.parse(t.metadata?.blockTimestamp ?? '');
      days = (time(transfers[0]!) - time(transfers.at(-1)!)) / DAY_MS;
      // Never read a missing time as "slow": the caller would then group on a service.
      if (!Number.isFinite(days)) throw new Error('transfers came without their times');
    }
    return { addresses: paid.size, more: result.pageKey !== undefined, days };
  };
}

/**
 * USDC/USDT transfers via alchemy_getAssetTransfers on an Alchemy RPC (Base or
 * BNB), with backoff for the free tier's compute-units-per-second limit.
 */
export function alchemyTransferSource(
  rpcUrl: string,
  fromBlock: bigint,
  log?: LookupHooks,
  tokens: string[] = SELLER_STABLECOINS.base,
): TransferSource {
  const call = (params: Record<string, unknown>) => alchemyAssetTransfers(rpcUrl, params, log);
  const rows = (transfers: AlchemyTransfer[]): UsdcTransfer[] =>
    transfers
      .filter((t) => t.to)
      .map((t) => ({
        from: t.from.toLowerCase(),
        to: t.to!.toLowerCase(),
        usd: Number(t.value ?? 0),
        ...(t.hash ? { hash: t.hash.toLowerCase() } : {}),
      }));

  return async (direction, address, filter) => {
    const params = {
      category: ['erc20'],
      contractAddresses: tokens,
      order: 'desc',
      maxCount: `0x${TRANSFER_PAGE.toString(16)}`,
      excludeZeroValue: true,
      withMetadata: false,
      fromBlock: `0x${fromBlock.toString(16)}`,
      [direction === 'in' ? 'toAddress' : 'fromAddress']: address,
    };
    if (!filter) return rows((await call(params)).transfers);

    const kept: UsdcTransfer[] = [];
    let pageKey: string | undefined;
    for (let page = 0; page < HUB_MAX_PAGES; page++) {
      const result = await call(pageKey ? { ...params, pageKey } : params);
      kept.push(...rows(result.transfers).filter((t) => t.usd >= filter.minUsd));
      pageKey = result.pageKey;
      if (kept.length >= filter.atLeast || !pageKey) break;
    }
    return kept;
  };
}
