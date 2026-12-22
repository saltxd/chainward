import { RISK_CHAINS, riskChainAddressUrl } from '@chainward/common';
import type { DecodeChain, QuickDecodeResultData, Discrepancy } from './types.js';
import { CLASSIFIER_VERSION } from './types.js';
import { formatWindowDays, formatWindowSpan } from './rpc-fixtures.js';
import { OFAC_SEARCH_URL, isSanctioned } from './ofac.js';
import { privacyRelay } from './privacy-relays.js';
import { publicLabels, type WalletLabel } from './labels.js';
import { decoyReason, decoySentence, type Decoy } from './decoy.js';

/**
 * Risk-Check v1 flag derivation.
 *
 * deriveRiskFlags is a PURE function over an already-computed QuickDecodeResultData.
 * It does NOT invoke Claude / writeReport — flags are derived deterministically from
 * the classifier output, so the queue worker can produce a report in the hot path
 * without the prose step.
 *
 * INTEGRITY (non-negotiable, enforced here in code):
 *   1. NEVER emits a safety verdict. Bands are neutral descriptors of signal volume,
 *      not safe/risky. Zero flags => the neutral "no flags raised" copy, never "safe".
 *   2. not_assessed[] is required, non-empty, and hardcoded — the report can never
 *      imply it checked something it did not.
 *   3. Every flag carries `evidence` + a `source` URL (Blockscout / ACP / BaseScan / OFAC).
 *   4. Neutral lexicon only — no "scam / fake / rug / dirty" in any title or evidence
 *      (mirrors report-writer.ts voice discipline).
 *   5. Self-flag guard: a known-good allowlist suppresses flags for ChainWard's own
 *      wallets + known infra so the platform never false-flags itself.
 */

export type RiskBand = 'low-signal' | 'mixed' | 'elevated' | 'high-signal';

export type RiskSeverity = 'info' | 'low' | 'medium' | 'high';

export interface RiskFlag {
  /** Stable machine id (one per RISK_CHECKS entry). Used for dedupe + UI keys. */
  id: string;
  severity: RiskSeverity;
  /** Neutral, human-readable headline. No accusatory lexicon. */
  title: string;
  /** Concrete on-chain / ACP evidence backing the flag. Never empty. */
  evidence: string;
  /** Citation URL (Blockscout / ACP / BaseScan), block-stamped where possible. */
  source: string;
  /** One sentence for a verdict reason, when the evidence runs long (poisoning_decoy). */
  summary?: string;
}

export interface RiskAssessment {
  /** Neutral band describing signal volume — NEVER a safety verdict. */
  band: RiskBand;
  flags: RiskFlag[];
  /** Required + always non-empty. Always rendered. */
  not_assessed: string[];
  classifier_version: string;
  /**
   * Internal-only numeric used for library sorting. This is NOT a safety rating
   * and MUST NOT be rendered to users as a score/grade/percentage. The UI shows
   * flag counts by severity + the neutral band, never this number.
   */
  signal_density: number;
}

/**
 * Things v1 explicitly does NOT assess. Required by the integrity rules to be
 * non-empty and always rendered, so absence of a flag is never read as a clearance.
 */
const NOT_ASSESSED: readonly string[] = [
  'Contract bytecode or source auditing',
  'Social-engineering or off-chain reputation',
  'Token approval / allowance drain exposure',
  'Upgradeability or admin-key control beyond proxy shape',
  'Internal contract-to-contract value flow',
  'Anything older than the 30-day activity window or beyond the transfer-page cap',
];

/**
 * The not-assessed list for a given chain + fetch. Off Base, the Base-only
 * sources (Virtuals ACP, the agent observatory, EAS attestation) are named as
 * not checked, and the window line states the bounded log window that was
 * actually read instead of implying 30 days.
 */
/** Public-safe line per failed state read, for `not_assessed` and coverage. */
export const STATE_READ_UNAVAILABLE: Record<string, string> = {
  usdc_balance: 'The USDC balance could not be read (every RPC refused or timed out), so stranded value was not assessed and the balance shown is a placeholder.',
  code: 'The contract code could not be read, so the wallet architecture and the factory-clone check were not assessed.',
  nonce: 'The transaction count could not be read, so sent-transaction counts are a placeholder.',
  eth_balance: 'The ETH balance could not be read; the balance shown is a placeholder.',
};

export function notAssessedFor(chain: DecodeChain, fetchMeta: QuickDecodeResultData['fetch_meta']): string[] {
  // Every transfer source failed: recent activity was not read, so say so first.
  const unread = fetchMeta.transfers_unavailable
    ? [`Recent transfer activity, dormancy and counterparties: ${fetchMeta.transfers_unavailable}`]
    : [];
  const stateUnread = (fetchMeta.state_unavailable ?? []).map((k) => STATE_READ_UNAVAILABLE[k] ?? `The ${k} read failed on every RPC.`);
  return [...unread, ...stateUnread, ...notAssessedForChain(chain, fetchMeta)];
}

function notAssessedForChain(chain: DecodeChain, fetchMeta: QuickDecodeResultData['fetch_meta']): string[] {
  if (chain === 'base') return [...NOT_ASSESSED];
  const cfg = RISK_CHAINS[chain];
  const days = fetchMeta.window_days;
  const requested = fetchMeta.window_requested_days;
  const shortfall =
    days !== undefined && requested !== undefined && requested > days
      ? ` — the scan asked for ${formatWindowSpan(requested)} and stopped early at its time budget or transfer cap`
      : '';
  const windowLine =
    days !== undefined
      ? `Anything older than the ${formatWindowDays(days)} transfer window actually read from public ${cfg.name} RPC logs${shortfall} (no Blockscout on ${cfg.name}; a BscScan key widens this to 30 days)`
      : `Anything older than the bounded transfer window read from public ${cfg.name} RPC logs`;
  return [
    ...NOT_ASSESSED.slice(0, -1),
    windowLine,
    'Virtuals ACP claims, online status and handle identity (a Base-only registry)',
    'Peer cluster and agent cohort status (Base observatory only)',
    `On-chain attestation of this report (ChainWard Attest is on Base via EAS; not yet on ${cfg.name})`,
  ];
}

export type RiskCheckId =
  | 'ofac_sanctioned'
  | 'privacy_relay'
  | 'known_label'
  | 'poisoning_decoy'
  | 'claim_vs_chain_offline'
  | 'dormant_wallet'
  | 'stranded_value'
  | 'factory_proxy_clone'
  | 'counterparty_concentration'
  | 'cluster_collapsed'
  | 'inactive_no_history'
  | 'activity_truncated';

export interface RiskCheck {
  id: RiskCheckId;
  /** The flag title, verbatim — flags below take their title from here. */
  title: string;
  /** What the check looks for, in the neutral lexicon. Rendered as coverage. */
  looks_for: string;
  /** Depends on a Base-only source (ACP, Virtuals factory, observatory); skipped elsewhere. */
  base_only?: true;
  /**
   * Reads the transfer list. When every transfer source failed the check is not
   * assessed: it never fires, and coverage says why instead of "not raised".
   */
  reads_transfers?: true;
  /**
   * Reads a state value (balance, nonce, code). When that read failed on every
   * RPC the check is not assessed: a throttled balanceOf is not a zero balance.
   */
  reads_state?: readonly ('code' | 'nonce' | 'eth_balance' | 'usdc_balance')[];
}

/**
 * The catalog of every check v1 runs, in the order they are evaluated. The
 * report page renders this as "what this check covered" so a quiet result reads
 * as a list of things examined, not an absence. Neutral lexicon only.
 */
export const RISK_CHECKS: readonly RiskCheck[] = [
  {
    // A list match, not a chain reading: needs no transfer or state read and
    // runs on every chain (an EVM address is the same key everywhere).
    id: 'ofac_sanctioned',
    title: 'On the US sanctions list (OFAC)',
    looks_for: 'The address appears on the US Treasury sanctions list',
  },
  {
    // A match on the hand-kept px402 list (privacy-relays.ts), not a chain reading.
    // Info severity: it changes the verdict to Unknown, not the signal band.
    id: 'privacy_relay',
    title: 'Pays for others through a privacy pool (px402)',
    looks_for: 'A known px402 reserve or relayer, which pays x402 sellers for agents it does not name',
    base_only: true,
  },
  {
    // A match on ChainWard's public labels (labels.ts), not a chain reading: the API
    // passes them in on read. Strong labels are medium severity, weak ones info.
    id: 'known_label',
    title: 'Labeled in our records',
    looks_for:
      'The address in a group our published investigations or detectors found: wallets that appear to be run together, sellers that fund their own buyers, serial token launchers, known services',
  },
  {
    // A reading of the address's own token transfers (decoy.ts), made when the report is built,
    // through Alchemy's Base transfer index. High severity: the payer is about to pay a copy.
    id: 'poisoning_decoy',
    title: 'Looks like an address-poisoning decoy',
    looks_for:
      "A look-alike planted in a wallet's history: an address that never sent a transaction, whose newest token transfers are all fake, zero-value or dust, and whose first and last characters match an address that wallet really paid or was paid by",
    base_only: true,
    // The gate reads the nonce and code; an unread one leaves the check not assessed.
    reads_state: ['nonce', 'code'],
  },
  {
    id: 'claim_vs_chain_offline',
    title: 'ACP online claim not reflected on-chain',
    looks_for: "An ACP 'online' status that the wallet's recent on-chain activity does not reflect",
    base_only: true,
    reads_transfers: true,
  },
  {
    id: 'dormant_wallet',
    title: 'Wallet is dormant',
    looks_for: 'No transfers in the 7-day window on a wallet that has history',
    reads_transfers: true,
  },
  {
    id: 'stranded_value',
    title: 'USDC balance held in a dormant wallet',
    looks_for: 'A USDC balance sitting in a wallet classified dormant',
    reads_transfers: true,
    reads_state: ['usdc_balance'],
  },
  {
    id: 'factory_proxy_clone',
    title: 'Virtuals factory proxy clone',
    looks_for: 'Virtuals factory minimal-proxy bytecode (a clone, not bespoke code)',
    base_only: true,
    reads_state: ['code'],
  },
  {
    id: 'counterparty_concentration',
    title: 'Transfers concentrated among very few counterparties',
    looks_for: 'Ten or more transfers in 30 days across two or fewer counterparties',
    reads_transfers: true,
  },
  {
    id: 'cluster_collapsed',
    title: 'Peer cluster is largely dormant',
    looks_for: 'A peer cohort where most members have gone dormant',
    base_only: true,
  },
  {
    id: 'inactive_no_history',
    title: 'No recent on-chain transfer activity',
    looks_for: 'No ERC-20 transfers in the roughly 30-day window',
    reads_transfers: true,
  },
  {
    id: 'activity_truncated',
    title: 'Transfer history truncated at fetch cap',
    looks_for: 'The transfer scan hit its page cap, so activity counts are a lower bound',
    reads_transfers: true,
  },
];

/**
 * The checks that actually run on a chain — Base-only ones drop off elsewhere —
 * described against what that chain's scan read. Off Base the transfer scan is a
 * bounded public-RPC window (`windowDays`, 14 days on BNB Chain when it completes),
 * so its copy states that window instead of Base's 30 days.
 */
export function riskChecksFor(chain: DecodeChain | undefined, windowDays?: number): readonly RiskCheck[] {
  if (!chain || chain === 'base') return RISK_CHECKS;
  const name = RISK_CHAINS[chain].name;
  const span = windowDays !== undefined ? `the ${formatWindowSpan(windowDays)} scanned` : 'the window scanned';
  const windowPhrase = windowDays !== undefined ? `the ${formatWindowDays(windowDays)} window` : 'the bounded window';
  return RISK_CHECKS.filter((c) => !c.base_only).map((c) => {
    switch (c.id) {
      case 'counterparty_concentration':
        return { ...c, looks_for: `Ten or more transfers in ${span} across two or fewer counterparties` };
      case 'inactive_no_history':
        return { ...c, looks_for: `No ERC-20 transfers in ${windowPhrase} read from public ${name} RPC logs` };
      case 'stranded_value':
        // The classifier reads the USDC balance only (balances.usdc), on every chain.
        return { ...c, looks_for: `${c.looks_for} (USDT balances are not counted on ${name} yet)` };
      default:
        return c;
    }
  });
}

const CHECK_TITLE = Object.fromEntries(RISK_CHECKS.map((c) => [c.id, c.title])) as Record<
  RiskCheckId,
  string
>;

/**
 * Known-good allowlist (self-flag guard). Addresses here are ChainWard's own
 * wallets + known infra; they never receive flags. Lowercased for comparison.
 *
 * Populate via env (comma-separated) so deploys can extend it without a code
 * change. Kept as a hook rather than hardcoded node identities.
 */
export function loadAllowlist(): Set<string> {
  const raw = process.env.RISK_SELF_FLAG_ALLOWLIST ?? '';
  return new Set(
    raw
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a.length > 0),
  );
}

function isAllowlisted(address: string, allowlist: Set<string>): boolean {
  return allowlist.has(address.toLowerCase());
}

/** Severity weights for the internal signal_density sort key (NOT a safety score). */
const SEVERITY_WEIGHT: Record<RiskSeverity, number> = {
  info: 0,
  low: 1,
  medium: 3,
  high: 6,
};

/**
 * Neutral band purely from the volume/severity of raised flags. Describes how
 * much signal the on-chain window surfaced — explicitly not safe/risky.
 *   - high-signal: at least one high-severity flag
 *   - elevated:    two or more medium/low flags (concentrated signal)
 *   - mixed:       a single non-info flag
 *   - low-signal:  only info flags, or none
 */
function computeBand(flags: RiskFlag[]): RiskBand {
  if (flags.some((f) => f.severity === 'high')) return 'high-signal';
  const substantive = flags.filter((f) => f.severity === 'medium' || f.severity === 'low');
  if (substantive.length >= 2) return 'elevated';
  if (substantive.length === 1) return 'mixed';
  return 'low-signal';
}

function signalDensity(flags: RiskFlag[]): number {
  return flags.reduce((sum, f) => sum + SEVERITY_WEIGHT[f.severity], 0);
}

/**
 * The assessment with the OFAC flag first when the address is on the sanctions
 * list, band and density recomputed. Idempotent; an unlisted address gets the
 * assessment back unchanged. deriveRiskFlags ends here, and the API applies it
 * to stored reports on read, so a report filed before the address was listed
 * still says so.
 */
export function withSanctionsFlag(assessment: RiskAssessment, address: string): RiskAssessment {
  if (!isSanctioned(address) || assessment.flags.some((f) => f.id === 'ofac_sanctioned')) return assessment;
  const flags: RiskFlag[] = [
    {
      id: 'ofac_sanctioned',
      severity: 'high',
      title: CHECK_TITLE.ofac_sanctioned,
      evidence: 'This address is on the US Treasury OFAC SDN list. Paying it may be illegal for US persons.',
      source: OFAC_SEARCH_URL,
    },
    ...assessment.flags,
  ];
  return { ...assessment, flags, band: computeBand(flags), signal_density: signalDensity(flags) };
}

/**
 * The assessment with the privacy_relay flag when the address is a known px402
 * reserve or relayer on this chain (privacy-relays.ts): right after a sanctions
 * flag, otherwise first. Idempotent; any other address gets the assessment back
 * unchanged. Info severity, so band and density stay as they were.
 */
export function withPrivacyRelayFlag(assessment: RiskAssessment, address: string, chain: string): RiskAssessment {
  const relay = privacyRelay(address, chain);
  if (!relay || assessment.flags.some((f) => f.id === 'privacy_relay')) return assessment;
  const evidence =
    relay.role === 'reserve'
      ? `This is ${relay.name}. Agents deposit into it and PRXVT relayers pay sellers for them, so the agent behind a payment does not appear on chain.`
      : `This is ${relay.name}. It pays x402 sellers from its own USDC for agents that deposited into the px402 pool, so the agent behind a payment does not appear on chain.`;
  const flag: RiskFlag = { id: 'privacy_relay', severity: 'info', title: CHECK_TITLE.privacy_relay, evidence, source: relay.source };
  const at = assessment.flags[0]?.id === 'ofac_sanctioned' ? 1 : 0;
  const flags = [...assessment.flags.slice(0, at), flag, ...assessment.flags.slice(at)];
  return { ...assessment, flags, band: computeBand(flags), signal_density: signalDensity(flags) };
}

/**
 * The assessment with one known_label flag for the address's strongest public label
 * (labels.ts): after the OFAC and relay flags, otherwise first. A strong label is medium
 * severity, a weak one info. Private labels are ignored. Idempotent; a wallet with no
 * public label gets the assessment back unchanged.
 */
export function withLabelFlags(assessment: RiskAssessment, labels: readonly WalletLabel[]): RiskAssessment {
  const shown = publicLabels(labels);
  const lead = shown[0];
  if (!lead || assessment.flags.some((f) => f.id === 'known_label')) return assessment;
  const more = shown.length - 1;
  const flag: RiskFlag = {
    id: 'known_label',
    severity: lead.strength === 'strong' ? 'medium' : 'info',
    title: CHECK_TITLE.known_label,
    evidence: more > 0 ? `${lead.sentence} Plus ${more} more label${more === 1 ? '' : 's'}.` : lead.sentence,
    source: lead.source_url ?? lead.evidence_url ?? '',
  };
  let at = 0;
  while (at < assessment.flags.length && (assessment.flags[at]!.id === 'ofac_sanctioned' || assessment.flags[at]!.id === 'privacy_relay')) at++;
  const flags = [...assessment.flags.slice(0, at), flag, ...assessment.flags.slice(at)];
  return { ...assessment, flags, band: computeBand(flags), signal_density: signalDensity(flags) };
}

/**
 * The assessment with the poisoning_decoy flag when decoy.ts found the address to be a
 * look-alike planted by an address-poisoning bot: after a sanctions flag, otherwise first.
 * The worker applies it when it builds the report, from its own reads of the address's
 * transfers. Idempotent; without a finding the assessment comes back unchanged.
 */
export function withDecoyFlag(assessment: RiskAssessment, decoy: Decoy | null, address: string, chain: DecodeChain): RiskAssessment {
  if (!decoy || assessment.flags.some((f) => f.id === 'poisoning_decoy')) return assessment;
  const flag: RiskFlag = {
    id: 'poisoning_decoy',
    severity: 'high',
    title: CHECK_TITLE.poisoning_decoy,
    evidence: decoySentence(decoy),
    summary: decoyReason(decoy),
    source: chain === 'base' ? blockscoutAddressUrl(address) : riskChainAddressUrl(chain, address),
  };
  const at = assessment.flags[0]?.id === 'ofac_sanctioned' ? 1 : 0;
  const flags = [...assessment.flags.slice(0, at), flag, ...assessment.flags.slice(at)];
  return { ...assessment, flags, band: computeBand(flags), signal_density: signalDensity(flags) };
}

/**
 * Both list matches (OFAC, then the px402 relays), which need no chain read.
 * deriveRiskFlags ends here and the API applies it to stored reports on read,
 * so a report filed before an address was listed still says so.
 */
export function withListFlags(assessment: RiskAssessment, address: string, chain: string): RiskAssessment {
  return withPrivacyRelayFlag(withSanctionsFlag(assessment, address), address, chain);
}

function blockscoutAddressUrl(address: string): string {
  return `https://base.blockscout.com/address/${address}`;
}

function findDiscrepancy(discrepancies: Discrepancy[], field: string): Discrepancy | undefined {
  return discrepancies.find((d) => d.field === field);
}

/** Names the source that served the transfer list, for evidence sentences. */
function transferSourcePhrase(meta: QuickDecodeResultData['fetch_meta'], chain: DecodeChain): string {
  const cfg = RISK_CHAINS[chain];
  switch (meta.transfers_source) {
    case 'node_logs':
      return 'our own Base node';
    case 'rpc_logs':
      return `public ${cfg.name} RPC logs`;
    case 'alchemy':
      return `Alchemy's ${cfg.name} transfer index`;
    case 'blockscout':
      return 'Blockscout';
    case 'explorer_api':
      return `the ${cfg.explorer.name} API`;
    default:
      // Reports filed before the transfer source was recorded.
      return meta.data_source === 'sentinel'
        ? 'our own Base node'
        : meta.data_source === 'public'
          ? `public ${cfg.name} RPC logs`
          : cfg.name;
  }
}

/**
 * Derive the v1 risk flags from a computed QuickDecodeResultData.
 *
 * Pure: no I/O, no Claude, no clock reads (block/freshness stamping is the
 * caller's job, using meta.as_of_block + generated_at).
 */
export function deriveRiskFlags(data: QuickDecodeResultData): RiskAssessment {
  const address = data.target.wallet_address;
  const chain: DecodeChain = data.chain ?? 'base';
  const allowlist = loadAllowlist();
  // Base keeps its Blockscout citation; other chains cite their explorer.
  const source = chain === 'base' ? blockscoutAddressUrl(address) : riskChainAddressUrl(chain, address);
  const not_assessed = notAssessedFor(chain, data.fetch_meta);
  // Base-only checks need ACP / the Virtuals factory / the observatory.
  const baseSources = chain === 'base';

  // Self-flag guard: ChainWard's own wallets + known infra never get flagged.
  // A sanctions match is a government list, not our reading, so it still shows.
  if (isAllowlisted(address, allowlist)) {
    return withSanctionsFlag(
      {
        band: 'low-signal',
        flags: [],
        not_assessed,
        classifier_version: CLASSIFIER_VERSION,
        signal_density: 0,
      },
      address,
    );
  }

  const flags: RiskFlag[] = [];

  // Belt-and-suspenders freshness guard. Time-sensitive flags (dormancy / "no recent
  // activity" / offline-vs-chain) are only meaningful against a fresh chain head. If
  // the data source's head was stale beyond the threshold, the "recent window" is a
  // lie, so those flags are suppressed here even though the fetch layer should already
  // have failed loud before producing a stale report. Structural flags (proxy shape,
  // truncation, counterparty concentration, peer cluster) are head-age-independent and
  // still emit.
  const headStale = data.fetch_meta.head_stale === true;
  // A failed transfer read is not an empty window. Every check that reads the
  // transfer list (absence of activity, dormancy, concentration, truncation)
  // needs a successful read before it may fire; coverage marks them not assessed.
  const transfersRead = !data.fetch_meta.transfers_unavailable;
  const stateUnread = new Set(data.fetch_meta.state_unavailable ?? []);
  const usdcRead = !stateUnread.has('usdc_balance');
  const codeRead = !stateUnread.has('code');

  // 1. claim_vs_chain_offline (medium) <- discrepancies[] entry field 'isOnline'
  const onlineDisc = findDiscrepancy(data.discrepancies, 'isOnline');
  if (baseSources && onlineDisc && !headStale && transfersRead) {
    flags.push({
      id: 'claim_vs_chain_offline',
      severity: 'medium',
      title: CHECK_TITLE.claim_vs_chain_offline,
      evidence: `ACP reports ${onlineDisc.acp_says}; chain shows ${onlineDisc.chain_says}.`,
      source: 'https://app.virtuals.io/acp',
    });
  }

  // 2. dormant_wallet (medium) <- data.survival.classification === 'dormant'
  if (data.survival.classification === 'dormant' && !headStale && transfersRead) {
    flags.push({
      id: 'dormant_wallet',
      severity: 'medium',
      title: CHECK_TITLE.dormant_wallet,
      evidence: data.survival.rationale,
      source,
    });
  }

  // 3. stranded_value (high) <- data.usdc_pattern === 'graveyard' (graveyard implies dormant)
  if (data.usdc_pattern === 'graveyard' && !headStale && transfersRead && usdcRead) {
    flags.push({
      id: 'stranded_value',
      severity: 'high',
      title: CHECK_TITLE.stranded_value,
      evidence: `Holds ${data.balances.usdc.amount} USDC while classified dormant (${data.survival.rationale}).`,
      source,
    });
  }

  // 4. factory_proxy_clone (info) <- data.wallet.is_virtuals_factory === true
  if (baseSources && codeRead && data.wallet.is_virtuals_factory === true) {
    flags.push({
      id: 'factory_proxy_clone',
      severity: 'info',
      title: CHECK_TITLE.factory_proxy_clone,
      evidence: `Wallet code is a Virtuals factory minimal-proxy (type ${data.wallet.type}, code size ${data.wallet.code_size} bytes).`,
      source,
    });
  }

  // 5. counterparty_concentration (medium)
  //    <- unique_counterparties_30d <= 2 AND transfers_30d >= 10
  if (
    transfersRead &&
    data.activity.unique_counterparties_30d <= 2 &&
    data.activity.transfers_30d >= 10
  ) {
    flags.push({
      id: 'counterparty_concentration',
      severity: 'medium',
      title: CHECK_TITLE.counterparty_concentration,
      evidence: `${data.activity.transfers_30d} transfers in ${
        data.fetch_meta.window_days !== undefined ? formatWindowSpan(data.fetch_meta.window_days) : '30 days'
      } across only ${data.activity.unique_counterparties_30d} unique counterparties.`,
      source,
    });
  }

  // 6. cluster_collapsed (medium) <- data.peers.cluster_status === 'collapsed'
  if (baseSources && data.peers.cluster_status === 'collapsed') {
    flags.push({
      id: 'cluster_collapsed',
      severity: 'medium',
      title: CHECK_TITLE.cluster_collapsed,
      evidence: `Cluster "${data.peers.cluster ?? 'unknown'}" is classified collapsed (majority of cohort members dormant).`,
      source,
    });
  }

  // 7. inactive_no_history (low) <- survival 'unknown' AND latest_transfer_at === null
  if (
    transfersRead &&
    data.survival.classification === 'unknown' &&
    data.activity.latest_transfer_at === null &&
    !headStale
  ) {
    flags.push({
      id: 'inactive_no_history',
      severity: 'low',
      title: CHECK_TITLE.inactive_no_history,
      evidence:
        `No ERC-20 transfers in the checked window (the last ${formatWindowSpan(data.fetch_meta.window_days ?? 30)}), read from ${transferSourcePhrase(
          data.fetch_meta,
          chain,
        )}. The wallet may be new, paused, or operating through a different address — this is a recent-activity signal, not a lifetime-history claim.`,
      source,
    });
  }

  // 8. activity_truncated (info) <- data.fetch_meta.transfers_truncated === true
  //    Transparency, not risk — the counts are a lower bound.
  if (transfersRead && data.fetch_meta.transfers_truncated === true) {
    flags.push({
      id: 'activity_truncated',
      severity: 'info',
      title: CHECK_TITLE.activity_truncated,
      evidence:
        data.fetch_meta.data_source === 'public' && data.fetch_meta.window_days !== undefined
          ? `Kept ${data.fetch_meta.transfers_fetched} transfers and hit the scan cap or time budget after covering ${formatWindowSpan(data.fetch_meta.window_days)}${
              data.fetch_meta.window_requested_days ? ` of the ${formatWindowDays(data.fetch_meta.window_requested_days)} window requested` : ''
            }; activity counts are a lower bound, not a lifetime total.`
          : `Fetched ${data.fetch_meta.transfers_fetched} transfers and hit the page cap; activity counts are a lower bound, not a lifetime total.`,
      source,
    });
  }

  // ofac_sanctioned (high), put first <- the address is on the OFAC SDN snapshot.
  // privacy_relay (info), next <- the address is a known px402 reserve or relayer.
  // Both read no transfers and no head, so they fire even when every source failed.
  return withListFlags(
    {
      band: computeBand(flags),
      flags,
      not_assessed,
      classifier_version: CLASSIFIER_VERSION,
      signal_density: signalDensity(flags),
    },
    address,
    chain,
  );
}
