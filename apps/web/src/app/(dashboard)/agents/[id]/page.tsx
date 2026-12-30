'use client';

import { useRouter } from 'next/navigation';
import { use, useState, useRef, useEffect } from 'react';
import {
  api,
  type AgentStats,
  type BalanceHistoryBucket,
  type GasBucket,
} from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { dollars } from '@/lib/money';
import { Skeleton } from '@/components/ui/skeleton';
import { BalanceChart, getBalanceSummary } from '@/components/charts/balance-chart';
import { GasChart } from '@/components/charts/gas-chart';
import { TxTable } from '@/components/dashboard/tx-table';
import { EventTimeline } from '@/components/dashboard/event-timeline';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Loaded } from '@/components/ui/loaded';
import { Switch } from '@/components/ui/switch';
import { StatTile, Button, SectionHead } from '@/components/v2';

export default function AgentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const agentId = Number(id);
  const router = useRouter();

  const {
    data: agentStats,
    loading,
    error,
    refetch: refetchAgent,
  } = useApi<AgentStats>(() => api.getAgentStats(agentId), [agentId]);

  const wallet = agentStats?.agent.walletAddress;

  const balances = useApi<BalanceHistoryBucket[]>(() => {
    if (!wallet) return Promise.resolve({ data: [] as BalanceHistoryBucket[] });
    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    return api.getBalanceHistory({ wallet, bucket: '1h', from });
  }, [wallet]);

  const gas = useApi<GasBucket[]>(() => {
    if (!wallet) return Promise.resolve({ data: [] as GasBucket[] });
    const from = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    return api.getGasAnalytics({ wallet, bucket: '1d', from });
  }, [wallet]);

  const txs = useApi(
    () =>
      wallet
        ? api.getTransactions({ wallet, limit: '20' })
        : Promise.resolve({
            data: [],
            pagination: { total: 0, limit: 20, offset: 0, hasMore: false },
          }),
    [wallet],
  );

  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (loading) {
    return (
      <div className="page">
        <Skeleton className="h-24" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    return <ErrorBanner message={error} onRetry={refetchAgent} />;
  }

  if (!agentStats) {
    return <p className="dim">We couldn&apos;t find that agent.</p>;
  }

  const { agent, stats } = agentStats;
  const balanceSummary = getBalanceSummary(balances.data ?? []);

  async function saveName() {
    const trimmed = nameValue.trim();
    if (!trimmed || trimmed === agent.agentName) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await api.updateAgent(agentId, { agentName: trimmed });
      refetchAgent();
      setEditing(false);
    } catch {
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    setDeleting(true);
    try {
      await api.deleteAgent(agentId);
      router.push('/agents');
    } catch (err) {
      console.error('Delete agent failed:', err);
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="page">
      <div>
        {editing ? (
          <input
            ref={inputRef}
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveName();
              if (e.key === 'Escape') setEditing(false);
            }}
            disabled={saving}
            className="agent-name-input"
            aria-label="Agent name"
          />
        ) : (
          <h1 style={{ margin: 0 }}>
            <button
              type="button"
              onClick={() => {
                setNameValue(agent.agentName ?? '');
                setEditing(true);
              }}
              className="agent-name display"
              title="Rename"
            >
              {agent.agentName ?? 'Unnamed agent'}
            </button>
          </h1>
        )}
        <div className="agent-meta">
          <span className="mono">{agent.walletAddress}</span>
          {agent.agentFramework && <span>{agent.agentFramework}</span>}
        </div>
        <div className="actions">
          <Button
            variant="ghost"
            size="sm"
            href={`/alerts?wallet=${encodeURIComponent(agent.walletAddress)}&preset=failed_tx&source=agent-detail`}
          >
            Alert me when one fails
          </Button>
          <Button variant="danger" size="sm" onClick={handleDelete} disabled={deleting}>
            {deleting ? 'Removing…' : confirmDelete ? 'Press again to remove it' : 'Stop watching'}
          </Button>
        </div>
      </div>

      <div className="stats">
        <StatTile label="Transactions, 24 hours" value={String(stats.txCount24h)} size="md" />
        <StatTile
          label="Moved, 24 hours"
          value={dollars(stats.volume24h)}
          size="md"
        />
        <StatTile label="Gas, 24 hours" value={dollars(stats.gasSpend24h)} size="md" />
        <StatTile label="Transactions, 7 days" value={String(stats.txCount7d)} size="md" />
      </div>

      <section className="part">
        <SectionHead level="small" title="What it holds, last seven days" />
        {balanceSummary && (
          <div className="agent-balance">
            <b>{dollars(balanceSummary.current)}</b>
            {balanceSummary.hasDelta && (
              <span className="dim">
                {balanceSummary.deltaAbs >= 0 ? 'Up' : 'Down'} {dollars(Math.abs(balanceSummary.deltaAbs))} (
                {Math.abs(balanceSummary.deltaPct).toFixed(1)}%)
              </span>
            )}
          </div>
        )}
        <Loaded
          from={balances}
          wait="h-64"
          empty={<div className="empty">The first balance reading shows up within the hour.</div>}
        >
          {(data) => <BalanceChart data={data} />}
        </Loaded>
      </section>

      <section className="part">
        <SectionHead level="small" title="Latest transactions" />
        <Loaded from={txs} empty={<TxTable transactions={[]} />}>
          {(data) => <TxTable transactions={data} />}
        </Loaded>
      </section>

      <section className="part">
        <SectionHead level="small" title="Gas per day, last 30 days" />
        <Loaded from={gas} empty={<div className="empty">No gas spent in the last 30 days.</div>}>
          {(data) => <GasChart data={data} />}
        </Loaded>
      </section>

      <section className="part">
        <SectionHead level="small" title="Events it sent" />
        <EventTimeline agentId={agentId} />
      </section>

      <div className="share">
        <div>
          <p>A page you can share</p>
          <p>
            {agent.isPublic ? (
              <>
                Live at{' '}
                <a href={`/report/${agent.walletAddress.toLowerCase()}`} target="_blank" rel="noopener noreferrer">
                  chainward.ai/report/{agent.walletAddress.slice(0, 8).toLowerCase()}…
                </a>
              </>
            ) : (
              'Turn it on to give anyone a read-only page about this agent.'
            )}
          </p>
        </div>
        <Switch
          enabled={agent.isPublic}
          onChange={async () => {
            await api.updateAgent(agentId, { isPublic: !agent.isPublic });
            refetchAgent();
          }}
          label={agent.isPublic ? 'Turn off the shared page' : 'Turn on the shared page'}
        />
      </div>
    </div>
  );
}
