'use client';

import { useCallback, useState } from 'react';
import { api, type Agent, type Transaction, type TxVolumeBucket } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { shortAddress } from '@/lib/when';
import { TxTable } from '@/components/dashboard/tx-table';
import { VolumeChart } from '@/components/charts/volume-chart';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBanner } from '@/components/ui/error-banner';
import { TxDetailPanel } from '@/components/dashboard/tx-detail-panel';
import { SectionHead, Button } from '@/components/v2';

const PAGE_SIZE = 50;

interface TxPage {
  transactions: Transaction[];
  pagination: { total: number; limit: number; offset: number; hasMore: boolean };
}

export default function TransactionsPage() {
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const closeTx = useCallback(() => setSelectedTx(null), []);
  const { data: agents } = useApi<Agent[]>(() => api.getAgents(), []);
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState({
    direction: '',
    type: '',
    search: '',
  });

  const filterParams: Record<string, string> = {
    limit: String(PAGE_SIZE),
    offset: String(page * PAGE_SIZE),
  };
  if (filters.direction) filterParams.direction = filters.direction;
  if (filters.type) filterParams.type = filters.type;
  if (filters.search) filterParams.search = filters.search;

  const {
    data: txPage,
    loading,
    error,
    refetch,
  } = useApi<TxPage>(
    () =>
      api.getTransactions(filterParams).then((r) => ({
        data: { transactions: r.data, pagination: r.pagination },
      })),
    [page, filters.direction, filters.type, filters.search],
  );

  const { data: volumeData } = useApi<TxVolumeBucket[]>(
    () => api.getTxStats({ bucket: '1h' }),
    [],
  );

  const transactions = txPage?.transactions ?? [];
  const pagination = txPage?.pagination;
  const rangeStart = pagination ? pagination.offset + 1 : 0;
  const rangeEnd = pagination ? pagination.offset + transactions.length : 0;

  function handleFilterChange(updates: Partial<typeof filters>) {
    setFilters({ ...filters, ...updates });
    setPage(0);
  }

  const walletName = (address: string) =>
    agents?.find((a) => a.walletAddress === address)?.agentName ?? shortAddress(address);

  return (
    <div className="page">
      <div className="page-head">
        <SectionHead
          level="page"
          title="Transactions"
          lede="Every move your agents made on Base, newest first. Pick one to see the details."
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={refetch} />}

      {volumeData && volumeData.length > 0 && (
        <section className="part">
          <SectionHead level="small" title="Moved per hour, last seven days" />
          <VolumeChart data={volumeData} />
        </section>
      )}

      <section className="part">
        <div className="form-grid tx-filters">
          <label className="field">
            <span>Transaction hash</span>
            <input
              value={filters.search}
              onChange={(e) => handleFilterChange({ search: e.target.value })}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>Direction</span>
            <select
              value={filters.direction}
              onChange={(e) => handleFilterChange({ direction: e.target.value })}
            >
              <option value="">All</option>
              <option value="in">Received</option>
              <option value="out">Sent</option>
              <option value="self">To itself</option>
            </select>
          </label>
          <label className="field">
            <span>Type</span>
            <select
              value={filters.type}
              onChange={(e) => handleFilterChange({ type: e.target.value })}
            >
              <option value="">All</option>
              <option value="transfer">Transfer</option>
              <option value="swap">Swap</option>
              <option value="approval">Approval</option>
              <option value="contract_call">Contract call</option>
            </select>
          </label>
        </div>

        {loading ? (
          <Skeleton className="h-96" />
        ) : error ? null : (
          <TxTable
            transactions={transactions}
            walletName={walletName}
            onSelectTx={setSelectedTx}
            empty={filters.direction || filters.type || filters.search ? 'No transaction matches.' : undefined}
          />
        )}

        {!error && pagination && pagination.total > 0 && (
          <div className="pager">
            <span>
              {rangeStart} to {rangeEnd} of {pagination.total.toLocaleString()}
            </span>
            <div className="actions">
              <Button variant="ghost" size="sm" onClick={() => setPage((p) => p - 1)} disabled={page === 0}>
                Newer
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPage((p) => p + 1)}
                disabled={!pagination.hasMore}
              >
                Older
              </Button>
            </div>
          </div>
        )}
      </section>

      <TxDetailPanel transaction={selectedTx} onClose={closeTx} />
    </div>
  );
}
