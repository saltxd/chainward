import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

// Some x402 indexers ask for /.well-known/x402.json and give up on a 404.
describe('GET /.well-known/x402.json', () => {
  it('answers with the same document as /.well-known/x402', async () => {
    const app = createApp({ corsOrigins: ['https://chainward.ai'], x402Check: null });
    const [plain, json] = await Promise.all([app.request('/.well-known/x402'), app.request('/.well-known/x402.json')]);
    expect(json.status).toBe(200);
    expect(json.headers.get('content-type')).toMatch(/application\/json/);
    const doc = await json.json();
    expect(doc).toEqual(await plain.json());
    expect(doc.resources.length).toBeGreaterThan(0);
  });
});
