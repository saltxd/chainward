import type { Context, MiddlewareHandler } from 'hono';
import { HonoAdapter, type x402HTTPResourceServer } from '@x402/hono';
import type { HTTPAdapter } from '@x402/core/server';
import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  encodePaymentSignatureHeader,
} from '@x402/core/http';
import type { PaymentRequired } from '@x402/core/types';
import { v1PaymentResponseHeader, v1Requirements, v2PaymentFromV1, type V1Translation } from '../lib/x402V1.js';
import { notePaymentAttempt } from './x402PaymentLog.js';

const PAYMENT_HEADERS = new Set(['payment-signature', 'x-payment']);

/**
 * The 402 challenge a v2 client gets for this request, built by the payment
 * server itself (same requirements, same enrichment), so a translated payment
 * matches the route exactly. Undefined when the server can't build it yet
 * (facilitators unreachable since startup); the payment middleware then answers
 * as it would without the payment.
 */
async function routeChallenge(httpServer: x402HTTPResourceServer, c: Context): Promise<PaymentRequired | undefined> {
  const live = new HonoAdapter(c);
  const adapter: HTTPAdapter = {
    getHeader: (name) => (PAYMENT_HEADERS.has(name.toLowerCase()) ? undefined : live.getHeader(name)),
    getMethod: () => live.getMethod(),
    getPath: () => live.getPath(),
    getUrl: () => live.getUrl(),
    // An API client's view: the JSON challenge, never the browser page.
    getAcceptHeader: () => 'application/json',
    getUserAgent: () => '',
    getQueryParams: () => live.getQueryParams(),
    getQueryParam: (name) => live.getQueryParam(name),
  };
  try {
    const result = await httpServer.processHTTPRequest({ adapter, path: c.req.path, method: c.req.method });
    const header = result.type === 'payment-error' ? result.response.headers['PAYMENT-REQUIRED'] : undefined;
    return header ? decodePaymentRequiredHeader(header) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Every JSON 402 also carries the v1 challenge (x402Version 1 and accepts),
 * next to the existing fields. v2 clients read the PAYMENT-REQUIRED header
 * first (@x402/core x402HTTPClient.getPaymentRequiredResponse), so nothing
 * changes for them. `fallback` is the challenge for a v1 payment whose
 * settlement failed: that 402 carries a receipt, not a challenge.
 */
async function addV1Challenge(c: Context, fallback: PaymentRequired | undefined, refused: string | undefined): Promise<void> {
  const res = c.res;
  if (res.status !== 402 || !res.headers.get('content-type')?.includes('application/json')) return;
  let required = fallback;
  const challenge = res.headers.get('payment-required');
  if (challenge) {
    try {
      required = decodePaymentRequiredHeader(challenge);
    } catch {
      // keep the fallback
    }
  }
  if (!required) return;
  const accepts = v1Requirements(required, c.req.url);
  if (accepts.length === 0) return;

  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.clone().json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    // an empty body: the v1 fields alone
  }
  let settleError: string | undefined;
  const receipt = res.headers.get('payment-response');
  if (receipt) {
    try {
      settleError = decodePaymentResponseHeader(receipt).errorReason;
    } catch {
      // no reason to give
    }
  }
  const error = refused ?? (typeof body.error === 'string' ? body.error : undefined) ?? settleError ?? required.error ?? 'payment_required';

  const headers = new Headers(res.headers);
  headers.delete('content-length');
  c.res = undefined;
  c.res = new Response(JSON.stringify({ ...body, x402Version: 1, error, accepts }), { status: res.status, headers });
}

/**
 * Lets x402 v1 clients pay the v2 payment middleware `pay`.
 *
 * Before: an X-PAYMENT header (and no PAYMENT-SIGNATURE) that pays this route
 * exactly is translated into the v2 payload and set as PAYMENT-SIGNATURE, so the
 * middleware verifies and settles it like any v2 payment (x402_settlements
 * included). Anything else goes on without a payment and gets the normal 402.
 *
 * After: a v1 payer gets the receipt as X-PAYMENT-RESPONSE too, and every JSON
 * 402 carries the v1 challenge in its body.
 */
export function withX402V1(httpServer: x402HTTPResourceServer, pay: MiddlewareHandler): MiddlewareHandler {
  return async (c, next) => {
    const v1Header = c.req.header('payment-signature') ? undefined : c.req.header('x-payment');
    let challenge: PaymentRequired | undefined;
    let refused: string | undefined;
    if (v1Header) {
      challenge = await routeChallenge(httpServer, c);
      const translated: V1Translation = challenge
        ? v2PaymentFromV1(v1Header, challenge)
        : { ok: false, reason: 'challenge_unavailable' };
      if (translated.ok) {
        const headers = new Headers(c.req.raw.headers);
        headers.set('payment-signature', encodePaymentSignatureHeader(translated.payload));
        c.req.raw = new Request(c.req.raw, { headers });
      } else {
        refused = translated.reason;
      }
      notePaymentAttempt(c, { translated: translated.ok, refused });
    }

    const res = await pay(c, async () => {
      // The payment middleware runs the handler only once the facilitator verified the payment.
      notePaymentAttempt(c, { verified: true });
      await next();
    });
    // What Hono's compose does with a response a middleware returns.
    if (res && !c.finalized) c.res = res;

    if (v1Header) {
      const receipt = c.res.headers.get('payment-response');
      const v1Receipt = receipt ? v1PaymentResponseHeader(receipt) : undefined;
      if (v1Receipt) c.res.headers.set('X-PAYMENT-RESPONSE', v1Receipt);
    }
    await addV1Challenge(c, challenge, refused);
  };
}
