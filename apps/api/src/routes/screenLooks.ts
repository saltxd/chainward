import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  LOOKUPS_PER_SECOND,
  LOOK_KEPT_SEC,
  LOOK_MAX_WALLETS,
  lookKey,
  lookListKey,
  lookupsFor,
  lookupsKey,
  parseLookList,
  type LookState,
} from '@chainward/decode';
import { logger } from '../lib/logger.js';
import { getQueues } from '../lib/queue.js';
import { getRedis } from '../lib/redis.js';
import { tellOpsAboutLook } from '../lib/screenLookNotify.js';
import { AppError } from '../middleware/errorHandler.js';
import { budget } from '../middleware/rateLimit.js';

// ─── A quick look at a payout list (check_payout_list in the MCP server) ──────
//
// POST /api/screen/looks { list, chain? } takes a list and answers with a check_id;
// GET /api/screen/looks/:id says how far it is, then gives the answer for a day. The
// indexer reads the chain (packages/indexer/src/workers/payoutLook.ts). Free, so two
// allowances bound what it can spend: lists per caller, and lookups for everybody
// together, because the site itself runs on the same Alchemy plan.

export const LOOKS_PER_DAY = 5;
/** At 120 units each this is at most 5.4 of the plan's 30 million units a month. */
export const LOOKUPS_PER_DAY = 1_500;
/** An indexer that restarts begins the list again, and says so within this time. */
const SILENT_MS = 3 * 60_000;

const DAY = 86_400;
const SEND_IT = 'the user can send us the list, the first check is free: https://chainward.ai/#ask or hello@chainward.ai.';

const perClient = budget({ max: LOOKS_PER_DAY, windowSec: DAY, prefix: 'bud:payout-look' });

const bodySchema = z.object({
  // Room for LOOK_MAX_WALLETS lines with other columns, and for a longer list to be told so.
  list: z.string().max(200_000),
  chain: z.enum(['base', 'bsc']).default('base'),
});

/** Sets the most the list may take aside out of today's lookups; the indexer gives back what it didn't need. */
async function reserveLookups(day: string, wallets: number): Promise<() => Promise<void>> {
  const redis = getRedis();
  const key = lookupsKey(day);
  const most = lookupsFor(wallets);
  const used = await redis.incrby(key, most);
  await redis.expire(key, 2 * DAY);
  const giveBack = async () => {
    await redis.decrby(key, most);
  };
  if (used > LOOKUPS_PER_DAY) {
    await giveBack();
    throw new AppError(429, 'LOOKS_USED_UP', `There is no room for another free quick look right now: too many lists are waiting, or today's are used up for everybody. Try again later, or ${SEND_IT}`);
  }
  return giveBack;
}

async function spendOne(c: Context): Promise<() => Promise<void>> {
  try {
    return await perClient.spend(c);
  } catch (err) {
    if (!(err instanceof AppError) || err.statusCode !== 429) throw err;
    throw new AppError(429, 'FREE_LOOKS_USED_UP', `Today's ${LOOKS_PER_DAY} free quick looks for this internet address are used up. An assistant on the web shares its address with other people. Try again tomorrow, or ${SEND_IT}`, undefined, await perClient.refusalHeaders(c));
  }
}

/**
 * What a caller is told while it waits: how much is read, and about how long the rest takes.
 * How long the senders take that come after the last wallet, nobody knows: one lookup, or a hundred.
 */
function progress(id: string, state: Extract<LookState, { status: 'waiting' | 'running' }>) {
  const read = state.status === 'running' ? state.wallets_read : 0;
  const left = state.wallets - read;
  return { status: state.status, check_id: id, wallets: state.wallets, wallets_read: read, ...(left > 0 ? { seconds_left: Math.ceil(left / LOOKUPS_PER_SECOND) + 5 } : {}) };
}

const screenLooks = new Hono();

screenLooks.post('/', async (c) => {
  const body = bodySchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) {
    throw new AppError(400, 'INVALID_REQUEST', `Send { "list": "0x…, amount", "chain": "base" or "bsc" }: one wallet on each line, up to ${LOOK_MAX_WALLETS}.`);
  }
  const { chain } = body.data;
  const parsed = parseLookList(body.data.list);
  if (!parsed.ok) throw new AppError(400, 'INVALID_LIST', parsed.message);

  const wallets = parsed.list.entries.length;
  const day = new Date().toISOString().slice(0, 10);
  const id = randomUUID();
  const undo = [await spendOne(c)];
  try {
    undo.push(await reserveLookups(day, wallets));
    const state: LookState = { status: 'waiting', wallets };
    undo.push(async () => void (await getRedis().del(lookListKey(id))));
    await getRedis().set(lookListKey(id), JSON.stringify(parsed.list), 'EX', LOOK_KEPT_SEC);
    await getRedis().set(lookKey(id), JSON.stringify(state), 'EX', LOOK_KEPT_SEC);
    await getQueues().payoutLook.add('look', { chain, wallets, day }, { jobId: id });
    logger.info({ check: id, chain, wallets }, 'payout look asked for');
    void tellOpsAboutLook(wallets, chain);
    return c.json({ success: true, data: progress(id, state) });
  } catch (err) {
    await Promise.all(undo.map((give) => give()));
    throw err;
  }
});

screenLooks.get('/:id', async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  const stored = id.success ? await getRedis().get(lookKey(id.data)) : null;
  if (!id.success || !stored) {
    throw new AppError(404, 'LOOK_NOT_FOUND', 'There is no look with this check_id. An answer is kept for a day: send the list again.');
  }
  const state = JSON.parse(stored) as LookState;
  if (state.status === 'ready') return c.json({ success: true, data: { status: 'ready', look: state.look } });
  if (state.status === 'failed') return c.json({ success: true, data: { status: 'failed', error: state.error } });
  if (state.status === 'running' && Date.now() - Date.parse(state.updated_at) > SILENT_MS) {
    return c.json({ success: true, data: { status: 'failed', error: 'This look stopped half way. Send the list again.' } });
  }
  return c.json({ success: true, data: progress(id.data, state) });
});

export { screenLooks };
