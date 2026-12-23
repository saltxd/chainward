import { Hono } from 'hono';
import { logger } from '../lib/logger.js';
import { postToOpsDiscord } from '../lib/opsDiscord.js';
import { parseScreenRequest, screenRequestPayload } from '../lib/screenRequest.js';
import { AppError } from '../middleware/errorHandler.js';
import { budget } from '../middleware/rateLimit.js';

const HOUR = 3600;
const perClient = budget({ max: 5, windowSec: HOUR, prefix: 'screen:ask' });
// Everyone together: keeps a botnet from flooding the ops channel.
const everyone = budget({ max: 40, windowSec: HOUR, prefix: 'screen:ask', scope: 'global' });

const screenRequests = new Hono();

// The message to the ops channel is the only copy of a request, so the visitor is
// told it arrived only once Discord has taken it. The contact is never logged.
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
  await everyone.spend(c);

  const res = await postToOpsDiscord(screenRequestPayload(parsed.request, process.env.LEAD_DISCORD_USER_ID)).catch(
    (err: unknown) => {
      logger.error({ err: err instanceof Error ? err.name : 'unknown' }, 'screen request: Discord unreachable');
      return null;
    },
  );
  if (!res?.ok) {
    logger.error({ status: res?.status ?? null }, 'screen request: not delivered');
    await refund();
    throw new AppError(502, 'NOT_DELIVERED', 'The request could not be delivered.');
  }
  logger.info({ contactMethod: parsed.request.contactMethod }, 'screen request delivered');
  return c.json({ success: true });
});

export { screenRequests };
