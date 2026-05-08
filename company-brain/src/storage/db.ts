import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Load `node:sqlite` (Node 22.5+ built-in) via createRequire instead of a static
// `import` so that Vite/Vitest's ESM transformer can't mangle the `node:`
// specifier. With a plain `import { DatabaseSync } from 'node:sqlite'`, Vite
// strips the prefix and tries to resolve a non-existent `sqlite` package.
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
type DatabaseSync = import('node:sqlite').DatabaseSync;

// Re-export the type alias so other modules can keep importing `Database`
// without churn. The runtime uses node:sqlite's DatabaseSync.
export type Database = DatabaseSync;

// schema.sql is co-located with this source file. Loaded once at module init.
const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  return db;
}

/**
 * Run `fn` inside a SQLite transaction. Commits if fn returns; rolls back if it throws.
 *
 * Replaces better-sqlite3's `db.transaction(fn)` API since node:sqlite doesn't
 * provide that helper — we use BEGIN/COMMIT/ROLLBACK directly.
 */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
