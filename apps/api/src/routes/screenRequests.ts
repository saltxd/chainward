import { Hono } from 'hono';
import { logger } from '../lib/logger.js';
import { postToOpsDiscord } from '../lib/opsDiscord.js';
import { parseScreenRequest, screenRequestPayload } from '../lib/screenRequest.js';
import { keepScreenRequest, markScreenRequestTold } from '../lib/screenRequestStore.js';
import { AppError } from '../middleware/errorHandler.js';
import { budget } from '../middleware/rateLimit.js';

const HOUR = 3600;
const perClient = budget({ max: 5, windowSec: HOUR, prefix: 'screen:ask' });
// Everyone together: keeps a botnet from flooding the ops channel.
const everyone = budget({ max: 40, windowSec: HOUR, prefix: 'screen:ask', scope: 'global' });

const screenRequests = new Hono();

// Saved first, then told to the ops channel. The visitor hears that it arrived only once
// Discord has taken it: a row nobody was told about waits until somebody looks. The
// contact is never logged.
screenRequests.post('/', async (c) => {
  const parsed = parseScreenRequest(await c.req.json().catch(() => null));
  if (parsed.kind === 'bot') return c.json({ success: true });
  if (parsed.kind === 'invalid') {
    throw new AppError(
      400,
      'INVALID_REQUEST',
      parsed.field === 'contact' ? 'Give an email address, or a name on X or Telegram.' : 'Say which project it is about.',
      { field: parsed.field },
    );
  }

  const refund = await perClient.spend(c);
  await everyone.spend(c).catch(async (err: unknown) => {
    if (!(err instanceof AppError) || err.statusCode !== 429) throw err;
    await refund();
    throw new AppError(429, 'ASKS_USED_UP', 'We are getting a lot of requests right now. Write to hello@chainward.ai.');
  });

  const kept = await keepScreenRequest(parsed.request);
  const message = screenRequestPayload(parsed.request, process.env.LEAD_DISCORD_USER_ID, kept);
  const res = await postToOpsDiscord(message).catch((err: unknown) => {
    logger.error({ err: err instanceof Error ? err.name : 'unknown' }, 'screen request: Discord unreachable');
    return null;
  });
  if (!res?.ok) {
    logger.error({ status: res?.status ?? null, saved: kept !== null }, 'screen request: not delivered');
    await refund();
    throw new AppError(502, 'NOT_DELIVERED', 'The request could not be delivered.');
  }
  if (kept) await markScreenRequestTold(kept);
  logger.info({ contactMethod: parsed.request.contactMethod, saved: kept !== null }, 'screen request delivered');
  return c.json({ success: true });
});

export { screenRequests };
