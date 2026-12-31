'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useConnectModal } from '@rainbow-me/rainbowkit';
import { useAccount, useSignMessage } from 'wagmi';
import { siweSignIn } from '@/lib/siwe-sign-in';
import { postLoginPath } from '@/lib/nextPath';
import { LOGIN_PITCH } from '@/lib/watch';
import { shortAddress } from '@/lib/when';
import { Masthead, Colophon } from '@/components/press';

export default function LoginPage() {
  const router = useRouter();
  const { address, chainId, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { openConnectModal } = useConnectModal();
  const [error, setError] = useState('');
  const [signing, setSigning] = useState(false);

  async function handleSignIn() {
    if (!address || !chainId) return;
    setError('');
    setSigning(true);

    try {
      await siweSignIn(address, chainId, signMessageAsync);
      // Read at click time, not via useSearchParams, so the page needs no Suspense boundary.
      router.push(postLoginPath(new URLSearchParams(window.location.search).get('next')));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn\'t work. Please try again.');
    } finally {
      setSigning(false);
    }
  }

  return (
    <div className="press-wrap">
      <Masthead plain />

      <main className="auth">
        <h1 className="press-display auth-title">{isConnected ? 'One signature and you are in.' : 'Connect your wallet.'}</h1>
        <p className="auth-lede">{LOGIN_PITCH}</p>

        {/* The line you sign on is the thread. */}
        <p className={`auth-line${isConnected ? ' auth-line--on' : ''}`}>
          {isConnected && address ? <span className="mono">{shortAddress(address)}</span> : 'No wallet connected yet'}
        </p>

        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        {isConnected ? (
          <button type="button" className="press-btn" onClick={handleSignIn} disabled={signing}>
            {signing ? 'Check your wallet…' : 'Sign the message'}
          </button>
        ) : (
          <button type="button" className="press-btn" onClick={openConnectModal}>
            Connect a wallet
          </button>
        )}

        <p className="auth-fine">
          Signing is free and sends nothing to the chain. It only shows that the wallet is yours. We can&apos;t move
          anything in it.
        </p>
        <p className="auth-fine">
          Here to check a payout list? <Link href="/#ask">You don&apos;t need an account for that.</Link>
        </p>
      </main>

      <Colophon />

      <style>{`
        .auth {
          max-width: 620px;
          padding: clamp(56px, 13svh, 150px) 0 40px;
        }
        .auth-title {
          margin: 0;
          font-size: clamp(38px, 6vw, 64px);
        }
        .auth-lede {
          margin: 20px 0 0;
          max-width: 31em;
          color: var(--ink-soft);
          font-size: 19px;
          line-height: 1.5;
        }
        .auth-line {
          margin: 44px 0 28px;
          padding: 0 0 9px;
          border-bottom: 2px solid var(--rule-strong);
          color: var(--ink-faint);
          font-size: 21px;
          transition: border-color 0.3s;
        }
        .auth-line--on {
          border-color: var(--thread);
          color: var(--ink);
        }
        .auth-error {
          margin: 0 0 20px;
          color: var(--oxblood);
          font-size: 18px;
        }
        .auth-fine {
          margin: 26px 0 0;
          max-width: 34em;
          color: var(--ink-faint);
          font-size: 16px;
          line-height: 1.5;
        }
        .auth-fine + .auth-fine {
          margin-top: 10px;
        }
        .auth-fine a {
          color: var(--ink-soft);
          text-decoration-color: var(--rule-strong);
          text-underline-offset: 3px;
        }
        .auth-fine a:hover {
          color: var(--oxblood);
        }
      `}</style>
    </div>
  );
}
