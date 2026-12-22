/**
 * Home has one job: get a person with a rewards budget to send us their program.
 * The only sale so far came from someone who saw one extreme number about a
 * payout, so the page shows one before it explains anything.
 *
 * It tells the story with one picture and one red thread: a queue of identical
 * men waiting to be paid (hero), the same queue from above, a circle, which
 * breaks into the 19,900 wallets of a published investigation (Ring), how linked
 * wallets give themselves away, what a program sends and gets, the people the
 * money was for, the usual questions, and the form at the end of the thread.
 * The free tools and the archive follow for everyone else.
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
  PressDateline,
  Colophon,
  BriefCtaLink,
  OnTheRecord,
  type MastLink,
} from '@/components/press';
import { getAllDecodes } from '@/lib/decodes';
import { watchWalletHref } from '@/lib/watch';
import { HOME_DESCRIPTION, HOME_OG_IMAGE, HOME_TITLE, SITE_DESCRIPTION, SITE_URL } from '@/lib/siteCopy';
import { CheckForm } from './_check/check-form';
import { RecentlyChecked } from './_check/recently-checked';
import { AskForm } from './_home/ask-form';
import { CONTACT_EMAIL } from './_home/ask';
import { Cut } from './_home/cut';
import { Film, Torch } from './_home/film';
import { Ring } from './_home/ring';
import { Thread, type Knot } from './_home/thread';
import './_home/home.css';

// The home page owns the site's canonical URL; the root layout sets none, so
// other pages don't inherit it.
export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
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
  themeColor: '#0b0a09',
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
  { href: '/decodes', label: 'Findings' },
  { href: '/reports', label: 'Reports', hideOnMobile: true },
  { href: '/base', label: 'Observatory', hideOnMobile: true },
  { href: '/#check', label: 'Check a wallet' },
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
    a: 'The first check is free. After that each list is quoted by the size of the payout, and you pay when it is delivered. No account, no subscription.',
  },
  {
    q: 'What do you need from us?',
    a: 'The name of the program, or the payout list. No keys, no wallet connection, no code in your app. We only read the public blockchain record.',
  },
  {
    q: 'Will you publish what you find?',
    a: "No. We don't publish or share your list. The results go only to you.",
  },
  {
    q: 'Does a link prove it is one person?',
    a: 'No. Teams, families and services fund wallets too. You get a list to review, with the transactions next to every group, not an automatic ban list. This is on-chain analysis, not compliance advice.',
  },
  {
    q: 'Which chains?',
    a: 'Base and BNB Chain. On another one? Put it in the form, and we will tell you if we can read it.',
  },
];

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

// The thread, section by section. Each one starts where the one before it ended.
const T_TELLS: Knot[] = [[0.5, 0], [0.8, 0.075], [0.585, 0.2], [0.43, 0.44], [0.59, 0.7], [0.5, 0.92], [0.52, 1]];
const T_TELLS_NARROW: Knot[] = [[0.5, 0], [0.97, 0.03], [0.97, 0.36], [0.03, 0.44], [0.03, 0.68], [0.97, 0.76], [0.97, 1]];
const T_GIVE: Knot[] = [[0.52, 0], [0.47, 0.5], [0.985, 1]];
const T_GIVE_NARROW: Knot[] = [[0.97, 0], [0.97, 1]];
const T_ASKED: Knot[] = [[0.985, 0], [0.985, 0.74], [-0.02, 1]];
const T_ASKED_NARROW: Knot[] = [[0.97, 0], [0.97, 0.7], [-0.04, 1]];

/** "Oct 22": the day a finding was published, short enough to read at a glance. */
function shortDate(dateStr: string): string {
  const d = new Date(dateStr);
  return `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`;
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ chain?: string | string[] }>;
}) {
  const featuredDecodes = getAllDecodes().slice(0, 3);
  // `/?chain=bsc` preselects the chain toggle.
  const { chain } = await searchParams;
  const initialChain = Array.isArray(chain) ? chain[0] : chain;

  return (
    <PressShell tone="night">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* The three-second message: some of the people you are paying are the same person. */}
      <section className="hero" aria-label="For reward programs">
        <div className="press-wrap hero-copy">
          <Masthead links={NAV} />
          <h1 className="hero-title press-display">How many of your winners are the same person?</h1>
          <p className="hero-sub">
            Paying out points, an airdrop or trading rewards? Before the money goes out, we find the wallets that
            are linked and show you the transactions that tie them together.
          </p>
          <AskForm placement="hero" />
          <p className="hero-note">
            The first check is free. Nothing you send is published.{' '}
            <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>Rather write? {CONTACT_EMAIL}</a>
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
                    <td>{l.time}</td>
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
              wallets took part in one points program. 483,738 jobs. $25.4 million moved. From the outside, a hit.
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
              <strong>8,748 wallets</strong> were hired within ten minutes of signing up, half of them within 49
              seconds. Ordinary users typically waited more than two hours.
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

      <section className="give" aria-label="What you send and what you get">
        <Thread knots={T_GIVE} narrow={T_GIVE_NARROW} />
        <div className="press-wrap give-grid">
          <div className="give-copy">
            <h2 className="press-display">Send the list. Get back the groups.</h2>
            <dl>
              <dt>You send</dt>
              <dd>Your program&apos;s name, or the payout list: one wallet per line.</dd>
              <dt>You get, within 48 hours of the list</dt>
              <dd>Every group of linked wallets, with the transactions that tie each group together.</dd>
              <dd>Any wallet on the US sanctions list.</dd>
              <dd>One page you can forward: how many wallets, how many groups, which to look at first.</dd>
            </dl>
          </div>
          <div className="give-proof">
            <Still name="wall" />
            <figure className="sheet">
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
              <figcaption>
                An example, with three groups from our <Link href={TERMIX}>published investigation</Link>.
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className="real" aria-label="Who the money was for">
        <Still name="people" />
        <div className="press-wrap">
          <h2 className="press-display">This is who the money was for.</h2>
          <p>Take out the copies, and a fixed pool goes further for everyone who is really there.</p>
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

      {/* For everyone who isn't paying a list: the free tools and the archive. */}
      <div className="press-wrap also">
        <section id="check" className="also-check" aria-label="Free check">
          <div>
            <h2 className="press-display">About to buy a token or pay a wallet? Paste the address first.</h2>
            <p>
              Free, and back in about a minute. For a wallet, we answer Pay or Hold, with the reason. For a Base token,
              the{' '}
              <Link href="/rugcheck" className="press-link">
                rug check
              </Link>{' '}
              shows who launched it and whether they dumped it. We only read the public blockchain record, and every
              answer links to it.
            </p>
          </div>
          <CheckForm initialChain={initialChain} />
        </section>

        <section className="also-latest" aria-label="Latest findings">
          <div className="also-head">
            <h2 className="press-display">Latest findings</h2>
            <Link href="/decodes" className="press-link">
              All findings →
            </Link>
          </div>
          <ol className="filings">
            {featuredDecodes.map((d) => (
              <li key={d.slug}>
                <Link href={`/decodes/${d.slug}`}>
                  <time className="mono" dateTime={d.date}>
                    {shortDate(d.date)}
                  </time>
                  <span>
                    <b className="press-display">{d.title}</b>
                    {d.subtitle && <span className="filings-sub">{d.subtitle}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <div className="also-doors">
          <section aria-label="For platforms">
            <h2 className="press-display">Run a launchpad, a wallet or a trading bot?</h2>
            <p>
              Warn your users before they buy. A free first check of your last week of launches: which launch wallets
              dumped, and which launch dozens of tokens a day. If it helps, get it as a daily feed or through our API.
              Quoted per platform, paid on delivery.
            </p>
            <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`} className="press-link">
              Ask for a free first check →
            </a>
          </section>
          <section aria-label="Intel Brief">
            <h2 className="press-display">Need one wallet taken apart?</h2>
            <p>
              The Intel Brief is the full investigation of a single wallet: where the money goes, and each public claim
              checked against what the chain shows. Delivered privately within 48 hours.
            </p>
            <BriefCtaLink placement="landing-line" className="press-link">
              Commission a brief →
            </BriefCtaLink>
          </section>
        </div>

        <section className="also-read" aria-label="How to read a report">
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
        <section className="also-recent" aria-label="Recent wallet checks">
          <RecentlyChecked />
          <div className="also-links">
            <Link href="/reports" className="press-link">
              The public record →
            </Link>
            {/* Signed-out visitors go through /login and come back to the form. */}
            <a href={watchWalletHref()} className="press-link">
              Run an agent? Watch it free →
            </a>
          </div>
        </section>
      </div>

      <PressDateline />
      <div className="press-wrap">
        <Colophon />
      </div>
    </PressShell>
  );
}

/** A picture of the series: decoration, the words beside it say the same thing. */
function Still({ name }: { name: 'puppet' | 'money' | 'wall' | 'people' }) {
  return (
    <img
      className="still"
      src={`/story/${name}.webp`}
      srcSet={`/story/${name}-960.webp 960w, /story/${name}.webp 1792w`}
      sizes={name === 'people' ? '(max-width: 860px) 860px, 100vw' : '(max-width: 860px) 100vw, 60vw'}
      width={1792}
      height={1008}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
