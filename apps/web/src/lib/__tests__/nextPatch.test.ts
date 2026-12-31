import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// Next ships its own copy of React. The one in Next 15.5 has a bug: when the last
// pieces of a long page arrive while React is starting up, it can lose its place,
// throw the finished page away and draw it again (error 418). Nobody sees it, but it
// is an error and work done twice, on about 1 load in 50 of /reports.
// patches/next@15.5.29.patch carries the fix from newer React.
//
// If this fails after a Next update: the new version has neither the fix nor our
// patch. Next 16.5 has it built in, and then the patch can go.
describe('the React inside Next', () => {
  const react = readFileSync(
    createRequire(import.meta.url).resolve(
      'next/dist/compiled/react-dom/cjs/react-dom-client.production.js',
    ),
    'utf8',
  );

  it('goes back to the right place when it picks up an element it had paused on', () => {
    const start = react.indexOf('function replaySuspendedUnitOfWork(');
    expect(start).toBeGreaterThan(-1);
    const replay = react.slice(start, react.indexOf('\nfunction ', start + 1));
    expect(replay).toContain('=== hydrationParentFiber');
    expect(replay).toMatch(/nextHydratableInstance = \w+\.stateNode/);
  });
});
