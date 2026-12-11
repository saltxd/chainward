import { formatEther, formatUnits } from 'viem';

/**
 * Who paid for a transaction's gas, so a wallet is charged only for gas it paid.
 *
 * A wallet shows up in transactions it did not send: a token pulled from it
 * with transferFrom, a USDC payment a facilitator settled for it
 * (transferWithAuthorization), a fake "USDC" Transfer a poisoning contract
 * emits in its name. The sender paid that gas. Charging it to every outgoing
 * leg put $2.04 of the observatory's $4.17 "gas burned, 7 days" on wallets that
 * paid none of it (2026-12-11 audit, 140 of 412 transactions).
 *
 * A smart account that acts through ERC-4337 sends nothing itself either: a
 * bundler does, and the account repays the EntryPoint for its operation unless
 * a paymaster sponsors it. The EntryPoint's UserOperationEvent says which, and
 * what the operation cost.
 */

/** keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)"), the same in EntryPoint v0.6, v0.7 and v0.8. */
export const USER_OPERATION_EVENT_TOPIC = '0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f';

/** The canonical EntryPoint deployments (v0.6, v0.7, v0.8). Another contract emitting the event proves nothing. */
export const ENTRY_POINTS: ReadonlySet<string> = new Set([
  '0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789',
  '0x0000000071727de22e5e9d8baf0edac6f37da032',
  '0x4337084d9e255ff0702461cf8895ce9e3b5ff108',
]);

const NO_PAYMASTER = '0x0000000000000000000000000000000000000000';

export interface ReceiptLog {
  address: string;
  topics: readonly string[];
  data: string;
}

/** The parts of a transaction receipt that say who paid. */
export interface GasReceipt {
  from: string;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  logs: readonly ReceiptLog[];
}

export interface PaidGas {
  gasUsed: bigint;
  gasPriceWei: bigint;
  gasCostWei: bigint;
}

const topicAddress = (topic: string | undefined) => (topic ? `0x${topic.slice(-40)}`.toLowerCase() : null);

/** The 32-byte word `index` of a log's data, as a number. */
function dataWord(data: string, index: number): bigint {
  const word = data.slice(2 + index * 64, 2 + (index + 1) * 64);
  return word.length === 64 ? BigInt(`0x${word}`) : 0n;
}

/**
 * The gas `wallet` paid in this transaction, or null when it paid none.
 * The sender pays the whole transaction; a smart account pays its own
 * unsponsored user operations (actualGasCost); everyone else pays nothing.
 */
export function gasPaidBy(wallet: string, receipt: GasReceipt): PaidGas | null {
  const lower = wallet.toLowerCase();
  if (receipt.from?.toLowerCase() === lower) {
    return {
      gasUsed: receipt.gasUsed,
      gasPriceWei: receipt.effectiveGasPrice,
      gasCostWei: receipt.gasUsed * receipt.effectiveGasPrice,
    };
  }

  let found = false;
  let gasUsed = 0n;
  let gasCostWei = 0n;
  for (const log of receipt.logs ?? []) {
    if (!ENTRY_POINTS.has(log.address.toLowerCase())) continue;
    if (log.topics[0]?.toLowerCase() !== USER_OPERATION_EVENT_TOPIC) continue;
    if (topicAddress(log.topics[2]) !== lower) continue; // sender
    if (topicAddress(log.topics[3]) !== NO_PAYMASTER) continue; // sponsored: the paymaster paid
    // data: nonce, success, actualGasCost, actualGasUsed
    found = true;
    gasCostWei += dataWord(log.data, 2);
    gasUsed += dataWord(log.data, 3);
  }
  if (!found) return null;
  return { gasUsed, gasPriceWei: gasUsed > 0n ? gasCostWei / gasUsed : 0n, gasCostWei };
}

export interface GasColumns {
  gasUsed: number | null;
  gasPriceGwei: string | null;
  gasCostNative: string | null;
  gasCostUsd: string | null;
}

export const NO_GAS: GasColumns = { gasUsed: null, gasPriceGwei: null, gasCostNative: null, gasCostUsd: null };

/** The transactions row's gas columns for gas a wallet paid (NO_GAS when it paid none). */
export function gasColumns(paid: PaidGas | null, ethPrice: number | null): GasColumns {
  if (!paid) return NO_GAS;
  const gasCostNative = formatEther(paid.gasCostWei);
  return {
    gasUsed: Number(paid.gasUsed),
    gasPriceGwei: formatUnits(paid.gasPriceWei, 9),
    gasCostNative,
    gasCostUsd: ethPrice ? (parseFloat(gasCostNative) * ethPrice).toFixed(6) : null,
  };
}
