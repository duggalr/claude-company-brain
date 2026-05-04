import { describe, it, expect } from 'vitest';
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
});
