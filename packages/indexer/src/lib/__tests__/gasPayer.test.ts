import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, pad, toEventSelector } from 'viem';
import { ENTRY_POINTS, NO_GAS, USER_OPERATION_EVENT_TOPIC, gasColumns, gasPaidBy, type GasReceipt, type ReceiptLog } from '../gasPayer.js';

// A wallet is charged only for gas it paid: the transaction's sender pays all
// of it, a smart account pays its own unsponsored ERC-4337 operations, and a
// wallet whose tokens moved in someone else's transaction pays nothing.

const WALLET = '0x4adcec2448c2b07e60bf217eb659ac348cf900b6';
const POISONER = '0xd451759d8fbf380364cde306410edf4d195e4eec';
const BUNDLER = '0xe05708839aa1f669598e9120a4be6d8c6fdbe290';
const PAYMASTER = '0x2cc0c7981d846b9f2a16276556f6e8cb52bfb633';
const OTHER_ACCOUNT = '0x12372e742d2a24ba58b726cac225cb57c143ac1f';
const ENTRY_POINT_V07 = '0x0000000071727de22e5e9d8baf0edac6f37da032';
const ZERO = '0x0000000000000000000000000000000000000000';

const receipt = (over: Partial<GasReceipt> = {}): GasReceipt => ({
  from: WALLET,
  gasUsed: 46_000n,
  effectiveGasPrice: 5_000_000n,
  logs: [],
  ...over,
});

const userOp = (sender: string, paymaster: string, actualGasCost: bigint, actualGasUsed: bigint, address = ENTRY_POINT_V07): ReceiptLog => ({
  address,
  topics: [USER_OPERATION_EVENT_TOPIC, `0x${'ab'.repeat(32)}`, pad(sender as `0x${string}`), pad(paymaster as `0x${string}`)],
  data: encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
    [7n, true, actualGasCost, actualGasUsed],
  ),
});

describe('gasPaidBy', () => {
  it('uses the EntryPoint event topic for UserOperationEvent', () => {
    expect(USER_OPERATION_EVENT_TOPIC).toBe(
      toEventSelector('UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)'),
    );
    expect(ENTRY_POINTS.has(ENTRY_POINT_V07)).toBe(true);
  });

  it('charges the sender the whole transaction, whatever the address case', () => {
    expect(gasPaidBy(WALLET.toUpperCase().replace('0X', '0x'), receipt())).toEqual({
      gasUsed: 46_000n,
      gasPriceWei: 5_000_000n,
      gasCostWei: 230_000_000_000n,
    });
  });

  it('charges nothing for a transaction another address sent (transferFrom, a settled payment, a poisoning Transfer)', () => {
    expect(gasPaidBy(WALLET, receipt({ from: POISONER }))).toBeNull();
  });

  it('charges a smart account what its unsponsored user operation cost', () => {
    const paid = gasPaidBy(WALLET, receipt({ from: BUNDLER, logs: [userOp(WALLET, ZERO, 9_251_313_500_000n, 120_000n)] }));
    expect(paid).toEqual({ gasUsed: 120_000n, gasPriceWei: 77_094_279n, gasCostWei: 9_251_313_500_000n });
  });

  it('sums a smart account’s operations in one bundle and ignores the other accounts’', () => {
    const paid = gasPaidBy(
      WALLET,
      receipt({
        from: BUNDLER,
        logs: [userOp(WALLET, ZERO, 1_000n, 10n), userOp(OTHER_ACCOUNT, ZERO, 5_000n, 50n), userOp(WALLET, ZERO, 2_000n, 20n)],
      }),
    );
    expect(paid).toEqual({ gasUsed: 30n, gasPriceWei: 100n, gasCostWei: 3_000n });
  });

  it('charges nothing for a user operation a paymaster sponsored', () => {
    expect(gasPaidBy(WALLET, receipt({ from: BUNDLER, logs: [userOp(WALLET, PAYMASTER, 1_000n, 10n)] }))).toBeNull();
  });

  it('charges nothing when the wallet moved in another account’s user operation', () => {
    expect(gasPaidBy(WALLET, receipt({ from: BUNDLER, logs: [userOp(OTHER_ACCOUNT, ZERO, 1_000n, 10n)] }))).toBeNull();
  });

  it('ignores a UserOperationEvent that a contract other than an EntryPoint emits', () => {
    const forged = userOp(WALLET, ZERO, 10n ** 18n, 10n, '0x7ea583f9201326a86154f23aece12b8a2cce83a8');
    expect(gasPaidBy(WALLET, receipt({ from: POISONER, logs: [forged] }))).toBeNull();
  });
});

describe('gasColumns', () => {
  it('formats the paid gas into the row columns', () => {
    expect(gasColumns({ gasUsed: 46_000n, gasPriceWei: 5_000_000n, gasCostWei: 230_000_000_000n }, 3000)).toEqual({
      gasUsed: 46_000,
      gasPriceGwei: '0.005',
      gasCostNative: '0.00000023',
      gasCostUsd: '0.000690',
    });
  });

  it('leaves the USD cost empty without an ETH price, and every column empty when nothing was paid', () => {
    expect(gasColumns({ gasUsed: 1n, gasPriceWei: 1n, gasCostWei: 1n }, null).gasCostUsd).toBeNull();
    expect(gasColumns(null, 3000)).toEqual(NO_GAS);
  });
});
