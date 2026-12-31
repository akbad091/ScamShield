-- ============================================================
--  001_visitor_id.sql adds visitor_id to an EXISTING analyses table.
--  You run it one time, by hand. For a new database, use schema.sql.
--
--  The old records stay in the table and do not change.
--  Their visitor_id is NULL (nobody), so no visitor can see or delete them.
--  This file has no UPDATE and no DELETE.
-- ============================================================

-- BEGIN and COMMIT: do everything, or nothing if there is an error.
BEGIN;

-- No DEFAULT: the old records get NULL, not the id of a visitor.
ALTER TABLE analyses ADD COLUMN visitor_id UUID;

-- Each new record must have a visitor_id.
-- NOT VALID: do not check the old records, only the new ones.
ALTER TABLE analyses ADD CONSTRAINT visitor_id_required
  CHECK (visitor_id IS NOT NULL) NOT VALID;

-- The same index as in schema.sql.
CREATE INDEX analyses_visitor_idx ON analyses (visitor_id, created_at DESC, id DESC);

COMMIT;
