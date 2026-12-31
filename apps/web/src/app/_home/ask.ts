import { parseReplyContact } from '@chainward/common/brief-input';
import type { Wish } from './asked';

export const CONTACT_EMAIL = 'hello@chainward.ai';

export interface AskInput {
  program: string;
  contact: string;
  /** Left empty by people; bots fill it in. */
  website: string;
  /** What else they asked about. */
  about?: Wish;
}

export type AskResult = { ok: true } | { ok: false; message: string };

export type Network = 'x' | 'telegram';

/**
 * Where to answer: `to` is what we send, `shown` how the page repeats it. 'which' means a bare name that
 * could be on X or on Telegram, until the visitor picks one; null means we could not write there.
 */
export function readContact(raw: string, on: Network | null = null): { to: string; shown: string } | 'which' | null {
  const read = parseReplyContact(raw);
  if (!read) return null;
  if (read.method === 'email') return { to: read.value, shown: read.value };
  const method = read.method === 'unsaid' ? on : read.method;
  if (!method) return 'which';
  const name = read.value.replace(/^@|^.*\//, '');
  return method === 'x'
    ? { to: `x.com/${name}`, shown: `@${name} on X` }
    : { to: `t.me/${name}`, shown: `@${name} on Telegram` };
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
      const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (body?.error?.code === 'ASKS_USED_UP') {
        return { ok: false, message: `We are getting a lot of requests right now. Please write to ${CONTACT_EMAIL} instead.` };
      }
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
