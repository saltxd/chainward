import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProvenanceLine } from '../_components';

describe('ProvenanceLine', () => {
  it('renders nothing for reports filed before provenance was recorded', () => {
    expect(renderToStaticMarkup(<ProvenanceLine provenance={undefined} />)).toBe('');
  });

  // Reports filed with no node of ours configured were marked 'sentinel' too, and the page called it our own node.
  it('never claims our own node', () => {
    const line = (data_source: 'sentinel' | 'fallback' | 'public', chain?: string) =>
      renderToStaticMarkup(<ProvenanceLine provenance={{ data_source, head_lag_seconds: 4 }} chain={chain} />);
    expect(line('sentinel')).toContain('Read from a Base RPC · 4s behind head');
    expect(line('fallback')).toContain('Read from a public Base RPC');
    expect(line('public')).toContain('Read from a public Base RPC');
    expect(line('public', 'bsc')).toContain('Read from a public BNB Chain RPC');
    for (const source of ['sentinel', 'fallback', 'public'] as const) expect(line(source)).not.toMatch(/our|own/);
  });
});
