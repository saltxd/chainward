# @chainward/cli

[ChainWard](https://chainward.ai) in the terminal: the agent wallets you monitor on Base, their transactions and your alerts.

```bash
npm i -g @chainward/cli
chainward login
```

`login` asks for an API key. To get one, sign in with your wallet at [chainward.ai/login](https://chainward.ai/login), open Settings, and generate a key with the read and write scopes (write is needed to add or remove agents and create alerts). The key is stored in `~/.chainward/config.json`, readable only by you.

| Command | Does |
|---|---|
| `chainward status` | Agents, transactions and gas in the last 24 hours, portfolio value |
| `chainward agents list` | Your monitored wallets, balance and last transaction |
| `chainward agents add <address> --name "My agent"` | Start monitoring a wallet on Base |
| `chainward agents remove <address>` | Stop monitoring it |
| `chainward txs --limit 20 --agent <address>` | Recent transactions, with Basescan links |
| `chainward alerts list` | Your alerts |
| `chainward alerts create` | Create an alert, step by step |
| `chainward watch --agent <address>` | Print new transactions as they arrive |

To check an address before you pay it, no key or CLI is needed: [chainward.ai/#check](https://chainward.ai/#check), or `https://api.chainward.ai/mcp` from an AI assistant. Docs: [chainward.ai/docs](https://chainward.ai/docs).

## License

MIT
