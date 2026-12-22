import { parseBriefContact } from '@chainward/common/brief-input';

export const CONTACT_EMAIL = 'hello@chainward.ai';

export interface AskInput {
  program: string;
  contact: string;
  /** Left empty by people; bots fill it in. */
  website: string;
}

export type AskResult = { ok: true } | { ok: false; message: string };

/** An email address or a Telegram handle, in the shape the API accepts; null for anything else. */
export function readContact(raw: string): string | null {
  const s = raw.trim().replace(/^https?:\/\/(?:t|telegram)\.me\//i, '');
  return parseBriefContact(s, 'email') ?? parseBriefContact(s, 'telegram');
}

const FAILED = `That didn't go through on our side. Please write to ${CONTACT_EMAIL} instead.`;

/** Sends the request for a first check. Never throws: a failure always tells the visitor what to do next. */
export async function sendAsk(input: AskInput): Promise<AskResult> {
  try {
    const res = await fetch('/api/screen/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { ok: true };
    if (res.status === 429) {
      return { ok: false, message: `We already have a few requests from you. If something is missing, write to ${CONTACT_EMAIL}.` };
    }
    return { ok: false, message: FAILED };
  } catch {
    return { ok: false, message: FAILED };
  }
}

/**
 * The program named in a link we sent, `/?p=Example`, so the person who opens it finds the form filled in.
 * Plain text, one line, short enough to be a name.
 */
export function invitedProgram(search: string): string {
  const raw = new URLSearchParams(search).get('p') ?? '';
  return raw.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60);
}
