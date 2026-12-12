import type { Context, MiddlewareHandler } from 'hono';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import { logger } from '../lib/logger.js';

/** What the payment middleware learned about a request's payment, for the log line. */
export interface PaymentAttemptNote {
  /** A v1 X-PAYMENT was turned into the v2 payment the middleware reads. */
  translated?: boolean;
  /** Why a v1 X-PAYMENT was refused before the facilitator saw it. */
  refused?: string;
  /** The facilitator verified the payment and the handler ran. */
  verified?: boolean;
}

const NOTE_KEY = 'x402PaymentAttempt';
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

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

/** settled, verified (handler failed, nothing charged), settle_failed or rejected, and why. */
function outcomeOf(res: Response, note: PaymentAttemptNote): { outcome: string; reason?: string; tx?: string } {
  if (note.refused) return { outcome: 'rejected', reason: note.refused };
  const receipt = res.headers.get('payment-response') ?? res.headers.get('x-payment-response');
  if (receipt) {
    try {
      const settled = decodePaymentResponseHeader(receipt);
      return settled.success
        ? { outcome: 'settled', tx: settled.transaction }
        : { outcome: 'settle_failed', reason: settled.errorReason ?? 'unknown' };
    } catch {
      return { outcome: 'unknown', reason: 'unreadable_receipt' };
    }
  }
  // x402InFlightLock is the only 409 on a paid path.
  if (res.status === 409) return { outcome: 'rejected', reason: 'payment_in_use' };
  if (note.verified) return { outcome: 'verified', reason: res.status >= 400 ? 'handler_failed' : 'not_settled' };
  const challenge = res.headers.get('payment-required');
  if (challenge) {
    try {
      return { outcome: 'rejected', reason: decodePaymentRequiredHeader(challenge).error ?? 'payment_required' };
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
    const v2Header = c.req.header('payment-signature');
    const header = v2Header ?? c.req.header('x-payment');
    if (!header) return next();

    const sent = describePayment(header);
    await next();
    const note = (c.get(NOTE_KEY as never) as PaymentAttemptNote | undefined) ?? {};
    const { outcome, reason, tx } = outcomeOf(c.res, note);
    logger.info(
      {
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
      },
      'x402 payment attempt',
    );
  };
}
