import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Loaded } from '../loaded';

const show = (from: { data: number[] | null; loading: boolean; error: string | null }) =>
  renderToStaticMarkup(
    <Loaded from={{ ...from, refetch: () => {} }} empty={<p>Nothing moved.</p>}>
      {(data) => <p>{data.join(' and ')}</p>}
    </Loaded>,
  );

describe('Loaded', () => {
  it('says there is nothing only when the answer was nothing', () => {
    expect(show({ data: [], loading: false, error: null })).toContain('Nothing moved.');
    for (const from of [
      { data: null, loading: true, error: null },
      { data: null, loading: false, error: 'busy' },
      { data: [], loading: true, error: null },
      { data: [], loading: false, error: 'busy' },
    ]) {
      expect(show(from), JSON.stringify(from)).not.toContain('Nothing moved.');
    }
  });

  it('offers to try again when a part did not load', () => {
    const html = show({ data: null, loading: false, error: 'busy' });
    expect(html).toContain('This part did not load.');
    expect(html).toContain('Try again');
  });

  it('keeps showing what it has while it asks again', () => {
    expect(show({ data: [1, 2], loading: true, error: null })).toContain('1 and 2');
  });

  // Taking only `data` from useApi turns "it failed" into "there is nothing".
  it('no signed-in page falls back to an empty list on its own', () => {
    const dir = join(import.meta.dirname, '../../../app/(dashboard)');
    const pages = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('page.tsx'));
    expect(pages.length).toBeGreaterThanOrEqual(6);
    for (const page of pages) expect(readFileSync(join(dir, page), 'utf8'), page).not.toMatch(/=\{\w+ \?\? \[\]\}/);
  });
});
