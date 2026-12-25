import { createDb, type Database } from '@chainward/db';
import { getEnv } from '../config.js';
import { traceQuery } from './tracing.js';

let _db: Database | null = null;

export function getDb(): Database {
  if (!_db) {
    _db = createDb(getEnv().DATABASE_URL, getEnv().TRACING_ENDPOINT ? traceQuery : undefined);
  }
  return _db;
}
