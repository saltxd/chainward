import type { Context } from 'hono';
import { AppError } from '../middleware/errorHandler.js';

/** The JSON body of a request. A body that isn't JSON is the caller's mistake: 400, not a 500. */
export async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch (err) {
    if (err instanceof SyntaxError) throw new AppError(400, 'INVALID_JSON', 'The request body must be valid JSON');
    throw err;
  }
}
