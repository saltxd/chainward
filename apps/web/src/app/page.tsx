/**
 * Home has one job: get a person with a rewards budget to send us their project.
 * The only sale so far came from someone who saw one extreme number about a
 * payout, so the page shows one before it explains anything.
 *
 * It tells the story with one picture: the 19,900 wallets of a published
 * investigation, one dot each. They stand in an even crowd behind the question
 * (hero), the scroll pulls 18,862 of them into rings and then takes the rings
 * away (the case), and they are back behind the form at the end. In between, on
 * solid ground: one real loop, the page a customer gets, how often it happens,
 * what we can't see, and the usual questions. Nothing follows the form: the free
 * wallet check has its own page (/check).
 *
 * The person we want runs an airdrop or a contest and calls this a sybil check,
 * so the word is here, next to what it means.
 *
 * The page is dark in light mode too (PressShell tone="deep"). The picture and
 * the motion are an extra everywhere: without JavaScript, WebGL or motion the
 * same words stand in the same order. Styles are in _home/home.css.
 */

import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { preload } from 'react-dom';
import { Colophon, OnTheRecord, PressShell } from '@/components/press';
import {
  HOME_DESCRIPTION,
  HOME_OG_IMAGE,
  HOME_SEARCH_TITLE,
  HOME_TITLE,
  SITE_DESCRIPTION,
  SITE_URL,
  X_HANDLE,
  X_URL,
} from '@/lib/siteCopy';
import { AskForm } from './_home/ask-form';
import { CONTACT_EMAIL } from './_home/ask';
import { CLEAN, LINKED, READ } from './_home/december';
import { AskLink } from './_home/follow';
import { HomeHeader } from './_home/header';
import { LiveField } from './_home/live-field';
import { Loop } from './_home/loop';
import { Rise } from './_home/rise';
import { Sheet } from './_home/sheet';
import { Ties } from './_home/ties';
import './_home/home.css';

// The home page owns the site's canonical URL; the root layout sets none, so
// other pages don't inherit it.
export const metadata: Metadata = {
  title: { absolute: HOME_SEARCH_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/` },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    siteName: 'ChainWard',
    url: `${SITE_URL}/`,
    type: 'website',
    images: [HOME_OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    site: '@chainwardai',
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [HOME_OG_IMAGE.url],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0c0c14',
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'ChainWard',
  applicationCategory: 'SecurityApplication',
  operatingSystem: 'Web',
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  publisher: {
    '@type': 'Organization',
    name: 'ChainWard',
    url: 'https://chainward.ai',
  },
};

const TERMIX = '/decodes/termix-on-chain';

/** The spaces inside each sentence don't break: no line ends after "B pays". */
const ROUND = ['A pays B.', 'B pays C.', 'C pays A.'].map((hop) => hop.replaceAll(' ', '\u00a0')).join(' ');

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: 'What does it cost?',
    a: 'The first check is free. The full check has one fixed price, agreed before we start and paid when it is delivered. Never a cut of the payout. No account, no subscription.',
  },
  {
    q: 'What do you need from us?',
    a: "The name of the project, or the payout list. No keys, no code in your app, and you don't have to connect a wallet. We only read the public blockchain record.",
  },
  {
    q: 'What if nothing is linked?',
    a: `Then that is what we tell you. It was the answer at ${CLEAN} of the ${READ.length} projects we read in December. The first check costs you nothing either way.`,
  },
  {
    q: 'Will you write about us?',
    a: "No. We don't publish or sell your project's name, your list or what we find. The results go only to you. The companies whose tools we use are on the privacy page, linked at the bottom. The investigations on this site are separate: we picked those projects ourselves, from public data.",
  },
  {
    q: 'Is this a sybil check?',
    a: 'Yes. A sybil is one person using many wallets to collect more than one share. We check who first funded each wallet. We add links by timing, or by where the money ends up, when we can.',
  },
  {
    q: 'Which chains?',
    a: "Base and BNB Chain. On another one? Write it next to the project's name, and we will tell you if we can read it.",
  },
  {
    q: 'Who runs this?',
    a: (
      <>
        One person, Marley. Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or to{' '}
        <a href={X_URL} target="_blank" rel="noopener noreferrer">
          @{X_HANDLE}
        </a>{' '}
        on X. The privacy page, linked at the bottom, says what is kept and who else handles it.
      </>
    ),
  },
];

/** The free check used to sit at the end of this page, and links to /#check are still out there. */
const OLD_CHECK_LINK = "if(location.hash==='#check')location.replace('/check')";

/** How long a piece waits for the ones before it, once its section comes into view (home.css). */
const after = (steps: number) => ({ '--d': steps }) as CSSProperties;

export default function HomePage() {
  for (const font of ['albert-sans-1', 'reddit-mono-1']) {
    preload(`/fonts/${font}/latin.woff2`, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  }
  return (
    <PressShell tone="deep">
      <script dangerouslySetInnerHTML={{ __html: OLD_CHECK_LINK }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <noscript>
        <style>{'.with-script { display: none; }'}</style>
      </noscript>

      <HomeHeader />
      <LiveField>
        <main>
          {/* The three-second message: some of the people you are paying are the same person. */}
          <section className="hero" aria-labelledby="question">
            <p className="kicker">
              Sybil check for airdrops<span className="kicker-2">, points</span>
              <span className="kicker-3"> and contests</span>
            </p>
            <Rise as="h1" id="question" className="hero-title">
              How many of your winners are the same person?
            </Rise>
            <p className="hero-sub">
              We check your payout list before the money goes out: which wallets are linked, and the transactions that tie
              them.
            </p>
            <div className="ask-box">
              <AskForm placement="hero" />
              <Reassurance />
            </div>
            <div className="peek">
              <a
                className="peek-box"
                href="#case"
                aria-label="At one project, 18,862 of 19,900 wallets were paying each other. See it."
              >
                <span className="peek-all">
                  <b>
                    <span className="num">19,900</span> wallets
                  </b>
                  483,738 paid jobs, one project.
                </span>
                <span className="peek-tied">
                  <b>
                    <span className="num">18,862</span> paying each other
                  </b>
                  <span className="peek-how">Scroll to pull them apart.</span>
                </span>
              </a>
              <span className="peek-down" aria-hidden="true">
                Scroll
                <i />
              </span>
            </div>
          </section>

          <section id="case" className="case" aria-label="One project's rewards: 19,900 wallets">
            <div className="pin">
              <div className="caps">
                <article className="cap cap--on">
                  <p className="cap-kicker">One project&apos;s rewards</p>
                  <h2>
                    <span className="num">19,900</span> wallets. From the outside, a hit.
                  </h2>
                  <p>483,738 paid jobs. $25.4 million moved. Each dot is one wallet.</p>
                  <canvas className="cap-still" hidden role="img" aria-label="19,900 dots in one even crowd." />
                </article>
                <article className="cap cap--rings">
                  <p className="cap-kicker">Follow the money</p>
                  <h2>
                    <em className="num">18,862</em> were paying each other.
                  </h2>
                  <p>{ROUND} 99% of the fees came from money going round.</p>
                  <canvas
                    className="cap-still"
                    hidden
                    role="img"
                    aria-label="18,862 of the dots have moved into interlocking rings. A few hundred stay where they were."
                  />
                </article>
                <article className="cap cap--rest">
                  <p className="cap-kicker">Take those away</p>
                  <h2>
                    <span className="num">488</span> looked like ordinary users.
                  </h2>
                  <p>In the last 30 days they paid $2.12 in fees. All of them together.</p>
                  <canvas
                    className="cap-still"
                    hidden
                    role="img"
                    aria-label="The rings have faded. 488 dots are left, each standing alone."
                  />
                </article>
              </div>
              <div className="dial" />
              <div className="console">
                <div className="counts" role="group" aria-label="Jump to a view" data-view="0">
                  <button type="button" aria-pressed="true" aria-label="All 19,900 wallets">
                    <span>Wallets</span>
                    <b className="num">19,900</b>
                  </button>
                  <button type="button" aria-pressed="false" aria-label="18,862 paying each other">
                    <span>In loops</span>
                    <b className="num zero" data-count="rings">
                      0
                    </b>
                  </button>
                  <button type="button" aria-pressed="false" aria-label="488 look ordinary">
                    <span>Ordinary</span>
                    <b className="num zero" data-count="ordinary">
                      0
                    </b>
                  </button>
                </div>
                <p className="source">
                  TermiX<span className="if-room"> on Base and BNB Chain</span>, Jul 3 to Sep 29, 2026.
                  <span className="if-room"> Wallets, not people.</span> <Link href={TERMIX}>Source</Link>
                </p>
              </div>
            </div>
          </section>

          <div className="after">
            <section id="loop" className="sec" aria-labelledby="loop-title">
              <p className="kicker rv">One real loop</p>
              <Rise id="loop-title">{ROUND}</Rise>
              <p className="lead rv" style={after(1)}>
                Each wallet looks like a busy customer, and each payment earns the reward.
              </p>
              <Loop />
            </section>

            {/* What that reader is left wanting: the same page about their own list. */}
            <section id="get" className="sec" aria-labelledby="get-title">
              <div className="get">
                <div>
                  <p className="kicker kicker--blue rv">What you get</p>
                  <Rise id="get-title">Send the list. Get this back.</Rise>
                  <dl className="send">
                    <div className="rv" style={after(1)}>
                      <dt>You send</dt>
                      <dd>
                        Your project&apos;s name is enough. We read its payouts on the blockchain, or ask for the list.
                      </dd>
                    </div>
                    <div className="rv" style={after(2)}>
                      <dt>You get one page</dt>
                      <dd>
                        Within 48 hours of the list, one page you can forward: how many wallets are linked, the clearest
                        groups, and what to do about them. <strong>Free the first time.</strong>
                      </dd>
                    </div>
                    <div className="rv" style={after(3)}>
                      <dt>The full check, if you want it</dt>
                      <dd>
                        Every wallet with its group, the transactions behind each link, and anyone on the US sanctions
                        list.
                      </dd>
                    </div>
                  </dl>
                  <AskLink placement="sheet" className="big big--main get-go rv">
                    Get a free check
                  </AskLink>
                </div>
                <div>
                  <Sheet>
                    <Ties />
                  </Sheet>
                </div>
              </div>
            </section>

            {/* Was that one project, or is it common? Everything we read in December, the clean ones too. */}
            <section id="often" className="sec" aria-labelledby="often-title">
              <p className="kicker kicker--white rv">How often</p>
              <Rise id="often-title">{`That was one project. In\u00a0December we read ${READ.length} more.`}</Rise>
              <div
                className="marks"
                role="img"
                aria-label={`${READ.length} projects: ${LINKED} with linked wallets, ${CLEAN} with nothing found. The order says nothing about which is which. One place is left for yours.`}
              >
                {[...READ, '?'].map((mark, i) => (
                  <i key={i} className={MARK[mark]} style={{ '--i': i } as CSSProperties} />
                ))}
              </div>
              <div className="tally">
                <div className="tally-linked rv" style={after(1)}>
                  <b>{LINKED}</b>
                  <p>
                    <strong>had linked wallets on the list.</strong>{' '}
                    <span>Rewards going to wallets that look like one person, or to the same money going round.</span>
                  </p>
                </div>
                <div className="rv" style={after(2)}>
                  <b>{CLEAN}</b>
                  <p>
                    <strong>came back with nothing.</strong>{' '}
                    <span>We tested those too, and found nothing we would stand behind.</span>
                  </p>
                </div>
                <div className="tally-yours rv" style={after(3)}>
                  <b>?</b>
                  <p>
                    <strong>Yours.</strong>{' '}
                    <span>
                      We haven&apos;t looked yet. <AskLink placement="yours">Get a free check</AskLink>
                    </span>
                  </p>
                </div>
              </div>
              <p className="note rv" style={after(3)}>
                We picked them ourselves, so this is not a survey. We don&apos;t name them.
              </p>
            </section>

            <section id="limits" className="sec" aria-labelledby="limits-title">
              <div className="limits">
                <div>
                  <p className="kicker kicker--open rv">What we can&apos;t see</p>
                  <Rise id="limits-title">A link is not a person.</Rise>
                  <div className="cant">
                    <p className="rv" style={after(1)}>
                      We can&apos;t see who is behind a wallet, or why it paid. Teams, families and services fund wallets
                      too.
                    </p>
                    <p className="rv" style={after(2)}>
                      So you get a list to review, with the transactions next to every group, not an automatic ban list.
                      This is <span className="nb">on-chain</span> analysis, not compliance advice.
                    </p>
                  </div>
                  <div className="rv" style={after(3)}>
                    <OnTheRecord />
                  </div>
                </div>
                <div className="asked rv" style={after(2)}>
                  {QUESTIONS.map((item, i) => (
                    <details key={item.q} open={i === 0}>
                      <summary>{item.q}</summary>
                      <p>{item.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <section id="ask" className="sec end" aria-labelledby="ask-title">
            <p className="kicker kicker--blue rv">Before payday</p>
            <Rise id="ask-title">Who is on your list?</Rise>
            <p className="lead rv" style={after(1)}>
              A payout on a blockchain can&apos;t be called back. Find out first.
            </p>
            <div className="ask-box">
              <AskForm placement="close" />
              <Reassurance />
            </div>
          </section>
        </main>
        <Colophon />
      </LiveField>
    </PressShell>
  );
}

const MARK: Record<string, string> = { o: 'mark-linked', '|': 'mark-clean', '?': 'mark-yours' };

/** Said under both forms, before anything is typed. */
function Reassurance() {
  return (
    <p className="ask-note">
      <b>The first check is free.</b> We don&apos;t publish your project&apos;s name, your list or what we find.{' '}
      <span className="ask-else">
        Rather write? <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>{CONTACT_EMAIL}</a>. Only one
        wallet? <Link href="/check">Check it here</Link>.
      </span>
    </p>
  );
}
