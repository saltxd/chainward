#!/usr/bin/env node
import { createServer } from './server.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';

const TRANSPORT = (process.env.CHAINWARD_MCP_TRANSPORT ?? 'stdio').toLowerCase();
const PORT = Number(process.env.PORT ?? 3300);
const BASE_URL = process.env.CHAINWARD_API_URL ?? 'https://api.chainward.ai';
const API_KEY = process.env.CHAINWARD_API_KEY;

async function runStdio() {
  const server = createServer({ baseUrl: BASE_URL, apiKey: API_KEY });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`chainward-mcp: ready (stdio) — api=${BASE_URL}\n`);
}

async function runHttp() {
  const httpServer = createHttpServer(async (req: IncomingMessage, res: ServerResponse) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    // Stateless: there is no stream to open with GET and no session to end with DELETE.
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: use POST' }, id: null }));
      return;
    }
    // A server and transport per request. One transport for the whole process took a
    // single client: the next one, or the same one reconnecting, got "Server already initialized".
    const server = createServer({ baseUrl: BASE_URL, apiKey: API_KEY });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      // The transport reads the body itself and answers malformed JSON with a JSON-RPC error.
      await transport.handleRequest(req, res);
    } catch (err) {
      process.stderr.write(`chainward-mcp: request error: ${(err as Error).message}\n`);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal' }));
      }
    }
  });

  httpServer.listen(PORT, () => {
    process.stderr.write(`chainward-mcp: ready (http) — listening on :${PORT}, api=${BASE_URL}\n`);
  });
}

const runner = TRANSPORT === 'http' ? runHttp : runStdio;
runner().catch((err) => {
  process.stderr.write(`chainward-mcp: fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
