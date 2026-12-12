import { decodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import type { PaymentPayload, PaymentRequired } from '@x402/core/types';
import { safeBase64Encode } from '@x402/core/utils';

// ─── x402 v1 compatibility ────────────────────────────────────────────────────
//
// The payment middleware (@x402/core 2.x) speaks v2 only: requirements in the
// PAYMENT-REQUIRED header, the payment in PAYMENT-SIGNATURE. A v1 client reads
// the requirements from the 402 body ({ x402Version: 1, accepts }) and pays with
// an X-PAYMENT header, so it found nothing to pay, and an X-PAYMENT it did send
// was ignored.
//
// The exact scheme signs the same EIP-3009 TransferWithAuthorization in both
// versions, over the same EIP-712 domain (the asset's name and version, chain id,
// the asset as verifying contract). So a v1 payment for the route's amount and
// payTo is a valid v2 payment once it is wrapped in a v2 payload, and settles
// through the same facilitator path as any other.

/** v2 (CAIP-2) networks and their v1 names. The paid routes take Base mainnet only. */
const V1_NETWORK_NAMES: Readonly<Record<string, string>> = { 'eip155:8453': 'base' };

/** Why a v1 payment was refused before it reached the facilitator; x402's own error codes where one fits. */
export type V1RefusalReason =
  | 'invalid_payload'
  | 'invalid_x402_version'
  | 'unsupported_scheme'
  | 'invalid_network'
  | 'invalid_exact_evm_payload'
  | 'invalid_exact_evm_payload_recipient_mismatch'
  | 'invalid_exact_evm_payload_authorization_value_mismatch'
  | 'challenge_unavailable';

export type V1Translation = { ok: true; payload: PaymentPayload } | { ok: false; reason: V1RefusalReason };

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const UINT_RE = /^\d{1,78}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
// 65 bytes for a plain EOA signature; ERC-1271 and ERC-6492 signatures are longer.
const SIGNATURE_RE = /^0x[0-9a-fA-F]{130,}$/;

const isString = (v: unknown, re: RegExp): v is string => typeof v === 'string' && re.test(v);

/**
 * A v1 payment requirement as v1 clients read it. (@x402/core's own
 * PaymentRequirementsV1 type gives the network as CAIP-2 and outputSchema as
 * required; on the v1 wire the network is a name such as "base" and
 * outputSchema is optional. None is sent.)
 */
export interface V1Requirement {
  scheme: 'exact';
  network: string;
  maxAmountRequired: string;
  resource: string;
  description: string;
  mimeType: string;
  payTo: string;
  maxTimeoutSeconds: number;
  asset: string;
  extra: { name: string; version: string };
}

/**
 * The v1 `accepts` for a v2 challenge: the same amount, asset, payTo and EIP-712
 * domain, under the v1 network name. Requirements with no v1 equivalent (another
 * scheme or network, or no EIP-712 name and version to sign with) are left out.
 */
export function v1Requirements(required: PaymentRequired, resourceUrl: string): V1Requirement[] {
  return required.accepts.flatMap((accept) => {
    const network = V1_NETWORK_NAMES[accept.network];
    const name = accept.extra?.name;
    const version = accept.extra?.version;
    if (accept.scheme !== 'exact' || !network || typeof name !== 'string' || typeof version !== 'string') return [];
    return [
      {
        scheme: 'exact',
        network,
        maxAmountRequired: accept.amount,
        resource: resourceUrl,
        description: required.resource?.description ?? '',
        mimeType: required.resource?.mimeType || 'application/json',
        payTo: accept.payTo,
        maxTimeoutSeconds: accept.maxTimeoutSeconds,
        asset: accept.asset,
        extra: { name, version },
      },
    ];
  });
}

/**
 * Reads a v1 X-PAYMENT header and, when it pays this challenge (exact on Base,
 * an EIP-3009 authorization to the route's payTo for the route's amount),
 * returns the v2 payload a v2 client would have sent for the same signature:
 * `accepted` is the route's own v2 requirement, so the payment middleware
 * matches it and the facilitator verifies the signature against the route's asset.
 *
 * The v1 payload names no asset: the signature binds it (the EIP-712 verifying
 * contract), so a payment signed for another token fails the facilitator's
 * signature check and gets the 402.
 */
export function v2PaymentFromV1(header: string, required: PaymentRequired): V1Translation {
  let decoded: Record<string, unknown>;
  try {
    decoded = decodePaymentSignatureHeader(header) as unknown as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'invalid_payload' };
  }
  if (decoded.x402Version !== 1) return { ok: false, reason: 'invalid_x402_version' };
  if (decoded.scheme !== 'exact') return { ok: false, reason: 'unsupported_scheme' };
  const accepted = required.accepts.find((a) => a.scheme === 'exact' && V1_NETWORK_NAMES[a.network] === decoded.network);
  if (!accepted) return { ok: false, reason: 'invalid_network' };

  const body = decoded.payload as { authorization?: Record<string, unknown>; signature?: unknown } | null | undefined;
  const auth = body?.authorization;
  const signature = body?.signature;
  if (
    !auth ||
    !isString(signature, SIGNATURE_RE) ||
    !isString(auth.from, ADDRESS_RE) ||
    !isString(auth.to, ADDRESS_RE) ||
    !isString(auth.value, UINT_RE) ||
    !isString(auth.validAfter, UINT_RE) ||
    !isString(auth.validBefore, UINT_RE) ||
    !isString(auth.nonce, BYTES32_RE)
  ) {
    return { ok: false, reason: 'invalid_exact_evm_payload' };
  }
  if (auth.to.toLowerCase() !== accepted.payTo.toLowerCase()) {
    return { ok: false, reason: 'invalid_exact_evm_payload_recipient_mismatch' };
  }
  if (BigInt(auth.value) !== BigInt(accepted.amount)) {
    return { ok: false, reason: 'invalid_exact_evm_payload_authorization_value_mismatch' };
  }

  return {
    ok: true,
    payload: {
      x402Version: 2,
      resource: required.resource,
      accepted,
      // Only the fields the exact scheme signs: nothing else from the client is passed on.
      payload: {
        authorization: {
          from: auth.from,
          to: auth.to,
          value: auth.value,
          validAfter: auth.validAfter,
          validBefore: auth.validBefore,
          nonce: auth.nonce,
        },
        signature,
      },
      // A v2 client echoes the extensions the challenge declared (Bazaar discovery).
      ...(required.extensions ? { extensions: required.extensions } : {}),
    },
  };
}

const REASON_RE = /^[a-z0-9_]{1,64}$/;
// The payment library's own wording for its two refusals that carry no code.
const LIBRARY_REASONS: Readonly<Record<string, string>> = {
  'Payment required': 'payment_required',
  'No matching payment requirements': 'no_matching_requirements',
};

/**
 * A refusal reason fit to log and to return to a client: an x402-style code
 * (^[a-z0-9_]{1,64}$), or facilitator_error for anything else, which is free
 * text from a facilitator. Undefined when there is no reason.
 */
export function reasonCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw === '') return undefined;
  const code = LIBRARY_REASONS[raw] ?? raw;
  return REASON_RE.test(code) ? code : 'facilitator_error';
}

/** The v2 PAYMENT-RESPONSE receipt as a v1 X-PAYMENT-RESPONSE: the same settlement, under the v1 network name. */
export function v1PaymentResponseHeader(paymentResponse: string): string | undefined {
  try {
    const settled = decodePaymentResponseHeader(paymentResponse);
    return safeBase64Encode(JSON.stringify({ ...settled, network: V1_NETWORK_NAMES[settled.network] ?? settled.network }));
  } catch {
    return undefined;
  }
}
