import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../..');

describe('pnpm payout:screen --help', () => {
  // The live site shares the key.
  it('gives a default speed that leaves room for the live site, and a lower one for long lists', () => {
    const help = execFileSync(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'scripts/payout-screen.ts'), '--help'], { encoding: 'utf8' });
    expect(help).toContain('lookups a second (default 2)');
    expect(help).toMatch(/--rate 1 for a list of more than about 500 wallets/);
  }, 30_000);
});
