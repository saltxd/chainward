import { BlockList, isIP } from 'node:net';
import type { Context, Handler, MiddlewareHandler } from 'hono';
import { extractSessionToken, verifyJwt } from '../lib/auth.js';
import { inlineCode } from '../lib/briefNotify.js';
import type { DiscordPayload } from '../lib/opsDiscord.js';
import { getDb } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getRedis } from '../lib/redis.js';
import { ApiKeyService } from '../services/apiKeyService.js';
import { clientIpBucket } from './rateLimit.js';

// Canary (decoy) routes. Nothing ChainWard ships calls them, so every hit is
// someone probing. Every decoy answers the same 404 as an unknown route, at once:
// what follows runs after the response and can neither delay nor fail it.
//
// - No valid credentials (nearly every hit: internet background scanners) is low
//   signal: one log line, a daily counter, and the client IP gets a 404 for every
//   request for 24 h. Never a page. Only if CANARY_SCANNER_DISCORD_WEBHOOK is set
//   (a quiet channel), a message there: one per IP a day, four an hour at most.
// - A valid API key or session on an /api decoy means a leaked key or a malicious
//   user: a message on CANARY_DISCORD_WEBHOOK right away (one per credential an
//   hour, ten an hour at most), naming the key by id and prefix, never the key.
//   Not blocked: revoking the key is the fix, and a block would only tell its
//   holder to move.
//
// The repo is public, so this catches the careless, not someone who read this file.

/** Decoy paths. None may ever be called by the web app, SDK, CLI or any plugin. */
export const DECOY_PATHS = [
  '/api/v1/export_all_users',
  '/api/v1/users/export',
  // Also matches /api/admin itself. The decoy a stolen key is most likely to try.
  '/api/admin/*',
  // Scanner staples, reachable on api.chainward.ai (chainward.ai sends only /api to the API).
  '/.env',
  '/.git/*',
  '/wp-login.php',
  '/wp-admin/*',
  '/xmlrpc.php',
] as const;

export const BLOCK_TTL_SEC = 24 * 3600;
const COUNT_TTL_SEC = 14 * 86_400;
const CREDENTIALED_DEDUPE_SEC = 3600;
const CREDENTIALED_ALERTS_PER_HOUR = 10;
const SCANNER_DEDUPE_SEC = 86_400;
const SCANNER_ALERTS_PER_HOUR = 4;

/** A blocked IP still reaches these: signature-checked machine traffic (Alchemy's webhooks). */
const BLOCK_EXEMPT = /^\/api\/webhooks(\/|$)/;

const NOT_FOUND_BODY = { success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } } as const;

/** The API's 404 for an unknown route. Decoys and blocked IPs get exactly this. */
export const routeNotFound = (c: Context) => c.json(NOT_FOUND_BODY, 404);

// Never blocked, whatever the request says: LAN, the cluster, Tailscale (CGNAT
// range and fd7a:115c:a1e0::/48 in fc00::/7), loopback, link-local, and Cloudflare
// itself. A Cloudflare address in CF-Connecting-IP (a Worker's own subrequest)
// would stand for every visitor at once. So does an assistant's shared address:
// one person could point it at a decoy and lock everybody else on it out.
const NEVER_BLOCK_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  // https://www.cloudflare.com/ips-v4 (2026-12-16)
  ['173.245.48.0', 20],
  ['103.21.244.0', 22],
  ['103.22.200.0', 22],
  ['103.31.4.0', 22],
  ['141.101.64.0', 18],
  ['108.162.192.0', 18],
  ['190.93.240.0', 20],
  ['188.114.96.0', 20],
  ['197.234.240.0', 22],
  ['198.41.128.0', 17],
  ['162.158.0.0', 15],
  ['104.16.0.0', 13],
  ['104.24.0.0', 14],
  ['172.64.0.0', 13],
  ['131.0.72.0', 22],
  // Anthropic: what claude.ai's connectors call from, https://platform.claude.com/docs/en/api/ip-addresses (2026-12-31)
  ['160.79.104.0', 21],
  ['153.61.208.0', 20],
];
const NEVER_BLOCK_V6: Array<[string, number]> = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  // https://www.cloudflare.com/ips-v6 (2026-12-16)
  ['2400:cb00::', 32],
  ['2606:4700::', 32],
  ['2803:f800::', 32],
  ['2405:b500::', 32],
  ['2405:8100::', 32],
  ['2a06:98c0::', 29],
  ['2c0f:f248::', 32],
];

const NEVER_BLOCK = new BlockList();
for (const [net, bits] of NEVER_BLOCK_V4) NEVER_BLOCK.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of NEVER_BLOCK_V6) NEVER_BLOCK.addSubnet(net, bits, 'ipv6');

let allowCache: { raw: string; list: BlockList } | null = null;

/** CANARY_ALLOW_IPS: comma-separated addresses or CIDRs never blocked (e.g. the home WAN address). */
function allowList(): BlockList {
  const raw = process.env.CANARY_ALLOW_IPS ?? '';
  if (allowCache?.raw === raw) return allowCache.list;
  const list = new BlockList();
  for (const entry of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [addr = '', bits] = entry.split('/');
    const family = isIP(addr);
    const prefix = bits === undefined ? null : Number(bits);
    const maxBits = family === 4 ? 32 : 128;
    if (!family || (prefix !== null && !(Number.isInteger(prefix) && prefix >= 0 && prefix <= maxBits))) {
      logger.warn({ entry }, 'canary: CANARY_ALLOW_IPS entry is not an address or CIDR, ignored');
      continue;
    }
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (prefix === null) list.addAddress(addr, type);
    else list.addSubnet(addr, prefix, type);
  }
  allowCache = { raw, list };
  return list;
}

/** True for an address no decoy hit may block (see NEVER_BLOCK and CANARY_ALLOW_IPS). */
export function isNeverBlocked(ip: string): boolean {
  // IPv4-mapped IPv6 (::ffff:10.0.0.1) is checked as the IPv4 address.
  const asV4 = clientIpBucket(ip);
  const [addr, type] = isIP(asV4) === 4 ? [asV4, 'ipv4' as const] : [ip, 'ipv6' as const];
  return NEVER_BLOCK.check(addr, type) || allowList().check(addr, type);
}

/**
 * The address a decoy hit blocks, or null when this request must never be blocked.
 *
 * Only CF-Connecting-IP counts. Cloudflare sets it to the visitor's address
 * (overwriting any client value) and the web proxy forwards it. The TCP peer and
 * X-Forwarded-For are the tunnel, Traefik or the web pod: keying on them would
 * block every visitor at once. No CF-Connecting-IP means the request never came
 * through Cloudflare (in-cluster or LAN), so it is never blocked. Same source and
 * same per-/64 IPv6 grouping as the rate limiter's clientIdentity().
 */
export function blockableIp(c: Context): string | null {
  const raw = c.req.header('cf-connecting-ip')?.trim();
  if (!raw || !isIP(raw) || isNeverBlocked(raw)) return null;
  return clientIpBucket(raw);
}

const blockKey = (ip: string) => `canary:block:${ip}`;
const countKey = (now: number) => `canary:hits:${new Date(now).toISOString().slice(0, 10)}`;

/** Answers a blocked IP's every request with the unknown-route 404. Fails open on a Redis error. */
export const canaryBlockCheck: MiddlewareHandler = async (c, next) => {
  const ip = BLOCK_EXEMPT.test(c.req.path) ? null : blockableIp(c);
  if (ip) {
    let blocked = false;
    try {
      blocked = (await getRedis().exists(blockKey(ip))) > 0;
    } catch (err) {
      logger.warn({ err }, 'canary: block lookup failed, request let through');
    }
    if (blocked) return routeNotFound(c);
  }
  await next();
};

export interface DecoyHit {
  /** The decoy pattern that matched, e.g. '/api/admin/*'. */
  route: string;
  method: string;
  path: string;
  /** CF-Connecting-IP as sent, for the log and the message. */
  clientIp: string | null;
  /** What a block would key on, or null when this client is never blocked. */
  blockIp: string | null;
  userAgent: string;
  authorization: string | undefined;
  sessionToken: string | undefined;
}

type Caller =
  | { kind: 'api_key'; keyId: number; keyPrefix: string; userId: string }
  | { kind: 'session'; userId: string; address: string };

/** The decoy's handler: answers 404 now and records the hit in the background. */
export function canaryDecoy(route: string): Handler {
  return (c) => {
    // Credentials are only looked up on /api decoys, which sit behind the rate limiter.
    const api = route.startsWith('/api/');
    const hit: DecoyHit = {
      route,
      method: c.req.method,
      path: c.req.path,
      clientIp: c.req.header('cf-connecting-ip')?.trim().slice(0, 100) || null,
      blockIp: blockableIp(c),
      userAgent: c.req.header('user-agent') ?? '',
      authorization: api ? c.req.header('authorization') : undefined,
      sessionToken: api ? extractSessionToken(c) : undefined,
    };
    void recordDecoyHit(hit).catch((err: unknown) =>
      logger.warn({ err, path: hit.path }, 'canary: recording a decoy hit failed'),
    );
    return routeNotFound(c);
  };
}

/** Who a valid API key or session belongs to, or null. A lookup failure counts as no credentials. */
async function identifyCaller(hit: DecoyHit): Promise<Caller | null> {
  try {
    if (hit.authorization?.startsWith('Bearer ag_')) {
      const key = await new ApiKeyService(getDb()).validate(hit.authorization.slice('Bearer '.length).trim());
      if (key) return { kind: 'api_key', keyId: key.keyId, keyPrefix: key.keyPrefix, userId: key.userId };
    }
    if (hit.sessionToken) {
      const session = await verifyJwt(hit.sessionToken);
      if (session) return { kind: 'session', userId: session.sub, address: session.address };
    }
  } catch (err) {
    logger.warn({ err }, 'canary: credential lookup failed, hit treated as unauthenticated');
  }
  return null;
}

/** Log, count, block and (rate-limited) alert one decoy hit. */
export async function recordDecoyHit(hit: DecoyHit, now = Date.now()): Promise<void> {
  const caller = await identifyCaller(hit);
  const signal = caller ? 'credentialed' : 'scanner';
  const blockIp = caller ? null : hit.blockIp;

  const line = {
    canary: signal,
    route: hit.route,
    method: hit.method,
    path: hit.path.slice(0, 300),
    ip: hit.clientIp,
    userAgent: hit.userAgent.slice(0, 300),
    blocked: blockIp,
    ...(caller?.kind === 'api_key' && { keyId: caller.keyId, keyPrefix: caller.keyPrefix, userId: caller.userId }),
    ...(caller?.kind === 'session' && { session: true, userId: caller.userId }),
  };
  if (caller) logger.warn(line, 'canary: decoy hit with valid credentials');
  else logger.info(line, 'canary: decoy hit');

  const day = countKey(now);
  const pipeline = getRedis().pipeline().hincrby(day, `${signal}:${hit.route}`, 1).expire(day, COUNT_TTL_SEC);
  if (blockIp) pipeline.set(blockKey(blockIp), hit.route, 'EX', BLOCK_TTL_SEC);
  const failed = (await pipeline.exec())?.find(([err]) => err);
  if (failed) throw failed[0];

  if (caller) {
    const url = process.env.CANARY_DISCORD_WEBHOOK;
    const id = caller.kind === 'api_key' ? `key:${caller.keyId}` : `user:${caller.userId}`;
    if (url && (await alertAllowed(`canary:alerted:${id}`, CREDENTIALED_DEDUPE_SEC, 'credentialed', CREDENTIALED_ALERTS_PER_HOUR, now))) {
      await sendAlert(url, credentialedPayload(hit, caller));
    }
    return;
  }
  const url = process.env.CANARY_SCANNER_DISCORD_WEBHOOK;
  if (url && blockIp && (await alertAllowed(`canary:alerted:ip:${blockIp}`, SCANNER_DEDUPE_SEC, 'scanner', SCANNER_ALERTS_PER_HOUR, now))) {
    await sendAlert(url, scannerPayload(hit));
  }
}

/** First time this key is seen within dedupeSec, and the hour's cap for this kind is not spent. */
async function alertAllowed(dedupeKey: string, dedupeSec: number, kind: string, perHour: number, now: number): Promise<boolean> {
  const redis = getRedis();
  if ((await redis.set(dedupeKey, '1', 'EX', dedupeSec, 'NX')) !== 'OK') return false;
  const hourKey = `canary:alerts:${kind}:${Math.floor(now / 3_600_000)}`;
  const results = await redis.pipeline().incr(hourKey).expire(hourKey, 3600).exec();
  return Number(results?.[0]?.[1] ?? 0) <= perHour;
}

async function sendAlert(url: string, body: DiscordPayload): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) logger.warn({ status: res.status }, 'canary: Discord alert non-OK');
}

function discord(lines: string[]): DiscordPayload {
  return { content: lines.join('\n'), allowed_mentions: { parse: [] } };
}

/** Path, IP and user agent are attacker-typed: each sits in one inline-code span, mentions off. */
function requestLines(hit: DecoyHit): string[] {
  return [
    `**Request:** ${inlineCode(`${hit.method} ${hit.path}`)}`,
    `**IP:** ${inlineCode(hit.clientIp ?? 'none (did not come through Cloudflare)')}`,
    `**User agent:** ${inlineCode(hit.userAgent || '(none)')}`,
  ];
}

export function credentialedPayload(hit: DecoyHit, caller: Caller): DiscordPayload {
  const who =
    caller.kind === 'api_key'
      ? `API key #${caller.keyId} ${inlineCode(caller.keyPrefix)}, user ${inlineCode(caller.userId)}`
      : `session, user ${inlineCode(caller.userId)}, wallet ${inlineCode(caller.address)}`;
  return discord([
    '**Canary: a decoy route was called with valid credentials**',
    `**Credential:** ${who}`,
    ...requestLines(hit),
    'No ChainWard client calls this route: a leaked key or a malicious user. Revoke the key unless this was you. The IP was not blocked.',
  ]);
}

export function scannerPayload(hit: DecoyHit): DiscordPayload {
  return discord([
    `**Canary: scanner hit a decoy, IP blocked for ${BLOCK_TTL_SEC / 3600} h**`,
    ...requestLines(hit),
    'At most one message per IP a day; every hit is in the API log as "canary: decoy hit".',
  ]);
}
