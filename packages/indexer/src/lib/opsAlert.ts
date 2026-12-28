import { getRedis } from './redis.js';
import { logger } from './logger.js';

const redisKey = (name: string) => `ops-alert:${name}`;

/**
 * Tell the operator something needs them: posts to OPS_DISCORD_WEBHOOK and pings
 * LEAD_DISCORD_USER_ID, at most once per `repeatAfterSec` for the same `name`.
 * Never throws: a worker's own job must not fail because an alert did. True when
 * a message was posted.
 */
export async function sendOpsAlert(name: string, content: string, repeatAfterSec: number): Promise<boolean> {
  const url = process.env.OPS_DISCORD_WEBHOOK;
  if (!url) return false;
  const key = redisKey(name);
  try {
    if ((await getRedis().set(key, '1', 'EX', repeatAfterSec, 'NX')) !== 'OK') return false;
  } catch (err) {
    // Better twice than never.
    logger.warn({ err, name }, 'opsAlert: could not check for a repeat, sending anyway');
  }
  const user = process.env.LEAD_DISCORD_USER_ID;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: user ? `<@${user}> ${content}` : content,
        allowed_mentions: user ? { parse: [], users: [user] } : { parse: [] },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return true;
    logger.warn({ name, status: res.status }, 'opsAlert: Discord refused the message');
  } catch (err) {
    logger.warn({ name, err: (err as Error).name }, 'opsAlert: Discord could not be reached');
  }
  await clearOpsAlert(name); // Not delivered, so the next run tries again.
  return false;
}

/** The problem is over: the next one is reported at once. */
export async function clearOpsAlert(name: string): Promise<void> {
  try {
    await getRedis().del(redisKey(name));
  } catch (err) {
    logger.warn({ err, name }, 'opsAlert: could not clear');
  }
}
