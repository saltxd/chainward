import { ObservatoryService } from '@chainward/observatory';
import { getDb } from './db.js';
import { getRedis } from './redis.js';

let service: ObservatoryService | null = null;

/** One per process: it holds what is being computed right now, so requests for the same page share one computation. */
export function getObservatory(): ObservatoryService {
  if (!service) service = new ObservatoryService(getDb(), getRedis());
  return service;
}
