# @chainward/sdk

TypeScript SDK for [ChainWard](https://chainward.ai) monitoring: register the agent wallets you run on Base, read their transactions, and get alerts when something looks wrong.

To check an address before you pay it, you don't need this package or a key: see [Checking an address](#checking-an-address).

## Install

```bash
npm install @chainward/sdk
```

Node.js 18 or newer (it uses the built-in `fetch`). ES modules only.

## Get a key

1. Sign in with your wallet at [chainward.ai/login](https://chainward.ai/login)
2. Open Settings and generate a key with the read and write scopes (write is needed to register agents and create alerts)
3. Copy it: keys start with `ag_` and are shown once

## Use

```ts
import { ChainWard } from '@chainward/sdk';

const cw = new ChainWard({ apiKey: process.env.CHAINWARD_API_KEY! });

// Watch a wallet. The last 30 days are read in, then new transactions as they land.
const { data: agent } = await cw.agents.register({
  chain: 'base',
  wallet: '0xYourAgentWallet',
  name: 'My trading bot',
});

// Read its transactions, newest first
const { data: txs, pagination } = await cw.transactions.list({ wallet: agent.walletAddress, limit: 50 });

// Tell me on Discord when it moves $1,000 or more
await cw.alerts.create({
  wallet: agent.walletAddress,
  type: 'large_transfer',
  threshold: 1000,
  channels: ['discord'],
  discordWebhook: 'https://discord.com/api/webhooks/...',
});
```

| Method | Does |
|---|---|
| `agents.register({ chain, wallet, name?, framework?, tags? })` | Start monitoring a wallet |
| `agents.list()`, `agents.get(id)`, `agents.delete(id)` | Read or remove |
| `transactions.list({ wallet?, direction?, type?, limit?, offset? })` | Transactions across your agents |
| `alerts.create(...)`, `alerts.list()`, `alerts.delete(id)` | Manage alerts |
| `alerts.test(id)` | Send a sample alert to its channels |

### Alert types

`threshold` is USD for `large_transfer`, `gas_spike` and `idle_balance`, percent for `balance_drop`, and hours for `inactivity`. `failed_tx` and `new_contract` take none. `lookbackWindow` (`'24 hours'`) sets the window for `balance_drop` and the idle time for `idle_balance`. Each channel needs its destination: `discordWebhook`, `telegramChatId` or `webhookUrl`. All of them: [chainward.ai/docs/alerts](https://chainward.ai/docs/alerts).

### Errors

A refused request throws `ChainWardError` with `status`, `code` and a message:

```ts
import { ChainWardError } from '@chainward/sdk';

try {
  await cw.agents.register({ chain: 'base', wallet });
} catch (err) {
  if (err instanceof ChainWardError && err.code === 'AGENT_EXISTS') {
    // already watched
  } else throw err;
}
```

## Checking an address

The check behind [chainward.ai/#check](https://chainward.ai/#check) is open, no key:

```bash
curl https://api.chainward.ai/api/risk/report/0x4baadba26c3c0bdef9e8faf173925d463aa53bb2
```

A free key also gives 1,000 wallet lookups a month at `GET /v1/wallet/:address`. For agents there is an MCP server, `https://api.chainward.ai/mcp`. All of it: [chainward.ai/docs](https://chainward.ai/docs).

Paying out to a list of wallets? The first check of the list is free: [chainward.ai/#ask](https://chainward.ai/#ask).

## License

MIT
