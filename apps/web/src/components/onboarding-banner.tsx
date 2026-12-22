'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/auth-client';
import { api } from '@/lib/api';
import { shortAddress } from '@/lib/when';
import { Button } from '@/components/v2';

export function OnboardingBanner() {
  const router = useRouter();
  const { data: session } = useSession();
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  const address = session?.user?.walletAddress;
  if (!address || done) return null;

  async function handleRegister() {
    if (!address) return;
    setLoading(true);
    setFailed(false);
    try {
      const created = await api.createAgent({
        chain: 'base',
        walletAddress: address,
        agentName: 'My Wallet',
      });
      setDone(true);
      const params = new URLSearchParams({
        wallet: created.data.walletAddress,
        preset: 'failed_tx',
        source: 'onboarding-banner',
      });
      router.push(`/alerts?${params.toString()}`);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="first">
      <h2 className="display">Start with the wallet you signed in with</h2>
      <p>
        We watch <span className="mono">{shortAddress(address)}</span> on Base and take you to your first
        alert: a message when one of its transactions fails.
      </p>
      <div className="actions">
        <Button onClick={handleRegister} disabled={loading}>
          {loading ? 'Adding it…' : 'Watch this wallet'}
        </Button>
        <Button variant="ghost" href="/agents?register=true">
          Add a different one
        </Button>
      </div>
      {failed && (
        <p className="field-error" role="alert">
          That didn&apos;t work. Add it by hand on the Agents page.
        </p>
      )}
    </section>
  );
}
