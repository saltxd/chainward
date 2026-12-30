'use client';

import type { Transaction } from '@/lib/api';
import { dollars } from '@/lib/money';
import { shortAddress, shortTime } from '@/lib/when';
import { DataTable, type Column } from '@/components/v2';

const DIRECTION: Record<string, string> = { in: 'Received', out: 'Sent', self: 'To itself' };

export function formatTxType(txType: string | null, methodName?: string | null): string {
  if (methodName) {
    const name = methodName.toLowerCase();
    if (name.includes('swap')) return 'Swap';
    if (name.includes('approve')) return 'Approval';
    if (name.includes('transfer')) return 'Transfer';
    if (name.includes('deposit') || name.includes('wrap')) return 'Deposit';
    if (name.includes('withdraw') || name.includes('unwrap')) return 'Withdrawal';
  }
  if (txType === 'contract_call') return 'Contract call';
  if (txType === 'transfer' || txType === 'erc20') return 'Transfer';
  return txType ?? 'Unknown';
}

export function directionLabel(direction: string): string {
  return DIRECTION[direction] ?? direction;
}

interface TxTableProps {
  transactions: Transaction[];
  /** Names for the wallets, to show whose transaction each one is. */
  walletName?: (address: string) => string;
  onSelectTx?: (tx: Transaction) => void;
  /** Said when the list is empty. */
  empty?: string;
}

export function TxTable({
  transactions,
  walletName,
  onSelectTx,
  empty = 'Nothing yet. Transactions show up here as they happen.',
}: TxTableProps) {
  const columns: Column<Transaction>[] = [
    {
      key: 'time',
      header: 'When',
      width: 'minmax(120px, 0.9fr)',
      render: (tx) => <span className="quiet">{shortTime(tx.timestamp)}</span>,
    },
    ...(walletName
      ? [{
          key: 'wallet',
          header: 'Agent',
          width: 'minmax(110px, 1fr)',
          render: (tx: Transaction) => <span className="words">{walletName(tx.walletAddress)}</span>,
        }]
      : []),
    {
      key: 'what',
      header: 'What',
      width: 'minmax(150px, 1.2fr)',
      render: (tx) => (
        <span className="words">
          {directionLabel(tx.direction)}
          <span className="quiet"> {formatTxType(tx.txType, tx.methodName).toLowerCase()}</span>
          {tx.status === 'failed' && <span className="failed"> failed</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      width: 'minmax(120px, 1fr)',
      render: (tx) => (
        <span>
          {tx.amountUsd && parseFloat(tx.amountUsd) > 0.005 ? (
            <>
              {dollars(parseFloat(tx.amountUsd))} <span className="quiet">{tx.tokenSymbol ?? 'ETH'}</span>
            </>
          ) : (
            <span className="quiet">{tx.tokenSymbol ?? 'ETH'}</span>
          )}
        </span>
      ),
    },
    {
      key: 'gas',
      header: 'Gas',
      align: 'right',
      width: '84px',
      render: (tx) => (
        <span className="dim">{tx.gasCostUsd ? `$${parseFloat(tx.gasCostUsd).toFixed(4)}` : '–'}</span>
      ),
    },
    {
      key: 'with',
      header: 'With',
      align: 'right',
      width: '116px',
      render: (tx) => <span className="dim">{tx.counterparty ? shortAddress(tx.counterparty) : '–'}</span>,
    },
  ];

  if (!onSelectTx) {
    columns.push({
      key: 'hash',
      header: '',
      align: 'right',
      width: '70px',
      render: (tx) => (
        <a className="part-link" href={`https://basescan.org/tx/${tx.txHash}`} target="_blank" rel="noopener noreferrer">
          Open
        </a>
      ),
    });
  }

  return (
    <DataTable
      columns={columns}
      rows={transactions}
      empty={empty}
      onRowClick={onSelectTx}
      mobileCard
    />
  );
}
