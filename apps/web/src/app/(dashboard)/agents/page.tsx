'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  api,
  ApiError,
  type Agent,
  type AgentStats,
  type FleetOverview,
} from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { dollars } from '@/lib/money';
import { FREE_WALLET_LIMIT, registerPrefill } from '@/lib/watch';
import { shortAddress } from '@/lib/when';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBanner } from '@/components/ui/error-banner';
import { SectionHead, StatTile, Button } from '@/components/v2';

function AgentRow({ agent }: { agent: Agent }) {
  const { data: stats } = useApi<AgentStats>(
    () => api.getAgentStats(agent.id),
    [agent.id],
  );

  return (
    <Link href={`/agents/${agent.id}`} className="row">
      <div className="row-main">
        <div className="row-name">{agent.agentName ?? 'Unnamed agent'}</div>
        <div className="row-sub">
          <span className="mono">
            {agent.walletAddress.slice(0, 10)}…{agent.walletAddress.slice(-8)}
          </span>
          {agent.agentFramework && <span>{agent.agentFramework}</span>}
          {agent.isPublic && <span>Shared page on</span>}
        </div>
      </div>
      <div className="row-side">
        {stats && (
          <span>
            <b>{stats.stats.txCount24h}</b> today, <b>{stats.stats.txCount7d}</b> this week
          </span>
        )}
      </div>
    </Link>
  );
}

export default function AgentsPage() {
  return (
    <Suspense>
      <AgentsContent />
    </Suspense>
  );
}

function AgentsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    data: overview,
    loading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useApi<FleetOverview>(() => api.getOverview(), []);
  const {
    data: agents,
    loading: agentsLoading,
    error: agentsError,
    refetch,
  } = useApi<Agent[]>(() => api.getAgents(), []);

  // "Watch this wallet" links arrive with ?register=true&address=0x…
  const prefill = registerPrefill(searchParams);
  const [showRegister, setShowRegister] = useState(prefill.open);
  const [form, setForm] = useState({ chain: 'base', walletAddress: prefill.address, agentName: '' });
  const [registering, setRegistering] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [contractWarning, setContractWarning] = useState(false);

  function validateAddress(address: string): boolean {
    if (!address.startsWith('0x')) {
      setAddressError('Address must start with 0x');
      return false;
    }
    if (address.length !== 42) {
      setAddressError('Address must be 42 characters (0x + 40 hex chars)');
      return false;
    }
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
      setAddressError('Address contains invalid characters');
      return false;
    }
    setAddressError(null);
    return true;
  }

  async function handleRegister(e: React.FormEvent, confirmContract = false) {
    e.preventDefault();
    if (!validateAddress(form.walletAddress)) return;
    setRegistering(true);
    setCreateError(null);
    setContractWarning(false);
    try {
      const created = await api.createAgent({
        chain: form.chain,
        walletAddress: form.walletAddress,
        agentName: form.agentName || undefined,
        confirmContract: confirmContract || undefined,
      });

      const shouldGuideToFirstAlert = (agents?.length ?? 0) === 0;
      setShowRegister(false);
      setForm({ chain: 'base', walletAddress: '', agentName: '' });
      setAddressError(null);

      if (shouldGuideToFirstAlert) {
        const params = new URLSearchParams({
          wallet: created.data.walletAddress,
          preset: 'failed_tx',
          source: 'first-agent',
        });
        router.push(`/alerts?${params.toString()}`);
        return;
      }

      refetch();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONTRACT_WARNING') {
        setContractWarning(true);
        setCreateError(err.message);
      } else {
        setCreateError(err instanceof Error ? err.message : 'Failed to register agent');
      }
    } finally {
      setRegistering(false);
    }
  }

  const hasAgents = !!agents && agents.length > 0;

  return (
    <div className="page">
      <div className="page-head">
        <SectionHead
          level="page"
          title="Agents"
          lede="The wallets we watch for you. Pick one for its balance, transactions and events."
        />
        <Button variant={showRegister ? 'ghost' : 'primary'} onClick={() => setShowRegister(!showRegister)}>
          {showRegister ? 'Cancel' : 'Add an agent'}
        </Button>
      </div>

      {(overviewError || agentsError) && (
        <ErrorBanner
          message={overviewError ?? agentsError ?? ''}
          onRetry={() => {
            refetchOverview();
            refetch();
          }}
        />
      )}

      {showRegister && (
        <form onSubmit={handleRegister} className="form">
          <div className="form-grid">
            <label className="field">
              <span>Wallet address on Base</span>
              <input
                value={form.walletAddress}
                onChange={(e) => {
                  setForm({ ...form, walletAddress: e.target.value });
                  if (addressError) setAddressError(null);
                }}
                placeholder="0x…"
                required
                spellCheck={false}
                autoComplete="off"
                aria-invalid={addressError ? true : undefined}
              />
              {addressError && <span className="field-error">{addressError}</span>}
            </label>
            <label className="field">
              <span>Name (optional)</span>
              <input
                value={form.agentName}
                onChange={(e) => setForm({ ...form, agentName: e.target.value })}
                placeholder={form.walletAddress ? `Agent ${shortAddress(form.walletAddress)}` : 'Payout bot'}
              />
            </label>
          </div>
          {createError && <ErrorBanner message={createError} />}
          <div className="actions">
            {contractWarning ? (
              <Button
                type="button"
                onClick={(e) => handleRegister(e as unknown as React.FormEvent, true)}
                disabled={registering}
              >
                {registering ? 'Adding it…' : 'Add it anyway'}
              </Button>
            ) : (
              <Button type="submit" disabled={registering}>
                {registering ? 'Adding it…' : 'Watch this wallet'}
              </Button>
            )}
          </div>
        </form>
      )}

      {overviewLoading ? (
        <Skeleton className="h-28" />
      ) : (
        hasAgents &&
        overview && (
          <div className="stats">
            <StatTile label="Agents watched" value={String(overview.agents.total)} size="md" />
            <StatTile
              label="Held now"
              value={`$${(overview.totalValue ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              size="md"
            />
            <StatTile label="Transactions, 24 hours" value={String(overview.transactions24h ?? 0)} size="md" />
            <StatTile label="Gas, 24 hours" value={dollars(overview.gasSpend24h ?? 0)} size="md" />
          </div>
        )
      )}

      {agentsLoading ? (
        <Skeleton className="h-48" />
      ) : hasAgents ? (
        <div className="rows">
          {agents.map((agent) => (
            <AgentRow key={agent.id} agent={agent} />
          ))}
        </div>
      ) : agentsError ? null : (
        <div className="empty">
          <p>
            <strong>No agents yet.</strong> Add a wallet address and we start watching it right away. The
            first {FREE_WALLET_LIMIT} are free.
          </p>
        </div>
      )}
    </div>
  );
}
