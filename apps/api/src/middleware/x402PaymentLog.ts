import type { Context, MiddlewareHandler } from 'hono';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import { logger } from '../lib/logger.js';
import { reasonCode } from '../lib/x402V1.js';

/** What the payment middleware learned about a request's payment, for the log line. */
export interface PaymentAttemptNote {
  /** A v1 X-PAYMENT was turned into the v2 payment the middleware reads. */
  translated?: boolean;
  /** Why a v1 X-PAYMENT was refused before the facilitator saw it. */
  refused?: string;
  /** The facilitator verified the payment and the handler ran. */
  verified?: boolean;
  /** The status the handler answered, before settlement. */
  handlerStatus?: number;
}

const NOTE_KEY = 'x402PaymentAttempt';
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const LOG_MESSAGE = 'x402 payment attempt';

export function notePaymentAttempt(c: Context, note: PaymentAttemptNote): void {
  const prev = (c.get(NOTE_KEY as never) as PaymentAttemptNote | undefined) ?? {};
  c.set(NOTE_KEY as never, { ...prev, ...note } as never);
}

/** What the payment header says, without its signature or nonce. */
function describePayment(header: string): { version: number | null; scheme?: string; network?: string; payer?: string } {
  let decoded: Record<string, unknown>;
  try {
    decoded = decodePaymentSignatureHeader(header) as unknown as Record<string, unknown>;
  } catch {
    return { version: null };
  }
  const version = typeof decoded.x402Version === 'number' ? decoded.x402Version : null;
  // v1 names scheme and network at the top; v2 in the requirement it accepted.
  const where = (version === 1 ? decoded : decoded.accepted) as { scheme?: unknown; network?: unknown } | undefined;
  const body = decoded.payload as { authorization?: { from?: unknown }; permit2Authorization?: { from?: unknown } } | undefined;
  const from = body?.authorization?.from ?? body?.permit2Authorization?.from;
  return {
    version,
    scheme: typeof where?.scheme === 'string' ? where.scheme.slice(0, 32) : undefined,
    network: typeof where?.network === 'string' ? where.network.slice(0, 32) : undefined,
    payer: typeof from === 'string' && ADDRESS_RE.test(from) ? from.toLowerCase() : undefined,
  };
}

/**
 * settled; settle_failed (the facilitator refused to settle); settle_error (the
 * handler answered but settling it did not finish, so the payment may be
 * on-chain with no x402_settlements row); verified (the handler failed, nothing
 * charged); rejected. Reasons are codes only (reasonCode), never facilitator text.
 */
function outcomeOf(res: Response, note: PaymentAttemptNote): { outcome: string; reason?: string; tx?: string } {
  if (note.refused) return { outcome: 'rejected', reason: reasonCode(note.refused) };
  const receipt = res.headers.get('payment-response') ?? res.headers.get('x-payment-response');
  if (receipt) {
    try {
      const settled = decodePaymentResponseHeader(receipt);
      return settled.success
        ? { outcome: 'settled', tx: settled.transaction }
        : { outcome: 'settle_failed', reason: reasonCode(settled.errorReason) ?? 'unknown' };
    } catch {
      return { outcome: 'unknown', reason: 'unreadable_receipt' };
    }
  }
  // x402InFlightLock is the only 409 on a paid path.
  if (res.status === 409) return { outcome: 'rejected', reason: 'payment_in_use' };
  if (note.verified) {
    // A handler that answered under 400 is settled next; no receipt means that settlement threw or timed out.
    if (note.handlerStatus !== undefined && note.handlerStatus < 400) return { outcome: 'settle_error', reason: `http_${res.status}` };
    return { outcome: 'verified', reason: 'handler_failed' };
  }
  const challenge = res.headers.get('payment-required');
  if (challenge) {
    try {
      return { outcome: 'rejected', reason: reasonCode(decodePaymentRequiredHeader(challenge).error) ?? 'payment_required' };
    } catch {
      return { outcome: 'rejected', reason: 'payment_required' };
    }
  }
  // Refused before the payment was read: input check, method, or a facilitator error.
  return { outcome: 'rejected', reason: `http_${res.status}` };
}

/**
 * One log line for every request to a paid path that carries a payment header,
 * whatever answers it, so x402 v1 (X-PAYMENT) and v2 (PAYMENT-SIGNATURE)
 * attempts can be counted. No signatures, nonces or query strings are logged.
 * Mount it first on each paid path.
 */
export function x402PaymentLog(route: string): MiddlewareHandler {
  return async (c, next) => {
    // `||`, as the payment middleware reads them: an empty PAYMENT-SIGNATURE leaves X-PAYMENT in charge.
    const v2Header = c.req.header('payment-signature') || undefined;
    const header = v2Header || c.req.header('x-payment');
    if (!header) return next();

    const sent = describePayment(header);
    await next();
    const note = (c.get(NOTE_KEY as never) as PaymentAttemptNote | undefined) ?? {};
    const { outcome, reason, tx } = outcomeOf(c.res, note);
    const fields = {
      route,
      path: c.req.path,
      header: v2Header ? 'payment-signature' : 'x-payment',
      version: sent.version,
      scheme: sent.scheme,
      network: sent.network,
      payer: sent.payer,
      translated: note.translated ?? false,
      outcome,
      reason,
      status: c.res.status,
      tx,
      ua: c.req.header('user-agent')?.slice(0, 200),
    };
    // A settle_error may be a charge with no x402_settlements row: someone should look.
    if (outcome === 'settle_error') logger.warn(fields, LOG_MESSAGE);
    else logger.info(fields, LOG_MESSAGE);
  };
}
