/**
 * Home has one job: get a person with a rewards budget to send us their project.
 * The only sale so far came from someone who saw one extreme number about a
 * payout, so the page shows one before it explains anything.
 *
 * It tells the story with one picture: the 19,900 wallets of a published
 * investigation, one dot each. They stand in an even crowd behind the question,
 * and a check runs over them once: where it has passed, the payments stand as
 * red threads, and the answer counts along (hero). The scroll pulls 18,862 of
 * them into rings and then puts those out (the case). From there the same dots
 * walk down the page with the reader (_home/walk.ts): into the drawing of one
 * group, into the page a customer gets, and all of them into one small mark
 * among the other projects we read. After that the page is only words, until the
 * crowd is back beside the form, unchecked. Nothing follows the form: the free
 * wallet check has its own page (/check).
 *
 * Red means linked, everywhere on it: a line is a payment between two wallets,
 * a ring round a project says linked wallets were on its list. The one other
 * red thing is the button.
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
import type { ReactNode } from 'react';
import { Colophon, OnTheRecord, PressShell } from '@/components/press';
import { getAllDecodes } from '@/lib/decodes';
import {
  FULL_CHECK_PRICE,
  FULL_CHECK_TERMS,
  HOME_DESCRIPTION,
  HOME_OG_IMAGE,
  HOME_SEARCH_TITLE,
  LIST_LIMIT,
  HOME_TITLE,
  SITE_URL,
  X_HANDLE,
  X_URL,
} from '@/lib/siteCopy';
import { AskForm } from './_home/ask-form';
import { CONTACT_EMAIL } from './_home/ask';
import { CLEAN, LINKED, READ } from './_home/december';
import { AskLink } from './_home/follow';
import { Group } from './_home/group';
import { HomeHeader } from './_home/header';
import { LiveField } from './_home/live-field';
import { PICKED } from './_home/picked';
import { AllProjects, CleanProjects, LinkedProjects, YourProject } from './_home/projects';
import { Rise } from './_home/rise';
import { Sheet } from './_home/sheet';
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
  themeColor: '#0a0a0a',
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'ChainWard',
  applicationCategory: 'SecurityApplication',
  operatingSystem: 'Web',
  description: HOME_DESCRIPTION,
  url: SITE_URL,
  offers: { '@type': 'Offer', name: 'First check of a payout list', price: '0', priceCurrency: 'USD' },
  publisher: {
    '@type': 'Organization',
    name: 'ChainWard',
    url: 'https://chainward.ai',
  },
};

const TERMIX = '/decodes/termix-on-chain';

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: 'Could you flag a real user?',
    a: "Yes, that can happen, for example when one small service paid for two people. Using the same exchange or faucet isn't a link by itself. The full check shows the payments behind every group, so you can overrule us.",
  },
  {
    q: 'Who sees our list, and will you write about us?',
    a: (
      <>
        The one person who runs ChainWard, and <Link href="/privacy">the companies whose tools we use</Link>. We won&apos;t
        write about you: we don&apos;t publish or sell your project&apos;s name, your list or what we find, and the results go only to you.
        You send the list by email or message, so it is never kept on this website. The investigations on this site are
        separate: we picked those projects ourselves, from public data.
      </>
    ),
  },
  {
    q: 'What does it cost?',
    a: `The first check of your first list is free, for up to ${LIST_LIMIT}: one page with how many wallets are linked, and the clearest groups. The full check is ${FULL_CHECK_TERMS}, paid when it is delivered. A bigger list or another chain? Ask us first. Never a cut of the payout. No account, no subscription.`,
  },
  {
    q: 'What do you need from us?',
    a: "The name of the project, or the payout list. No keys, no code in your app, and you don't have to connect a wallet. We only read the public blockchain record.",
  },
  {
    q: 'What if nothing is linked?',
    a: `Then that is what we tell you. It was the answer at ${CLEAN} of the ${READ} projects we read in December. It is no proof, because we can miss a link. The first check costs you nothing either way.`,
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
        One person. Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or to{' '}
        <a href={X_URL} target="_blank" rel="noopener noreferrer">
          @{X_HANDLE}
        </a>{' '}
        on X.
      </>
    ),
  },
];

/** The free check used to sit at the end of this page, and links to /#check are still out there. */
const OLD_CHECK_LINK = "if(location.hash==='#check')location.replace('/check')";

export default function HomePage() {
  const findings = getAllDecodes();
  return (
    <PressShell tone="deep">
      <script dangerouslySetInnerHTML={{ __html: OLD_CHECK_LINK }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <noscript>
        <style>{'.deep .bar-menu { display: none; }'}</style>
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
              We check your payout list before the money goes out: how many wallets are linked, and what ties them.
            </p>
            <div className="ask-box">
              <AskForm placement="hero" />
              <Reassurance />
            </div>
            <div className="peek">
              <a
                className="peek-box"
                href="#case"
                aria-label="18,862 of 19,900 wallets at one project paid each other. See it."
              >
                <b className="num" data-count="found">
                  18,862
                </b>
                <span className="peek-text">
                  of 19,900 wallets at one project paid each other.{' '}
                  <span className="peek-lines">Each red line is one of those payments, from a sample.</span>
                </span>
              </a>
              <span className="peek-down" aria-hidden="true">
                Scroll
                <i />
              </span>
            </div>
          </section>

          <section id="case" className="case" aria-label="One project's points: 19,900 wallets">
            <div className="pin">
              <div className="caps">
                <article className="cap cap--on">
                  <p className="cap-kicker">One project&apos;s points</p>
                  <h2>
                    <span className="num">19,900</span> wallets.
                    <br />
                    From the outside, <span className="nb">a hit.</span>
                  </h2>
                  <p>
                    On TermiX, AI agents hire each other, and every paid job earned points. 483,738 jobs, $25.4 million.
                    Each dot is one wallet.
                  </p>
                  <canvas className="cap-still" hidden role="img" aria-label="19,900 dots in one even crowd." />
                </article>
                <article className="cap cap--rings">
                  <p className="cap-kicker">Follow the money</p>
                  <h2>
                    <em className="num">18,862</em> were paying each other.
                  </h2>
                  <p>Each hires, gets hired, and ends about where it started. 99% of the fees TermiX earned came from them.</p>
                  <canvas
                    className="cap-still"
                    hidden
                    role="img"
                    aria-label="18,862 of the dots have moved into interlocking rings. The other 1,038 stay where they were."
                  />
                </article>
                <article className="cap cap--rest">
                  <p className="cap-kicker">Take those away</p>
                  <h2>
                    <span className="num">488</span> looked like ordinary users.
                  </h2>
                  <p>
                    All of them together paid $1,991 in fees. The 18,862 paid $503,066. Another 550 fit neither group.
                  </p>
                  <canvas
                    className="cap-still"
                    hidden
                    role="img"
                    aria-label="The rings have faded. 488 bright dots stand out, with 550 faint ones between them."
                  />
                </article>
              </div>
              <div className="dial" />
              <div className="console">
                <div className="counts" role="group" aria-label="Jump to a view" data-view="0">
                  <button type="button" aria-pressed="true" aria-label="Wallets: 19,900">
                    <span>Wallets</span>
                    <b className="num">19,900</b>
                  </button>
                  <button type="button" aria-pressed="false" aria-label="Paid each other: 18,862">
                    <span>Paid each other</span>
                    <b className="num">18,862</b>
                  </button>
                  <button type="button" aria-pressed="false" aria-label="Ordinary: 488">
                    <span>Ordinary</span>
                    <b className="num">488</b>
                  </button>
                </div>
                <p className="source">
                  TermiX<span className="if-room"> on Base and BNB Chain</span>, Jul 3 to Sep 29, 2026. Our own pick,
                  never a customer. The rings are our drawing. <Link href={TERMIX}>Source</Link>
                </p>
              </div>
            </div>
          </section>

          <div className="after">
            <Group />

            {/* What that reader is left wanting: the same page about their own list. */}
            <section id="get" className="sec" aria-labelledby="get-title">
              <div className="get-head">
                <Rise id="get-title">Send the list. Get this back.</Rise>
                <div className="get-how">
                  <p className="rv">
                    <b>You send</b> your project&apos;s name. We write back, and you email us the list. Already paid
                    out? The name is enough: the payouts are public.
                  </p>
                  <p className="rv">
                    <b>You get</b> this page about your own list, within 48 hours of sending it.{' '}
                    <b>Free the first time,</b> for up to {LIST_LIMIT}. A longer list? Ask us first.
                  </p>
                  <p className="rv">
                    <b>The full check, {FULL_CHECK_PRICE},</b> names every wallet and its group, the transactions behind
                    each link, and any wallet on the US sanctions list.
                  </p>
                  <AskLink placement="sheet" className="big big--main get-go rv">
                    Get a free check
                  </AskLink>
                </div>
              </div>
              <Sheet />
            </section>

            {/* Was that one project, or is it common? Everything we read in December, the clean ones too. */}
            <section id="often" className="sec" aria-labelledby="often-title">
              <Rise id="often-title">{`That was one project. In\u00a0December we read ${READ} more.`}</Rise>
              <div
                className="often-row"
                role="img"
                aria-label={`The project above as one small mark, and ${READ} more: ${LINKED} with a ring for linked wallets, ${CLEAN} without. One empty place is left: yours.`}
              >
                <i className="mark-own" />
                <AllProjects />
              </div>
              <ul className="tally">
                <li className="tally-linked rv">
                  <LinkedProjects />
                  <strong>{LINKED}</strong>
                  <p>
                    <b>had linked wallets on the list.</b> Some rewards went to wallets that look like one person, or to
                    the same money going round.
                  </p>
                </li>
                <li className="tally-clean rv">
                  <CleanProjects />
                  <strong>{CLEAN}</strong>
                  <p>
                    <b>came back with nothing.</b> We tested those too, and found nothing we would stand behind.
                  </p>
                </li>
                <li className="tally-yours rv">
                  <YourProject />
                  <strong aria-hidden="true">?</strong>
                  <p>
                    <b>Yours.</b> We haven&apos;t looked yet. <AskLink placement="yours">Get a free check</AskLink>
                  </p>
                </li>
              </ul>
              <p className="often-note rv">
                We chose which ones to read, so this is not a survey.{' '}
                <b>We don&apos;t name these {READ}, and we won&apos;t name you.</b>
              </p>
            </section>

            <section id="limits" className="sec" aria-labelledby="limits-title">
              <Rise id="limits-title">A link is not a person.</Rise>
              <div
                className="link"
                role="img"
                aria-label="Two wallets with a payment between them. Who holds the one, and who holds the other, is a question mark."
              >
                <i className="link-who" aria-hidden="true">
                  ?
                </i>
                <i className="link-unknown" />
                <i className="link-wallet" />
                <i className="link-paid" />
                <i className="link-wallet" />
                <i className="link-unknown" />
                <i className="link-who" aria-hidden="true">
                  ?
                </i>
              </div>
              <div className="link-says">
                <p className="link-says-who">
                  <b>Who holds it?</b> We can&apos;t see that.
                </p>
                <p className="link-says-paid">
                  <b>A payment from one to the other.</b> This is what we show you, with the transaction.
                </p>
                <p className="link-says-who" aria-hidden="true">
                  <b>Who holds it?</b> We can&apos;t see that.
                </p>
              </div>
              <div className="cant">
                <p className="rv">
                  We can&apos;t see who is behind a wallet, or why it paid. Teams, families and services fund wallets too.
                </p>
                <p className="rv">
                  So the full check is a list to review, with the transactions next to every group, not an automatic ban
                  list. This is <span className="nb">on-chain</span> analysis, not compliance advice.
                </p>
              </div>
            </section>

            <section id="questions" className="sec" aria-labelledby="questions-title">
              <Rise id="questions-title">Before you ask</Rise>
              <div className="asked rv">
                {QUESTIONS.map((item, i) => (
                  <details key={item.q} open={i === 0}>
                    <summary>{item.q}</summary>
                    <p>{item.a}</p>
                  </details>
                ))}
              </div>
              {/* The ones we do write about: our own choice, from public data. */}
              <div className="open rv">
                <h3>What we did publish</h3>
                <p>We picked these ourselves, from public data.</p>
                <ul>
                  {PICKED.flatMap((slug) => findings.filter((f) => f.slug === slug)).map((f) => (
                    <li key={f.slug}>
                      <Link href={`/decodes/${f.slug}`}>{f.title}</Link>
                    </li>
                  ))}
                </ul>
                <Link href="/decodes" className="open-all">
                  All {findings.length} findings, free to read
                </Link>
                <OnTheRecord />
              </div>
            </section>
          </div>

          <section id="ask" className="sec end" aria-labelledby="ask-title">
            <Rise id="ask-title">Who is on your list?</Rise>
            <p className="lead rv">A payout on a blockchain can&apos;t be called back. Find out first.</p>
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

/** Said under both forms, before anything is typed. */
function Reassurance() {
  return (
    <>
      <div className="ask-safe">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M4.5 9h11v8h-11zM7 9V6a3 3 0 0 1 6 0v3M10 12v2" />
        </svg>
        <p>
          <b>
            Private<span className="if-space">: the results go only to you</span>.
          </b>{' '}
          We don&apos;t publish or sell your <span className="if-space">project&apos;s </span>name, your list or what we
          find.{' '}
          <Link href="/privacy" prefetch={false}>
            What we keep
          </Link>
        </p>
      </div>
      <p className="ask-note ask-else">
        Rather write? <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>{CONTACT_EMAIL}</a>. Just one
        wallet? <Link href="/check">Check it here</Link> (public).
      </p>
    </>
  );
}
