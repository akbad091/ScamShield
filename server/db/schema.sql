-- ============================================================
--  schema.sql creates the table of the history.
--  You run it one time. The command is in README.md.
--  The original message is never stored.
-- ============================================================

-- IF NOT EXISTS: if the table is already there, do nothing.
-- NOT NULL: this column cannot be empty.
CREATE TABLE IF NOT EXISTS analyses (
  -- The number of the row. PostgreSQL makes it: 1, 2, 3...
  id          SERIAL PRIMARY KEY,
  -- The level. CHECK refuses all other values.
  risk_level  VARCHAR(6)  NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  -- The short text from the AI. Links, emails and long numbers are hidden (see redact in index.js).
  summary     TEXT        NOT NULL,
  -- The date and time. NOW() puts it automatically.
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
