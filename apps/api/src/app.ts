import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { health } from './routes/health.js';
import { auth } from './routes/auth.js';
import { agents } from './routes/agents.js';
import { webhooks } from './routes/webhooks.js';
import { stats } from './routes/stats.js';
import { txRoutes } from './routes/transactions.js';
import { balances } from './routes/balances.js';
import { gas } from './routes/gas.js';
import { alerts } from './routes/alerts.js';
import { apiKeysRoute } from './routes/apiKeys.js';
import { wallets } from './routes/wallets.js';
import { publicAgents } from './routes/publicAgents.js';
import { publicDecodes } from './routes/publicDecodes.js';
import { risk } from './routes/risk.js';
import { observatory } from './routes/observatory.js';
import { digest } from './routes/digest.js';
import { payments } from './routes/payments.js';
import { brief } from './routes/brief.js';
import { screenLooks } from './routes/screenLooks.js';
import { screenRequests } from './routes/screenRequests.js';
import { telemetry } from './routes/telemetry.js';
import { x402Board } from './routes/x402Board.js';
import { setAndEarnBoard } from './routes/setAndEarnBoard.js';
import { paid, requireKnownSlug } from './routes/paid.js';
import { nearAuthorize } from './routes/nearAuthorize.js';
import { handleError } from './middleware/errorHandler.js';
import { rateLimit } from './middleware/rateLimit.js';
import { canaryBlockCheck, canaryDecoy, DECOY_PATHS, routeNotFound } from './middleware/canary.js';
import { x402InFlightLock } from './middleware/x402InFlight.js';
import { x402NoteChargedGoneClient } from './middleware/x402ClientGone.js';
import { x402PaymentLog } from './middleware/x402PaymentLog.js';
import { isDraining } from './lib/drain.js';
import { logger } from './lib/logger.js';
import { apiHomePage, x402DiscoveryDocument, x402OpenApiDocument, x402PublicUrl } from './lib/x402.js';
import { walletPaid, walletV1 } from './routes/walletLookup.js';
import { parsePaidTokenInput, tokenCheck, tokenReport } from './routes/tokenCheck.js';
import {
  checkPaidInput,
  parseCounterpartyInput,
  parseDatasetAddress,
  parseHireInput,
  parseSanctionsAddress,
  parseSellerInput,
} from './lib/paidInput.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createServer as createMcpServer } from 'chainward-mcp-server/server';

export interface AppOptions {
  /** Origins allowed to make credentialed cross-origin requests. */
  corsOrigins: string[];
  /** The x402 payment middleware, or null when no receiving address is configured. */
  x402Check: MiddlewareHandler | null;
}

/** The API's Hono app: every middleware and route, with no server, env or process hooks. */
const INDEX402_VERIFY_HASH = '9ed1abee6b118a2073cf0ffc377486c2ef20dc86e12c5ac125a9dd64eae18183';
// x402-list.com listing-update ownership proof (one line per issued token; public by design).
const X402LIST_TOKENS = [
  'x402list-verify-uDXyA03gPZK-Op9QDLyA6u0zuakvq4DckwYTY-c-imY',
  // 2026-10-20 update: the rug check and the other paid routes.
  'x402list-verify-0HgDpL961ImJaGy-Epqb7XTII5rr7UCZ7vo1RgaY4po',
];

export function createApp({ corsOrigins, x402Check }: AppOptions): Hono {
  const app = new Hono();

  // Liveness probes — registered before any middleware so they cannot be blocked
  // by auth, body parsing, rate limiting, or DB/Redis stalls.
  //   /livez       → in-cluster Kubernetes probes (not exposed via ingress)
  //   /api/livez   → external prober (cw-sentinel hits this via api.chainward.ai)
  // /api/health remains as a deeper "is the stack healthy" check for richer
  // monitoring, but it does DB+Redis pings so it can be slow when the DB pool
  // is contended — wrong semantics for binary up/down alerting.
  const livezHandler = (c: import('hono').Context) => c.text('ok');
  app.get('/livez', livezHandler);
  app.get('/api/livez', livezHandler);

  // Global middleware. No allowHeaders list: the preflight reflects what the
  // browser asks for, which is how chainward.ai's pay-with-wallet sends
  // PAYMENT-SIGNATURE. It can only read the x402 headers exposed here.
  app.use(
    '*',
    cors({
      origin: corsOrigins,
      credentials: true,
      exposeHeaders: ['PAYMENT-REQUIRED', 'PAYMENT-RESPONSE', 'X-PAYMENT-RESPONSE'],
    }),
  );

  // Security headers
  app.use('*', async (c, next) => {
    await next();
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  });

  // Error handler
  app.onError(handleError);

  // Request body size limit (1MB)
  app.use('*', bodyLimit({ maxSize: 1024 * 1024 }));

  // An IP a decoy route blocked gets the unknown-route 404 for 24 h, before the
  // rate limiter spends anything on it (middleware/canary.ts).
  app.use('*', canaryBlockCheck);

  // Rate limiting on API routes (100 req/min per client)
  app.use('/api/*', rateLimit({ max: 100, windowSec: 60, prefix: 'rl:api' }));

  // Canary decoys: routes no client calls. Each answers 404 and records the hit
  // in the background (log, count, block the IP, alert on valid credentials).
  for (const path of DECOY_PATHS) app.all(path, canaryDecoy(path));

  // Request-timing log for hot read paths so we can spot backend slowdowns
  // (e.g. /base showing blank for 15s on mobile). Logs only when the route
  // takes >100ms to keep noise down.
  app.use('/api/observatory/*', async (c, next) => {
    const start = Date.now();
    await next();
    const dur = Date.now() - start;
    if (dur > 100) {
      logger.info(
        { path: c.req.path, status: c.res.status, durationMs: dur },
        'observatory slow response',
      );
    }
  });
  app.use('/api/observatory', async (c, next) => {
    const start = Date.now();
    await next();
    const dur = Date.now() - start;
    if (dur > 100) {
      logger.info(
        { path: c.req.path, status: c.res.status, durationMs: dur },
        'observatory slow response',
      );
    }
  });

  // Paid counterparty check (x402). Must run before the /api/risk routes.
  // The payment middleware matches its routes as 'GET …', but Hono also runs GET
  // handlers for HEAD, so a HEAD request ran the paid handler for free. Paid paths
  // answer GET only.
  const paidGetOnly: MiddlewareHandler = async (c, next) => {
    if (c.req.method !== 'GET') {
      c.header('Allow', 'GET');
      return c.json({ success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET' } }, 405);
    }
    await next();
  };
  // Each path is mounted once, with the route's own input check ahead of the
  // payment middleware, so bad input gets a 400 rather than a 402 to sign.
  // ('/x402/*' also matched the bare '/x402', so a paid GET /api/risk/x402?address=
  // ran the payment middleware twice: the inner run settled, the outer one tried
  // to settle the same payment again.)
  if (x402Check) {
    const paidPaths: Array<[string, MiddlewareHandler]> = [
      ['/api/risk/x402', checkPaidInput((c) => parseCounterpartyInput(c.req.query('address'), c.req.query('chain')))],
      ['/api/risk/x402/:address', checkPaidInput((c) => parseCounterpartyInput(c.req.param('address'), c.req.query('chain')))],
      ['/api/risk/seller-demand', checkPaidInput((c) => parseSellerInput(c.req.query('address'), c.req.query('chain')))],
      ['/api/risk/hires', checkPaidInput((c) => parseHireInput(c.req.query('agent'), c.req.query('chain')))],
      ['/api/risk/sanctions', checkPaidInput((c) => parseSanctionsAddress(c.req.query('address')))],
      ['/api/risk/counterparty', checkPaidInput((c) => parseCounterpartyInput(c.req.query('address'), c.req.query('chain')))],
      ['/api/risk/ofac', checkPaidInput((c) => parseSanctionsAddress(c.req.query('address')))],
      ['/api/risk/wallet', checkPaidInput((c) => parseCounterpartyInput(c.req.query('address'), c.req.query('chain')))],
      // The rug check also refuses an address that is not a token (400 NOT_A_TOKEN) here.
      ['/api/risk/rugcheck', checkPaidInput(parsePaidTokenInput)],
      ['/api/risk/token', checkPaidInput(parsePaidTokenInput)],
      ['/api/paid/:slug/file', checkPaidInput((c) => requireKnownSlug(c.req.param('slug')))],
      [
        '/api/paid/:slug/check',
        checkPaidInput(async (c) => {
          await requireKnownSlug(c.req.param('slug'));
          parseDatasetAddress(c.req.query('address'));
        }),
      ],
    ];
    for (const [path, checkInput] of paidPaths) {
      // One log line per request that carries a payment header (x402 v1 or v2), whatever answers it.
      app.use(path, x402PaymentLog(path));
      app.use(path, paidGetOnly);
      app.use(path, checkInput);
      // Logs a settlement whose buyer had disconnected before the answer was sent.
      app.use(path, x402NoteChargedGoneClient);
      app.use(path, x402PublicUrl);
      // One request per signed payment at a time: the payment middleware settles
      // only after the handler, so concurrent copies of one payment all ran it.
      app.use(path, x402InFlightLock);
      app.use(path, x402Check);
    }
  }

  app.get('/', (c) => {
    c.header('Cache-Control', 'public, max-age=300');
    return c.html(apiHomePage());
  });
  app.get('/.well-known/x402', (c) => c.json(x402DiscoveryDocument()));
  // The same document under the name some indexers ask for first.
  app.get('/.well-known/x402.json', (c) => c.json(x402DiscoveryDocument()));
  // 402index.io domain claim for api.chainward.ai (public hash; the token that edits
  // our listings is in chainward-secrets as INDEX402_VERIFICATION_TOKEN).
  app.get('/.well-known/402index-verify.txt', (c) => c.text(INDEX402_VERIFY_HASH));
  app.get('/.well-known/x402list.txt', (c) => c.text(`${X402LIST_TOKENS.join('\n')}\n`));

  // The MCP server over Streamable HTTP, stateless: a fresh server and transport
  // per request, JSON answers. Agent marketplaces probe an agent's MCP endpoint
  // before listing it (Dolphin), and MCP clients can add it by URL. Its tools
  // read the public API, like the npm package does, answered in-process as the
  // caller: over the public internet every hosted user counted as this server's
  // one IP and shared its 8 fresh checks an hour.
  // Its tools count against the caller's 100 a minute above; handshakes and tool lists only
  // here, with room for the many people who share a web assistant's address.
  app.use('/mcp', rateLimit({ max: 300, windowSec: 60, prefix: 'rl:mcp' }));
  app.all('/mcp', async (c) => {
    // People tap this address in a message or a post. Only a browser asks for a page.
    if (c.req.method === 'GET' && c.req.header('accept')?.includes('text/html')) {
      c.header('Vary', 'Accept', { append: true });
      c.header('Cache-Control', 'no-store');
      return c.redirect('https://chainward.ai/mcp');
    }
    // Stateless: no stream to open with GET, no session to end with DELETE. An empty
    // stream here made clients reconnect to it.
    if (c.req.method !== 'POST') {
      c.header('Allow', 'POST');
      return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: use POST' }, id: null }, 405);
    }
    const caller = new Headers();
    for (const name of ['cf-connecting-ip', 'x-forwarded-for']) {
      const value = c.req.header(name);
      if (value) caller.set(name, value);
    }
    const server = createMcpServer({
      stopWaiting: isDraining,
      fetch: async (url, init) => {
        const request = new Request(url, init);
        caller.forEach((value, name) => request.headers.set(name, value));
        return app.fetch(request, c.env);
      },
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      void transport.close();
      void server.close();
    }
  });
  app.get('/openapi.json', (c) => c.json(x402OpenApiDocument()));

  // Routes
  app.route('/api/health', health);
  app.route('/api/auth', auth);
  app.route('/api/agents', agents);
  app.route('/api/webhooks', webhooks);
  app.route('/api/stats', stats);
  app.route('/api/transactions', txRoutes);
  app.route('/api/balances', balances);
  app.route('/api/gas', gas);
  app.route('/api/alerts', alerts);
  app.route('/api/keys', apiKeysRoute);
  app.route('/api/wallets', wallets);
  app.route('/api/public/agents', publicAgents);
  app.route('/api/public/decodes', publicDecodes);
  // Before /api/risk, so its /:param routes never see /wallet, /rugcheck, /token or /token-report.
  app.route('/api/risk/wallet', walletPaid);
  app.route('/api/risk/rugcheck', tokenCheck);
  app.route('/api/risk/token', tokenCheck);
  // The rug check, free for people on chainward.ai (not a paid path).
  app.route('/api/risk/token-report', tokenReport);
  app.route('/api/risk', risk);
  app.route('/api/observatory', observatory);
  app.route('/api/digest', digest);
  app.route('/api/payments', payments);
  app.route('/api/brief', brief);
  app.route('/api/screen/requests', screenRequests);
  app.route('/api/screen/looks', screenLooks);
  app.route('/api/telemetry', telemetry);
  app.route('/api/x402', x402Board);
  app.route('/api/set-and-earn', setAndEarnBoard);
  app.route('/api/paid', paid);
  // The NEAR payment guard's signed verdict. Free, unlisted, 503 until its key is set.
  app.route('/api/near', nearAuthorize);
  app.route('/v1', walletV1);

  // 404 handler (the decoys and the block answer with the same one)
  app.notFound(routeNotFound);

  return app;
}
