import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

import DocsPage from '@/app/docs/page';
import McpPage from '@/app/mcp/page';
import { ASKED_OF_ASSISTANTS, NOT_FOR, STRANGERS_WORDS } from '../NotFor';

const plain = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const file = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const RULES = [...NOT_FOR, `${ASKED_OF_ASSISTANTS} hello@chainward.ai.`];

describe('what ChainWard is not for', () => {
  const places = {
    '/mcp': plain(renderToStaticMarkup(<McpPage />)),
    '/docs': plain(renderToStaticMarkup(<DocsPage />)),
    'llms.txt': file('public/llms.txt'),
    'the MCP README': file('../../packages/mcp-server/README.md'),
  };

  it.each(Object.entries(places))('stands in %s, in the same words', (_place, text) => {
    expect(text).toContain('What it is not for');
    for (const rule of RULES) expect(text).toContain(rule);
  });

  it.each(['/docs', 'llms.txt'] as const)('%s tells whoever feeds our answers to an AI whose words the names are', (place) => {
    expect(places[place]).toContain(STRANGERS_WORDS);
  });

  // Other people's assistants are not ours to promise anything about.
  it('promises nothing for an assistant, and says who is welcome', () => {
    const all = [...RULES, file('../../packages/mcp-server/src/rules.ts')].join(' ');
    expect(all).not.toMatch(/assistants (will )?refuse|can't be misused|—/);
    expect(all).toMatch(/we can't promise/);
    for (const who of ['Research', 'reporting', 'compliance work', 'why your own wallet was flagged', 'explaining linked wallets']) expect(NOT_FOR.join(' ')).toContain(who);
  });
});
