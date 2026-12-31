import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// The masthead, dateline and footer note read the session and the node; not this test's subject.
vi.mock('@/components/press', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/press')>()),
  PressShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Masthead: () => null,
  Colophon: () => null,
}));
vi.mock('@/components/press/NodeClaim', () => ({ NodeClaim: () => null, NodeSyncNote: () => null }));
vi.mock('@/components/press/PressDateline', () => ({ PressDateline: () => null }));

import { Colophon } from '@/components/press/Colophon';
import PrivacyPage from '../page';

const plain = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');

describe('privacy page', () => {
  const text = plain(renderToStaticMarkup(<PrivacyPage />));

  it('says who runs the site and how to have data deleted', () => {
    expect(text).toContain('ChainWard is run by one person, Marley.');
    expect(text).toContain('hello@chainward.ai');
    expect(text).toContain('we will delete what we hold about you');
  });

  // The two things a visitor would not expect, so they must not go missing.
  it('says that single address checks are public and names who else handles a list', () => {
    expect(text).toContain('The result is public.');
    for (const name of ['Apple', 'Discord', 'Alchemy', 'Anthropic', 'Cloudflare', 'Umami']) expect(text).toContain(name);
  });

  // The page once said "no other copy" while the API had begun to keep one.
  it('says what the API keeps of a request, and for how long', () => {
    const store = readFileSync(join(process.cwd(), '../api/src/lib/screenRequestStore.ts'), 'utf8');
    expect(store).toContain("interval '1 year'");
    expect(text).toContain('We also keep a copy in our own database for a year');
    expect(text).not.toContain('no other copy');
  });

  // Backups are not cleaned when something is deleted, so the page must not say a copy goes away.
  it('says that a copy stays in the backup', () => {
    expect(text).toContain('A copy stays in our own backup.');
    expect(text).not.toMatch(/for a while/);
  });

  // An assistant's list goes through our server, unlike one sent by email.
  it('says what happens to a list an AI assistant sends, and for how long', () => {
    const look = readFileSync(join(process.cwd(), '../../packages/decode/src/payout-look.ts'), 'utf8');
    const queue = readFileSync(join(process.cwd(), '../api/src/lib/queue.ts'), 'utf8');
    expect(look).toContain('LOOK_KEPT_SEC = 86_400');
    expect(queue).toMatch(/payoutLook: .*removeOnComplete: true, removeOnFail: true/);
    expect(text).toContain('The list is deleted once it is read, and the answer after a day. A copy can stay in our own backup.');
  });

  it('has no unfilled placeholder', () => {
    expect(text).not.toMatch(/\[\[|TODO|TBD/);
  });
});

describe('footer', () => {
  it('names who runs the site and links to the privacy page', () => {
    const html = renderToStaticMarkup(<Colophon />);
    expect(plain(html)).toContain('Run by Marley, one person.');
    expect(html).toContain('href="/privacy"');
  });
});
