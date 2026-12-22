// A request for a first payout check, typed into the home page by a visitor.
import { z } from 'zod';
import { parseBriefContact } from '@chainward/common';
import { inlineCode } from './briefNotify.js';
import type { DiscordPayload } from './opsDiscord.js';

export interface ScreenRequest {
  program: string;
  contact: string;
  contactMethod: 'email' | 'telegram';
}

const bodySchema = z.object({
  program: z
    .string()
    .max(400)
    .transform((s) => s.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim())
    .pipe(z.string().min(2).max(200)),
  contact: z.string().max(300),
  /** A field people never see. Bots fill it in. */
  website: z.string().max(2000).optional(),
});

export type ParsedScreenRequest =
  | { kind: 'request'; request: ScreenRequest }
  | { kind: 'bot' }
  | { kind: 'invalid'; field: 'program' | 'contact' };

export function parseScreenRequest(body: unknown): ParsedScreenRequest {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { kind: 'invalid', field: field === 'contact' ? 'contact' : 'program' };
  }
  const { program, contact, website } = parsed.data;
  if (website?.trim()) return { kind: 'bot' };
  for (const contactMethod of ['email', 'telegram'] as const) {
    const value = parseBriefContact(contact, contactMethod);
    if (value) return { kind: 'request', request: { program, contact: value, contactMethod } };
  }
  return { kind: 'invalid', field: 'contact' };
}

/** The ops message for one request. `mentionId` is the Discord user to ping; without it nobody is. */
export function screenRequestPayload(request: ScreenRequest, mentionId?: string): DiscordPayload {
  const ping = mentionId && /^\d{15,22}$/.test(mentionId) ? mentionId : null;
  return {
    content: [
      `${ping ? `<@${ping}> ` : ''}🧵 **Someone asked for a payout check**`,
      `**Program:** ${inlineCode(request.program)}`,
      `**Answer to:** ${inlineCode(request.contact)} _(${request.contactMethod})_`,
    ].join('\n'),
    allowed_mentions: ping ? { parse: [], users: [ping] } : { parse: [] },
  };
}
