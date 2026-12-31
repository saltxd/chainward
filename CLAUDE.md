# ChainWard

Onchain agent monitoring SaaS. Tracks transactions, balances, and gas for AI agents on Base. Alerts via Discord/Telegram/webhook.

## Quick Reference

- **Stack:** Turborepo monorepo, pnpm workspaces, TypeScript everywhere
- **API:** Hono (Node 22, port 8000) — `apps/api/`
- **Web:** Next.js 15, Tailwind CSS v4 — `apps/web/`
- **DB:** TimescaleDB (PostgreSQL + hypertables) via Drizzle ORM — `packages/db/`
- **Queue:** BullMQ + Redis — `packages/indexer/`
- **Auth:** SIWE (Sign In With Ethereum) + JWT in HTTP-only cookies
- **Wallet UI:** RainbowKit v2 + wagmi v2
- **Shared types/utils:** `packages/common/`
- **Intelligence:** `packages/intelligence/` (gitignored data) + `packages/intelligence-loader/` (public types/loader)
- **SDK:** `packages/sdk/` — TypeScript client, Bearer auth via `ag_` keys
- **CLI:** `packages/cli/` — `chainward` command (login, status, agents, txs, alerts, watch)
- **elizaOS Plugin:** `packages/elizaos-plugin/` — 6 actions, auto-registration on init

## Commands

```bash
pnpm install          # Install dependencies
pnpm lint             # ESLint over the whole monorepo (one flat config at the root)
pnpm lint:fix         # ...and auto-fix what's mechanical
pnpm typecheck        # Typecheck every workspace package
pnpm build            # Build all packages
pnpm dev              # Dev servers (api + web)
```

**Lint config is monorepo-wide, not per-package.** `eslint.config.mjs` at the root
is the only one — individual packages have no `lint` script and no local config.
It is deliberately type-*unaware* (`pnpm typecheck` already runs tsc everywhere),
so lint's job is the class of defect the compiler misses: dead code, unused
symbols, `case`-block scope leaks. `no-explicit-any` is a **warning** (78 open,
mostly raw-`sql` row casts) — errors fail CI, warnings don't.

## Deployment

Kubernetes cluster `citadel-talos` (Talos Linux; moved off K3s on 2026-12-19), namespace `chainward`, **managed by Flux** (`saltxd/homelab-k3s`, `apps/chainward/helmrelease.yaml`) since 2026-10-11.

**Every `kubectl`, `flux` and `helm` command needs `--kubeconfig ~/.kube/citadel-talos.yaml`** (scripts: `KUBECONFIG=~/.kube/citadel-talos.yaml`). The old K3s cluster was deleted on 2026-12-21, so there is no parked copy to fall back to. `deploy/rotate-alchemy-key.sh` and `deploy/deploy.sh --migrate-only` refuse a cluster where the api has no ready pod.

To ship, push to `main`:

1. CI "Build & Push" runs lint, typecheck, tests, a secret scan and an image smoke boot, then builds all five images (api, web, indexer, acp-decoder, migrate) into GHCR
2. Its `bump` job commits the new tag into `homelab-k3s`
3. Flux upgrades the release: the chart's pre-upgrade hook runs pending migrations, then api, web, indexer and acp-decoder roll

**Never roll images by hand** (`deploy/deploy.sh` without flags, `kubectl set image`): Flux drift detection reverts it. Verify a deploy by the live image tag (`kubectl --kubeconfig ~/.kube/citadel-talos.yaml -n chainward get deploy web -o jsonpath='{..image}'`, or `/api/health`), not by CI going green. Only one CI run waits per branch: a newer push cancels the pending one, and the bump deploys the branch head. Rollback = revert the bump commit in `homelab-k3s`. `./deploy/deploy.sh --migrate-only` still works for an emergency out-of-band migration.

**DB migrations:** Add new `.sql` files to `packages/db/src/migrations/` with numeric prefix (e.g., `0007_description.sql`). The migration runner (`deploy/run-migrations.sh`, run by the chart's pre-upgrade hook with `psql -f`, no wrapping transaction) applies them in order and tracks completion in `schema_migrations`. Use `IF NOT EXISTS` / `IF EXISTS` for idempotency.

**Every image ships together** through the bump, so api, web and indexer can't drift apart. The indexer must stay in sync with the DB schema: a stale indexer crashes on missing columns.

## Architecture

```
Alchemy webhook → API /api/webhooks/alchemy → BullMQ (base-tx-process)
  → baseIndexer worker: parse tx, insert to DB, push to alert-evaluate queue
  → alertEvaluator worker: check alert configs, fire if triggered
  → alertDelivery worker: send to Discord/Telegram/webhook
```

Balance snapshots taken on agent registration + periodic polling.

## Provider Abstraction

RPC and webhook functionality is abstracted behind provider interfaces:

- **Interfaces:** `ChainDataProvider` + `WebhookProvider` in `packages/common/src/providers/types.ts`
- **Factory:** `apps/api/src/providers/index.ts` — reads `CHAIN_PROVIDER` env var (default: `alchemy`)
- **Alchemy impl:** `apps/api/src/providers/alchemy/` — webhook management, signature verification, RPC wrappers
- **Indexer impl:** `packages/indexer/src/lib/chainDataProvider.ts` — lightweight provider for backfill
- **Switching guide:** `docs/PROVIDER-SWITCHING.md`
- **Standard RPC** calls (eth_getBalance, getTransaction, etc.) go through viem — not abstracted, just change `BASE_RPC_URL`
- To add a provider: create adapter files + register in factory + update env vars

## Intelligence Separation

Curated data (agent labels, protocol registry) is separated from the open-source engine:

- **Data** lives in `packages/intelligence/*.json` — gitignored, not in the public repo
- **Types + loader** in `packages/intelligence-loader/` — public, provides `getObservatoryAgents()`, `getProtocolRegistry()`, etc.
- **Seed scripts** read from `packages/intelligence/` and populate the DB
- **`INTELLIGENCE_SOURCE` env var:** `local` (read files), `remote` (future API), `empty` (self-hosted default)
- Auto-detects: if `observatory-agents.json` exists locally, uses `local`; otherwise `empty`
- Self-hosters get an empty observatory and add agents via API/UI
- See `packages/intelligence/README.md` for setup

## Critical Patterns

- **PostgreSQL arrays in Drizzle `sql` templates:** `${`{${arr.join(',')}}`}::text[]` — NOT `${arr}::text[]`
- **`useApi` hook unwraps `.data`** — the response IS the data array/object, not `{ data, success }`
- **React hooks must come before early returns** in components
- **API proxy (not rewrites)** for cookie forwarding — `apps/web/src/app/api/[...path]/route.ts`
- **Look:** black, bone and one red thread, on every page, and in light mode too. Public pages: tokens and shared parts in `apps/web/src/styles/press.css` (`--thread` `#c5212c`, `--oxblood` `#ec6a5e` for red text). Signed-in pages: `styles/v2-tokens.css` + `styles/app.css`. Reader type everywhere; mono only for addresses, hashes and code. The old green `#4ade80` is gone
- **Home page look:** the same, larger, all under `.press.deep` in `app/_home/home.css`. Its picture is the 19,900 TermiX wallets, one dot each, drawn with WebGL2 (`app/_home/engine.ts` and the files it names). Below the case the same dots walk down the page into its drawings (`app/_home/walk.ts`); once landed, the page's own dots take over (`data-landed`), because live ones trail a scrolling page by a frame. After five quiet seconds it all comes to rest. Words always stand on plain black: a dot moves or stands only inside a drawing. Wallets and payments are real; where a dot stands and the rings are only our drawing, and the page says so. The server sends the whole story in words, and `data-field="flat"` is the page without the live picture. Check it on `next build` + `next start`: in dev mode the site's CSP blocks eval, so nothing hydrates. It has three layouts (`--shape` tall, low, wide), so look at a phone upright, a phone on its side and a laptop. Its share card is a photo of the page's own threads (`scripts/story/og-threads.jpg`, then `pnpm --filter @chainward/web og:render home`); a new picture needs a new file name, because X keeps the old one
- **No shadcn** — custom UI components in `apps/web/src/components/ui/`
- **API auth:** All data routes accept both `Bearer ag_` API keys AND session cookies via `requireApiKeyOrSession()` middleware

## Key Gotchas

- Delivery channels are **Discord + Telegram** (not Slack). DB column: `telegram_chat_id`
- Charts take their colours from `components/charts/look.ts` (SVG attributes can't read CSS variables) and keep `isAnimationActive={false}`: a resize restarts the animation and leaves the chart blank
- Agent detail balance chart uses `1h` buckets (new agents need this); Overview uses `1d`
- SIWE nonces must be alphanumeric (strip hyphens from UUID)
- `TELEGRAM_BOT_TOKEN` env var needed for Telegram delivery
- elizaOS plugin uses `@elizaos/core@1.7.2` — Action handlers return `ActionResult`, examples use `name` (not `user`), `actions` array (not `action` string)
- **API proxy body forwarding** — `apps/web/src/app/api/[...path]/route.ts` only forwards request body for POST/PUT/PATCH. Do NOT forward body for DELETE/GET/HEAD — sending `body: ""` with `Content-Type: application/json` on DELETE causes upstream issues
- **Sign-in must work for smart wallets** — `apps/api/src/lib/siweVerify.ts` checks EOA (ecrecover) then ERC-1271/ERC-6492 on Base via viem `verifyMessage`. `siwe`'s own `verify()` without a provider only accepts EOAs (Coinbase Smart Wallet / Safe users could not log in for months, and a bad signature was a 500). CI's "Login smoke (production)" job runs `apps/api/scripts/login-smoke.mts` after every deploy, once `/api/health` reports the new commit: EOA + undeployed smart wallet sign in, tampered messages refused. Any QA pass must log in with a smart wallet, not just an EOA
- **Dockerfile deps stages list package.jsons explicitly** — api/indexer/acp-decoder Dockerfiles COPY each workspace package.json by hand. A new workspace package, or a new cross-package import into a source-bundled package (e.g. packages/decode), MUST be added to the `deps` + `build` stages of every consuming Dockerfile or the image build fails with esbuild "Could not resolve" even though local builds pass (CI run 28991942523)
- **A published package needs `repository` in its own package.json** — `.github/workflows/publish-packages.yml` publishes over npm Trusted Publishing (OIDC, no token), which signs a Sigstore provenance attestation naming this repo. npm then cross-checks that against the package's own `repository.url` and rejects the upload with `E422 … "repository.url" is "", expected to match "https://github.com/saltxd/chainward"` when they disagree. A missing field reads as `""`. Every new public workspace package MUST carry `repository` (`git+https://github.com/saltxd/chainward.git`) plus `directory`, or it builds, tests and signs fine and then fails at the last step (run 41214858372: 2 published, 3 refused on exactly this)
- **The publish workflow only publishes versions npm does not have** — bump the version in package.json or the package is skipped silently. A package that is never published also never validates a pending Trusted Publisher, which expires

## Decodes

On-chain investigation articles rendered at `chainward.ai/decodes/{slug}`. The web app auto-discovers markdown files in `deliverables/{agent-slug}/decode.md` with YAML frontmatter (`title`, `subtitle`, `date`, `slug`).

**Before starting or continuing a decode, read `docs/decode-publishing-runbook.md`.** It covers current pipeline state, the X/Cloudflare/OG gotchas we burned hours learning, the next-decode candidate (Axelrod), and bootstrap instructions for fresh sessions. Operational checklist lives next to the deliverables in `deliverables/README.md`. Investigation methodology + voice guide is **BookStack page 172**.

To pick the next decode target programmatically: `pnpm decode:candidates`.

**Payout screen** (the chainward.ai/screen offer): a first look at first funders; a customer's list also goes through a fuller check by hand. `pnpm payout:screen --chain base|bsc --in list.csv` groups the wallets on a payout list that share a funder, with the linking transactions and OFAC hits, and writes `payout-screen.md` (the one-page summary for the customer), `payout-screen.csv` (every wallet with its group, "not grouped", "no link found" or "not traced", and why) and `payout-screen.json`. Logic in `packages/decode/src/payout-screen.ts`; a funder that looks like a service links nobody and is named under "Not grouped" with the reason: its newest 1,000 payments fit into 30 days, it has paid 500 or more addresses, sent 10,000 or more transactions, or takes in payments like an exchange. The 500 is only safe together with the speed stop, so never raise or keep it without that one. A funder with 60 to 499 addresses still links, and the group says to check it. A first stablecoin payment under $1 is skipped. Exit code 2 means one funder ties a tenth of the list (at least 5 wallets) or 20 wallets together: ask the customer what it is first. Alchemy calls are capped (`--max-calls`, default 1,500) and paced (`--rate`, default 2/s; use 1 for more than about 500 wallets) because production shares the key. Native coin that arrived inside a contract call isn't visible, so reports say "first direct transfer", never "first funding". Trails stop at bridges: USDC minted by Circle's bridge (CCTP) is not followed to its source-chain sender yet.

**Payout look** (the MCP tool `check_payout_list`): a quick look at 2 to 100 wallets that an assistant pastes, free. Only the screen's first step: each wallet's own first funders (`traceFirstFunders`, which finds the groups the screen finds with one hop), three groups shown, the others counted. Keep it at that: everything beyond it is what we do for customers, and the answer says where to ask for it. The site's words count here too: the *first check* is free, the *full check* is the paid one. `POST /api/screen/looks` puts the list on the `payout-look` queue, the indexer reads one list at a time at one lookup a second (`workers/payoutLook.ts`), and the caller follows an id. Limits in `apps/api/src/routes/screenLooks.ts`: five lists a day per caller (everybody on claude.ai shares Anthropic's addresses) and 1,500 lookups a day in all, because the site runs on the same Alchemy plan. That limit only holds because the API sets aside the most a list may take (`lookupsFor`) before it accepts it, and the indexer gives back the rest: never set aside less than a list may spend. The list waits in Redis under a key of its own, is deleted once it is read and gone after a day in any case, the answer after a day, and no wallet is ever logged; the privacy page says so, so change both together. The ops channel hears that a list came in, numbers only, at most once an hour.

**When an AI assistant calls us:** what ChainWard is not for stands in `packages/mcp-server/src/rules.ts` (the MCP instructions and the tools that need it) and, for people, in `apps/web/src/components/NotFor.tsx` (/mcp and /docs), llms.txt and the MCP README; tests keep the copies alike. Those are requests to other people's assistants, so never write that they refuse abuse. Certain is only what our server refuses or leaves out: the limits, and `strangers.ts`, which cuts names that strangers wrote before an assistant reads them. A new field in an agent answer is cut too, unless it is named there. Don't add a rule that turns away somebody who checks a list, asks why their own wallet was flagged, or wants to explain linked wallets. The one exception is collecting one reward with several wallets: told to help with "are my own wallets linked", assistants ran the check for exactly that (tested 2026-12-31). After changing a rule, try it on a real assistant, with honest requests as well.

**Payout watch** (the days after a payout; an internal tool, not offered on the site): `pnpm payout:watch --chain base|bsc --in list.csv --since <time>` reads what the listed wallets sent and reports when 5 or more of them (`--min`) pay one address within 60 minutes of each other (`--window`). Run it again to pick up where it stopped, or keep it going with `--every <minutes>`; `--notify` posts what is new to the Discord webhook in `PAYOUT_WATCH_WEBHOOK`. Writes `payout-watch.md`, `payout-watch.json` and `payout-watch-health.json`. Logic in `packages/decode/src/payout-watch.ts`. An address that as many others paid within a day of it is "shared" and never flagged; a contract is brought up once and never called suspected. Payments under $1 are skipped, as in the screen, on both sides: scammers send dust to any address that was just paid, and counting them as "others" hid two real groups. An address only one listed wallet paid is followed for a day, and what it sends on counts as that wallet's (one step, not two; not if it pays more than 10 addresses, is busy, or two listed wallets paid it). It uses public nodes, not the Alchemy key production shares (`PAYOUT_WATCH_RPC_URLS` for your own): they share the calls, when one refuses it rests and the others carry on, and one that hasn't got to a block yet isn't believed when it says nothing happened there. On Base, `PAYOUT_WATCH_HISTORY_URL` is a copy of your own for old blocks: `eth_blockNumber` is its last block, it answers `eth_getLogs` for USDC and USDT, and it must refuse anything it doesn't hold. The live nodes then read only what came after. Only add a node that gave the right answer for a known payment and a long list of senders; several answer old ranges with nothing or refuse them. Reads are saved every 6 hours of blocks and never skip any. It stays two minutes behind the newest block, and measures the block time on every look: never put a block count there, Base went from 2 seconds to 0.2. With `--notify` it also says once when it has read nothing for 30 minutes, and once when it reads again; a process that is not running can't say so, so whatever starts it has to watch that. Checked on 2026-12-29 against the TermiX cash-out of September 22 (79 wallets, $2,988.90, 98 seconds: the same as the published decode) against a day of 321 unrelated wallets and 18 hours of 5,000 (nothing flagged), and against a real payout to 523 wallets where the groups were known from receipts (all four with 5 or more wallets found, 104 wallets, 88 of them through a go-between).

## Project Status

See `docs/STATUS.md` for full feature matrix, key files listing, deployment details, and roadmap.
