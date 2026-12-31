'use client';

import Link from 'next/link';
import { useSession } from '@/lib/auth-client';

/** The way to the account: a wallet that is connected goes to its dashboard, anyone else connects one. */
export function MastheadAccount({ className = 'ph-nav-signin' }: { className?: string }) {
  const { data: session } = useSession();
  const address = session?.user?.walletAddress;
  if (address) {
    const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
    return (
      <Link href="/overview" prefetch={false} className={className} title="Dashboard">
        {short}
      </Link>
    );
  }
  return (
    <Link href="/login" prefetch={false} className={className}>
      Connect wallet
    </Link>
  );
}
