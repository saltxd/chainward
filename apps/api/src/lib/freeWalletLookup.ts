import type { Context } from 'hono';
import { AppError } from '../middleware/errorHandler.js';
import { budget } from '../middleware/rateLimit.js';
import { WalletLookupService, type WalletLookupResult } from '../services/walletLookupService.js';
import { getRedis } from './redis.js';

/**
 * Lookups nobody pays for that miss the cache, for everybody together. The limits per caller
 * don't bound the total, and the site itself runs on the same provider plan: this many are
 * about 9 of its 30 million units a month.
 */
export const FREE_LOOKUPS_PER_DAY = 1_000;
/** One caller's share, so that a single script can't use up everybody's day. */
export const FREE_LOOKUPS_PER_CALLER = 100;
const DAY = 86_400;
const perCaller = budget({ max: FREE_LOOKUPS_PER_CALLER, windowSec: DAY, prefix: 'bud:wallet-lookup' });
const everyone = budget({ max: FREE_LOOKUPS_PER_DAY, windowSec: DAY, prefix: 'bud:wallet-lookup-day', scope: 'global' });

async function spendLookup(c: Context): Promise<void> {
  const giveBack = await perCaller.spend(c);
  try {
    await everyone.spend(c);
  } catch (err) {
    await giveBack();
    throw err;
  }
}

/** A wallet lookup for a free answer, or null when today's are used up, the caller's or everybody's. */
export async function freeWalletLookup(c: Context, address: string): Promise<WalletLookupResult | null> {
  let usedUp = false;
  const spend = () =>
    spendLookup(c).catch((err: unknown) => {
      usedUp = err instanceof AppError && err.statusCode === 429;
      throw err;
    });
  try {
    return await new WalletLookupService(getRedis()).lookup(address, spend);
  } catch (err) {
    if (usedUp) return null;
    throw err;
  }
}
