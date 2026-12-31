import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../MastheadAccount', () => ({ MastheadAccount: () => null }));

import { Masthead } from '../Masthead';

const button = /<a[^>]*class="ph-ask"[^>]*>Get a free check<\/a>/g;

describe('Masthead', () => {
  it('has the one action on every page, leading to the form on /screen', () => {
    const html = renderToStaticMarkup(<Masthead />);
    expect(html.match(button)).toHaveLength(1);
    expect(html).toContain('href="/screen#ask"');
    expect(html).toContain('ph-mast--ask');
  });

  it('leads to the form on the page when there is one', () => {
    const html = renderToStaticMarkup(<Masthead ask="#list-ask" />);
    expect(html.match(button)).toHaveLength(1);
    expect(html).toContain('href="#list-ask"');
    expect(html).not.toContain('/screen#ask');
  });

  it('leaves the action to the page where the page has its own', () => {
    const html = renderToStaticMarkup(<Masthead plain />);
    expect(html).not.toMatch(button);
    expect(html).not.toContain('ph-mast--ask');
    expect(html).toContain('href="/decodes"');
  });
});
