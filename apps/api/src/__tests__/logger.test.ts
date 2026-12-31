import pino from 'pino';
import { expect, it } from 'vitest';
import { logger } from '../lib/logger.js';

it("doesn't log what a refused Redis command was about to store", () => {
  const lines: string[] = [];
  Object.assign(logger, { [pino.symbols.streamSym]: { write: (line: string) => lines.push(line) } });
  const err = Object.assign(new Error('OOM command not allowed'), { command: { name: 'set', args: ['some-key', 'somebody@example.com'] } });

  logger.error({ err }, 'Unhandled error');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('"name":"set"');
  expect(lines[0]).not.toContain('somebody@example.com');
});
