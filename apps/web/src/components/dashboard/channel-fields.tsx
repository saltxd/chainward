import { deliveryChannelOptions } from '@/lib/alertChannels';

export interface ChannelForm {
  channels: string[];
  webhookUrl: string;
  telegramChatId: string;
  discordWebhook: string;
}

const DISCORD_WEBHOOK_RE = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/.+$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d+$/;

/** What is wrong with the addresses typed so far; empty fields are not judged. */
export function channelErrors(form: ChannelForm): Partial<Record<keyof ChannelForm, string>> {
  const errors: Partial<Record<keyof ChannelForm, string>> = {};
  if (form.channels.includes('discord') && form.discordWebhook && !DISCORD_WEBHOOK_RE.test(form.discordWebhook)) {
    errors.discordWebhook = 'That is not a Discord webhook address.';
  }
  if (form.channels.includes('telegram') && form.telegramChatId && !TELEGRAM_CHAT_ID_RE.test(form.telegramChatId)) {
    errors.telegramChatId = 'A chat ID is a number.';
  }
  if (form.channels.includes('webhook') && form.webhookUrl && !form.webhookUrl.startsWith('https://')) {
    errors.webhookUrl = 'It has to start with https://';
  }
  return errors;
}

/** Only the addresses of the channels that are switched on. */
export function channelBody(form: ChannelForm) {
  const on = (channel: string, value: string) => (form.channels.includes(channel) && value ? value : undefined);
  return {
    channels: form.channels,
    webhookUrl: on('webhook', form.webhookUrl),
    telegramChatId: on('telegram', form.telegramChatId),
    discordWebhook: on('discord', form.discordWebhook),
  };
}

const FIELDS: { channel: string; key: Exclude<keyof ChannelForm, 'channels'>; label: string; placeholder: string }[] = [
  { channel: 'discord', key: 'discordWebhook', label: 'Discord webhook address', placeholder: 'https://discord.com/api/webhooks/…' },
  { channel: 'telegram', key: 'telegramChatId', label: 'Telegram chat ID', placeholder: '123456789' },
  { channel: 'webhook', key: 'webhookUrl', label: 'Your own address', placeholder: 'https://your-server.com/hook' },
];

const NAMES: Record<string, string> = { discord: 'Discord', telegram: 'Telegram', webhook: 'your own address' };
/** "Discord and your own address" */
export function channelNames(channels: string[]): string {
  return channels.map((c) => NAMES[c.trim()] ?? c).join(' and ');
}

interface ChannelFieldsProps {
  form: ChannelForm;
  onChange: (patch: Partial<ChannelForm>) => void;
  /** Channels an existing alert already uses, so they stay on offer. */
  current?: string[];
}

export function ChannelFields({ form, onChange, current }: ChannelFieldsProps) {
  const errors = channelErrors(form);
  return (
    <div>
      <span className="form-label">Where should we send it?</span>
      <div className="ticks">
        {deliveryChannelOptions(current).map((channel) => (
          <label key={channel} className="tick">
            <input
              type="checkbox"
              checked={form.channels.includes(channel)}
              onChange={(e) =>
                onChange({
                  channels: e.target.checked
                    ? [...form.channels, channel]
                    : form.channels.filter((c) => c !== channel),
                })
              }
            />
            <span>{channelNames([channel])}</span>
          </label>
        ))}
      </div>
      {FIELDS.some((f) => form.channels.includes(f.channel)) && (
        <div className="form-grid" style={{ marginTop: 22 }}>
          {FIELDS.filter((f) => form.channels.includes(f.channel)).map((f) => (
            <label key={f.key} className="field">
              <span>{f.label}</span>
              <input
                value={form[f.key]}
                onChange={(e) => onChange({ [f.key]: e.target.value })}
                placeholder={f.placeholder}
                required
                spellCheck={false}
                autoComplete="off"
                aria-invalid={errors[f.key] ? true : undefined}
              />
              {errors[f.key] && <span className="field-error">{errors[f.key]}</span>}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
