import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/components/press', () => ({
  PressShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Masthead: () => null,
  Colophon: () => null,
}));

import { getCase } from '@/cases';
import { getAllDecodes } from '@/lib/decodes';
import DecodesPage from '../page';

const html = renderToStaticMarkup(<DecodesPage />);

describe('the list of findings', () => {
  it('opens with a finding drawn from its own payments, and links to it', () => {
    const drawn = getCase('termix-on-chain')!;
    const [, block = ''] = html.split('class="dx-drawn"');
    expect(html).toMatch(/<a[^>]*class="dx-drawn"[^>]*href="\/decodes\/termix-on-chain"/);
    expect(block).toContain(drawn.linked.verdict);
    expect(block.split('</a>')[0]).toContain('lw-svg--wide');
  });

  it('shows the drawing of every other finding that has one, once', () => {
    const others = getAllDecodes().filter((d) => d.slug !== 'termix-on-chain' && getCase(d.slug));
    expect(others.length).toBeGreaterThan(0);
    expect(html.match(/class="dx-filing-fig"/g)).toHaveLength(others.length);
  });

  it('lists every finding', () => {
    for (const d of getAllDecodes()) expect(html).toContain(`href="/decodes/${d.slug}"`);
  });
});
