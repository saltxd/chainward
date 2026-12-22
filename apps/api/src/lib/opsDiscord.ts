export interface DiscordPayload {
  content: string;
  /** Nobody is pinged unless listed here: text typed by a visitor must never reach the channel as a mention. */
  allowed_mentions: { parse: never[]; users?: string[] };
}

/** Posts to the ops channel. Null when no webhook is configured. */
export async function postToOpsDiscord(body: DiscordPayload): Promise<Response | null> {
  const webhookUrl = process.env.DIGEST_DISCORD_WEBHOOK;
  if (!webhookUrl) return null;
  return fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
}
