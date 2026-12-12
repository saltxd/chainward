import { beforeEach, describe, expect, it, vi } from 'vitest';

// A webhook job whose receipt cannot be fetched (RPC timeout, a node a block
// behind the webhook) used to return no legs. The job then completed and the
// transaction was never stored. The fetch error must reach BullMQ so the job is
// retried.

const client = {
  getTransactionReceipt: vi.fn(),
  getTransaction: vi.fn(),
  getBlock: vi.fn(),
};

vi.mock('../../lib/viem.js', () => ({ getBaseClient: () => client }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../tokenResolver.js', () => ({ resolveToken: vi.fn(async () => null) }));
vi.mock('../protocolResolver.js', () => ({ resolveProtocol: vi.fn(async () => null) }));
vi.mock('../priceResolver.js', () => ({ getEthPrice: vi.fn(async () => 3000), getTokenUsdPrice: vi.fn(async () => null) }));
vi.mock('../decoder.js', () => ({ decodeMethod: vi.fn(async () => null), classifyTxType: vi.fn(() => 'transfer') }));
vi.mock('../agentResolver.js', () => ({ resolveAgentByAddress: vi.fn(async () => null) }));

import { processWebhookTx } from '../baseProcessor.js';

const WALLET = '0x1111111111111111111111111111111111111111';
const TX_HASH = `0x${'ab'.repeat(32)}`;
const RECEIPT = { blockNumber: 100n, from: WALLET, gasUsed: 21_000n, effectiveGasPrice: 1n, status: 'success', logs: [] };

const job = {
  type: 'webhook' as const,
  txHash: TX_HASH,
  blockNumber: 100,
  fromAddress: WALLET,
  toAddress: '0x2222222222222222222222222222222222222222',
  value: 0.5,
  asset: 'ETH',
  category: 'external',
  network: 'BASE_MAINNET',
};

describe('processWebhookTx', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.getTransaction.mockResolvedValue({ input: '0x', to: job.toAddress });
    client.getBlock.mockResolvedValue({ timestamp: 1_700_000_000n });
  });

  it('throws when the receipt cannot be fetched, so the job is retried', async () => {
    client.getTransactionReceipt.mockRejectedValue(new Error('request timed out'));
    await expect(processWebhookTx(job, new Set([WALLET]))).rejects.toThrow(/timed out/);
  });

  it('throws when the transaction cannot be fetched, so the job is retried', async () => {
    client.getTransactionReceipt.mockResolvedValue(RECEIPT);
    client.getTransaction.mockRejectedValue(new Error('fetch failed'));
    await expect(processWebhookTx(job, new Set([WALLET]))).rejects.toThrow(/fetch failed/);
  });

  it('returns the leg of a monitored wallet once the fetch succeeds', async () => {
    client.getTransactionReceipt.mockResolvedValue(RECEIPT);
    const legs = await processWebhookTx(job, new Set([WALLET]));
    expect(legs).toHaveLength(1);
    expect(legs[0]).toMatchObject({ walletAddress: WALLET, direction: 'out', txHash: TX_HASH });
  });

  // Gas belongs to the wallet that paid it (lib/gasPayer.ts).
  describe('gas on an outgoing leg', () => {
    const POISONER = '0xd451759d8fbf380364cde306410edf4d195e4eec';
    const tokenOut = {
      ...job,
      value: 25,
      asset: 'USDC',
      category: 'erc20',
      rawContract: { rawValue: '0x17d7840', address: '0x7ea583f9201326a86154f23aece12b8a2cce83a8', decimals: 6 },
    };

    it('is charged when the wallet sent the transaction', async () => {
      client.getTransactionReceipt.mockResolvedValue(RECEIPT);
      const [leg] = await processWebhookTx(tokenOut, new Set([WALLET]));
      expect(leg).toMatchObject({ direction: 'out', gasUsed: 21_000, gasCostNative: '0.000000000000021' });
    });

    it('is not charged when another address sent it (a poisoning Transfer in the wallet\'s name, a transferFrom)', async () => {
      client.getTransactionReceipt.mockResolvedValue({ ...RECEIPT, from: POISONER });
      const [leg] = await processWebhookTx(tokenOut, new Set([WALLET]));
      expect(leg).toMatchObject({ direction: 'out', gasUsed: null, gasPriceGwei: null, gasCostNative: null, gasCostUsd: null });
    });
  });
});
