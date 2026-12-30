'use client';

import { useState } from 'react';
import { useSession, logout } from '@/lib/auth-client';
import { useDisconnect } from 'wagmi';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, type Agent, type ApiKey } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Loaded } from '@/components/ui/loaded';
import { SectionHead, Button, DataTable, type Column } from '@/components/v2';

export default function SettingsPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const { data: agents } = useApi<Agent[]>(() => api.getAgents(), []);
  const keys = useApi<ApiKey[]>(
    () => api.getApiKeys(),
    [],
  );

  const refetchKeys = keys.refetch;

  const { disconnect } = useDisconnect();

  const user = session?.user;
  const tier = user?.tier ?? 'free';
  const agentLimit = tier === 'free' ? 3 : tier === 'starter' ? 10 : tier === 'pro' ? 50 : 'unlimited';

  const [showCreateKey, setShowCreateKey] = useState(false);
  const [keyForm, setKeyForm] = useState({ name: '', scopes: ['read'] as string[] });
  const [creatingKey, setCreatingKey] = useState(false);
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  async function handleDisconnect() {
    if (!confirmDisconnect) {
      setConfirmDisconnect(true);
      setTimeout(() => setConfirmDisconnect(false), 3000);
      return;
    }
    await logout();
    disconnect();
    router.push('/login');
  }

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    setCreatingKey(true);
    setKeyError(null);
    try {
      const result = await api.createApiKey({
        name: keyForm.name,
        scopes: keyForm.scopes,
      });
      setNewRawKey(result.data.rawKey);
      setShowCreateKey(false);
      setKeyForm({ name: '', scopes: ['read'] });
      refetchKeys();
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleRevokeKey(id: number) {
    await api.revokeApiKey(id);
    refetchKeys();
  }

  function handleCopyKey() {
    if (newRawKey) {
      navigator.clipboard.writeText(newRawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  function toggleScope(scope: string) {
    setKeyForm((prev) => ({
      ...prev,
      scopes: prev.scopes.includes(scope)
        ? prev.scopes.filter((s) => s !== scope)
        : [...prev.scopes, scope],
    }));
  }

  const usagePct =
    typeof agentLimit === 'number'
      ? Math.min(((agents?.length ?? 0) / agentLimit) * 100, 100)
      : 10;

  const keyColumns: Column<ApiKey>[] = [
    {
      key: 'name',
      header: 'Name',
      width: 'minmax(140px, 1.6fr)',
      render: (key) => <span className="words">{key.name}</span>,
    },
    {
      key: 'prefix',
      header: 'Starts with',
      width: 'minmax(100px, 0.8fr)',
      render: (key) => <span className="dim">{key.keyPrefix}…</span>,
    },
    {
      key: 'scopes',
      header: 'Can',
      width: 'minmax(110px, 0.9fr)',
      render: (key) => <span className="words dim">{key.scopes.join(' and ')}</span>,
    },
    {
      key: 'created',
      header: 'Made',
      width: '110px',
      render: (key) => <span className="dim">{new Date(key.createdAt).toLocaleDateString()}</span>,
    },
    {
      key: 'lastUsed',
      header: 'Last used',
      width: '110px',
      render: (key) => (
        <span className="dim">{key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleDateString() : 'Never'}</span>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '70px',
      align: 'right',
      render: (key) => (
        <button type="button" className="text-btn" onClick={() => handleRevokeKey(key.id)}>
          Revoke
        </button>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <SectionHead
          level="page"
          title="Settings"
          lede="Your wallet, your plan, and keys for reading your data from a script."
        />
      </div>

      {keyError && <ErrorBanner message={keyError} />}

      <section className="part">
        <SectionHead level="small" title="Account" />
        <dl className="facts">
          <div>
            <dt>Wallet</dt>
            <dd className="mono">{user?.walletAddress ?? '…'}</dd>
          </div>
          <div>
            <dt>Plan</dt>
            <dd style={{ textTransform: 'capitalize' }}>{tier}</dd>
          </div>
          <div>
            <dt>Agents watched</dt>
            <dd>
              {agents?.length ?? '–'} of {agentLimit}
            </dd>
          </div>
        </dl>
        <div className="meter" role="presentation">
          <div style={{ width: `${usagePct}%` }} />
        </div>
        <div className="actions" style={{ marginTop: 24 }}>
          <Button variant="ghost" onClick={handleDisconnect}>
            {confirmDisconnect ? 'Press again to sign out' : 'Sign out'}
          </Button>
        </div>
      </section>

      <section className="part">
        <div className="part-head">
          <SectionHead level="small" title="API keys" />
          <Button variant={showCreateKey ? 'ghost' : 'primary'} size="sm" onClick={() => setShowCreateKey(!showCreateKey)}>
            {showCreateKey ? 'Cancel' : 'Make a key'}
          </Button>
        </div>

        {newRawKey && (
          <div className="newkey">
            <h2 className="display">Copy your new key now</h2>
            <p>We don&apos;t keep it, so this is the only time you will see it.</p>
            <code>{newRawKey}</code>
            <div className="actions">
              <Button onClick={handleCopyKey}>{copied ? 'Copied' : 'Copy it'}</Button>
              <Button variant="ghost" onClick={() => setNewRawKey(null)}>
                I saved it
              </Button>
            </div>
          </div>
        )}

        {showCreateKey && (
          <form onSubmit={handleCreateKey} className="form">
            <div className="form-grid">
              <label className="field">
                <span>What is it for?</span>
                <input
                  value={keyForm.name}
                  onChange={(e) => setKeyForm({ ...keyForm, name: e.target.value })}
                  required
                  placeholder="Deploy script"
                />
              </label>
              <div>
                <span className="form-label">What may it do?</span>
                <div className="ticks">
                  {['read', 'write'].map((scope) => (
                    <label key={scope} className="tick">
                      <input
                        type="checkbox"
                        checked={keyForm.scopes.includes(scope)}
                        onChange={() => toggleScope(scope)}
                      />
                      <span>{scope}</span>
                    </label>
                  ))}
                </div>
                <p className="field-hint">
                  Read is enough to look things up. Adding agents or alerts, from the CLI or your own code, needs
                  write too.
                </p>
              </div>
            </div>
            <div className="actions">
              <Button type="submit" disabled={creatingKey || !keyForm.name || keyForm.scopes.length === 0}>
                {creatingKey ? 'Making it…' : 'Make the key'}
              </Button>
            </div>
          </form>
        )}

        <Loaded
          from={keys}
          empty={
            !showCreateKey && (
              <div className="empty">
                <p>
                  <strong>No keys yet.</strong> A key lets a script or an agent read your data.{' '}
                  <Link href="/docs" className="part-link">
                    How to use one
                  </Link>
                </p>
              </div>
            )
          }
        >
          {(rows) => <DataTable columns={keyColumns} rows={rows} mobileCard />}
        </Loaded>
      </section>
    </div>
  );
}
