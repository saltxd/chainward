import type { MiddlewareHandler } from 'hono';
import { logger } from '../lib/logger.js';

/**
 * The payment middleware settles after the handler whether or not anyone is
 * still waiting for the answer, so a buyer whose client gave up while a check
 * ran was charged for a report that was never delivered. Mount this right
 * after the payment middleware (inside it): when the request was aborted by the
 * time the handler finished, a successful answer becomes a 499, which the
 * payment middleware does not settle and for which the in-flight lock is
 * released, so the same signed payment can be sent again.
 *
 * The server adapter aborts the request's signal when the connection closes
 * before the response is written. If a proxy in front never passes the close
 * on, the signal stays quiet and nothing changes. A buyer can still hang up
 * during the settlement call itself: that window is one facilitator request,
 * not the whole check.
 */
export const x402NoSettleForGoneClient: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.req.raw.signal.aborted || c.res.status >= 400) return;
  logger.warn({ path: c.req.path }, 'x402: buyer disconnected before the answer was ready; not charged');
  // Cleared first so the handler's headers are not merged into the refusal.
  c.res = undefined;
  c.res = new Response(
    JSON.stringify({
      success: false,
      error: { code: 'CLIENT_CLOSED_REQUEST', message: 'The connection closed before the answer was ready. You were not charged.' },
    }),
    { status: 499, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
  );
};
