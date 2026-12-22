'use client';

import { useDisconnect } from 'wagmi';
import { logout, useSession } from '@/lib/auth-client';

/** The signed-in wallet and the way out. */
export function Account() {
  const { data: session } = useSession();
  const { disconnect } = useDisconnect();
  const address = session?.user?.walletAddress;

  async function signOut() {
    try {
      await logout();
    } catch {}
    try {
      disconnect();
    } catch {}
    window.location.href = '/';
  }

  return (
    <div className="app-account">
      {address && (
        <span className="mono" title={address}>
          {address.slice(0, 6)}…{address.slice(-4)}
        </span>
      )}
      <button type="button" onClick={signOut}>
        Sign out
      </button>
    </div>
  );
}
