import type { Metadata } from 'next';
import Link from 'next/link';
import { PressShell, Masthead, Colophon, BriefCtaLink } from '@/components/press';
import { SITE_URL } from '@/lib/siteCopy';
import { watchWalletHref } from '@/lib/watch';
import { CheckForm } from '../_check/check-form';
import { RecentlyChecked } from '../_check/recently-checked';
import './check.css';

// The free check of one address. It stood at the end of the home page until that
// page got one job (reward programs); links to /#check and /?chain=bsc lead here.

const TITLE = 'Check a wallet or token before you pay';
const DESCRIPTION =
  'Paste a Base or BNB Chain address before you pay it. For a wallet we answer Pay or Hold, with the reason. For a Base token, who launched it and whether they dumped it. Free, in about a minute.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/check` },
  openGraph: { title: TITLE, description: DESCRIPTION, images: [{ url: '/chainward-og-card.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/chainward-og-card.png'] },
};

const PRINCIPLES: { k: string; v: string }[] = [
  {
    k: 'Pay means nothing turned up',
    v: "We found nothing on-chain against paying in the last 30 days (14 on BNB Chain). It isn't a guarantee, so for a big payment, start small.",
  },
  {
    k: 'Hold means look closer',
    v: 'Something should make you stop, like USDC left sitting in a wallet that has gone quiet. The report names it.',
  },
  {
    k: 'What we cannot see',
    v: 'Promises made off-chain, private deals, or what someone intends. Every finding links to the on-chain record, so you can check it yourself.',
  },
];

export default async function CheckPage({ searchParams }: { searchParams: Promise<{ chain?: string | string[] }> }) {
  // `/check?chain=bsc` preselects the chain toggle.
  const { chain } = await searchParams;
  const initialChain = Array.isArray(chain) ? chain[0] : chain;

  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />

        <main className="check">
          <section className="check-top" aria-label="Free check">
            <div>
              <h1 className="press-display">About to buy a token or pay a wallet? Paste the address first.</h1>
              <p>
                Free, and back in about a minute. For a wallet, we answer Pay or Hold, with the reason. For a Base
                token, the{' '}
                <Link href="/rugcheck" className="press-link">
                  rug check
                </Link>{' '}
                shows who launched it and whether they dumped it. We only read the public blockchain record, and every
                answer links to it.
              </p>
            </div>
            <CheckForm initialChain={initialChain} />
          </section>

          <section className="check-read" aria-label="How to read a report">
            <h2 className="press-display">How to read a report</h2>
            <dl>
              {PRINCIPLES.map((p) => (
                <div key={p.k}>
                  <dt>{p.k}</dt>
                  <dd>{p.v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* The latest public wallet checks: last 14 days, hidden when there are none. */}
          <section className="check-recent" aria-label="Recent wallet checks">
            <RecentlyChecked />
            <div className="check-links">
              <Link href="/reports" className="press-link">
                The public record →
              </Link>
              {/* Signed-out visitors go through /login and come back to the form. */}
              <a href={watchWalletHref()} className="press-link">
                Run an agent? Watch it free →
              </a>
            </div>
          </section>

          <div className="check-doors">
            <section aria-label="For reward programs">
              <h2 className="press-display">Paying a whole list of wallets?</h2>
              <p>
                Points, an airdrop, trading rewards. We find the wallets on the list that are linked before the money
                goes out. The first check is free.
              </p>
              <Link href="/" className="press-link">
                Check your list →
              </Link>
            </section>
            <section aria-label="For platforms">
              <h2 className="press-display">Run a launchpad, a wallet or a trading bot?</h2>
              <p>
                Warn your users before they buy. A free first check of your last week of launches: which launch wallets
                dumped, and which launch dozens of tokens a day. If it helps, get it as a daily feed or through our API.
                Quoted per platform, paid on delivery.
              </p>
              <a href="mailto:hello@chainward.ai?subject=Free%20first%20check" className="press-link">
                Ask for a free first check →
              </a>
            </section>
            <section aria-label="Intel Brief">
              <h2 className="press-display">Need one wallet taken apart?</h2>
              <p>
                The Intel Brief is the full investigation of a single wallet: where the money goes, and each public
                claim checked against what the chain shows. Delivered privately within 48 hours.
              </p>
              <BriefCtaLink placement="landing-line" className="press-link">
                Commission a brief →
              </BriefCtaLink>
            </section>
          </div>
        </main>

        <Colophon />
      </div>
    </PressShell>
  );
}
