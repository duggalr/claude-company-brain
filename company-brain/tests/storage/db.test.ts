import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../src/storage/db.js';

describe('openDb', () => {
  it('creates the facts table on a fresh in-memory database', () => {
    const db = openDb(':memory:');
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='facts'")
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('facts');
  });

  it('is idempotent — calling openDb twice does not error', () => {
    const db = openDb(':memory:');
    expect(() => openDb(':memory:')).not.toThrow();
  });

  it('is idempotent against a real file-based DB (process-restart scenario)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cb-test-'));
    const dbPath = join(tmp, 'facts.sqlite');
    try {
      const db1 = openDb(dbPath);
      db1.close();
      expect(() => openDb(dbPath)).not.toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
