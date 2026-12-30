import { existsSync } from 'fs';
import { join } from 'path';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { PressShell, Masthead, Colophon, FreeTools } from '@/components/press';
import { ListAsk } from '@/components/press/ListAsk';
import { AskButton } from '@/app/_home/follow';
import { getCase } from '@/cases';
import { CheckedAt } from '@/components/evidence/ChainBadge';
import { LinkedWallets } from '@/components/evidence/LinkedWallets';
import { MoneyFlow } from '@/components/evidence/MoneyFlow';
import { Twins } from '@/components/evidence/Twins';
import { WalletChip, type WalletChipProps } from '@/components/evidence/WalletChip';
import { addressBook } from '@/lib/addressBook';
import { CHIP_TAG, rehypeChips } from '@/lib/rehypeChips';
import {
  DECODES_FEED_TYPES,
  articleJsonLd,
  getAllDecodes,
  getDecodeBySlug,
  jsonLdScript,
  plainCallout,
  searchDescription,
} from '@/lib/decodes';
import { publicLinkPrefetch } from '@/lib/walletRoutes';

/** The linked-wallets drawing as a picture (scripts/cases/build-share-images.py): the best card a finding can have. */
const diagramImage = (slug: string) => `/decodes/${slug}/linked-wallets.png`;

// Some scrapers (notably X/Twitter) reliably fetch static OG assets but
// silently fail on the next/og dynamic Edge route. If a decode has a
// pre-rendered og.png in public/decodes/<slug>/, prefer it.
function resolveOgImageUrl(slug: string): string {
  if (existsSync(join(process.cwd(), 'public', diagramImage(slug)))) return `https://chainward.ai${diagramImage(slug)}`;
  const staticOgPath = join(process.cwd(), 'public', 'decodes', slug, 'og.png');
  if (existsSync(staticOgPath)) {
    return `https://chainward.ai/decodes/${slug}/og.png`;
  }
  return `https://chainward.ai/api/decodes/${slug}/og`;
}

// Chips stand in for addresses in the text; the tag is ours, so the renderer's types don't know it.
const CHIPS = {
  [CHIP_TAG]: ({ value, kind, chain, href, digits }: WalletChipProps) => <WalletChip value={value} kind={kind} chain={chain} href={href} digits={digits} />,
};

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return getAllDecodes().map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const decode = getDecodeBySlug(slug);
  if (!decode) return {};

  const { meta } = decode;
  const ogImageUrl = resolveOgImageUrl(slug);

  return {
    title: meta.seoTitle ?? meta.title,
    description: searchDescription(meta),
    alternates: { canonical: `https://chainward.ai/decodes/${slug}`, types: DECODES_FEED_TYPES },
    openGraph: {
      title: meta.title,
      description: meta.subtitle,
      url: `https://chainward.ai/decodes/${slug}`,
      type: 'article',
      publishedTime: meta.date,
      images: [{ url: ogImageUrl, width: 1200, height: 675 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: meta.title,
      description: meta.subtitle,
      images: [ogImageUrl],
    },
  };
}

function formatEditorialDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatIsoDate(dateStr: string): string {
  return new Date(dateStr).toISOString().slice(0, 10);
}

export default async function DecodePage({ params }: PageProps) {
  const { slug } = await params;
  const decode = getDecodeBySlug(slug);
  if (!decode) notFound();

  const { meta, content } = decode;
  const plain = plainCallout(meta);
  const file = getCase(slug);
  const jsonLd = jsonLdScript(articleJsonLd(meta, slug, resolveOgImageUrl(slug)));

  return (
    <PressShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <div className="press-wrap">
        <Masthead ask="#list-ask" />

        <article className="da">
          <div className="da-top">
            <header className="da-header press-measure">
              <h1 className="da-title press-display">{meta.title}</h1>
              {meta.subtitle && <p className="da-sub">{meta.subtitle}</p>}
              <p className="da-byline">
                By ChainWard, <time dateTime={formatIsoDate(meta.date)}>{formatEditorialDate(meta.date)}</time>. Checked
                against the chain.
              </p>
              {file && <CheckedAt checks={file.checks} />}
            </header>

            {plain && (
              <aside className="da-plain press-measure" aria-label="In plain English">
                <span className="da-plain-label">In plain English</span>
                <p className="da-plain-text">{plain.text}</p>
                <Link href={plain.href} prefetch={publicLinkPrefetch(plain.href)} className="da-plain-cta">
                  {plain.cta}
                </Link>
                {/* The readers we want most run a payout; the form is at the end of a long page. */}
                {!/^\/(screen)?$/.test(plain.href) && (
                  <a href="#list-ask" className="da-plain-cta">
                    Paying out to a list? Check it free →
                  </a>
                )}
              </aside>
            )}
          </div>

          {file && (
            <div className="da-case">
              <LinkedWallets file={file} image={existsSync(join(process.cwd(), 'public', diagramImage(slug))) ? diagramImage(slug) : undefined} />
              <MoneyFlow file={file} />
              <Twins file={file} />
              <p className="da-mid">
                Would you want to know this before you pay a list?{' '}
                <AskButton placement="decode" className="da-mid-go">
                  We check the first one free
                </AskButton>
              </p>
            </div>
          )}

          <div className="da-body press-measure">
            <div className="decode-prose">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeChips(addressBook(content, meta.chain))]}
                components={{
                  ...CHIPS,
                  table: ({ node: _node, ...props }) => (
                    <div className="decode-table-scroll">
                      <table {...props} />
                    </div>
                  ),
                }}
              >
                {content}
              </ReactMarkdown>
            </div>
          </div>

          {/* The reader who finished a decode is the warmest lead we get. */}
          <div className="da-offer press-measure">
            <ListAsk slug={slug} />
            <FreeTools list={false} />
          </div>

          <footer className="da-footer press-measure">
            <Link href="/decodes" className="press-link">
              ← All findings
            </Link>
          </footer>
        </article>

        <Colophon />
      </div>

      <style>{`
        .da { padding-top: 40px; }
        .da-top {
          display: grid;
          gap: 30px 64px;
          margin-bottom: 52px;
          padding-bottom: 34px;
          border-bottom: 1px solid var(--rule-strong);
        }
        .da-header .checked { margin-top: 14px; }
        @media (min-width: 1000px) {
          .da-top { grid-template-columns: minmax(0, 1fr) 372px; }
          .da-top > .da-plain { align-self: start; margin-top: 22px; }
        }
        .da-case {
          display: grid;
          gap: 84px;
          margin-bottom: 76px;
          padding-bottom: 60px;
          border-bottom: 1px solid var(--rule-strong);
        }
        .da-case > * { min-width: 0; }
        .da-mid {
          margin: -20px 0 0;
          color: var(--ink-soft);
          font-size: 21px;
          line-height: 1.4;
        }
        .da-mid-go {
          color: var(--ink);
          text-decoration: underline;
          text-decoration-color: var(--thread);
          text-underline-offset: 5px;
        }
        .da-title {
          margin: 16px 0 0;
          font-size: clamp(30px, 5vw, 52px);
          line-height: 1.08;
          letter-spacing: -0.01em;
        }
        .da-sub {
          margin: 18px 0 0;
          font-family: var(--font-display), Georgia, serif;
          font-style: italic;
          font-size: clamp(20px, 3vw, 27px);
          line-height: 1.3;
          color: var(--ink-soft);
        }
        .da-byline {
          margin: 20px 0 0;
          color: var(--ink-faint);
          font-size: 16px;
        }
        .da-plain {
          margin: 0;
          padding: 20px 22px;
          border: 1px solid var(--rule-strong);
          background: var(--paper-2);
        }
        .da-plain-label {
          display: block;
          font-family: var(--font-text);
          font-size: 15px;
          color: var(--ink-faint);
        }
        .da-plain-text {
          margin: 8px 0 14px;
          font-size: 20px;
          line-height: 1.45;
          color: var(--ink);
        }
        .da-plain-cta {
          display: inline-block;
          margin-right: 26px;
          font-family: var(--font-text);
          font-size: 16px;
          color: var(--oxblood);
          text-decoration: underline;
          text-underline-offset: 3px;
        }
        .da-offer {
          margin-top: 56px;
        }
        .da-footer {
          margin-top: 40px;
          padding-top: 22px;
          border-top: 1px solid var(--rule);
          display: flex;
          justify-content: space-between;
          gap: 20px;
          flex-wrap: wrap;
        }
      `}</style>
    </PressShell>
  );
}
