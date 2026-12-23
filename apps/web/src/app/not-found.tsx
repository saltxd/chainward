import type { Metadata } from 'next';
import Link from 'next/link';
import { PressShell, Masthead, Colophon } from '@/components/press';

// Next adds its own <meta name="robots" content="noindex"> to every 404. Null
// drops the root layout's "index, follow", so the page carries that one tag only.
export const metadata: Metadata = {
  title: 'Page not found',
  robots: null,
};

export default function NotFound() {
  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />

        <section className="press-notice">
          <h1 className="press-notice-title press-display">This page isn&apos;t on file.</h1>
          <p className="press-notice-lede">
            The link may be old, or the address in it mistyped. Paying out to a list of wallets? We find
            the linked ones, and the first check is free. Only one wallet? Paste its address into the free
            check.
          </p>
          <div className="press-notice-ctas">
            <Link href="/screen" className="press-btn">
              Check a payout list
            </Link>
            <Link href="/check" className="press-btn press-btn--ghost">
              Check one wallet
            </Link>
          </div>
        </section>

        <Colophon />
      </div>
    </PressShell>
  );
}
