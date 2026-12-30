import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/components/press', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/press')>();
  return {
    ...actual,
    PressShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Colophon: () => null,
    BriefOffer: () => null,
    FreeTools: () => null,
  };
});

import DecodePage, { generateMetadata } from '../decodes/[slug]/page';
import { metadata as indexMetadata } from '../decodes/page';
import { getAllDecodes, getDecodeBySlug, searchDescription } from '@/lib/decodes';

const feed = { 'application/rss+xml': [{ url: 'https://chainward.ai/decodes/feed.xml', title: 'ChainWard Findings' }] };

// A decode with a plain summary, so the snippet and the social cards differ.
const slug = getAllDecodes().find((d) => d.plain?.trim())!.slug;
const params = Promise.resolve({ slug });

describe('decode page metadata', () => {
  it('uses the plain summary for search and leaves the social cards on the subtitle', async () => {
    const { meta } = getDecodeBySlug(slug)!;
    const md = await generateMetadata({ params });
    expect(md.description).toBe(searchDescription(meta));
    expect(md.description).not.toBe(meta.subtitle);
    expect(md.openGraph?.description).toBe(meta.subtitle);
    expect(md.twitter?.description).toBe(meta.subtitle);
    expect(md.openGraph?.title).toBe(meta.title);
  });

  it('keeps the canonical and advertises the feed', async () => {
    const md = await generateMetadata({ params });
    expect(md.alternates).toEqual({ canonical: `https://chainward.ai/decodes/${slug}`, types: feed });
    expect(indexMetadata.alternates).toEqual({ canonical: 'https://chainward.ai/decodes', types: feed });
  });

  it('renders Article structured data', async () => {
    const html = renderToStaticMarkup(await DecodePage({ params }));
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    expect(json).toBeTruthy();
    const ld = JSON.parse(json!);
    expect(ld['@type']).toBe('Article');
    expect(ld.mainEntityOfPage).toBe(`https://chainward.ai/decodes/${slug}`);
    expect(ld.image).toMatch(new RegExp(`^https://chainward\\.ai/(api/)?decodes/${slug}/(og(\\.png)?|linked-wallets\\.png)$`));
  });

  // Nearly every reader who comes from a search lands on an article, and the form is at its end.
  it('keeps the free first check in reach, in the header and at the end', async () => {
    const html = renderToStaticMarkup(await DecodePage({ params }));
    expect(html).toMatch(/<header class="ph-mast ph-mast--ask">[\s\S]*<a class="ph-ask" href="#list-ask">Get a free check<\/a>[\s\S]*<\/header>/);
    expect(html).toContain('id="list-ask"');
    expect(html).toContain('Paying out a list? <span>We check the first one free.</span>');
  });

  it('shares the drawing where a finding has one, and shows it before the text', async () => {
    const drawn = Promise.resolve({ slug: 'termix-on-chain' });
    const md = await generateMetadata({ params: drawn });
    expect(md.twitter?.images).toEqual(['https://chainward.ai/decodes/termix-on-chain/linked-wallets.png']);
    const html = renderToStaticMarkup(await DecodePage({ params: drawn }));
    expect(html.indexOf('In plain English')).toBeLessThan(html.indexOf('id="linked-wallets"'));
    expect(html.indexOf('id="linked-wallets"')).toBeLessThan(html.indexOf('class="decode-prose"'));
  });

  // One test each: all of them in one ran out of time on a busy CI machine.
  it.each(getAllDecodes().map((d) => [d.slug, Boolean(d.plain?.trim())] as const))('still renders %s, plain English box: %s', async (s, plain) => {
    const html = renderToStaticMarkup(await DecodePage({ params: Promise.resolve({ slug: s }) }));
    expect(html).toContain('class="decode-prose"');
    expect(html.includes('In plain English')).toBe(plain);
  });
});
