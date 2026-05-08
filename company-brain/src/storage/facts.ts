import type { Database } from './db.js';
import { withTransaction } from './db.js';

export type Confidence = 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS';

export interface FactRow {
  id: number;
  entity: string;
  attribute: string;
  value: string;
  validFrom: string;
  validTo: string | null;
  source: string;
  confidence: Confidence;
  confirmed: boolean;
  confirmedAt: string | null;
  lastSeenAt: string;
  evidence: string | null;
}

export interface InsertFactInput {
  entity: string;
  attribute: string;
  value: string;
  source: string;
  confidence: Confidence;
  validFrom?: string;     // defaults to now; last_seen_at always records the actual call time
  evidence?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

interface RawFactRow {
  id: number;
  entity: string;
  attribute: string;
  value: string;
  valid_from: string;
  valid_to: string | null;
  source: string;
  confidence: Confidence;
  confirmed: number;
  confirmed_at: string | null;
  last_seen_at: string;
  evidence: string | null;
}

function rowToFact(r: RawFactRow): FactRow {
  return {
    id: r.id,
    entity: r.entity,
    attribute: r.attribute,
    value: r.value,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    source: r.source,
    confidence: r.confidence,
    confirmed: r.confirmed === 1,
    confirmedAt: r.confirmed_at,
    lastSeenAt: r.last_seen_at,
    evidence: r.evidence,
  };
}

export function insertFact(db: Database, input: InsertFactInput): FactRow {
  const now = nowIso();
  const validFrom = input.validFrom ?? now;
  const stmt = db.prepare(`
    INSERT INTO facts (entity, attribute, value, valid_from, valid_to, source, confidence, confirmed, last_seen_at, evidence)
    VALUES (?, ?, ?, ?, NULL, ?, ?, 0, ?, ?)
  `);
  const result = stmt.run(
    input.entity,
    input.attribute,
    input.value,
    validFrom,
    input.source,
    input.confidence,
    now,
    input.evidence ?? null
  );
  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(result.lastInsertRowid as number) as unknown as RawFactRow;
  return rowToFact(row);
}

export function getCurrentFact(db: Database, entity: string, attribute: string): FactRow | undefined {
  const row = db
    .prepare(`SELECT * FROM facts WHERE entity = ? AND attribute = ? AND valid_to IS NULL`)
    .get(entity, attribute) as unknown as RawFactRow | undefined;
  return row ? rowToFact(row) : undefined;
}

export function listFacts(db: Database, entity: string): FactRow[] {
  const rows = db
    .prepare(`SELECT * FROM facts WHERE entity = ? AND valid_to IS NULL ORDER BY attribute ASC`)
    .all(entity) as unknown as RawFactRow[];
  return rows.map(rowToFact);
}

export interface UpdateFactInput {
  entity: string;
  attribute: string;
  value: string;
  source: string;
  confidence: Confidence;
  evidence?: string;
}

export function updateFact(db: Database, input: UpdateFactInput): FactRow {
  const now = nowIso();
  const newId = withTransaction(db, () => {
    const current = db
      .prepare(`SELECT id FROM facts WHERE entity = ? AND attribute = ? AND valid_to IS NULL`)
      .get(input.entity, input.attribute) as { id: number } | undefined;

    if (!current) {
      throw new Error(`no current fact for ${input.entity}.${input.attribute}`);
    }

    db.prepare(`UPDATE facts SET valid_to = ? WHERE id = ?`).run(now, current.id);

    const result = db
      .prepare(`
        INSERT INTO facts (entity, attribute, value, valid_from, valid_to, source, confidence, confirmed, last_seen_at, evidence)
        VALUES (?, ?, ?, ?, NULL, ?, ?, 0, ?, ?)
      `)
      .run(input.entity, input.attribute, input.value, now, input.source, input.confidence, now, input.evidence ?? null);

    return result.lastInsertRowid as number;
  });

  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(newId) as unknown as RawFactRow;
  return rowToFact(row);
}

export function confirmFact(db: Database, id: number): FactRow {
  const now = nowIso();
  const result = db
    .prepare(`UPDATE facts SET confirmed = 1, confirmed_at = ? WHERE id = ?`)
    .run(now, id);
  if (result.changes === 0) {
    throw new Error(`fact ${id} not found`);
  }
  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(id) as unknown as RawFactRow;
  return rowToFact(row);
}
