/**
 * Home has one job: get a person with a rewards budget to send us their project.
 * The only sale so far came from someone who saw one extreme number about a
 * payout, so the page shows one before it explains anything.
 *
 * It tells the story with one picture and one red thread: a queue of identical
 * men waiting to be paid (hero), the same queue from above, a circle, which
 * breaks into the 19,900 wallets of a published investigation (Ring), the same
 * page for the reader's own list, how often it happens (Queues), how linked
 * wallets give themselves away, the usual questions, and the form at the end of
 * the thread. Nothing follows it: the free wallet check has its own page (/check).
 *
 * The person we want runs an airdrop or a contest and calls this a sybil check,
 * so the word is here, next to what it means.
 *
 * The page is black in light mode too (PressShell tone="night"): the film is.
 * Motion is an extra everywhere: without JavaScript, WebGL or motion the same
 * words sit over still pictures. Styles are in _home/home.css.
 */

import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import {
  PressShell,
  Masthead,
  Colophon,
  OnTheRecord,
  type MastLink,
} from '@/components/press';
import { HOME_DESCRIPTION, HOME_OG_IMAGE, HOME_SEARCH_TITLE, HOME_TITLE, SITE_DESCRIPTION, SITE_URL } from '@/lib/siteCopy';
import { AskForm } from './_home/ask-form';
import { CONTACT_EMAIL } from './_home/ask';
import { Cut } from './_home/cut';
import { Film, Torch } from './_home/film';
import { AskLink, Follow } from './_home/follow';
import { CIRCLED, READ, STRAIGHT } from './_home/queues';
import { Queues } from './_home/queues-view';
import { Ring } from './_home/ring';
import { Thread, type Knot } from './_home/thread';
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
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  publisher: {
    '@type': 'Organization',
    name: 'ChainWard',
    url: 'https://chainward.ai',
  },
};

const NAV: MastLink[] = [
  { href: '/screen#sample', label: 'Sample result' },
  { href: '/decodes', label: 'Findings' },
  { href: '/docs', label: 'Docs', hideOnMobile: true },
  { href: '/check', label: 'Check a wallet', hideOnMobile: true },
];

const TERMIX = '/decodes/termix-on-chain';

/** One loop of the TermiX decode, as its table lists it (Base, Sep 14, UTC). */
const LOOP = [
  { time: '06:12', from: 'A', to: 'B', paid: '$28.68' },
  { time: '06:41', from: 'B', to: 'C', paid: '$27.82' },
  { time: '07:19', from: 'C', to: 'A', paid: '$27.49' },
];

/** What a program gets back, filled with three groups the TermiX decode published. */
const GROUPS = [
  { wallets: '5', tie: 'Same funder', detail: 'One wallet paid four new ones, which each hired within 86 seconds of signing up' },
  { wallets: '400', tie: 'Same burst', detail: 'Funded from one account on the morning of Aug 11, $49.83 to $74.75 each' },
  { wallets: '79', tie: 'Same exit', detail: 'Sent $2,988.90 to one address inside 98 seconds on Sep 22' },
];

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: 'What does it cost?',
    a: 'The first check is free: one page with how many wallets on your list are linked, and the clearest groups. The full check has one fixed price, agreed before we start and paid when it is delivered. Never a cut of the payout. No account, no subscription.',
  },
  {
    q: 'What do you need from us?',
    a: 'The name of the project, or the payout list. No keys, no wallet connection, no code in your app. We only read the public blockchain record.',
  },
  {
    q: 'What if nothing is linked?',
    a: `Then that is what we tell you. It was the answer at ${STRAIGHT} of the ${READ.length} projects we read in December. The first check costs you nothing either way.`,
  },
  {
    q: 'Will you write about us?',
    a: "No. We don't publish or sell your project's name, your list or what we find. The results go only to you. The companies whose tools we use are on the privacy page, linked at the bottom. The investigations on this site are separate: we picked those projects ourselves, from public data.",
  },
  {
    q: 'Who runs this?',
    a: `One person, Marley. Write to ${CONTACT_EMAIL} or to @chainwardai on X. The privacy page, linked at the bottom, says what is kept and who else handles it.`,
  },
  {
    q: 'Is this a sybil check?',
    a: 'Yes. A sybil is one person using many wallets to collect more than one share. We check who first funded each wallet. Where the record allows it, we also look for the same moments and the same place the money ends up.',
  },
  {
    q: 'Does a link prove it is one person?',
    a: 'No. Teams, families and services fund wallets too. You get a list to review, with the transactions next to every group, not an automatic ban list. This is on-chain analysis, not compliance advice.',
  },
  {
    q: 'Which chains?',
    a: "Base and BNB Chain. On another one? Write it next to the project's name, and we will tell you if we can read it.",
  },
];

// The thread, section by section. Each one starts where the one before it ended.
const T_GIVE: Knot[] = [[0.5, 0], [0.47, 0.5], [0.5, 1]];
const T_GIVE_NARROW: Knot[] = [[0.5, 0], [0.97, 0.05], [0.97, 1]];
const T_OFTEN: Knot[] = [[0.5, 0], [0.98, 0.13], [0.98, 0.91], [0.5, 1]];
const T_OFTEN_NARROW: Knot[] = [[0.97, 0], [0.97, 1]];
const T_TELLS: Knot[] = [[0.5, 0], [0.8, 0.075], [0.585, 0.2], [0.43, 0.44], [0.59, 0.7], [0.5, 0.92], [0.52, 1]];
const T_TELLS_NARROW: Knot[] = [[0.97, 0], [0.97, 0.36], [0.03, 0.44], [0.03, 0.68], [0.97, 0.76], [0.97, 1]];
const T_ASKED: Knot[] = [[0.52, 0], [0.985, 0.1], [0.985, 0.8], [-0.02, 1]];
const T_ASKED_NARROW: Knot[] = [[0.97, 0], [0.97, 0.9], [-0.04, 1]];

/** The free check used to sit at the end of this page, and links to /#check are still out there. */
const OLD_CHECK_LINK = "if(location.hash==='#check')location.replace('/check')";

export default function HomePage() {
  return (
    <PressShell tone="night">
      <script dangerouslySetInnerHTML={{ __html: OLD_CHECK_LINK }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <main>
        {/* The three-second message: some of the people you are paying are the same person. */}
        <section className="hero" aria-label="For reward programs">
          <div className="press-wrap hero-copy">
            <Masthead links={NAV} />
            <h1 className="hero-title press-display">How many of your winners are the same person?</h1>
            <p className="hero-sub">
              Paying out an airdrop, points or contest prizes?{' '}
              <span className="hero-what">
                We run a sybil check on your list before the money goes out: which wallets are linked, and the
                transactions that tie them together.{' '}
              </span>
              At one project,{' '}
              <strong>
                <Link href="/screen#sample">18,862 of the 19,900 wallets were paying each other.</Link>
              </strong>
            </p>
            <AskForm placement="hero" />
          </div>
          <div className="press-wrap hero-next">
            <ol className="hero-steps" aria-label="What happens next">
              <li>You name the project.</li>
              <li>We read its payouts on the blockchain, or ask for the list.</li>
              <li>You see which wallets are linked.</li>
            </ol>
            <p className="hero-note">
              The first check is free. We don&apos;t publish your project&apos;s name, your list or what we find. Rather
              write?{' '}
              <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>{CONTACT_EMAIL}</a>. Only one wallet?{' '}
              <Link href="/check">Check it here</Link>.
            </p>
          </div>
          <div className="hero-film">
            <Film name="queue" priority />
            <Torch />
          </div>
        </section>

        <Ring>
          <article className="ring-step">
            <div className="ring-in">
              <h2 className="press-display">
                <span>From the side, it&apos;s a queue.</span> <span>From above, it&apos;s a circle.</span>
              </h2>
              <p>
                A pays B. B pays C. C pays A. Each one looks like a busy customer, and each payment earns the reward.
              </p>
              <table className="ring-loop">
                <caption>One real loop, Sep 14</caption>
                <tbody>
                  {LOOP.map((l) => (
                    <tr key={l.time}>
                      <th scope="row">{l.time}</th>
                      <td>
                        {l.from} pays {l.to}
                      </td>
                      <td>{l.paid}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="ring-step">
            <div className="ring-in">
              <h2 className="ring-number press-display">19,900</h2>
              <p>
                wallets took part in one project&apos;s rewards. 483,738 paid jobs. $25.4 million moved. From the outside, a hit.
              </p>
            </div>
          </article>
          <article className="ring-step">
            <div className="ring-in">
              <h2 className="ring-number ring-number--red press-display">18,862</h2>
              <p>of them were paying each other. 99% of the fees came from money going round in circles.</p>
            </div>
          </article>
          <article className="ring-step ring-step--last">
            <div className="ring-in">
              <h2 className="ring-number press-display">488</h2>
              <p>
                looked like ordinary users. In the last 30 days they paid $2.12 in fees. All of them together.
              </p>
              <p className="ring-source">
                <Link href={TERMIX}>Read the TermiX investigation</Link>
                <span>Addresses, not people. July 3 to September 29, 2026.</span>
              </p>
            </div>
          </article>
        </Ring>

        {/* What that reader is left wanting: the same page about their own list. */}
        <section className="give" aria-label="What you send and what you get">
          <Thread knots={T_GIVE} narrow={T_GIVE_NARROW} />
          <div className="press-wrap give-grid">
            <div className="give-copy">
              <h2 className="press-display">
                <span>Send the list.</span> <span>Get a page like this.</span>
              </h2>
              <dl>
                <dt>You send</dt>
                <dd>Your project&apos;s name, or the payout list: one wallet per line.</dd>
                <dt>You get, within 48 hours of the list</dt>
                <dd>
                  <b>Free the first time:</b> one page you can forward. How many wallets are linked, the clearest groups,
                  and what to do about them.
                </dd>
                <dd>
                  <b>The full check, if you want it:</b> every wallet with its group, the transactions behind each link,
                  and anyone on the US sanctions list.
                </dd>
              </dl>
              <AskLink className="give-go">Get a free check</AskLink>
            </div>
            <div className="give-proof">
              <Still name="wall" />
              <figure className="sheet">
                <p className="sheet-answer press-display">
                  <strong>18,862</strong> of 19,900 wallets were paying each other.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Wallets</th>
                      <th scope="col">What ties them together</th>
                    </tr>
                  </thead>
                  <tbody>
                    {GROUPS.map((g) => (
                      <tr key={g.wallets}>
                        <td>{g.wallets}</td>
                        <td>
                          <b>{g.tie}</b>
                          {g.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="sheet-do">
                  <b>What to do</b> Hold the wallets linked by a transfer. Look through the ones linked by timing. Pay the
                  rest.
                </p>
                <figcaption>
                  From our <Link href={TERMIX}>published investigation</Link>.{' '}
                  <Link href="/screen#sample">See the whole page</Link>.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Was that one project, or is it common? Everything we read in December, the clean ones too. */}
        <section className="often" aria-label="How often it happens">
          <Thread knots={T_OFTEN} narrow={T_OFTEN_NARROW} />
          <div className="press-wrap">
            <h2 className="press-display">
              <span>That was one project.</span> <span>In December we read {READ.length} more.</span>
            </h2>
            <Queues />
            <div className="often-read">
              <p className="often-tied">
                <b>{CIRCLED}</b> <strong>had linked wallets on the list.</strong>{' '}
                <span>
                  Some of the rewards were going to wallets that look like one person, or to the same money going round.
                </span>
              </p>
              <p>
                <b>{STRAIGHT}</b> <strong>came back with nothing.</strong>{' '}
                <span>We tested those too, and found nothing we would stand behind.</span>
              </p>
              <p className="often-note">
                We picked them ourselves, so this is not a survey. We don&apos;t name them.
              </p>
            </div>
          </div>
        </section>

        {/* How linked wallets show: three measured facts from the same investigation. */}
        <section className="tells" aria-label="How they give themselves away">
          <Thread knots={T_TELLS} narrow={T_TELLS_NARROW} />
          <h2 className="tells-title press-display">Three ways they give themselves away</h2>
          <div className="tell">
            <div className="tell-pic tell-pic--puppet">
              <Still name="puppet" />
            </div>
            <div className="tell-copy">
              <h3 className="press-display">One hand</h3>
              <p>
                <strong>680 wallets</strong> made the same move: one deposit in from the same account, then money out to
                exactly four new wallets each.
              </p>
            </div>
          </div>
          <div className="tell tell--flip">
            <div className="tell-pic">
              <Film name="crowd" wide height={704} />
            </div>
            <div className="tell-copy">
              <h3 className="press-display">One moment</h3>
              <p>
                <strong>8,748 wallets</strong> got their first paid job within ten minutes of signing up, half of them
                within 49 seconds. Ordinary users typically waited more than two hours.
              </p>
            </div>
          </div>
          <div className="tell">
            <div className="tell-pic tell-pic--money">
              <Still name="money" />
            </div>
            <div className="tell-copy">
              <h3 className="press-display">One pocket</h3>
              <p>
                <strong>79 wallets</strong> sent money to the same address inside 98 seconds. For most of them it was the
                last they had.
              </p>
            </div>
          </div>
        </section>

        <section className="asked" aria-label="Before you ask">
          <Thread knots={T_ASKED} narrow={T_ASKED_NARROW} />
          <div className="press-wrap asked-grid">
            <div>
              <h2 className="press-display">Before you ask</h2>
              <OnTheRecord />
            </div>
            <div className="asked-list">
              {QUESTIONS.map((item, i) => (
                <details key={item.q} open={i === 0}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="ask" className="close" aria-label="Ask for a free first check">
          <Cut>
            <h2 className="press-display">Cut it before payday.</h2>
            <p className="close-sub">
              A payout on a blockchain can&apos;t be called back. Find out who is on the list first. The first check is
              free.
            </p>
          </Cut>
        </section>
      </main>

      <Follow />
      <div className="press-wrap">
        <Colophon />
      </div>
    </PressShell>
  );
}

/** A picture of the series: decoration, the words beside it say the same thing. */
function Still({ name }: { name: 'puppet' | 'money' | 'wall' }) {
  return (
    <img
      className="still"
      src={`/story/${name}.webp`}
      srcSet={`/story/${name}-960.webp 960w, /story/${name}.webp 1792w`}
      sizes="(max-width: 860px) 100vw, 60vw"
      width={1792}
      height={1008}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
