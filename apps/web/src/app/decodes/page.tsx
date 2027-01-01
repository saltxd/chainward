import type { Metadata } from 'next';
import Link from 'next/link';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { ListAsk } from '@/components/press/ListAsk';
import { Drawing } from '@/components/evidence/LinkedWallets';
import { getCase } from '@/cases';
import { DECODES_DESCRIPTION, DECODES_FEED_TYPES, getAllDecodes } from '@/lib/decodes';
import { HOME_OG_IMAGE } from '@/lib/siteCopy';

export const metadata: Metadata = {
  title: 'Findings: investigations on the blockchain',
  description: DECODES_DESCRIPTION,
  alternates: { canonical: 'https://chainward.ai/decodes', types: DECODES_FEED_TYPES },
  openGraph: {
    title: 'Findings | ChainWard',
    description: DECODES_DESCRIPTION,
    url: 'https://chainward.ai/decodes',
    type: 'website',
    images: [HOME_OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Findings | ChainWard',
    description: DECODES_DESCRIPTION,
    images: [HOME_OG_IMAGE.url],
  },
};

/** The finding whose drawing opens the page: every dot on it is a wallet, every line a payment. */
const DRAWN_FIRST = 'termix-on-chain';

function formatIsoDate(dateStr: string): string {
  return new Date(dateStr).toISOString().slice(0, 10);
}

function formatDay(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}

export default function DecodesPage() {
  const decodes = getAllDecodes();
  const first = decodes.find((d) => d.slug === DRAWN_FIRST);
  const drawn = first && getCase(first.slug);

  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead ask="#list-ask" />

        <section className="page-head">
          <h1 className="page-title press-display">
            Findings
          </h1>
          <p className="page-lede">
            We follow the money, check the claims, and write down what the chain
            shows. Most findings give the transactions, so you can check them. We pick
            these ourselves, from public data. A payout check we are asked for is never
            published.
          </p>
          {decodes.length > 0 && (
            <p className="dx-count">
              <b>{decodes.length}</b> published, the latest on {formatDay(decodes[0]!.date)}.
            </p>
          )}
        </section>

        {first && drawn && (
          <Link href={`/decodes/${first.slug}`} className="dx-drawn">
            <span className="dx-drawn-text">
              <strong className="press-display">{drawn.linked.verdict}</strong>
              <span>
                {drawn.linked.who}, one of the groups in {first.title.split(' ')[0]}&apos;s job market. Every dot is a
                wallet and every red line is a payment you can open.
              </span>
            </span>
            <span className="dx-drawn-fig" aria-hidden="true">
              <Drawing file={drawn} shape="wide" label="" />
              <Drawing file={drawn} shape="tall" label="" />
            </span>
          </Link>
        )}

        {decodes.length === 0 ? (
          <div className="dx-empty">No decodes filed yet.</div>
        ) : (
          <ol className="dx-list">
            {decodes.map((decode, i) => {
              const file = decode.slug === DRAWN_FIRST ? null : getCase(decode.slug);
              return (
                <li key={decode.slug} className="dx-filing">
                  <Link href={`/decodes/${decode.slug}`} className={file ? 'dx-filing-link dx-filing-link--fig' : 'dx-filing-link'}>
                    <div className="dx-filing-meta">
                      <span className="dx-filing-no">
                        {decodes.length - i}
                      </span>
                      <time className="dx-filing-date" dateTime={decode.date}>
                        {formatIsoDate(decode.date)}
                      </time>
                    </div>
                    <div className="dx-filing-body">
                      <h2 className="dx-filing-title press-display">{decode.title}</h2>
                      {decode.subtitle && (
                        <p className="dx-filing-sub">{decode.subtitle}</p>
                      )}
                    </div>
                    {file && (
                      <span className="dx-filing-fig" aria-hidden="true">
                        <Drawing file={file} shape="wide" label="" piece />
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ol>
        )}

        <div className="dx-ask press-measure">
          <ListAsk recent={false} />
        </div>

        <Colophon />
      </div>

      <style>{`
        .dx-count {
          margin: 18px 0 0;
          color: var(--ink-faint);
          font-size: 17px;
        }
        .dx-count b { color: var(--ink); font-weight: 600; }
        .dx-ask { margin-top: 72px; }
        .dx-drawn {
          display: grid;
          gap: 26px;
          margin-bottom: 56px;
          padding: 30px 0 0;
          border-top: 1px solid var(--rule-strong);
          color: inherit;
          text-decoration: none;
        }
        .dx-drawn-text { display: grid; gap: 10px; color: var(--ink-soft); font-size: 18px; line-height: 1.5; }
        .dx-drawn-text > span { max-width: 34em; }
        .dx-drawn strong { max-width: 19em; color: var(--ink); font-size: clamp(26px, 3.6vw, 40px); font-weight: 500; line-height: 1.08; }
        .dx-drawn:hover strong { color: var(--oxblood); }
        .dx-drawn-fig { display: block; container: ev / inline-size; }
        /* The numbers belong to the steps on the finding itself. */
        .press .dx-drawn .lw-no { display: none; }
        .dx-filing-fig { display: none; }
        @media (min-width: 1000px) {
          .dx-filing-link.dx-filing-link--fig { grid-template-columns: 150px 1fr 300px; }
          .dx-filing-fig { display: block; align-self: center; }
          .press .dx-filing-fig .lw-svg { display: block; }
        }
        .dx-list {
          list-style: none;
          margin: 0;
          padding: 0;
          border-top: 1px solid var(--rule-strong);
        }
        .dx-filing {
          border-bottom: 1px solid var(--rule);
        }
        .dx-filing-link {
          display: grid;
          grid-template-columns: 150px 1fr;
          gap: 32px;
          padding: 30px 0;
          text-decoration: none;
          color: inherit;
        }
        .dx-filing-meta {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding-top: 6px;
        }
        .dx-filing-no {
          font-size: 15px;
          color: var(--oxblood);
        }
        .dx-filing-date {
          font-size: 15px;
          color: var(--ink-faint);

        }
        .dx-filing-title {
          margin: 0;
          font-size: clamp(26px, 3.6vw, 40px);
          line-height: 1.03;
          transition: color 0.15s;
        }
        .dx-filing-link:hover .dx-filing-title { color: var(--oxblood); }
        .dx-filing-sub {
          margin: 12px 0 0;
          font-family: var(--font-text);
          font-size: 19px;
          line-height: 1.4;
          color: var(--ink-soft);
          max-width: 640px;
        }
        .dx-empty {
          padding: 48px 0;
          font-family: var(--font-text);
          font-size: 16px;
          color: var(--ink-faint);
        }
        @media (max-width: 640px) {
          .dx-filing-link { grid-template-columns: 1fr; gap: 12px; }
          .dx-filing-meta { flex-direction: row; gap: 16px; padding-top: 0; }
        }
      `}</style>
    </PressShell>
  );
}
