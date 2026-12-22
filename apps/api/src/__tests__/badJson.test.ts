import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readJson } from '../lib/readJson.js';
import { handleError } from '../middleware/errorHandler.js';

// POST /api/agents, /api/alerts, /api/keys and /api/payments/verify read the body with
// c.req.json(), so a body that wasn't JSON answered 500 INTERNAL_ERROR.
const app = new Hono();
app.onError(handleError);
app.post('/', async (c) => c.json(z.object({ name: z.string() }).parse(await readJson(c))));

const post = (body?: string) => app.request('/', { method: 'POST', body });

describe('a request body the caller got wrong', () => {
  it.each([['not JSON', 'nope'], ['cut off', '{"name":'], ['empty', undefined]])('%s answers 400 INVALID_JSON', async (_what, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: { code: 'INVALID_JSON', message: 'The request body must be valid JSON' } });
  });

  it('names the first bad field in the message, for clients that show only the message', async () => {
    const res = await post('{}');
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as { error: { code: string; message: string } };
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toMatch(/^Invalid name: /);
  });
});
