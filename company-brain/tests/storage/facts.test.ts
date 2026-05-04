import { describe, it, expect, beforeEach } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../../src/storage/db.js';
import { insertFact, getCurrentFact, listFacts } from '../../src/storage/facts.js';

describe('facts: insert + get current', () => {
  let db: Database;

  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('inserts a fact and reads it back as the current value', () => {
    insertFact(db, {
      entity: 'joygram',
      attribute: 'auth_strategy',
      value: 'Supabase magic-link',
      source: 'manual_init',
      confidence: 'EXTRACTED',
    });

    const fact = getCurrentFact(db, 'joygram', 'auth_strategy');
    expect(fact).toBeDefined();
    expect(fact?.value).toBe('Supabase magic-link');
    expect(fact?.confidence).toBe('EXTRACTED');
    expect(fact?.confirmed).toBe(false);
    expect(fact?.validTo).toBeNull();
  });

  it('returns undefined when no fact exists for the entity/attribute', () => {
    const fact = getCurrentFact(db, 'joygram', 'auth_strategy');
    expect(fact).toBeUndefined();
  });
});

describe('facts: listFacts', () => {
  let db: Database;

  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('returns all currently-valid facts for an entity', () => {
    insertFact(db, { entity: 'joygram', attribute: 'auth_strategy', value: 'Supabase magic-link', source: 'manual_init', confidence: 'EXTRACTED' });
    insertFact(db, { entity: 'joygram', attribute: 'stack', value: 'Next.js + Supabase', source: 'auto_detect', confidence: 'EXTRACTED' });
    insertFact(db, { entity: 'poolshark', attribute: 'stack', value: 'React Native', source: 'auto_detect', confidence: 'EXTRACTED' });

    const facts = listFacts(db, 'joygram');
    expect(facts).toHaveLength(2);
    const attributes = facts.map((f) => f.attribute).sort();
    expect(attributes).toEqual(['auth_strategy', 'stack']);
  });

  it('returns empty array when entity has no facts', () => {
    const facts = listFacts(db, 'nonexistent');
    expect(facts).toEqual([]);
  });
});
