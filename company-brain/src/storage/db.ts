import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// schema.sql is co-located with this source file. Loaded once at module init.
// Note: if a dist/ build step is ever added, schema.sql must be copied alongside
// the emitted JS — otherwise import.meta.url will resolve to a directory that
// has no schema.sql.
const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

export function openDb(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  return db;
}
