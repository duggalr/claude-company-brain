import { describe, it, expect, beforeEach } from 'vitest';
import type { Database } from '../../src/storage/db.js';
import { openDb } from '../../src/storage/db.js';
import { insertFact, getCurrentFact, listFacts, updateFact, confirmFact } from '../../src/storage/facts.js';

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

describe('facts: updateFact (temporal window)', () => {
  let db: Database;

  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('closes the old window and opens a new current window when value changes', () => {
    insertFact(db, { entity: 'joygram', attribute: 'auth_strategy', value: 'Supabase magic-link', source: 'manual_init', confidence: 'EXTRACTED' });

    updateFact(db, {
      entity: 'joygram',
      attribute: 'auth_strategy',
      value: 'NextAuth',
      source: 'github_diff',
      confidence: 'EXTRACTED',
    });

    const current = getCurrentFact(db, 'joygram', 'auth_strategy');
    expect(current?.value).toBe('NextAuth');
    expect(current?.validTo).toBeNull();

    const allRows = db.prepare(`SELECT value, valid_to FROM facts WHERE entity = ? AND attribute = ? ORDER BY id`).all('joygram', 'auth_strategy') as { value: string; valid_to: string | null }[];
    expect(allRows).toHaveLength(2);
    expect(allRows[0].value).toBe('Supabase magic-link');
    expect(allRows[0].valid_to).not.toBeNull();
    expect(allRows[1].value).toBe('NextAuth');
    expect(allRows[1].valid_to).toBeNull();
  });

  it('throws if no current fact exists to update', () => {
    expect(() =>
      updateFact(db, {
        entity: 'joygram',
        attribute: 'auth_strategy',
        value: 'NextAuth',
        source: 'github_diff',
        confidence: 'EXTRACTED',
      })
    ).toThrow(/no current fact/i);
  });
});

describe('facts: confirmFact', () => {
  let db: Database;

  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('marks an unconfirmed fact as confirmed and stamps confirmed_at', () => {
    const fact = insertFact(db, {
      entity: 'joygram',
      attribute: 'auth_strategy',
      value: 'Supabase magic-link',
      source: 'manual_init',
      confidence: 'EXTRACTED',
    });
    expect(fact.confirmed).toBe(false);

    const confirmed = confirmFact(db, fact.id);
    expect(confirmed.confirmed).toBe(true);
    expect(confirmed.confirmedAt).not.toBeNull();
  });

  it('throws when confirming a fact that does not exist', () => {
    expect(() => confirmFact(db, 99999)).toThrow(/not found/i);
  });
});
