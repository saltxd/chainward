// A request for a first payout check, typed into the home page by a visitor.
import { z } from 'zod';
import { parseReplyContact, type ReplyContact } from '@chainward/common';
import { inlineCode } from './briefNotify.js';
import type { DiscordPayload } from './opsDiscord.js';

const WISHES = { full: 'the full check', watch: 'monitoring after the payout' } as const;
type Wish = keyof typeof WISHES;

export interface ScreenRequest {
  program: string;
  contact: string;
  contactMethod: ReplyContact['method'];
  /** Asked about beside the free check. */
  about?: Wish;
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
  // A value we don't know must not cost us the request.
  about: z.enum(['full', 'watch']).optional().catch(undefined),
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
  const { program, contact, website, about } = parsed.data;
  if (website?.trim()) return { kind: 'bot' };
  const to = parseReplyContact(contact);
  if (!to) return { kind: 'invalid', field: 'contact' };
  return { kind: 'request', request: { program, contact: to.value, contactMethod: to.method, ...(about && { about }) } };
}

const WHERE: Record<ReplyContact['method'], string> = {
  email: 'email',
  x: 'X',
  telegram: 'Telegram',
  // Pages opened before the form asked can still send one.
  unsaid: 'X or Telegram, they did not say: ask there before sending anything private',
};

/** What our own copy says: null when this request could not be saved, so the message is all there is of it. */
type Saved = { missed: number } | null;

/** The ops message for one request. `mentionId` is the Discord user to ping; without it nobody is. */
export function screenRequestPayload(request: ScreenRequest, mentionId?: string, saved: Saved = { missed: 0 }): DiscordPayload {
  const ping = mentionId && /^\d{15,22}$/.test(mentionId) ? mentionId : null;
  return {
    content: [
      `${ping ? `<@${ping}> ` : ''}🧵 **Someone asked for a payout check**`,
      `**Program:** ${inlineCode(request.program)}`,
      `**Answer to:** ${inlineCode(request.contact)} _(${WHERE[request.contactMethod]})_`,
      ...(request.about ? [`**Also asked about:** ${WISHES[request.about]}`] : []),
      ...(saved ? [] : ['⚠️ Not saved in our database: this message is the only copy.']),
      ...(saved?.missed ? [`⚠️ ${saved.missed} earlier never reached this channel. Look in screen_requests.`] : []),
    ].join('\n'),
    allowed_mentions: ping ? { parse: [], users: [ping] } : { parse: [] },
  };
}
