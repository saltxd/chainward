-- 0029: screen_requests, what a program typed into the home page form when it asked for a
-- first payout check. Until now the message to the ops channel was the only copy: one
-- missed or deleted there was gone. A contact is personal data, so the API removes rows
-- older than a year when a new one comes in.
-- NOT a hypertable.

CREATE TABLE IF NOT EXISTS screen_requests (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  program         text NOT NULL,
  contact         text NOT NULL,
  contact_method  text NOT NULL,               -- email, x, telegram or unsaid
  about           text,                        -- full or watch: asked about beside the free check
  told_at         timestamptz,                 -- when the ops channel took it; empty = nobody was told
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_screen_requests_created_at
  ON screen_requests (created_at DESC);
