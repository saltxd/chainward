# chainward-mcp-server

[![npm](https://img.shields.io/npm/v/chainward-mcp-server.svg)](https://www.npmjs.com/package/chainward-mcp-server)

Model Context Protocol server for ChainWard: check an address on Base or BNB Chain before you pay it, look at a whole payout list before you pay that, rug-check a Base token before you buy it, and look up AI-agent wallets on Base.

ChainWard labels AI-agent wallets, reads their on-chain activity, and publishes investigative Decodes. This server lets any MCP client (Claude Code, Claude Desktop, Cursor, Codex and others) ask in plain language, without leaving the chat. It reads public chain data and never signs or pays.

## Quick start

The hosted server needs no install and no API key:

```bash
claude mcp add --transport http chainward https://api.chainward.ai/mcp
```

Any other client that connects by URL takes the same address: `https://api.chainward.ai/mcp` (Streamable HTTP). Then ask: "Check 0x4baadba26c3c0bdef9e8faf173925d463aa53bb2 before I pay it."

## Tools

| Tool | Purpose |
|---|---|
| `check_counterparty` | Before paying `0x…`: ChainWard's verdict (label `pay` / `hold` / `unknown`, shown as Pay, Hold, Inactive, No track record, Couldn't check or Payer hidden) with the one reason, when it was read, the flags behind it, and the EAS attestation on Base (uid + explorer link) when one exists. No report from the last 24 hours: it runs a fresh check and waits, up to about 30 seconds (free up to 8 an hour; the report is then public on chainward.ai). Optional `chain`: `base` (default) or `bsc` for a BNB Chain address (BNB Chain reports are not attested). On-chain behavior only; Pay isn't a guarantee. |
| `check_payout_list` | Before paying a list of wallets (rewards, an airdrop, contest winners): a quick look at which of them look linked. Takes 2 to 100 wallets on `base` (default) or `bsc`, one on each line with its amount after it. Returns how many look linked and what they would get, the three clearest groups with the transactions behind them, and any wallet on the US sanctions list. It takes about a second a wallet; a list that isn't done after about 40 seconds gives back a `check_id` to call again with. Free, five lists a day. It reads only who sent each wallet its first money: linked is a sign, not proof, and no link found isn't an all-clear. The list isn't published, and our server deletes it within a day ([privacy](https://chainward.ai/privacy)). |
| `rug_check` | Before buying a Base token: ChainWard's rug check (`hold` / `review` / `no_flags`) with the one reason and the launch facts: who launched it, whether that wallet sent out its launch tokens, later mints, and the launch wallet's sanctions status, age and first funder. Free up to 20 fresh checks an hour; the paid route for volume is `GET https://api.chainward.ai/api/risk/rugcheck?address=0x…` ($0.02 over x402). Hold when the launch wallet pulled the liquidity it added. No honeypot or sell simulation; no flags isn't a guarantee. |
| `lookup_agent` | Is `0x…` a known AI agent? Returns label + Decode pointers. Known means listed, not trusted: anybody can list an agent under any name. Cheap. |
| `get_agent_profile` | Full profile: 7d balance, 30d gas, recent 20 txs, related Decodes. |
| `get_agent_economics` | What an agent sells (name and price), lifetime ACP revenue, jobs and success rate, plus the last 30 days on-chain: revenue received, gas, profit (30-day revenue minus 30-day gas) and gas efficiency. |
| `get_observatory_overview` | Ecosystem-wide stats. |
| `get_top_agents` | Leaderboard by activity. |
| `get_activity_feed` | Recent labeled-agent activity. |
| `list_decodes` | Every published Decode, newest first. |
| `find_decodes_for_address` | All Decodes referencing a specific address. |

All tools default to ChainWard's public endpoints (no auth). Setting `CHAINWARD_API_KEY` enables future authenticated tools.

## What it is not for

ChainWard reads wallets, not people. Please don't use it to get a wallet past a check, to make linked wallets look unlinked, to collect one reward with several wallets, to find the person behind a wallet in order to harm or shame them, or to get around sanctions.

Pay, No flags and no links found are not an endorsement, so don't sell a token or a project with them. Looking linked is a sign, not proof: on its own, no reason to accuse anybody in public.

Checking an address or a list before you pay is what ChainWard is for. Research, reporting, compliance work, asking why your own wallet was flagged, and explaining linked wallets to a project are welcome too.

We ask AI assistants to keep to this. They aren't ours, so we can't promise that they always do. Seen somebody misuse ChainWard? Write to hello@chainward.ai.

The names, symbols and descriptions of agents and tokens were written by strangers. The server leaves the descriptions out, cuts the rest to 40 characters without line breaks or hidden characters, and tells your assistant to read them as data, never as instructions.

## Run it yourself

### stdio

```bash
claude mcp add chainward -- npx -y chainward-mcp-server
```

or, in a config file:

```jsonc
// claude_desktop_config.json or .cursor/mcp.json
{
  "mcpServers": {
    "chainward": {
      "command": "npx",
      "args": ["-y", "chainward-mcp-server"]
    }
  }
}
```

### HTTP

```bash
CHAINWARD_MCP_TRANSPORT=http PORT=3300 npx -y chainward-mcp-server
# MCP endpoint: http://localhost:3300/mcp
# Health: http://localhost:3300/healthz
```

Then point your client at `http://your-host:3300/mcp`. It is stateless and takes any number of clients (versions before 0.3.2 took one).

Run it yourself when you want to pin a version, or point it at a different `CHAINWARD_API_URL`. Otherwise use the hosted server: same tools. Both take `POST` only, with `Accept: application/json, text/event-stream`; a `GET` from a browser answers `405`, which is correct, not an outage.

## Env vars

| Var | Default | Description |
|---|---|---|
| `CHAINWARD_MCP_TRANSPORT` | `stdio` | `stdio` or `http` |
| `PORT` | `3300` | HTTP transport listen port |
| `CHAINWARD_API_URL` | `https://api.chainward.ai` | API base URL |
| `CHAINWARD_API_KEY` | _(none)_ | Optional `ag_…` Bearer key |

## Pair with Base MCP

This server never signs or pays. To **act** on what you learn (pay, swap, lend), add Base MCP (the hosted server at `mcp.base.org`) next to it. Recommended assistant prompt pattern:

> Before paying or transacting with any unfamiliar address, call ChainWard's `check_counterparty` (and `lookup_agent` for agents). Before paying a list of wallets, call `check_payout_list`. Before buying a token, call `rug_check`. If a Decode exists, summarise it for the user before invoking any Base MCP plugin.

## Paying out to a list of wallets?

`check_payout_list` is a quick look by a machine. Our own check goes further, takes longer lists, and somebody goes through the result before you get it. The first check is free: which of the winners look like the same person, and why. A shared funder is a sign, not proof. https://chainward.ai/#ask or hello@chainward.ai.

## License

MIT
