import type {
  Action,
  ActionExample,
  IAgentRuntime,
  Memory,
} from '@elizaos/core';
import { createClient, validateConfig } from '../environment.js';

/** GET /api/balances/latest: the newest snapshot, one row per wallet and token. */
interface BalanceRow {
  wallet_address: string;
  token_symbol: string | null;
  balance_usd: string | null;
}

/** One line per wallet: its total, then what each token is worth. */
export function balanceLines(rows: BalanceRow[]): string[] {
  const byWallet = new Map<string, BalanceRow[]>();
  for (const row of rows) byWallet.set(row.wallet_address, [...(byWallet.get(row.wallet_address) ?? []), row]);
  return Array.from(byWallet).map(([wallet, tokens]) => {
    const usd = (row: BalanceRow) => parseFloat(row.balance_usd ?? '0') || 0;
    const total = tokens.reduce((sum, row) => sum + usd(row), 0);
    const parts = tokens.map((row) => `${row.token_symbol ?? 'token'} $${usd(row).toFixed(2)}`);
    return `${wallet.slice(0, 6)}...${wallet.slice(-4)}: $${total.toFixed(2)} (${parts.join(', ')})`;
  });
}

const checkBalance: Action = {
  name: 'CHAINWARD_CHECK_BALANCE',
  similes: [
    'WALLET_BALANCE',
    'CHECK_AGENT_BALANCE',
    'AGENT_FUNDS',
    'HOW_MUCH_ETH',
    'CHAINWARD_BALANCE',
  ],
  description:
    'Check the latest balance snapshots for monitored agent wallets from ChainWard.',

  validate: async (runtime: IAgentRuntime, _message: Memory) => {
    try {
      validateConfig(runtime);
      return true;
    } catch {
      return false;
    }
  },

  handler: async (runtime, _message, _state, _options, callback) => {
    const client = createClient(runtime);

    try {
      const { data: rows } = await client.request<{ success: boolean; data: BalanceRow[] }>('GET', '/api/balances/latest');

      if (!rows.length) {
        await callback?.({ text: 'No balance data available yet. Balances are snapshotted when agents are registered.' });
        return { success: true, text: 'No balance data' };
      }

      const lines = balanceLines(rows);

      await callback?.({
        text: `Agent balances:\n${lines.join('\n')}`,
      });
      return { success: true, data: { balances: rows } };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      await callback?.({ text: `Failed to check balances: ${msg}` });
      return { success: false, error: msg };
    }
  },

  examples: [
    [
      {
        name: '{{user1}}',
        content: { text: "What's my agent's balance?" },
      },
      {
        name: '{{agent}}',
        content: {
          text: 'Agent balances:\n0xAf09...9A53: 0.4821 ETH ($1,205.25)',
          actions: ['CHAINWARD_CHECK_BALANCE']
        },
      },
    ],
  ] as ActionExample[][],
};

export default checkBalance;
