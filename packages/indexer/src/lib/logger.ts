import pino from 'pino';
import { getEnv } from '../config.js';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  // A Redis error carries the refused command with its arguments: somebody's wallets, or a contact.
  redact: ['err.command.args'],
  transport:
    getEnv().NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
  base: { service: 'chainward-indexer' },
});
