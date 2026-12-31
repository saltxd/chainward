import pino from 'pino';
import { expect, it, vi } from 'vitest';

vi.mock('../../config.js', () => ({ getEnv: () => ({ NODE_ENV: 'test' }) }));

import { logger } from '../logger.js';

it("doesn't log what a refused Redis command was about to store", () => {
  const lines: string[] = [];
  Object.assign(logger, { [pino.symbols.streamSym]: { write: (line: string) => lines.push(line) } });
  const err = Object.assign(new Error('OOM command not allowed'), { command: { name: 'set', args: ['payout-look:1', '0xabc'] } });

  logger.error({ err }, 'Payout look failed');

  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('"name":"set"');
  expect(lines[0]).not.toContain('0xabc');
});
