-- Phase 1 schema for the structured fact store.
-- Every fact carries a temporal validity window (valid_from, valid_to).
-- valid_to IS NULL means the fact is currently valid.

CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  attribute TEXT NOT NULL,
  value TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  source TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK(confidence IN ('EXTRACTED','INFERRED','AMBIGUOUS')),
  confirmed INTEGER NOT NULL DEFAULT 0 CHECK(confirmed IN (0,1)),
  confirmed_at TEXT,
  last_seen_at TEXT NOT NULL,
  evidence TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_facts_entity_attribute ON facts(entity, attribute);
CREATE INDEX IF NOT EXISTS idx_facts_current ON facts(entity, attribute) WHERE valid_to IS NULL;

-- Partial UNIQUE index: enforce at most one currently-valid fact per (entity, attribute).
-- Without this, a bug in updateFact (Task 5) or misuse of insertFact (Task 3) could create
-- two "current" rows; getCurrentFact would silently pick one. Surface as a constraint error.
CREATE UNIQUE INDEX IF NOT EXISTS idx_facts_unique_current
  ON facts(entity, attribute) WHERE valid_to IS NULL;
