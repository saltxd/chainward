import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getAllDecodes } from '@/lib/decodes';
import { RecentFindings } from '../Proof';

const text = renderToStaticMarkup(<RecentFindings />).replace(/<[^>]+>/g, '');

// The count is a public claim, so it has to be the articles a reader can open, each once.
describe('recent findings', () => {
  it('counts every published finding once', () => {
    const all = getAllDecodes();
    const dirs = readdirSync(join(process.cwd(), '../../deliverables'), { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(new Set(all.map((d) => d.slug)).size).toBe(all.length);
    expect(all.length).toBeLessThanOrEqual(dirs.length);
    expect(text).toContain(`${all.length} findings published`);
  });

  // Some older findings cite dashboards and balances and link no transaction.
  it('does not say that every finding comes with its transactions', () => {
    expect(text).not.toMatch(/each with its transactions/i);
  });
});
