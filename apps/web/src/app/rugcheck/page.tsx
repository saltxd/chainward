import Link from 'next/link';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { PageAsk } from '@/components/press/ListAsk';
import { CheckForm } from '../_check/check-form';

// The rug check for people: paste a Base token, and the report page shows who launched
// it, how, and what the launch wallet did next. Free here; bots and apps pay per call.

const TITLE = 'Rug check for Base tokens';
const DESCRIPTION =
  'Paste a Base token and see who launched it, how, and what the launch wallet did next: whether it sent out its launch tokens within the hour, how many tokens it launched that day, and any mints after launch. Free for people.';

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: 'https://chainward.ai/rugcheck' },
  openGraph: { title: TITLE, description: DESCRIPTION, images: [{ url: '/chainward-og-card.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/chainward-og-card.png'] },
};

export default function RugCheckPage() {
  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead ask="#list-ask" />

        <article className="da">
          <header className="da-header da-header--rule">
            <h1 className="da-title press-display">{TITLE}</h1>
            <p className="da-sub">
              About to buy a new token on Base? Paste its address first. We read who launched it and what the
              launch wallet did next.
            </p>
            <div className="rc-form">
              <CheckForm variant="token" />
            </div>
          </header>

          <div className="da-body press-measure">
            <div className="decode-prose">
              <h2>What it reads</h2>
              <ul>
                <li>Who launched it, and how: through Clanker, Zora, Doppler or Virtuals, or a direct deploy, with the launch transaction.</li>
                <li>The launch wallet: how new it was, who first funded it, and whether it is on the US sanctions list.</li>
                <li>Whether the launch wallet sent out the tokens it got at launch within the hour, the usual shape of a dump, or later.</li>
                <li>How many tokens the same wallet launched through Clanker, Zora and Doppler in its busiest 24 hours around this one.</li>
                <li>When the launchpad does not lock the liquidity, whether the launch wallet took liquidity out.</li>
                <li>Tokens minted after launch, and how many went to the launch wallet.</li>
                <li>Whether the name or symbol passes for USDC or another well-known token.</li>
              </ul>

              <h2>The answer</h2>
              <p>
                Hold means something should make you stop. Review means look closer before you buy. No flags means none of
                these checks matched, and it is not a guarantee.
              </p>

              <h2>What it does not do</h2>
              <ul>
                <li>It does not test whether you can sell (a honeypot), and it does not read the contract&apos;s code.</li>
                <li>It does not judge the project, the team or the price.</li>
                <li>It reads Base only, for now.</li>
              </ul>

              <h2>For bots and apps</h2>
              <p>
                The same check is <code>GET https://api.chainward.ai/api/risk/rugcheck?address=0x…</code>, $0.02 a call over
                x402, no account needed. <Link href="/docs">Docs</Link>.
              </p>

              <h2>Further reading</h2>
              <p>
                How a copycat of a Clanker token hid a mint where buyers did not look:{' '}
                <Link href="/decodes/clankertoken-honeypot-check">The Honeypot Isn&apos;t in ClankerToken</Link>.
              </p>
            </div>
          </div>
        </article>

        <PageAsk />

        <Colophon />
      </div>

      {/* The decode page's header styles (decodes/[slug]/page.tsx), which live inline there too. */}
      <style>{`
        .rc-form { margin-top: 28px; }
      `}</style>
    </PressShell>
  );
}
