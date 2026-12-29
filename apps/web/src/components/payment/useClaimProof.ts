'use client';

import { useCallback, useRef } from 'react';
import { useAccount, useSignMessage, useSwitchChain } from 'wagmi';
import { base } from 'wagmi/chains';
import { paidFileClaimMessage } from '@chainward/common/paid-file-claim';
import { browserStorage, readClaimProof, saveClaimProof } from '@/lib/paymentStore';

export interface ClaimProof {
  /** Ask the connected wallet to sign the claim message. Free; sends nothing. Throws if the wallet refuses. */
  sign: () => Promise<void>;
  /** The last signature given for this file, kept in the browser so a reload can finish the claim. */
  signature: () => string | undefined;
}

/**
 * Proof that a payment is the buyer's own. Payments to ChainWard are public, so
 * the API hands a file only to the wallet that paid for it.
 */
export function useClaimProof(slug: string): ClaimProof {
  const { address, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  // Also held in memory: private windows can refuse localStorage.
  const latest = useRef<{ slug: string; signature: string } | null>(null);

  const sign = useCallback(async () => {
    if (!address) throw new Error('Connect the wallet that pays first');
    // A smart account's signature is only valid on the chain it was made for, and the API checks on Base.
    if (chainId !== base.id) await switchChainAsync({ chainId: base.id });
    const signature = await signMessageAsync({ message: paidFileClaimMessage(slug, address) });
    latest.current = { slug, signature };
    saveClaimProof(browserStorage(), slug, signature);
  }, [address, chainId, slug, signMessageAsync, switchChainAsync]);

  const signature = useCallback(
    () => (latest.current?.slug === slug ? latest.current.signature : (readClaimProof(browserStorage(), slug) ?? undefined)),
    [slug],
  );

  return { sign, signature };
}
