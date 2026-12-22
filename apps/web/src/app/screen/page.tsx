import Link from 'next/link';
import { AskForm } from '../_home/ask-form';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { SamplePage } from './sample-page';

// One offer, sold by email: check a list of wallets before paying them. Fulfilled
// with `pnpm payout:screen` (packages/decode/src/payout-screen.ts), the funding
// trails behind the decodes; nothing is published.

const TITLE = 'Check a payout list before you pay it';
const CARD = {
  url: '/story/og-screen.png',
  width: 1200,
  height: 630,
  alt: 'Send the list. Get this back. A page that reads: 18,862 of 19,900 wallets were paying each other.',
};
const DESCRIPTION =
  'Before you send rewards, cashback or an airdrop, send ChainWard the wallet list. We flag the wallets that share a funder, with the transactions behind each group, and any OFAC sanctions hits. The first check is free.';

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: 'https://chainward.ai/screen' },
  openGraph: { title: TITLE, description: DESCRIPTION, images: [CARD] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [CARD.url] },
};

const CONTACT = 'hello@chainward.ai';

export default function ScreenPage() {
  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />

        <article className="da">
          <header className="da-header press-measure">
            <h1 className="da-title press-display">{TITLE}</h1>
            <p className="da-sub">
              Paying rewards, cashback or an airdrop to a list of wallets? Send us the list first. We tell
              you which wallets share a funder, with the transactions that link each group, and which are
              on the US sanctions list (OFAC). We don&apos;t publish or share your list.
            </p>
            <AskForm placement="screen" />
          </header>

          <SamplePage />

          <div className="da-body press-measure">
            <div className="decode-prose">
              <h2>What you send</h2>
              <p>
                The name of your program is enough to start. When the list is ready, a CSV with one wallet address
                per line, and the chain: Base or BNB Chain. Email it to{' '}
                <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
              </p>

              <h2>What you get, within 48 hours</h2>
              <ul>
                <li>Groups of wallets that share a funder, each with the transactions that link them.</li>
                <li>Any wallet on the OFAC sanctions list.</li>
                <li>A one-page summary: how many wallets, how many groups, and which to look at first.</li>
              </ul>

              <h2>Price</h2>
              <p>
                The first check of your first list is free: we show you how much of it went to linked
                wallets, with the clearest groups. After that, each list is quoted by the size of the
                payout and paid on delivery, in USDC on Base (or USDT or USDC on BNB Chain) to the
                ChainWard treasury. No account, no subscription.
              </p>

              <h2>Limits</h2>
              <ul>
                <li>
                  A shared funder is not proof that one person controls the wallets. Teams, families and
                  services fund wallets too.
                </li>
                <li>Exchange hot wallets and faucets stop the trace: money that passed through one is not followed further.</li>
                <li>Use the result as a list to review, not an automatic ban list.</li>
                <li>This is on-chain analysis, not compliance advice.</li>
              </ul>

              <h2>How we work</h2>
              <p>
                The same tracing is behind our public decodes: who funded the wallets hiring agents on{' '}
                <Link href="/decodes/termix-on-chain">TermiX</Link>, and who hired whom in{' '}
                <Link href="/decodes/set-and-earn-week-one">Set and Earn&apos;s first week</Link>. Your list
                gets the same tracing, and the results go only to you.
              </p>
              <p>
                Questions, or a list ready to go: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
              </p>
            </div>
          </div>
        </article>

        <Colophon />
      </div>

      {/* The decode page's header styles (decodes/[slug]/page.tsx), which live inline there too. */}
      <style>{`
        .da { padding-top: 44px; }
        .da-header .ask { margin-top: 34px; }
        .da-header {
          margin-bottom: 72px;
        }
        .da-title {
          margin: 16px 0 0;
          font-size: clamp(30px, 5vw, 52px);
        }
        .da-sub {
          margin: 18px 0 0;
          font-size: clamp(19px, 2.2vw, 22px);
          line-height: 1.45;
          color: var(--ink-soft);
        }
      `}</style>
    </PressShell>
  );
}
