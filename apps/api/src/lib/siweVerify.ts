import { SiweMessage } from 'siwe';
import type { Address } from 'viem';
import { base } from 'viem/chains';
import { isSignedBy, type OnChainSignatureCheck } from './walletSignature.js';

// Sign-In with Ethereum signature check that accepts what Base users sign with.
// `siwe`'s own verify() without a provider only does ecrecover, so smart accounts
// (Coinbase Smart Wallet, Safe: ERC-1271, wrapped in ERC-6492 before deployment)
// could never log in. Order: message sanity and time window, then ecrecover
// (offline, covers every EOA), then the on-chain check for everything else.

export type SiweVerifyResult =
  | { ok: true; message: SiweMessage }
  | { ok: false; reason: 'invalid_message' | 'wrong_chain' | 'expired' | 'not_yet_valid' | 'invalid_signature' };

export async function verifySiwe(
  rawMessage: string,
  signature: string,
  onChain?: OnChainSignatureCheck,
): Promise<SiweVerifyResult> {
  let message: SiweMessage;
  try {
    message = new SiweMessage(rawMessage);
  } catch {
    return { ok: false, reason: 'invalid_message' };
  }

  // The smart-account check runs on Base, so the message must be for Base: a
  // message signed for another chain would be validated against the wrong state.
  if (message.chainId !== base.id) return { ok: false, reason: 'wrong_chain' };

  const now = Date.now();
  if (message.expirationTime && Date.parse(message.expirationTime) <= now) return { ok: false, reason: 'expired' };
  if (message.notBefore && Date.parse(message.notBefore) > now) return { ok: false, reason: 'not_yet_valid' };

  if (await isSignedBy(message.address as Address, rawMessage, signature, onChain)) return { ok: true, message };
  return { ok: false, reason: 'invalid_signature' };
}
