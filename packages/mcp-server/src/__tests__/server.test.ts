import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server.js';
import { VERSION } from '../version.js';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));

// `initialize` said 0.3.0 while npm had 0.3.1, and the registry entry named a third version.
describe('versions', () => {
  it('package.json, server.json and the server itself agree', () => {
    const registry = json('server.json');
    assert.equal(json('package.json').version, VERSION);
    assert.equal(registry.version, VERSION);
    assert.deepEqual(registry.packages.map((p: { version: string }) => p.version), [VERSION]);
  });
});

describe('what a client sees before calling anything', () => {
  it('gets instructions, and every tool has a title and says whether it only reads', async () => {
    const server = createServer({ baseUrl: 'https://api.test' });
    const client = new Client({ name: 'test', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(b), client.connect(a)]);
    try {
      assert.equal(client.getServerVersion()?.version, VERSION);
      assert.match(client.getInstructions() ?? '', /check_counterparty.*a sign, not proof.*chainward\.ai\/#ask/s);
      const { tools } = await client.listTools();
      for (const tool of tools) assert.ok(tool.title && tool.annotations, tool.name);
      // A fresh check files a public report, so it is the one tool that isn't read-only.
      assert.deepEqual(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name), ['check_counterparty']);
    } finally {
      await client.close();
    }
  });
});
