import { isAddressEqual, recoverMessageAddress, zeroAddress, type Address, type Hex } from 'viem';
import { getBaseClient } from './viem.js';
import { logger } from './logger.js';

/** Validates a non-EOA signature on-chain: ERC-1271 for deployed accounts, ERC-6492 for counterfactual ones. */
export type OnChainSignatureCheck = (args: { address: Address; message: string; signature: Hex }) => Promise<boolean>;

/** viem's verifyMessage on the Base client: a deployless call to the universal signature validator. */
const baseOnChainCheck: OnChainSignatureCheck = ({ address, message, signature }) =>
  getBaseClient().verifyMessage({ address, message, signature });

/**
 * Did `address` sign exactly `message`? ecrecover first (offline, covers every
 * EOA), then the on-chain check on Base for smart accounts.
 */
export async function isSignedBy(
  address: Address,
  message: string,
  signature: string,
  onChain: OnChainSignatureCheck = baseOnChainCheck,
): Promise<boolean> {
  if (!/^0x[0-9a-fA-F]+$/.test(signature)) return false;
  const sig = signature as Hex;

  // Nobody holds the zero address's key, and the on-chain validator compares ecrecover's failure
  // value (0x0) with the claimed signer, so any signature that cannot recover would "validate" for
  // it. It also owns the observatory's system user. Refuse it before any signature check.
  if (isAddressEqual(address, zeroAddress)) return false;

  // The wallet signed the exact string the client sent, so recover over that.
  try {
    if (isAddressEqual(await recoverMessageAddress({ message, signature: sig }), address)) return true;
  } catch {
    // Not a 65-byte ECDSA signature (smart-account signatures are longer): fall through.
  }

  try {
    return await onChain({ address, message, signature: sig });
  } catch (err) {
    logger.warn({ err, address }, 'wallet signature: on-chain check failed');
    return false;
  }
}
