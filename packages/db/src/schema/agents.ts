import {
  pgTable,
  bigserial,
  bigint,
  text,
  boolean,
  integer,
  real,
  timestamp,
  uniqueIndex,
  index,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { users } from './users';

export const agentRegistry = pgTable(
  'agent_registry',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    chain: text('chain').notNull(), // 'base' | 'solana'
    walletAddress: text('wallet_address').notNull(),
    slug: text('slug').notNull(),
    agentName: text('agent_name'),
    agentFramework: text('agent_framework'), // 'elizaos' | 'olas' | 'virtuals' | 'agentkit' | 'custom'
    registrySource: text('registry_source').notNull().default('manual'), // 'erc8004' | 'olas' | 'virtuals' | 'manual' | 'heuristic'
    registryId: text('registry_id'),
    isSafe: boolean('is_safe').notNull().default(false),
    safeModules: text('safe_modules').array(),
    confidence: real('confidence').notNull().default(1.0),
    tags: text('tags').array(),
    projectUrl: text('project_url'),
    twitterHandle: text('twitter_handle'),
    agentType: text('agent_type'),
    classificationSource: text('classification_source').default('auto'),
    isPublic: boolean('is_public').notNull().default(false),
    isObservatory: boolean('is_observatory').notNull().default(false),
    acpAgentId: integer('acp_agent_id'),
    // Set on a row retired as a second page for a wallet another row already
    // has (letter case aside): the id of that page. A retired row stays hidden
    // and the indexer writes nothing under its spelling. FK to
    // agent_registry(id) ON DELETE SET NULL, migration 0028.
    duplicateOf: bigint('duplicate_of', { mode: 'number' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idx_agent_registry_unique').on(table.chain, table.walletAddress, table.userId),
    // The actual DB index is PARTIAL (WHERE is_observatory=true AND is_public=true) — Drizzle
    // doesn't have a clean way to express that, so we declare it as a regular index here.
    // The uniqueness constraint lives in migration 0013_agent_slug.sql.
    index('idx_agent_registry_chain_slug').on(table.chain, table.slug),
    // Not declared here: idx_agent_registry_page_wallet, UNIQUE (chain, LOWER(wallet_address))
    // WHERE is_observatory AND is_public (migration 0028), one public page per wallet in any case.
    index('idx_agent_registry_chain').on(table.chain),
    index('idx_agent_registry_framework').on(table.agentFramework),
    index('idx_agent_registry_user').on(table.userId),
  ],
);

/** Old /base slugs that now point at an agent's current slug (migration 0025). */
export const agentSlugRedirects = pgTable(
  'agent_slug_redirects',
  {
    chain: text('chain').notNull(),
    oldSlug: text('old_slug').notNull(),
    agentId: bigint('agent_id', { mode: 'number' })
      .notNull()
      .references(() => agentRegistry.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.chain, table.oldSlug] }),
    index('idx_agent_slug_redirects_agent').on(table.agentId),
  ],
);
