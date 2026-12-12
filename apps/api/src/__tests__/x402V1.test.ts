import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAddress, verifyTypedData, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import { PaymentRequiredV1Schema } from '@x402/core/schemas';
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from '@x402/core/types';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { ExactEvmSchemeV1 } from '@x402/evm/exact/v1/client';

// The paid API took x402 v2 only: requirements in the PAYMENT-REQUIRED header,
// payment in PAYMENT-SIGNATURE. A v1 client reads the requirements from the 402
// body and pays with X-PAYMENT, so it saw nothing to pay. Every JSON 402 now
// carries the v1 challenge in its body, and an X-PAYMENT that pays the route
// exactly is translated into the v2 payment and settled the same way.
const store = vi.hoisted(() => new Map<string, string>());
const redis = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: string, ...args: unknown[]) => {
    if (args.includes('NX') && store.has(key)) return null;
    store.set(key, value);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  pipeline: vi.fn(() => {
    const p = {
      zremrangebyscore: () => p,
      zcard: () => p,
      zadd: () => p,
      expire: () => p,
      exec: async () => [
        [null, 0],
        [null, 0],
        [null, 1],
        [null, 1],
      ],
    };
    return p;
  }),
}));
const db = vi.hoisted(() => ({
  rows: (_params: unknown[]): unknown[] => [],
  settlements: [] as Array<Record<string, unknown>>,
}));

vi.mock('../lib/redis.js', () => ({ getRedis: () => redis }));
vi.mock('../lib/db.js', async () => {
  const { PgDialect } = await import('drizzle-orm/pg-core');
  const dialect = new PgDialect();
  return {
    getDb: () => {
      let params: unknown[] = [];
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'from', 'orderBy']) q[m] = () => q;
      q.where = (cond: Parameters<typeof dialect.sqlToQuery>[0]) => {
        params = dialect.sqlToQuery(cond).params;
        return q;
      };
      q.limit = async () => db.rows(params);
      // recordSettlement's insert into x402_settlements.
      q.insert = () => ({
        values: (v: Record<string, unknown>) => {
          db.settlements.push(v);
          return { onConflictDoNothing: async () => undefined };
        },
      });
      return q;
    },
  };
});

import { createApp } from '../app.js';
import { x402CheckMiddleware } from '../lib/x402.js';
import { logger } from '../lib/logger.js';

const ADDR = '0x4baadba26c3c0bdef9e8faf173925d463aa53bb2';
const PAY_TO = '0x000000000000000000000000000000000000dEaD';
const SANCTIONS = `/api/risk/sanctions?address=${ADDR}`;
const DATASET_CHECK = `/api/paid/termix-wallets/check?address=${ADDR}`;
const TX = `0x${'ab'.repeat(32)}`;
const JSON_CLIENT = { Accept: 'application/json' };

const datasetRow = {
  slug: 'termix-wallets',
  title: 'TermiX wallets',
  description: 'test',
  filename: 'termix-wallets.csv',
  contentType: 'text/csv',
  priceUsdc: 10_000_000,
  sizeBytes: 10,
  createdAt: new Date('2026-10-01T00:00:00Z'),
};

const TRANSFER_WITH_AUTHORIZATION = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const;

interface Authorization {
  from: Hex;
  to: Hex;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: Hex;
}

/**
 * The facilitator's exact-scheme checks, done for real: the EIP-3009 signature
 * recovered over the domain the route's requirement names (asset as verifying
 * contract, chain id from the network), the recipient and the amount.
 */
async function verifyExact(payload: PaymentPayload, req: PaymentRequirements): Promise<{ isValid: boolean; invalidReason?: string; payer?: string }> {
  const { authorization: a, signature } = payload.payload as { authorization: Authorization; signature: Hex };
  if (payload.x402Version !== 2) return { isValid: false, invalidReason: 'unsupported_x402_version' };
  if (payload.accepted.scheme !== req.scheme || payload.accepted.network !== req.network) {
    return { isValid: false, invalidReason: 'invalid_exact_evm_network_mismatch', payer: a.from };
  }
  if (getAddress(a.to) !== getAddress(req.payTo)) return { isValid: false, invalidReason: 'invalid_exact_evm_payload_recipient_mismatch', payer: a.from };
  if (BigInt(a.value) !== BigInt(req.amount)) {
    return { isValid: false, invalidReason: 'invalid_exact_evm_payload_authorization_value_mismatch', payer: a.from };
  }
  const signed = await verifyTypedData({
    address: a.from,
    domain: {
      name: req.extra.name as string,
      version: req.extra.version as string,
      chainId: Number(req.network.split(':')[1]),
      verifyingContract: req.asset as Hex,
    },
    types: TRANSFER_WITH_AUTHORIZATION,
    primaryType: 'TransferWithAuthorization',
    message: {
      from: a.from,
      to: a.to,
      value: BigInt(a.value),
      validAfter: BigInt(a.validAfter),
      validBefore: BigInt(a.validBefore),
      nonce: a.nonce,
    },
    signature,
  });
  return signed ? { isValid: true, payer: a.from } : { isValid: false, invalidReason: 'invalid_exact_evm_signature', payer: a.from };
}

const facilitator = {
  settleOk: true,
  verified: [] as Array<{ paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirements }>,
  settled: 0,
};

async function facilitatorFetch(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  if (href.endsWith('/supported')) {
    // As PayAI lists it: exact on Base for v1 and for v2.
    return json({
      kinds: [
        { x402Version: 2, scheme: 'exact', network: 'eip155:8453' },
        { x402Version: 1, scheme: 'exact', network: 'base' },
      ],
      extensions: [],
      signers: {},
    });
  }
  const body = JSON.parse(String(init?.body)) as { paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirements };
  if (href.endsWith('/verify')) {
    facilitator.verified.push(body);
    return json(await verifyExact(body.paymentPayload, body.paymentRequirements));
  }
  if (href.endsWith('/settle')) {
    facilitator.settled++;
    const check = await verifyExact(body.paymentPayload, body.paymentRequirements);
    if (!check.isValid || !facilitator.settleOk) {
      return json({ success: false, errorReason: check.invalidReason ?? 'invalid_transaction_state', transaction: '', network: 'eip155:8453', payer: check.payer });
    }
    return json({ success: true, transaction: TX, network: 'eip155:8453', payer: check.payer });
  }
  throw new Error(`unexpected fetch in test: ${href}`);
}

const account = privateKeyToAccount(generatePrivateKey());

/** What a v1-only client does: requirements from the 402 body (it never reads PAYMENT-REQUIRED), payment as X-PAYMENT. */
function v1Client() {
  return new x402HTTPClient(new x402Client().registerV1('base', new ExactEvmSchemeV1(account)));
}

const paymentLogs = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter((call) => call[1] === 'x402 payment attempt').map((call) => call[0] as Record<string, unknown>);

const spyOnInfo = () => vi.spyOn(logger, 'info');

describe('x402 v1 clients', () => {
  let app: ReturnType<typeof createApp>;
  let info: ReturnType<typeof spyOnInfo>;

  beforeAll(() => {
    vi.stubEnv('X402_PAY_TO', PAY_TO);
    vi.stubGlobal('fetch', vi.fn(facilitatorFetch));
    app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: x402CheckMiddleware() });
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    store.clear();
    facilitator.settleOk = true;
    facilitator.verified = [];
    facilitator.settled = 0;
    db.settlements = [];
    db.rows = (params) => (params.includes('termix-wallets') && !params.includes(ADDR) ? [datasetRow] : []);
    info = spyOnInfo();
  });

  afterEach(() => {
    info.mockRestore();
  });

  async function challenge(path: string): Promise<{ res: Response; body: Record<string, unknown>; v2: PaymentRequired }> {
    const res = await app.request(path, { headers: JSON_CLIENT });
    expect(res.status).toBe(402);
    const body = (await res.json()) as Record<string, unknown>;
    return { res, body, v2: decodePaymentRequiredHeader(res.headers.get('payment-required')!) };
  }

  describe('the 402 body', () => {
    it.each([
      [SANCTIONS],
      [`/api/risk/ofac?address=${ADDR}`],
      [`/api/risk/wallet?address=${ADDR}`],
      [`/api/risk/x402?address=${ADDR}`],
      [`/api/risk/x402/${ADDR}`],
      [`/api/risk/counterparty?address=${ADDR}`],
      [`/api/risk/seller-demand?address=${ADDR}`],
      ['/api/risk/hires?agent=332962&chain=bsc'],
      [DATASET_CHECK],
      ['/api/paid/termix-wallets/file'],
    ])('%s carries a valid v1 challenge for the same payment as the v2 header', async (path) => {
      const { body, v2 } = await challenge(path);
      expect(PaymentRequiredV1Schema.safeParse(body).success).toBe(true);
      const accept = v2.accepts[0]!;
      expect(body).toMatchObject({
        x402Version: 1,
        error: 'payment_required',
        accepts: [
          {
            scheme: 'exact',
            network: 'base',
            maxAmountRequired: accept.amount,
            resource: `https://api.chainward.ai${path}`,
            description: v2.resource.description,
            mimeType: 'application/json',
            payTo: accept.payTo,
            maxTimeoutSeconds: accept.maxTimeoutSeconds,
            asset: accept.asset,
            extra: { name: accept.extra.name, version: accept.extra.version },
          },
        ],
      });
      expect((body.accepts as unknown[]).length).toBe(1);
      // The fields people and older agents read are still there.
      expect(body).toMatchObject({ price: expect.stringMatching(/^\$/), network: 'base', asset: 'USDC', docs: expect.any(String) });
      expect(body.what_you_get).toEqual(expect.any(String));
    });

    it('names USDC on Base with the EIP-712 domain the v2 requirement signs over', async () => {
      const { body, v2 } = await challenge(SANCTIONS);
      expect(v2.accepts[0]).toMatchObject({ network: 'eip155:8453', amount: '10000', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' });
      expect((body.accepts as Array<Record<string, unknown>>)[0]).toMatchObject({
        maxAmountRequired: '10000',
        asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        extra: { name: v2.accepts[0]!.extra.name, version: v2.accepts[0]!.extra.version },
      });
    });

    it('leaves the browser page alone', async () => {
      const res = await app.request(SANCTIONS, {
        headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
      });
      expect(res.status).toBe(402);
      expect(res.headers.get('content-type')).toMatch(/text\/html/);
      expect(await res.text()).toContain('ChainWard sanctions screen');
    });
  });

  describe('paying', () => {
    it('a v1 client runs 402 → X-PAYMENT → 200, settles through the v2 path and gets X-PAYMENT-RESPONSE', async () => {
      const http = v1Client();
      const { body, v2 } = await challenge(SANCTIONS);
      const required = http.getPaymentRequiredResponse(() => null, body);
      expect(required.x402Version).toBe(1);
      const payload = await http.createPaymentPayload(required);
      expect(payload).toMatchObject({ x402Version: 1, scheme: 'exact', network: 'base' });
      const headers = http.encodePaymentSignatureHeader(payload);
      expect(Object.keys(headers)).toEqual(['X-PAYMENT']);

      const paid = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, ...headers } });
      expect(paid.status).toBe(200);
      expect(((await paid.json()) as { data: { address: string } }).data.address).toBe(ADDR);

      // The v1 receipt, under the v1 network name; the v2 one is still there.
      expect(decodePaymentResponseHeader(paid.headers.get('x-payment-response')!)).toMatchObject({
        success: true,
        transaction: TX,
        network: 'base',
        payer: account.address,
      });
      expect(decodePaymentResponseHeader(paid.headers.get('payment-response')!)).toMatchObject({ success: true, network: 'eip155:8453' });
      expect(http.getPaymentSettleResponse((name) => paid.headers.get(name))).toMatchObject({ success: true, transaction: TX });

      // The facilitator saw a v2 payment for the route's own requirement, signed by the v1 client.
      expect(facilitator.verified).toHaveLength(1);
      const seen = facilitator.verified[0]!;
      expect(seen.paymentPayload.x402Version).toBe(2);
      expect(seen.paymentPayload.accepted).toEqual(v2.accepts[0]);
      expect(seen.paymentRequirements).toEqual(v2.accepts[0]);
      expect(seen.paymentPayload.payload).toEqual(payload.payload);
      expect(facilitator.settled).toBe(1);

      // Recorded in x402_settlements as any other sale.
      expect(db.settlements).toEqual([
        expect.objectContaining({ txHash: TX, network: 'eip155:8453', payer: account.address, payTo: PAY_TO, amount: 10000, path: SANCTIONS }),
      ]);

      expect(paymentLogs(info)).toEqual([
        expect.objectContaining({
          route: '/api/risk/sanctions',
          header: 'x-payment',
          version: 1,
          scheme: 'exact',
          network: 'base',
          payer: account.address.toLowerCase(),
          translated: true,
          outcome: 'settled',
          status: 200,
          tx: TX,
        }),
      ]);
      // Never the signature, the nonce or the header itself.
      const logged = JSON.stringify(info.mock.calls);
      const sent = payload.payload as { signature: string; authorization: { nonce: string } };
      expect(logged).not.toContain(sent.signature.slice(2));
      expect(logged).not.toContain(sent.authorization.nonce.slice(2));
      expect(logged).not.toContain(headers['X-PAYMENT']);
    });

    it('a v2 client still reads the header first and pays with PAYMENT-SIGNATURE, unchanged', async () => {
      const client = new x402Client();
      // Registers exact for v2 (eip155:*) and for v1, as stock clients do.
      registerExactEvmScheme(client, { signer: account });
      const http = new x402HTTPClient(client);
      const { res, body } = await challenge(SANCTIONS);
      expect(body.x402Version).toBe(1);
      const required = http.getPaymentRequiredResponse((name) => res.headers.get(name), body);
      expect(required.x402Version).toBe(2);
      const payload = await http.createPaymentPayload(required);
      const headers = http.encodePaymentSignatureHeader(payload);
      expect(Object.keys(headers)).toEqual(['PAYMENT-SIGNATURE']);

      const paid = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, ...headers } });
      expect(paid.status).toBe(200);
      expect(decodePaymentResponseHeader(paid.headers.get('payment-response')!)).toMatchObject({ success: true, transaction: TX });
      expect(paid.headers.get('x-payment-response')).toBeNull();
      expect(facilitator.verified).toHaveLength(1);
      expect(db.settlements).toEqual([
        expect.objectContaining({ txHash: TX, network: 'eip155:8453', payer: account.address, payTo: PAY_TO, amount: 10000, path: SANCTIONS }),
      ]);
      expect(paymentLogs(info)).toEqual([
        expect.objectContaining({ header: 'payment-signature', version: 2, network: 'eip155:8453', translated: false, outcome: 'settled' }),
      ]);
    });

    it('a v1 payment whose settlement failed gets the 402 with the v1 challenge and the failed receipt', async () => {
      facilitator.settleOk = false;
      const http = v1Client();
      const { body } = await challenge(SANCTIONS);
      const headers = http.encodePaymentSignatureHeader(await http.createPaymentPayload(http.getPaymentRequiredResponse(() => null, body)));
      const res = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, ...headers } });
      expect(res.status).toBe(402);
      expect(decodePaymentResponseHeader(res.headers.get('x-payment-response')!)).toMatchObject({ success: false, network: 'base' });
      const failed = (await res.json()) as Record<string, unknown>;
      expect(PaymentRequiredV1Schema.safeParse(failed).success).toBe(true);
      expect(failed.error).toBe('invalid_transaction_state');
      expect(db.settlements).toEqual([]);
      expect(paymentLogs(info)).toEqual([expect.objectContaining({ version: 1, outcome: 'settle_failed', reason: 'invalid_transaction_state' })]);
    });

    it('a v1 payment verified for a check that then failed is not charged, and is logged as verified', async () => {
      db.rows = (params) => {
        if (params.includes(ADDR)) throw new Error('database is down');
        return params.includes('termix-wallets') ? [datasetRow] : [];
      };
      const http = v1Client();
      const { body } = await challenge(DATASET_CHECK);
      const headers = http.encodePaymentSignatureHeader(await http.createPaymentPayload(http.getPaymentRequiredResponse(() => null, body)));
      const res = await app.request(DATASET_CHECK, { headers: { ...JSON_CLIENT, ...headers } });
      expect(res.status).toBe(500);
      expect(facilitator.verified).toHaveLength(1);
      expect(facilitator.settled).toBe(0);
      expect(paymentLogs(info)).toEqual([expect.objectContaining({ version: 1, translated: true, outcome: 'verified', reason: 'handler_failed', status: 500 })]);
    });
  });

  describe('a v1 payment that does not pay this route exactly', () => {
    /** A correctly signed v1 payment for the route's requirement with one field changed. */
    async function signedV1(change: Record<string, unknown>): Promise<string> {
      const { body } = await challenge(SANCTIONS);
      const accept = (body.accepts as Array<Record<string, unknown>>)[0]!;
      const payload = await new ExactEvmSchemeV1(account).createPaymentPayload(1, { ...accept, ...change } as never);
      return encodePaymentSignatureHeader(payload as unknown as PaymentPayload);
    }

    it.each([
      ['amount', { maxAmountRequired: '1' }, 'invalid_exact_evm_payload_authorization_value_mismatch'],
      ['more than the amount', { maxAmountRequired: '20000' }, 'invalid_exact_evm_payload_authorization_value_mismatch'],
      ['payTo', { payTo: '0x1111111111111111111111111111111111111111' }, 'invalid_exact_evm_payload_recipient_mismatch'],
      ['network', { network: 'base-sepolia' }, 'invalid_network'],
      ['scheme', { scheme: 'upto' }, 'unsupported_scheme'],
    ])('a different %s is refused before the facilitator, with the normal 402', async (_label, change, reason) => {
      const header = await signedV1(change);
      const res = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, 'X-PAYMENT': header } });
      expect(res.status).toBe(402);
      expect(res.headers.get('payment-required')).toBeTruthy();
      expect(res.headers.get('x-payment-response')).toBeNull();
      const body = (await res.json()) as Record<string, unknown>;
      expect(PaymentRequiredV1Schema.safeParse(body).success).toBe(true);
      expect(body).toMatchObject({ x402Version: 1, error: reason, price: '$0.01', accepts: [{ maxAmountRequired: '10000', network: 'base' }] });
      expect(facilitator.verified).toEqual([]);
      expect(facilitator.settled).toBe(0);
      expect(db.settlements).toEqual([]);
      expect(paymentLogs(info)).toEqual([expect.objectContaining({ header: 'x-payment', version: 1, translated: false, outcome: 'rejected', reason, status: 402 })]);
      // The in-flight lock was released: nothing settled.
      expect([...store.keys()].filter((k) => k.startsWith('x402:inflight:'))).toEqual([]);
    });

    it('a payment signed for another token fails the signature check and is not settled', async () => {
      const header = await signedV1({ asset: '0x4200000000000000000000000000000000000006' });
      const res = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, 'X-PAYMENT': header } });
      expect(res.status).toBe(402);
      expect(facilitator.verified).toHaveLength(1);
      expect(facilitator.settled).toBe(0);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ x402Version: 1, error: 'invalid_exact_evm_signature' });
      expect(paymentLogs(info)).toEqual([expect.objectContaining({ version: 1, translated: true, outcome: 'rejected', reason: 'invalid_exact_evm_signature' })]);
    });

    it.each([
      ['an unreadable header', 'not base64 json!', 'invalid_payload'],
      ['a v2 payload', encodePaymentSignatureHeader({ x402Version: 2 } as unknown as PaymentPayload), 'invalid_x402_version'],
      [
        'a payload with no authorization',
        encodePaymentSignatureHeader({ x402Version: 1, scheme: 'exact', network: 'base', payload: { signature: `0x${'cd'.repeat(65)}` } } as unknown as PaymentPayload),
        'invalid_exact_evm_payload',
      ],
    ])('%s in X-PAYMENT gets the normal 402', async (_label, header, reason) => {
      const res = await app.request(SANCTIONS, { headers: { ...JSON_CLIENT, 'X-PAYMENT': header } });
      expect(res.status).toBe(402);
      expect(((await res.json()) as Record<string, unknown>).error).toBe(reason);
      expect(facilitator.verified).toEqual([]);
      expect(paymentLogs(info)).toEqual([expect.objectContaining({ outcome: 'rejected', reason })]);
    });
  });

  it('logs nothing for a request without a payment header', async () => {
    await challenge(SANCTIONS);
    expect(paymentLogs(info)).toEqual([]);
  });
});
