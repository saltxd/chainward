import Link from 'next/link';
import { AskForm } from '../_home/ask-form';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { AskTerms, PrivateNote, RecentFindings } from '@/components/press/Proof';
import { FULL_CHECK_PRICE, FULL_CHECK_TERMS, LIST_LIMIT, X_HANDLE, X_URL } from '@/lib/siteCopy';
import { bankr } from '@/cases/bankr-season-2';
import { SamplePage } from './sample-page';

// One offer, sold by email: check a list of wallets before paying them. Fulfilled
// with `pnpm payout:screen` (packages/decode/src/payout-screen.ts), the funding
// trails behind the decodes; nothing is published.

const TITLE = 'Check a payout list before you pay it';
// What the buyer types into a search box.
const SEARCH_TITLE = 'Sybil check for a payout list: find linked wallets before you pay';
const CARD = {
  url: '/story/og-winners.png',
  width: 1200,
  height: 630,
  alt: `Send the list. Get this back. A map of ${bankr.winners} dots, one for each winner of a real payout: ${bankr.linked.wallets} look linked. The list looks mostly clean.`,
};
const DESCRIPTION =
  'Before you send rewards, cashback or an airdrop, send ChainWard the wallet list. We find the linked (sybil) wallets and show the transactions behind each group. The first check is free. The full check covers every wallet and any OFAC sanctions hits.';

export const metadata = {
  title: SEARCH_TITLE,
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
        <Masthead ask="#ask" />

        <article className="da">
          <header className="da-header press-measure">
            <h1 className="da-title press-display">{TITLE}</h1>
            <p className="da-sub">
              Paying out prizes, rewards, cashback, an airdrop or trading profits? Send us the list of wallets
              first. We run a sybil check: which wallets are linked, and the transactions that tie each group
              together. The full check also marks any wallet on the US sanctions list (OFAC).
            </p>
            <div id="ask">
              <AskForm placement="screen" />
            </div>
            <PrivateNote />
            <AskTerms />
            <p className="da-reply">
              Did Marley write to you from{' '}
              <a href={X_URL} target="_blank" rel="noopener noreferrer">
                @{X_HANDLE}
              </a>{' '}
              on X? Just answer there.
            </p>
          </header>

          <SamplePage />

          <div className="da-body press-measure">
            <div className="decode-prose">
              <h2>What you send</h2>
              <p>
                The name of your project is enough to start. We write back, and you email us the list. Already paid
                out? The name is enough: the payouts are public.
              </p>
              <p>
                When the list is ready, email it to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>: a CSV with one
                wallet address per line, and the chain, Base or BNB Chain. On another one? Write it next to the
                project&apos;s name, and we will tell you if we can read it.
              </p>
              <p>If you can, add the wallets you pay from, so we don&apos;t take one for a shared funder.</p>

              <h2>What you get</h2>
              <p>
                <strong>Free the first time, within 48 hours of your list:</strong> a page like the Bankr one above, made
                from your list. We always check which wallets were first funded by the same wallet. We add links by timing,
                or by where the money ends up, when we can. The Bankr list was also read by hand and checked a second time, so
                yours can be shorter. It doesn&apos;t cover the sanctions list. It is for up to {LIST_LIMIT}. A longer list?
                Ask us first.
              </p>
              <p>
                <strong>The full check, {FULL_CHECK_PRICE}:</strong> a file with every wallet and its group, such as wallets
                that share a funder, the transactions behind each link, and any wallet on the OFAC sanctions list. Need it by
                a date? Write it with the list, and we tell you if we can make it.
              </p>

              <h2>Price</h2>
              <p>
                The first check of your first list is free, for up to {LIST_LIMIT}. The full check is {FULL_CHECK_TERMS}, paid on delivery,
                in USDC on Base (or USDT or USDC on BNB Chain) to the ChainWard treasury. A bigger list or another
                chain? Ask us first. It is never a cut of the payout. No account, no subscription.
              </p>

              <h2>Could you tie two real users together?</h2>
              <p>
                It can happen, for example when a small service funded both. Wallets that pay very many others, like
                exchanges and faucets, don&apos;t count as a link. We name them instead. If a group&apos;s funder has
                paid 60 or more wallets, the result tells you to look at it first.
              </p>

              <h2>Limits</h2>
              <ul>
                <li>
                  A shared funder is not proof that one person controls the wallets. Teams, families and
                  services fund wallets too.
                </li>
                <li>
                  ETH or BNB that reached a wallet inside a contract call doesn&apos;t show up in this check, so we
                  can miss a link.
                </li>
                <li>Use the result as a list to review, not an automatic ban list.</li>
                <li>This is on-chain analysis, not compliance advice.</li>
              </ul>

              <h2>How we work</h2>
              <p>
                Our public investigations show how far this can go: who funded the wallets hiring agents on{' '}
                <Link href="/decodes/termix-on-chain">TermiX</Link>, and who hired whom in{' '}
                <Link href="/decodes/set-and-earn-week-one">Set and Earn&apos;s first week</Link>. On
                your list we always check the first funders, and go further when we can. The results go only to you.
              </p>
              <p>
                Questions, or a list ready to go: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
              </p>
            </div>
            <RecentFindings />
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
          max-width: none;
          font-family: var(--font-text);
          font-style: normal;
          font-size: clamp(19px, 2.2vw, 22px);
          line-height: 1.45;
          color: var(--ink-soft);
        }
        .da-reply {
          margin: 20px 0 0;
          font-size: 18px;
          line-height: 1.45;
          color: var(--ink-soft);
        }
        .da-sub a,
        .da-reply a {
          color: var(--ink);
          text-decoration: underline;
          text-decoration-color: var(--thread);
          text-decoration-thickness: 1px;
          text-underline-offset: 4px;
        }
      `}</style>
    </PressShell>
  );
}
