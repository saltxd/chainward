import { bigint, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** One row per request from the home page form (migration 0029). An empty `toldAt`: the ops channel never took it. */
export const screenRequests = pgTable('screen_requests', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  program: text('program').notNull(),
  contact: text('contact').notNull(),
  contactMethod: text('contact_method').notNull(),
  about: text('about'),
  toldAt: timestamp('told_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
