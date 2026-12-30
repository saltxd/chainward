'use client';

import { useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, type AlertConfig, type AlertEvent, type Agent } from '@/lib/api';
import { useApi } from '@/hooks/use-api';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Loaded } from '@/components/ui/loaded';
import { useToast } from '@/components/ui/toast';
import { AlertCard } from '@/components/dashboard/alert-card';
import { ChannelFields, channelBody, channelErrors, channelNames } from '@/components/dashboard/channel-fields';
import { alertEventStatus, type AlertEventStatus } from '@/lib/alertChannels';
import { ALERT_TYPES } from '@/lib/alertTypes';
import { shortAddress, shortTime } from '@/lib/when';
import { SectionHead, Button, DataTable, type Column } from '@/components/v2';

/** Delivery dot colour: a missing destination is amber like "pending", only a failed send is red. */
const STATUS_COLOR: Record<AlertEventStatus, string> = {
  delivered: 'var(--good)',
  failed: 'var(--danger)',
  setup: 'var(--amber)',
  pending: 'var(--amber)',
};

type AlertPresetKey = 'failed_tx' | 'gas_spike' | 'inactivity';

const ALERT_PRESETS: Record<AlertPresetKey, {
  label: string;
  description: string;
  alertType: AlertPresetKey;
  thresholdValue?: string;
  thresholdUnit?: string;
  lookback: string;
  cooldown: string;
}> = {
  failed_tx: {
    label: 'A transaction fails',
    description: 'Know as soon as one of its transactions fails.',
    alertType: 'failed_tx',
    lookback: '1h',
    cooldown: '1m',
  },
  gas_spike: {
    label: 'Gas costs spike',
    description: 'Know when it pays far more gas than usual.',
    alertType: 'gas_spike',
    thresholdValue: '25',
    thresholdUnit: 'usd',
    lookback: '1h',
    cooldown: '5m',
  },
  inactivity: {
    label: 'It goes quiet',
    description: 'Know when it stops doing anything on Base.',
    alertType: 'inactivity',
    lookback: '24h',
    cooldown: '1h',
  },
};

function getPresetFormPatch(presetKey: AlertPresetKey, walletAddress?: string) {
  const preset = ALERT_PRESETS[presetKey];
  const config = ALERT_TYPES[preset.alertType]!;

  return {
    ...(walletAddress ? { walletAddress } : {}),
    alertType: preset.alertType,
    thresholdValue: config.hasThreshold ? (preset.thresholdValue ?? '500') : '',
    thresholdUnit: preset.thresholdUnit ?? config.defaultUnit,
    lookback: preset.lookback,
    cooldown: preset.cooldown,
  };
}

const EXPLORER_BASE: Record<string, string> = {
  base: 'https://basescan.org/tx/',
  solana: 'https://solscan.io/tx/',
};

function txUrl(chain: string, hash: string): string {
  return `${EXPLORER_BASE[chain] ?? EXPLORER_BASE.base}${hash}`;
}

export default function AlertsPage() {
  return (
    <Suspense>
      <AlertsContent />
    </Suspense>
  );
}

const LOOKBACKS = [['5m', '5 minutes'], ['1h', '1 hour'], ['6h', '6 hours'], ['24h', '24 hours'], ['7d', '7 days']];
const IDLE_WINDOWS = [['6h', '6 hours'], ['12h', '12 hours'], ['24h', '24 hours'], ['48h', '48 hours'], ['7d', '7 days']];
const COOLDOWNS = [['1m', 'Minute'], ['5m', '5 minutes'], ['15m', '15 minutes'], ['1h', 'Hour']];

function AlertsContent() {
  const searchParams = useSearchParams();
  const { data: alertList, loading, error, refetch } = useApi<AlertConfig[]>(
    () => api.getAlerts(),
    [],
  );
  const { data: agents } = useApi<Agent[]>(() => api.getAgents(), []);
  const sent = useApi<AlertEvent[]>(
    () => api.getAlertEvents({ limit: '20' }),
    [],
  );
  const { toast } = useToast();

  // Agent name lookup map
  const agentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    if (agents) {
      for (const a of agents) {
        if (a.agentName) map.set(a.walletAddress, a.agentName);
      }
    }
    return map;
  }, [agents]);

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    walletAddress: '',
    chain: 'base',
    alertType: 'large_transfer',
    thresholdValue: '500',
    thresholdUnit: 'usd',
    channels: [] as string[],
    webhookUrl: '',
    telegramChatId: '',
    discordWebhook: '',
    lookback: '1h',
    cooldown: '5m',
  });
  const [creating, setCreating] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [didApplyQueryPreset, setDidApplyQueryPreset] = useState(false);

  const hasUrlErrors = Object.keys(channelErrors(form)).length > 0;
  const currentTypeConfig = ALERT_TYPES[form.alertType];
  const defaultWallet = form.walletAddress || agents?.[0]?.walletAddress || '';

  function applyPreset(presetKey: AlertPresetKey, walletAddress = defaultWallet) {
    setShowCreate(true);
    setForm((current) => ({
      ...current,
      ...getPresetFormPatch(presetKey, walletAddress || undefined),
    }));
  }

  useEffect(() => {
    if (didApplyQueryPreset || !agents) return;

    const presetParam = searchParams.get('preset');
    const walletParam = searchParams.get('wallet');
    const matchedWallet = walletParam
      ? agents.find((agent) => agent.walletAddress.toLowerCase() === walletParam.toLowerCase())?.walletAddress
      : undefined;
    const presetKey: AlertPresetKey = presetParam === 'gas_spike' || presetParam === 'inactivity'
      ? presetParam
      : 'failed_tx';

    if (presetParam || matchedWallet) {
      applyPreset(presetKey, matchedWallet ?? agents[0]?.walletAddress ?? '');
    }

    setDidApplyQueryPreset(true);
  }, [agents, didApplyQueryPreset, searchParams]);

  async function handleTestAlert(id: number) {
    setTestingId(id);
    try {
      await api.testAlert(id);
      toast('Test alert on its way', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to send test alert', 'error');
    } finally {
      setTestingId(null);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await api.createAlert({
        walletAddress: form.walletAddress,
        chain: form.chain,
        alertType: form.alertType,
        ...(currentTypeConfig?.hasThreshold && {
          thresholdValue: form.thresholdValue,
          thresholdUnit: form.thresholdUnit,
        }),
        lookbackWindow: form.lookback,
        ...channelBody(form),
        cooldown: form.cooldown,
      });
      setShowCreate(false);
      toast('Alert created', 'success');
      refetch();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create alert', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function toggleAlert(alert: AlertConfig) {
    try {
      await api.updateAlert(alert.id, { enabled: !alert.enabled });
      toast(alert.enabled ? 'Alert off' : 'Alert on', 'info');
      refetch();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to toggle alert', 'error');
    }
  }

  async function deleteAlert(id: number) {
    try {
      await api.deleteAlert(id);
      toast('Alert deleted', 'info');
      refetch();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete alert', 'error');
    }
  }

  const presetDescription = ALERT_PRESETS[form.alertType as AlertPresetKey]?.description;

  const eventColumns: Column<AlertEvent>[] = [
    {
      key: 'status',
      header: '',
      width: '10px',
      render: (event) => {
        const { status, label } = alertEventStatus(event);
        return (
          <span className="dot" role="img" aria-label={label} title={label} style={{ background: STATUS_COLOR[status] }} />
        );
      },
    },
    {
      key: 'time',
      header: 'When',
      width: 'minmax(130px, 0.6fr)',
      render: (event) => <span className="quiet">{shortTime(event.timestamp)}</span>,
    },
    {
      key: 'title',
      header: 'What happened',
      width: 'minmax(200px, 2fr)',
      render: (event) => (
        <span className="words">
          <span className={event.severity === 'critical' ? 'failed' : undefined}>{event.title}</span>
          {event.description && <span className="quiet event-more">{event.description}</span>}
        </span>
      ),
    },
    {
      key: 'channels',
      header: 'Sent to',
      width: '150px',
      render: (event) => {
        const { status, label } = alertEventStatus(event);
        return (
          <span className="words dim">
            {event.deliveryChannel ? channelNames(event.deliveryChannel.split(',')) : 'Nowhere yet'}
            {status === 'failed' && <span className="failed event-more">{label}</span>}
          </span>
        );
      },
    },
    {
      key: 'tx',
      header: '',
      align: 'right',
      width: '60px',
      render: (event) =>
        event.triggerTxHash ? (
          <a className="part-link" href={txUrl(event.chain, event.triggerTxHash)} target="_blank" rel="noopener noreferrer">
            Open
          </a>
        ) : null,
    },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <SectionHead
          level="page"
          title="Alerts"
          lede="A message on Discord or your own server when something goes wrong with an agent."
        />
        <Button variant={showCreate ? 'ghost' : 'primary'} onClick={() => setShowCreate(!showCreate)}>
          {showCreate ? 'Cancel' : 'New alert'}
        </Button>
      </div>

      {error && <ErrorBanner message={error} onRetry={refetch} />}

      {showCreate && (
        <form onSubmit={handleCreate} className="form">
          <div>
            <span className="form-label">Start with</span>
            <div className="picks">
              {(Object.keys(ALERT_PRESETS) as AlertPresetKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  aria-pressed={form.alertType === key}
                  className="pick"
                >
                  {ALERT_PRESETS[key].label}
                </button>
              ))}
            </div>
            {presetDescription && <p className="field-hint">{presetDescription}</p>}
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Agent</span>
              <select
                value={form.walletAddress}
                onChange={(e) => setForm({ ...form, walletAddress: e.target.value })}
                required
              >
                <option value="">Pick one</option>
                {agents?.map((a) => (
                  <option key={a.id} value={a.walletAddress}>
                    {a.agentName ?? shortAddress(a.walletAddress)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tell me when</span>
              <select
                value={form.alertType}
                onChange={(e) => {
                  const alertType = e.target.value;
                  const type = ALERT_TYPES[alertType];
                  setForm({
                    ...form,
                    alertType,
                    thresholdUnit: type?.defaultUnit ?? 'usd',
                    thresholdValue: type?.hasThreshold ? form.thresholdValue : '',
                  });
                }}
              >
                {Object.entries(ALERT_TYPES).map(([key, type]) => (
                  <option key={key} value={key}>{type.label}</option>
                ))}
              </select>
            </label>
            {currentTypeConfig?.hasThreshold && (
              <label className="field">
                <span>{currentTypeConfig.thresholdLabel ?? 'More than'}</span>
                <div className="field-pair">
                  <input
                    value={form.thresholdValue}
                    onChange={(e) => setForm({ ...form, thresholdValue: e.target.value })}
                    placeholder={form.alertType === 'idle_balance' ? '50' : '500'}
                    inputMode="decimal"
                  />
                  {form.alertType !== 'idle_balance' && (
                    <select
                      value={form.thresholdUnit}
                      onChange={(e) => setForm({ ...form, thresholdUnit: e.target.value })}
                      aria-label="Unit"
                    >
                      <option value="usd">Dollars</option>
                      <option value="native">ETH</option>
                      <option value="percentage">Percent</option>
                    </select>
                  )}
                </div>
                {form.alertType === 'idle_balance' && (
                  <p className="field-hint">Fires when it holds more than this and sends nothing for that long.</p>
                )}
              </label>
            )}
            <label className="field">
              <span>{form.alertType === 'idle_balance' ? 'Idle for' : 'Looking back over'}</span>
              <select value={form.lookback} onChange={(e) => setForm({ ...form, lookback: e.target.value })}>
                {(form.alertType === 'idle_balance' ? IDLE_WINDOWS : LOOKBACKS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>At most once every</span>
              <select value={form.cooldown} onChange={(e) => setForm({ ...form, cooldown: e.target.value })}>
                {COOLDOWNS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <ChannelFields form={form} onChange={(patch) => setForm({ ...form, ...patch })} />

          <div className="actions">
            <Button type="submit" disabled={creating || form.channels.length === 0 || hasUrlErrors}>
              {creating ? 'Creating it…' : 'Create the alert'}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <Skeleton className="h-40" />
      ) : alertList && alertList.length > 0 ? (
        <div className="rows">
          {alertList.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              agentName={agentNameMap.get(alert.walletAddress) ?? null}
              onTest={handleTestAlert}
              onToggle={toggleAlert}
              onDelete={deleteAlert}
              onUpdated={refetch}
              isTesting={testingId === alert.id}
              isEditing={editingId === alert.id}
              onEditStart={() => setEditingId(alert.id)}
              onEditCancel={() => setEditingId(null)}
            />
          ))}
        </div>
      ) : (
        !error && !showCreate && (
          <div className="empty">
            {agents && agents.length === 0 ? (
              <p>
                <strong>Nothing to watch yet.</strong> Add an agent first, then come back for its alerts.
              </p>
            ) : (
              <>
                <p>
                  <strong>No alerts yet.</strong> Tell me when:
                </p>
                <div className="picks">
                  {agents &&
                    (Object.keys(ALERT_PRESETS) as AlertPresetKey[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => applyPreset(key, agents[0]!.walletAddress)}
                        className="pick"
                      >
                        {ALERT_PRESETS[key].label}
                      </button>
                    ))}
                </div>
              </>
            )}
          </div>
        )
      )}

      <section className="part">
        <SectionHead level="small" title="What we sent" />
        <Loaded
          from={sent}
          empty={<DataTable columns={eventColumns} rows={[]} empty="Nothing has set off an alert yet." mobileCard />}
        >
          {(rows) => <DataTable columns={eventColumns} rows={rows} mobileCard />}
        </Loaded>
      </section>
    </div>
  );
}
