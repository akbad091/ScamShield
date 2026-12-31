-- ============================================================
--  schema.sql creates the table of the history in a NEW, empty database.
--  You run it one time. The command is in README.md.
--  The original message is never stored.
--
--  Do you already have the table without visitor_id?
--  Do not use this file. Use migrations/001_visitor_id.sql.
-- ============================================================

-- IF NOT EXISTS: if the table is already there, do nothing.
-- NOT NULL: this column cannot be empty.
CREATE TABLE IF NOT EXISTS analyses (
  -- The number of the row. PostgreSQL makes it: 1, 2, 3...
  id          SERIAL PRIMARY KEY,
  -- The browser that owns this row (see services/visitor.js).
  visitor_id  UUID        NOT NULL,
  -- The level. CHECK refuses all other values.
  risk_level  VARCHAR(6)  NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  -- The short text from the AI. Links, emails and long numbers are hidden (see redact in index.js).
  summary     TEXT        NOT NULL,
  -- The date and time. NOW() puts it automatically.
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- An index is like the index of a book: PostgreSQL finds the rows of one visitor faster.
CREATE INDEX IF NOT EXISTS analyses_visitor_idx ON analyses (visitor_id, created_at DESC, id DESC);
