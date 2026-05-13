-- Prototype schema: minimum viable for connector-init validation.
-- Two tables: init_runs (one row per init), facts (rows per extracted fact).
-- Re-running init creates a new version; old versions stay in place.

CREATE TABLE IF NOT EXISTS init_runs (
  version_id    TEXT PRIMARY KEY,
  connector     TEXT NOT NULL,
  ran_at        TEXT NOT NULL,
  input_summary TEXT,
  fact_count    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS facts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  init_version TEXT NOT NULL,
  connector    TEXT NOT NULL,
  category     TEXT NOT NULL,
  entity       TEXT NOT NULL,
  attribute    TEXT NOT NULL,
  value        TEXT NOT NULL,
  evidence     TEXT,
  confidence   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (init_version) REFERENCES init_runs(version_id)
);

CREATE INDEX IF NOT EXISTS idx_facts_version   ON facts(init_version);
CREATE INDEX IF NOT EXISTS idx_facts_connector ON facts(connector);
