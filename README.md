<p align="center">
  <img src="apps/web/public/chainward-mark.svg" alt="ChainWard" width="64" height="64" />
</p>

<h1 align="center">ChainWard</h1>

<p align="center">
  How many of your winners are the same person? We check payout lists, and any wallet, before you pay.
</p>

<p align="center">
  <a href="https://chainward.ai">Website</a> &middot;
  <a href="https://chainward.ai/docs">API docs</a> &middot;
  <a href="https://chainward.ai/decodes">Decodes</a> &middot;
  <a href="https://chainward.ai/base">Observatory</a>
</p>

---

ChainWard reads the public blockchain record before money goes out. Programs that pay points, an airdrop or trading rewards to a list of wallets send the list first and get back the groups of linked wallets, with the transactions that tie each group together. A shared funder is a sign, not proof, that one person runs the wallets. The same reading checks a single address before you pay it, and is behind the investigations published at [chainward.ai/decodes](https://chainward.ai/decodes).

This repo holds the API, the web app, the indexer, the MCP server, the SDK and CLI, and the pipeline that drafts and re-checks those investigations.

## Use it

- **Check a payout list**: the first check is free, for a list of up to 1,000 wallets. Name your program at [chainward.ai/#ask](https://chainward.ai/#ask) or email the list to hello@chainward.ai ([what you send and get](https://chainward.ai/screen)). Base and BNB Chain.
- **Check an address before you pay it**: free at [chainward.ai/check](https://chainward.ai/check), or `POST https://api.chainward.ai/api/risk/check`. Base and BNB Chain. A report opens with Pay, Hold or Unknown and the one fact behind it, then lists each flag with its evidence. Pay means nothing was found against paying, not that the address is safe.
- **Screen wallets from your own code**: `GET https://api.chainward.ai/v1/wallet/0x…`, free for 1,000 lookups a month with a key ([wallet screening API](https://chainward.ai/wallet-api)).
- **Pay per check over x402**: `GET https://api.chainward.ai/api/risk/x402?address=0x…` for 0.05 USDC on Base (add `&chain=bsc` for BNB Chain; `/api/risk/counterparty` is the same check under its plain name, and `/api/risk/ofac` is the 0.01 USDC sanctions screen). Not charged if the check fails. Send paid requests to `https://api.chainward.ai` directly, not through `chainward.ai/api/…`. Discovery at [`/.well-known/x402`](https://api.chainward.ai/.well-known/x402) and [`/openapi.json`](https://api.chainward.ai/openapi.json). Verified on [PayAPI Market](https://payapi.market/api/chainward-pay-hold-or-unknown-for-any-address).
- **OFAC sanctions screen over x402**: `GET https://api.chainward.ai/api/risk/sanctions?address=0x…` for 0.01 USDC. Hold if the address is on the US Treasury SDN list, Not listed otherwise (not a clearance). Any EVM chain.
- **Read it on-chain**: Base reports that carry a flag are attested with [EAS on Base](docs/ATTEST.md), so an agent or contract can check one without trusting ChainWard's API.
- **From Claude, Cursor or any MCP client**: connect to the hosted server at `https://api.chainward.ai/mcp` (Streamable HTTP, no key; in Claude Code, `claude mcp add --transport http chainward https://api.chainward.ai/mcp`), or run `npx -y chainward-mcp-server` ([`packages/mcp-server`](packages/mcp-server)), listed in the MCP Registry as `io.github.saltxd/chainward`.
- **Watch your own agents' wallets**: `npm i -g @chainward/cli` ([`packages/cli`](packages/cli)) or `npm install @chainward/sdk` ([`packages/sdk`](packages/sdk)), with a key from [Settings](https://chainward.ai/settings).

Full API reference: [chainward.ai/docs](https://chainward.ai/docs).

## The auto-decode pipeline

The investigations start here. The interesting engineering isn't "an LLM writes crypto articles"; it's the machinery that stops the LLM from being confidently wrong in public.

One command, `pnpm decode:auto <@handle|0xaddress>`, resolves the target, then spawns Claude Code headless against an orchestrator prompt that runs a five-phase, multi-subagent pipeline. The pipeline ends at a local draft commit, and a person reviews the draft before it is published. Each phase is a fresh fan-out of subagents; the orchestrator only dispatches and gates.

```
  decode:auto @target
        │
        ▼
  ┌─────────────────────────────────────────────────────────┐
  │ 1. RESEARCH    3 parallel agents                          │
  │                identity/chain · token economics · utility │
  ├─────────────────────────────────────────────────────────┤
  │ 2. WRITE       1 agent → decode.md + 5-tweet thread       │
  ├─────────────────────────────────────────────────────────┤
  │ 3. GAUNTLET    3 parallel verifiers                       │
  │                citation · failure-mode · voice            │
  ├─────────────────────────────────────────────────────────┤
  │ 4. DECISION    citation + failure-mode block; voice is    │
  │                advisory. Any FAIL → 1 retry, then halt.   │
  ├─────────────────────────────────────────────────────────┤
  │ 5. HAND-OFF    launcher checks the files → renders OG card │
  │                → commits the draft locally (no push)      │
  └─────────────────────────────────────────────────────────┘
        │
        ▼
   draft for human review  ·  or a halt report (nothing ships)
```

The Claude session has no shell, no MCP server and no secrets: it can fetch from four read-only chain and registry APIs (a hook refuses every other host) and write only the pipeline's own files in the decode's folder, and the agent's registry name reaches it only as untrusted data. Rendering, committing and publishing happen outside the model (see [`docs/decode-publishing-runbook.md`](docs/decode-publishing-runbook.md)).

## Why the gauntlet matters

The hard problem with LLM-generated analysis is **confident fabrication**: a plausible number with no basis. ChainWard's gauntlet is built on three rules, enforced by the orchestrator, that make it safe to hand a draft to a human reviewer:

- **Verifiers re-fetch; they don't trust.** The citation verifier extracts every numeric and factual claim from the draft and re-fetches it independently from the source (Blockscout for transactions and receipts, the ACP API), then compares within hard tolerances (USD ≤ $0.01, counts and tx hashes exact). *An uncited claim is an automatic FAIL, even if the value happens to be right.*
- **Verifier output is read-only.** The orchestrator cannot litigate a FAIL or spawn a "re-check the verifier" agent. If the verifier says FAIL, it's FAIL.
- **One retry, then stop.** The writer gets exactly one corrective pass against the failed claims. If anything still fails, the run **halts and publishes nothing**. There is no iterating to a green light: *convergence is rationalization*.

The result is a pipeline that would rather ship nothing than ship a wrong number.

## Published investigations

A few of them; each number comes with the transactions or the source it was read from, so you can check it ([all decodes →](https://chainward.ai/decodes)):

- **[TermiX](https://chainward.ai/decodes/termix-on-chain)**: 19,900 wallets took part in one points program, and 18,862 of them were paying each other.

- **[Bankr, September 2026](https://chainward.ai/decodes/bankr-on-chain)**: the dashboard says $1,751,372 in fees for Sep 1–28; the fee transfers on Base and Robinhood Chain add up to $1,739,683 (99.3%). Sometimes the chain agrees.
- **[Degen Claw](https://chainward.ai/decodes/degen-claw-on-chain)**: "The dashboard says $490,296 of agentic GDP. We checked Hyperliquid directly: the account holds $11.18 and has never placed a trade."
- **[BridgeKitty](https://chainward.ai/decodes/bridgekitty-on-chain)**: a top-10 agent on the ACP dashboard that has never sent a transaction on Base, across every wallet and endpoint we could query.
- **[AIXBT](https://chainward.ai/decodes/aixbt-on-chain)**: the most famous AI agent in crypto, and exactly what $52.92 of on-chain earnings can and cannot tell you.
- **[Bankr's 14-Wallet Hack](https://chainward.ai/decodes/bankr-hack-trace)**: two AI-mediated drains in 15 days, traced on-chain, with no smart-contract bug involved.

## How it's built

- **Public, read-only chain data**: Blockscout and public Base RPC endpoints. Each verifier fetches the data again itself instead of trusting the writer's numbers.
- **`packages/decode`**: the typed decode core, independent of the LLM: target resolution, chain audit, claim-vs-on-chain discrepancy detection, USDC-flow classification, peer clustering, wallet-architecture detection, survival scoring and the payout-list screen. Unit-tested.
- **`apps/acp-decoder`**: the same decode core packaged as a service agent on Virtuals' Agentic Commerce Protocol, which has completed a real, paid, on-chain job end-to-end.
- **`scripts/auto-decode` + `scripts/auto-decode-prompts`**: the orchestrator and the subagent prompts (research, writer, and the three verifiers). The prompts are the most interesting reading in the repo.

ChainWard also includes the full-stack platform the engine grew out of: a real-time indexer (Alchemy webhooks → BullMQ → TimescaleDB), an alert pipeline (Discord/Telegram/webhook), a Next.js dashboard, and the public [Observatory](https://chainward.ai/base) that tracks agent wallets across Base.

## Repo layout

| Path | What it is |
|------|------------|
| `scripts/auto-decode/` | Pipeline entrypoint, which spawns the orchestrator |
| `scripts/auto-decode-prompts/` | Orchestrator + research + verifier-gauntlet prompts |
| `packages/decode/` | Typed, LLM-independent decode core |
| `apps/acp-decoder/` | Decode core as a paid Virtuals ACP service agent |
| `apps/api/` | Hono API (Node 22) |
| `apps/web/` | Next.js 15 dashboard, decodes, and Observatory |
| `packages/indexer/` | BullMQ workers: indexing, alerts, analytics |
| `packages/db/` | Drizzle ORM schema + migrations (TimescaleDB) |
| `packages/observatory/` | Aggregate queries behind the public Observatory |
| `packages/mcp-server/` | MCP server (`chainward-mcp-server` on npm) |
| `packages/{sdk,cli}/` | TypeScript client and `chainward` CLI |
| `packages/{elizaos,agentkit,virtuals}-plugin/` | Framework integrations |

A Turborepo monorepo, TypeScript end-to-end.

## Run it

```bash
pnpm install
pnpm typecheck     # all packages
pnpm build
pnpm dev           # API on :8000, web on :3000

pnpm decode:auto @some-agent   # run the pipeline (needs a Claude Code token; no MCP config)
```

## License

MIT
