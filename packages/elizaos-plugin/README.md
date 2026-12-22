# @chainward/elizaos-plugin

ChainWard monitoring plugin for [elizaOS](https://elizaos.ai) agents. Track transactions, balances, and gas for AI agents on Base in real time.

## Install

```bash
npm install @chainward/elizaos-plugin
```

## Quick Start

Add the plugin to your elizaOS agent character config:

```json
{
  "plugins": ["@chainward/elizaos-plugin"],
  "settings": {
    "CHAINWARD_API_KEY": "ag_...",
    "CHAINWARD_AGENT_WALLET": "0x...",
    "CHAINWARD_AGENT_NAME": "My Agent"
  }
}
```

The plugin auto-registers the wallet for monitoring on startup.

## Actions

| Action | Description |
|--------|-------------|
| `CHAINWARD_REGISTER_AGENT` | Register a wallet for real-time monitoring |
| `CHAINWARD_LIST_AGENTS` | List all monitored wallets |
| `CHAINWARD_LIST_TRANSACTIONS` | View recent transactions with USD amounts |
| `CHAINWARD_CHECK_BALANCE` | Latest balance of each monitored wallet, in USD per token |
| `CHAINWARD_CREATE_ALERT` | Set up an alert (7 types). The message says where it goes: a Discord webhook URL, a Telegram chat ID, or an https URL |
| `CHAINWARD_LIST_ALERTS` | List configured alerts |

## Alert Types

`large_transfer` · `gas_spike` · `failed_tx` · `new_contract` · `balance_drop` · `inactivity` · `idle_balance`

Delivery via **Discord**, **Telegram**, or **webhook**.

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `CHAINWARD_API_KEY` | Yes | API key (starts with `ag_`) |
| `CHAINWARD_AGENT_WALLET` | No | Auto-register this wallet on startup |
| `CHAINWARD_AGENT_NAME` | No | Display name for auto-registered agent |
| `CHAINWARD_BASE_URL` | No | Custom API URL (default: https://api.chainward.ai) |

## Get Your API Key

1. Sign in with your wallet at [chainward.ai/login](https://chainward.ai/login)
2. Open Settings and generate a key with the read and write scopes
3. Copy it: keys start with `ag_` and are shown once

## Links

- [Docs](https://chainward.ai/docs): the free address check, the wallet API and the MCP server
- [API reference](https://chainward.ai/docs/api): every monitoring endpoint
- [@chainward/sdk](https://www.npmjs.com/package/@chainward/sdk): the TypeScript SDK this plugin uses

## License

MIT
