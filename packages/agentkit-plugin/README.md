# @chainward/agentkit-plugin

ChainWard monitoring action provider for [Coinbase AgentKit](https://docs.cdp.coinbase.com/agentkit). Track transactions, balances, and gas for AI agents on Base in real time.

## Install

```bash
npm install @chainward/agentkit-plugin @coinbase/agentkit
```

## Quick Start

```ts
import { AgentKit } from "@coinbase/agentkit";
import { chainwardActionProvider } from "@chainward/agentkit-plugin";

const kit = await AgentKit.from({
  walletProvider, // your agent's wallet provider
  actionProviders: [
    chainwardActionProvider({ apiKey: process.env.CHAINWARD_API_KEY! }),
  ],
});
```

## Actions

| Action | Description |
|--------|-------------|
| `chainward_register_agent` | Register a wallet for real-time monitoring |
| `chainward_list_agents` | List all monitored wallets |
| `chainward_list_transactions` | View recent transactions with USD amounts |
| `chainward_check_balance` | Latest balance in USD per token, and last activity |
| `chainward_create_alert` | Set up alerts (7 types, 3 delivery channels) |
| `chainward_list_alerts` | List configured alerts |

## Alert Types

`large_transfer` · `gas_spike` · `failed_tx` · `new_contract` · `balance_drop` · `inactivity` · `idle_balance`

Delivery via **Discord**, **Telegram**, or **webhook**.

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
