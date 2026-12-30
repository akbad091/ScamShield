-- The original message is never stored.
CREATE TABLE IF NOT EXISTS analyses (
  id          SERIAL PRIMARY KEY,
  risk_level  VARCHAR(6)  NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  summary     TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
