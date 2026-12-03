import type { MiddlewareHandler } from 'hono';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { logger } from '../lib/logger.js';

/**
 * The payment middleware settles after the handler whether or not anyone is
 * still waiting for the answer, so a buyer whose client gave up while a check
 * ran is charged for a report that was never delivered. This records that case
 * and changes nothing else: the log line carries the settlement, so the buyer
 * can be found and sent the report or a refund.
 *
 * Skipping the charge is not safe. A handler keeps what it wrote when the
 * buyer leaves (the rug check and the counterparty check store reports the
 * free routes read), so a buyer could hang up on purpose and take the work
 * for nothing.
 *
 * Mount it before x402PublicUrl and the payment middleware. The server adapter
 * aborts the request's signal when the connection closes before the response
 * is written; the signal is taken here, before x402PublicUrl rebuilds the
 * request. If a proxy in front never passes the close on, nothing is logged.
 */
export const x402NoteChargedGoneClient: MiddlewareHandler = async (c, next) => {
  const { signal } = c.req.raw;
  await next();
  if (!signal.aborted || c.res.status >= 400) return;
  const receipt = c.res.headers.get('payment-response') ?? c.res.headers.get('x-payment-response');
  if (!receipt) return;
  try {
    const settled = decodePaymentResponseHeader(receipt);
    if (!settled.success) return;
    const { pathname, search } = new URL(c.req.url);
    logger.warn(
      { path: `${pathname}${search}`, tx: settled.transaction, payer: settled.payer, network: settled.network },
      'x402: charged, but the buyer had disconnected before the answer was sent',
    );
  } catch (err) {
    logger.warn({ err, path: c.req.path }, 'x402: could not read the receipt of a buyer who had disconnected');
  }
};
