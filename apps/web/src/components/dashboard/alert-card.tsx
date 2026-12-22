'use client';

import { useState } from 'react';
import type { AlertConfig } from '@/lib/api';
import { api } from '@/lib/api';
import { ALERT_TYPES, alertTypeLabel, formatThreshold } from '@/lib/alertTypes';
import { shortAddress } from '@/lib/when';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/v2';
import { ChannelFields, channelBody, channelErrors, channelNames } from './channel-fields';

interface AlertCardProps {
  alert: AlertConfig;
  agentName: string | null;
  onTest: (id: number) => void;
  onToggle: (alert: AlertConfig) => void;
  onDelete: (id: number) => void;
  onUpdated: () => void;
  isTesting: boolean;
  isEditing: boolean;
  onEditStart: () => void;
  onEditCancel: () => void;
}

export function AlertCard({
  alert,
  agentName,
  onTest,
  onToggle,
  onDelete,
  onUpdated,
  isTesting,
  isEditing,
  onEditStart,
  onEditCancel,
}: AlertCardProps) {
  if (isEditing) {
    return (
      <EditForm
        alert={alert}
        onSave={() => { onEditCancel(); onUpdated(); }}
        onCancel={onEditCancel}
      />
    );
  }

  const threshold = formatThreshold(alert.thresholdValue, alert.thresholdUnit);

  return (
    <div className="row">
      <div className="row-main">
        <div className={`row-name${alert.enabled ? '' : ' quiet'}`}>
          {alertTypeLabel(alert.alertType)}
          {threshold && <span className="dim">{threshold}</span>}
        </div>
        <div className="row-sub">
          <span>{agentName ?? shortAddress(alert.walletAddress)}</span>
          <span>to {channelNames(alert.channels)}</span>
          {!alert.enabled && <span>Off</span>}
        </div>
      </div>
      <div className="row-side">
        <button type="button" className="text-btn" onClick={() => onTest(alert.id)} disabled={isTesting}>
          {isTesting ? 'Sending…' : 'Send a test'}
        </button>
        <button type="button" className="text-btn" onClick={onEditStart}>
          Edit
        </button>
        <button type="button" className="text-btn" onClick={() => onDelete(alert.id)}>
          Delete
        </button>
        <Switch
          enabled={alert.enabled}
          onChange={() => onToggle(alert)}
          label={alert.enabled ? 'Turn this alert off' : 'Turn this alert on'}
        />
      </div>
    </div>
  );
}

function EditForm({
  alert,
  onSave,
  onCancel,
}: {
  alert: AlertConfig;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    alertType: alert.alertType,
    thresholdValue: alert.thresholdValue ?? '',
    thresholdUnit: alert.thresholdUnit ?? 'usd',
    channels: [...alert.channels],
    webhookUrl: alert.webhookUrl ?? '',
    telegramChatId: alert.telegramChatId ?? '',
    discordWebhook: alert.discordWebhook ?? '',
  });
  const [saving, setSaving] = useState(false);
  const type = ALERT_TYPES[form.alertType];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateAlert(alert.id, {
        alertType: form.alertType,
        thresholdValue: form.thresholdValue || undefined,
        thresholdUnit: form.thresholdUnit,
        ...channelBody(form),
      });
      onSave();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'We could not save that', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="form form--row">
      <div className="form-grid">
        <label className="field">
          <span>Tell me when</span>
          <select value={form.alertType} onChange={(e) => setForm({ ...form, alertType: e.target.value })}>
            {Object.entries(ALERT_TYPES).map(([key, t]) => (
              <option key={key} value={key}>{t.label}</option>
            ))}
          </select>
        </label>
        {type?.hasThreshold !== false && (
          <label className="field">
            <span>{type?.thresholdLabel ?? 'More than'}</span>
            <div className="field-pair">
              <input
                value={form.thresholdValue}
                onChange={(e) => setForm({ ...form, thresholdValue: e.target.value })}
                placeholder="500"
                inputMode="decimal"
              />
              <select
                value={form.thresholdUnit}
                onChange={(e) => setForm({ ...form, thresholdUnit: e.target.value })}
                aria-label="Unit"
              >
                <option value="usd">Dollars</option>
                <option value="native">ETH</option>
                <option value="percentage">Percent</option>
              </select>
            </div>
          </label>
        )}
      </div>
      <ChannelFields form={form} current={alert.channels} onChange={(patch) => setForm({ ...form, ...patch })} />
      <div className="actions">
        <Button
          type="submit"
          disabled={saving || form.channels.length === 0 || Object.keys(channelErrors(form)).length > 0}
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="ghost" onClick={onCancel} type="button">
          Cancel
        </Button>
      </div>
    </form>
  );
}
