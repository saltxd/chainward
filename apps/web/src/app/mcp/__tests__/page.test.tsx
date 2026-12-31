import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// The masthead and the colophon read the session; not this test's subject.
vi.mock('@/components/press', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/press')>()),
  PressShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Masthead: () => null,
  Colophon: () => null,
}));

import McpPage from '../page';

const SERVER = 'https://api.chainward.ai/mcp';

describe('mcp page', () => {
  const html = renderToStaticMarkup(<McpPage />);
  const link = (label: string) => new URL(new RegExp(`href="([^"]+)"[^>]*>${label}<`).exec(html)![1]!.replaceAll('&amp;', '&'));

  it.each([
    ['Add to Claude', '/customize/connectors'],
    ['Add for a Claude team', '/admin-settings/connectors'],
  ])('"%s" opens Claude with our name and address filled in', (label, path) => {
    const { origin, pathname, searchParams } = link(label);
    expect(origin + pathname).toBe(`https://claude.ai${path}`);
    expect(Object.fromEntries(searchParams)).toEqual({ modal: 'add-custom-connector', connectorName: 'ChainWard', connectorUrl: SERVER });
  });

  it('gives the address for every other assistant, as something to copy and not to open', () => {
    expect(html).toContain(`>${SERVER}<`);
    expect(html).not.toContain(`href="${SERVER}"`);
  });
});
