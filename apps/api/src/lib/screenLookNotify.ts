import { getRiskChain, type RiskChainId } from '@chainward/common';
import { logger } from './logger.js';
import { postToOpsDiscord } from './opsDiscord.js';
import { getRedis } from './redis.js';

/** Set while a message has gone out within the hour. */
const TOLD = 'payout-look:told';
/** Looks asked for since the last message. */
const UNTOLD = 'payout-look:untold';
const QUIET_SEC = 3600;

/**
 * Tells the ops channel that somebody had a payout list looked at, since that is somebody
 * who is about to pay one. Numbers only: no wallet, no amount, nothing about the caller. At most one
 * message an hour; the next one says how many there were in between. Never throws.
 */
export async function tellOpsAboutLook(wallets: number, chain: RiskChainId): Promise<void> {
  try {
    const redis = getRedis();
    const untold = await redis.incr(UNTOLD);
    if ((await redis.set(TOLD, '1', 'EX', QUIET_SEC, 'NX')) !== 'OK') return;
    const user = process.env.LEAD_DISCORD_USER_ID;
    const ping = user && /^\d{15,22}$/.test(user) ? user : null;
    const others = untold > 1 ? ` ${untold - 1} more since the last message.` : '';
    const res = await postToOpsDiscord({
      content: `${ping ? `<@${ping}> ` : ''}🧵 **Somebody had a payout list looked at through our MCP server:** ${wallets} wallets on ${getRiskChain(chain).name}.${others}`,
      allowed_mentions: ping ? { parse: [], users: [ping] } : { parse: [] },
    }).catch(() => null);
    if (res?.ok) await redis.decrby(UNTOLD, untold);
    // Not delivered: the next look says it.
    else await redis.del(TOLD);
  } catch (err) {
    logger.warn({ err }, 'payout look: could not tell the ops channel');
  }
}
