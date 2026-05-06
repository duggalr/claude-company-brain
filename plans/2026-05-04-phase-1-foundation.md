# Company Brain — Phase 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the smallest end-to-end vertical slice of Company Brain — running `/company-brain init` in any project produces a populated `.company-brain/facts.sqlite` and a "what I think this project is" markdown summary, with one working connector (GitHub auto-detect).

**Architecture:** A Claude Code plugin (`company-brain/`) implementing the Phase 1 subset of the design at `company-brain-design.html`. SQLite-backed structured fact store with temporal validity windows from day one. Strict per-connector interface (`describe` / `init` / `pull`). One connector implemented (GitHub), one slash command exposed (`/company-brain init`).

**Tech Stack:**
- Node.js (>= 20) + TypeScript (strict mode)
- `better-sqlite3` for embedded SQL with sync API
- `vitest` for tests (fast, modern, sync-friendly)
- Claude Code plugin manifest format

**What this plan does NOT cover (deferred to later phases):**
- SessionStart hook + digest (Phase 2)
- `/refresh`, `/review`, `/explain`, contradiction interactive flow (Phase 3 — the underlying *fact-update* logic IS in Phase 1, but the user-facing review surface is Phase 3)
- Connectors beyond GitHub (Phase 4)
- Free-text side, embeddings, BM25 (Phase 5)
- MCP server (Phase 6)
- LLM extractor / prose-to-fact bridge (Phase 7)

---

## File Structure

Plugin lives at `company-brain/` (sibling to the deprecated `joygram-stack/`, which is left alone).

```
company-brain/
├── .claude-plugin/
│   └── plugin.json                         # Claude Code plugin manifest
├── commands/
│   └── company-brain-init.md               # /company-brain init slash command
├── scripts/
│   └── init.mjs                            # Entry point invoked by the slash command
├── src/
│   ├── storage/
│   │   ├── db.ts                           # SQLite open + migration
│   │   ├── facts.ts                        # Fact CRUD (insert, get, list, update, confirm)
│   │   └── schema.sql                      # Initial schema
│   ├── connectors/
│   │   ├── interface.ts                    # Connector type definition
│   │   ├── registry.ts                     # Registry pattern (in-memory Map)
│   │   └── github.ts                       # GitHub auto-detect connector
│   ├── repo/
│   │   └── scan.ts                         # Repo-scanning helpers (.git/config parser)
│   └── init/
│       └── run.ts                          # Init orchestrator + summary printer
├── tests/
│   ├── storage/facts.test.ts
│   ├── connectors/registry.test.ts
│   ├── connectors/github.test.ts
│   ├── repo/scan.test.ts
│   └── init/run.test.ts
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── .gitignore
└── README.md                               # Minimal: title + "see plans/ and company-brain-design.html"
```

Each file has one clear responsibility:
- `storage/db.ts` opens a database and runs migrations — nothing else.
- `storage/facts.ts` is the only place facts are written or read.
- `connectors/interface.ts` defines the contract; `registry.ts` provides the lookup; each connector implements the interface in its own file.
- `repo/scan.ts` is pure: takes a path, reads the filesystem, returns parsed data. No side effects beyond reads.
- `init/run.ts` is the only place that orchestrates across modules.

---

## Tasks

### Task 1: Scaffold the plugin directory

**Files:**
- Create: `company-brain/package.json`
- Create: `company-brain/tsconfig.json`
- Create: `company-brain/vitest.config.ts`
- Create: `company-brain/.gitignore`
- Create: `company-brain/.claude-plugin/plugin.json`
- Create: `company-brain/README.md`

This is plumbing. No TDD — just verify each file exists and tooling runs.

- [ ] **Step 1: Initialize git in the project root if not already a repo**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git status 2>/dev/null || git init
```

Expected: either git status output or "Initialized empty Git repository".

- [ ] **Step 2: Create plugin directory structure**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
mkdir -p company-brain/.claude-plugin
mkdir -p company-brain/commands
mkdir -p company-brain/scripts
mkdir -p company-brain/src/storage
mkdir -p company-brain/src/connectors
mkdir -p company-brain/src/repo
mkdir -p company-brain/src/init
mkdir -p company-brain/tests/storage
mkdir -p company-brain/tests/connectors
mkdir -p company-brain/tests/repo
mkdir -p company-brain/tests/init
```

- [ ] **Step 3: Write `company-brain/package.json`**

```json
{
  "name": "company-brain",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Per-project memory layer for AI agents (Claude Code plugin).",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "better-sqlite3": "^11.5.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.11",
    "@types/node": "^22.9.0",
    "typescript": "^5.6.3",
    "vitest": "^2.1.5"
  }
}
```

- [ ] **Step 4: Write `company-brain/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "noEmit": true,
    "allowJs": true,
    "checkJs": false,
    "types": ["node"]
  },
  "include": ["src/**/*", "tests/**/*", "scripts/**/*"]
}
```

- [ ] **Step 5: Write `company-brain/vitest.config.ts`**

`passWithNoTests: true` is required — without it, `npm test` exits 1 when no test files exist yet, which would fail Step 10's expected exit code.

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
  },
});
```

- [ ] **Step 6: Write `company-brain/.gitignore`**

```
node_modules/
*.log
.DS_Store
dist/
.company-brain/
```

- [ ] **Step 7: Write `company-brain/.claude-plugin/plugin.json`**

```json
{
  "name": "company-brain",
  "version": "0.1.0",
  "description": "Per-project memory layer for AI agents — continuously fetched, contradiction-aware, queryable.",
  "author": {
    "name": "rahul",
    "email": "duggalr42@gmail.com"
  }
}
```

- [ ] **Step 8: Write `company-brain/README.md`**

```markdown
# Company Brain

Per-project memory layer for AI agents, shipped as a Claude Code plugin.

- Design: `../company-brain-design.html`
- Implementation plan (Phase 1): `../plans/2026-05-04-phase-1-foundation.md`
- Status: Phase 1 — foundation
```

- [ ] **Step 8b: Write `company-brain/src/index.ts` (placeholder)**

`tsconfig.json`'s `"include": ["src/**/*", ...]` errors with `TS18003: No inputs were found` if every included directory is empty at scaffold time. A trivial placeholder satisfies the include glob until Task 2 onwards add real source files.

```ts
// Placeholder — real entry point comes in later tasks.
export {};
```

- [ ] **Step 9: Install dependencies**

Run: `cd company-brain && npm install`
Expected: `node_modules/` populated, no errors. (If `npm` is unavailable or the user prefers `pnpm`, swap accordingly — both work with this `package.json`.)

- [ ] **Step 10: Verify tooling runs**

Run: `cd company-brain && npm run typecheck`
Expected: exits 0 with no output (no TS files yet to check).

Run: `cd company-brain && npm test`
Expected: exits 0 with "no test files found" or similar (no tests yet).

- [ ] **Step 11: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/package.json company-brain/tsconfig.json company-brain/vitest.config.ts company-brain/.gitignore company-brain/.claude-plugin/plugin.json company-brain/README.md
git commit -m "feat(company-brain): scaffold plugin with TS + vitest + better-sqlite3"
```

---

### Task 2: SQLite schema + database open/migrate

**Files:**
- Create: `company-brain/src/storage/schema.sql`
- Create: `company-brain/src/storage/db.ts`
- Create: `company-brain/tests/storage/db.test.ts`

- [ ] **Step 1: Write `company-brain/src/storage/schema.sql`**

```sql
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
```

- [ ] **Step 2: Write the failing test `company-brain/tests/storage/db.test.ts`**

```ts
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
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/storage/db.test.ts`
Expected: FAIL — module `../../src/storage/db.js` not found.

- [ ] **Step 4: Implement `company-brain/src/storage/db.ts`**

```ts
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(__dirname, 'schema.sql');

export function openDb(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
  return db;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/storage/db.test.ts`
Expected: PASS — both `openDb` tests green.

- [ ] **Step 6: Commit**

```bash
git add company-brain/src/storage/schema.sql company-brain/src/storage/db.ts company-brain/tests/storage/db.test.ts
git commit -m "feat(storage): SQLite schema with facts table + openDb helper"
```

---

### Task 3: Insert and get a fact

**Files:**
- Create: `company-brain/src/storage/facts.ts`
- Create: `company-brain/tests/storage/facts.test.ts`

- [ ] **Step 1: Write the failing test `company-brain/tests/storage/facts.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../../src/storage/db.js';
import { insertFact, getCurrentFact } from '../../src/storage/facts.js';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: FAIL — module `../../src/storage/facts.js` not found.

- [ ] **Step 3: Implement `company-brain/src/storage/facts.ts`**

```ts
import type { Database } from 'better-sqlite3';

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
  validFrom?: string;     // defaults to now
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
  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(result.lastInsertRowid) as RawFactRow;
  return rowToFact(row);
}

export function getCurrentFact(db: Database, entity: string, attribute: string): FactRow | undefined {
  const row = db
    .prepare(`SELECT * FROM facts WHERE entity = ? AND attribute = ? AND valid_to IS NULL`)
    .get(entity, attribute) as RawFactRow | undefined;
  return row ? rowToFact(row) : undefined;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: PASS — both tests green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/storage/facts.ts company-brain/tests/storage/facts.test.ts
git commit -m "feat(storage): insertFact + getCurrentFact"
```

---

### Task 4: List facts for an entity

**Files:**
- Modify: `company-brain/src/storage/facts.ts` (add `listFacts`)
- Modify: `company-brain/tests/storage/facts.test.ts` (add tests)

- [ ] **Step 1: Add the failing test to `tests/storage/facts.test.ts`**

Append the following inside the existing top-level describe (or as a new top-level describe — your choice; below shows a new describe block to keep concerns separate):

```ts
import { listFacts } from '../../src/storage/facts.js';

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
```

Note: the existing test file's `import { insertFact, getCurrentFact } ...` line will need to also import `listFacts`. Update the import accordingly so the file has one import per module (no duplicates).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: FAIL — `listFacts is not a function`.

- [ ] **Step 3: Implement `listFacts` in `src/storage/facts.ts`**

Add at the bottom of the file:

```ts
export function listFacts(db: Database, entity: string): FactRow[] {
  const rows = db
    .prepare(`SELECT * FROM facts WHERE entity = ? AND valid_to IS NULL ORDER BY attribute ASC`)
    .all(entity) as RawFactRow[];
  return rows.map(rowToFact);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: PASS — all tests in the file green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/storage/facts.ts company-brain/tests/storage/facts.test.ts
git commit -m "feat(storage): listFacts(db, entity)"
```

---

### Task 5: Update a fact (close old window, open new — temporal logic)

**Files:**
- Modify: `company-brain/src/storage/facts.ts` (add `updateFact`)
- Modify: `company-brain/tests/storage/facts.test.ts` (add tests)

This is the core temporal-validity-window mechanic from the design.

- [ ] **Step 1: Add the failing test to `tests/storage/facts.test.ts`**

```ts
import { updateFact } from '../../src/storage/facts.js';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: FAIL — `updateFact is not a function`.

- [ ] **Step 3: Implement `updateFact` in `src/storage/facts.ts`**

Add at the bottom of the file:

```ts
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
  const txn = db.transaction(() => {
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

  const newId = txn();
  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(newId) as RawFactRow;
  return rowToFact(row);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/storage/facts.ts company-brain/tests/storage/facts.test.ts
git commit -m "feat(storage): updateFact closes old window + opens new"
```

---

### Task 6: Confirm a fact

**Files:**
- Modify: `company-brain/src/storage/facts.ts` (add `confirmFact`)
- Modify: `company-brain/tests/storage/facts.test.ts` (add tests)

- [ ] **Step 1: Add the failing test to `tests/storage/facts.test.ts`**

```ts
import { confirmFact } from '../../src/storage/facts.js';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: FAIL — `confirmFact is not a function`.

- [ ] **Step 3: Implement `confirmFact` in `src/storage/facts.ts`**

Add at the bottom of the file:

```ts
export function confirmFact(db: Database, id: number): FactRow {
  const now = nowIso();
  const result = db
    .prepare(`UPDATE facts SET confirmed = 1, confirmed_at = ? WHERE id = ?`)
    .run(now, id);
  if (result.changes === 0) {
    throw new Error(`fact ${id} not found`);
  }
  const row = db.prepare('SELECT * FROM facts WHERE id = ?').get(id) as RawFactRow;
  return rowToFact(row);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/storage/facts.test.ts`
Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/storage/facts.ts company-brain/tests/storage/facts.test.ts
git commit -m "feat(storage): confirmFact marks fact as confirmed"
```

---

### Task 7: Connector interface + registry

**Files:**
- Create: `company-brain/src/connectors/interface.ts`
- Create: `company-brain/src/connectors/registry.ts`
- Create: `company-brain/tests/connectors/registry.test.ts`

- [ ] **Step 1: Write `src/connectors/interface.ts`**

```ts
import type { Confidence } from '../storage/facts.js';

export type AuthType = 'auto-detect' | 'api-key' | 'mcp-bridge' | 'service-account' | 'local';

export interface RepoContext {
  /** Absolute path to the project root being initialized. */
  path: string;
  /** Project slug — derived from the directory name unless overridden. */
  slug: string;
}

export interface ConnectorDescription {
  name: string;
  authType: AuthType;
  scopeQuestion: string | null;
}

export interface FactProposal {
  entity: string;
  attribute: string;
  value: string;
  confidence: Confidence;
  source: string;
  evidence?: string;
}

export interface PullResult {
  /** Structured fact proposals — written into the facts store, born unconfirmed. */
  facts: FactProposal[];
}

export interface Connector {
  describe(): ConnectorDescription;
  /** Returns connector-specific config to persist in manifest.yaml. */
  init(ctx: RepoContext): Promise<Record<string, unknown>>;
  /** Returns the data the connector pulled. `since` is null on first pull. */
  pull(config: Record<string, unknown>, ctx: RepoContext, since: Date | null): Promise<PullResult>;
}
```

- [ ] **Step 2: Write the failing test `tests/connectors/registry.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { ConnectorRegistry } from '../../src/connectors/registry.js';
import type { Connector } from '../../src/connectors/interface.js';

function stubConnector(name: string): Connector {
  return {
    describe: () => ({ name, authType: 'auto-detect', scopeQuestion: null }),
    init: async () => ({}),
    pull: async () => ({ facts: [] }),
  };
}

describe('ConnectorRegistry', () => {
  let registry: ConnectorRegistry;

  beforeEach(() => {
    registry = new ConnectorRegistry();
  });

  it('registers a connector and retrieves it by name', () => {
    const c = stubConnector('github');
    registry.register(c);
    expect(registry.get('github')).toBe(c);
  });

  it('returns undefined for unknown connector', () => {
    expect(registry.get('mystery')).toBeUndefined();
  });

  it('lists all registered connectors', () => {
    registry.register(stubConnector('github'));
    registry.register(stubConnector('sentry'));
    const names = registry.list().map((c) => c.describe().name).sort();
    expect(names).toEqual(['github', 'sentry']);
  });

  it('throws on duplicate registration', () => {
    registry.register(stubConnector('github'));
    expect(() => registry.register(stubConnector('github'))).toThrow(/already registered/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/connectors/registry.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/connectors/registry.ts`**

```ts
import type { Connector } from './interface.js';

export class ConnectorRegistry {
  private map = new Map<string, Connector>();

  register(connector: Connector): void {
    const name = connector.describe().name;
    if (this.map.has(name)) {
      throw new Error(`connector "${name}" already registered`);
    }
    this.map.set(name, connector);
  }

  get(name: string): Connector | undefined {
    return this.map.get(name);
  }

  list(): Connector[] {
    return [...this.map.values()];
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/connectors/registry.test.ts`
Expected: PASS — all 4 tests green.

- [ ] **Step 6: Commit**

```bash
git add company-brain/src/connectors/interface.ts company-brain/src/connectors/registry.ts company-brain/tests/connectors/registry.test.ts
git commit -m "feat(connectors): Connector interface + ConnectorRegistry"
```

---

### Task 8: Read .git/config to extract remote (repo scanner)

**Files:**
- Create: `company-brain/src/repo/scan.ts`
- Create: `company-brain/tests/repo/scan.test.ts`

The GitHub connector needs this. Pure function — given a repo path, returns `owner/repo` or `null`.

- [ ] **Step 1: Write the failing test `tests/repo/scan.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitRemote } from '../../src/repo/scan.js';

describe('readGitRemote', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-scan-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('parses an HTTPS GitHub remote', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('parses an SSH GitHub remote', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = git@github.com:duggalr2/joygram.git\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('handles HTTPS remote without .git suffix', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('returns null when there is no .git/config', () => {
    rmSync(join(tmp, '.git'), { recursive: true });
    expect(readGitRemote(tmp)).toBeNull();
  });

  it('returns null when there is no origin remote', () => {
    writeFileSync(join(tmp, '.git/config'), `[core]\n\trepositoryformatversion = 0\n`);
    expect(readGitRemote(tmp)).toBeNull();
  });

  it('returns null for non-GitHub remotes', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://gitlab.com/user/proj.git\n`
    );
    expect(readGitRemote(tmp)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/repo/scan.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/repo/scan.ts`**

```ts
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Read .git/config and extract the GitHub repo identity (owner/repo) from the
 * origin remote. Returns null if no .git/config, no origin, or non-GitHub.
 */
export function readGitRemote(repoPath: string): string | null {
  const configPath = join(repoPath, '.git', 'config');
  if (!existsSync(configPath)) return null;

  const text = readFileSync(configPath, 'utf8');
  const originBlock = extractSection(text, 'remote "origin"');
  if (!originBlock) return null;

  const url = extractKey(originBlock, 'url');
  if (!url) return null;

  return parseGitHubUrl(url);
}

function extractSection(config: string, header: string): string | null {
  const re = new RegExp(`\\[${escapeRegex(header)}\\]\\s*\\n([\\s\\S]*?)(?=\\n\\[|$)`);
  const m = config.match(re);
  return m ? m[1] : null;
}

function extractKey(section: string, key: string): string | null {
  const re = new RegExp(`^\\s*${escapeRegex(key)}\\s*=\\s*(.+)$`, 'm');
  const m = section.match(re);
  return m ? m[1].trim() : null;
}

function parseGitHubUrl(url: string): string | null {
  // https://github.com/owner/repo(.git)?
  let m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (m) return `${m[1]}/${m[2]}`;
  // git@github.com:owner/repo(.git)?
  m = url.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (m) return `${m[1]}/${m[2]}`;
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/repo/scan.test.ts`
Expected: PASS — all 6 tests green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/repo/scan.ts company-brain/tests/repo/scan.test.ts
git commit -m "feat(repo): readGitRemote parses .git/config for GitHub origin"
```

---

### Task 9: GitHub connector

**Files:**
- Create: `company-brain/src/connectors/github.ts`
- Create: `company-brain/tests/connectors/github.test.ts`

- [ ] **Step 1: Write the failing test `tests/connectors/github.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitHubConnector } from '../../src/connectors/github.js';

describe('GitHubConnector', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-gh-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('describe() returns metadata', () => {
    const c = new GitHubConnector();
    const d = c.describe();
    expect(d.name).toBe('github');
    expect(d.authType).toBe('auto-detect');
  });

  it('init() returns the detected repo as config', async () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
    const c = new GitHubConnector();
    const config = await c.init({ path: tmp, slug: 'joygram' });
    expect(config).toEqual({ repo: 'duggalr2/joygram' });
  });

  it('init() returns empty config when no GitHub remote', async () => {
    const c = new GitHubConnector();
    const config = await c.init({ path: tmp, slug: 'joygram' });
    expect(config).toEqual({});
  });

  it('pull() yields a repo_remote fact when configured', async () => {
    const c = new GitHubConnector();
    const result = await c.pull({ repo: 'duggalr2/joygram' }, { path: tmp, slug: 'joygram' }, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]).toMatchObject({
      entity: 'joygram',
      attribute: 'repo_remote',
      value: 'duggalr2/joygram',
      confidence: 'EXTRACTED',
      source: 'github_connector',
    });
  });

  it('pull() yields no facts when no repo configured', async () => {
    const c = new GitHubConnector();
    const result = await c.pull({}, { path: tmp, slug: 'joygram' }, null);
    expect(result.facts).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/connectors/github.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/connectors/github.ts`**

```ts
import type { Connector, ConnectorDescription, RepoContext, PullResult } from './interface.js';
import { readGitRemote } from '../repo/scan.js';

export class GitHubConnector implements Connector {
  describe(): ConnectorDescription {
    return {
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    };
  }

  async init(ctx: RepoContext): Promise<Record<string, unknown>> {
    const repo = readGitRemote(ctx.path);
    return repo ? { repo } : {};
  }

  async pull(
    config: Record<string, unknown>,
    ctx: RepoContext,
    _since: Date | null
  ): Promise<PullResult> {
    const repo = typeof config.repo === 'string' ? config.repo : null;
    if (!repo) return { facts: [] };

    return {
      facts: [
        {
          entity: ctx.slug,
          attribute: 'repo_remote',
          value: repo,
          confidence: 'EXTRACTED',
          source: 'github_connector',
        },
      ],
    };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/connectors/github.test.ts`
Expected: PASS — all 5 tests green.

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/connectors/github.ts company-brain/tests/connectors/github.test.ts
git commit -m "feat(connectors): GitHubConnector emits repo_remote fact"
```

---

### Task 10: Init orchestrator + summary printer

**Files:**
- Create: `company-brain/src/init/run.ts`
- Create: `company-brain/tests/init/run.test.ts`

This wires storage + connectors + repo scan together. End-state of this task: `runInit(projectPath)` does the full Phase 1 init flow.

- [ ] **Step 1: Write the failing test `tests/init/run.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { openDb } from '../../src/storage/db.js';
import { listFacts } from '../../src/storage/facts.js';

describe('runInit', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('creates .company-brain/ with a populated facts.sqlite', async () => {
    const result = await runInit({ projectPath: tmp });

    expect(existsSync(join(tmp, '.company-brain'))).toBe(true);
    expect(existsSync(join(tmp, '.company-brain/facts.sqlite'))).toBe(true);

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, basename(tmp));
    const repoFact = facts.find((f) => f.attribute === 'repo_remote');
    expect(repoFact?.value).toBe('duggalr2/joygram');
    expect(repoFact?.confirmed).toBe(false);

    expect(result.summary).toContain('repo_remote');
    expect(result.summary).toContain('duggalr2/joygram');
    expect(result.summary).toContain('unconfirmed');
  });

  it('returns a summary even when no facts are detected', async () => {
    rmSync(join(tmp, '.git'), { recursive: true });
    const result = await runInit({ projectPath: tmp });
    expect(result.summary).toContain('No facts detected');
  });

  it('is idempotent — running twice does not duplicate facts', async () => {
    await runInit({ projectPath: tmp });
    await runInit({ projectPath: tmp });

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, basename(tmp));
    const repoFacts = facts.filter((f) => f.attribute === 'repo_remote');
    expect(repoFacts).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/init/run.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/init/run.ts`**

```ts
import { mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact, type FactRow } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, RepoContext } from '../connectors/interface.js';

export interface RunInitInput {
  projectPath: string;
}

export interface RunInitResult {
  summary: string;
  factCount: number;
}

export async function runInit(input: RunInitInput): Promise<RunInitResult> {
  const ctx: RepoContext = {
    path: input.projectPath,
    slug: basename(input.projectPath),
  };

  const brainDir = join(input.projectPath, '.company-brain');
  mkdirSync(brainDir, { recursive: true });
  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, proposals);
  return { summary, factCount: proposals.length };
}

function buildRegistry(): ConnectorRegistry {
  const r = new ConnectorRegistry();
  r.register(new GitHubConnector());
  return r;
}

async function runConnectors(registry: ConnectorRegistry, ctx: RepoContext): Promise<FactProposal[]> {
  const all: FactProposal[] = [];
  for (const c of registry.list()) {
    const config = await c.init(ctx);
    const result = await c.pull(config, ctx, null);
    all.push(...result.facts);
  }
  return all;
}

/**
 * Idempotent upsert: if a current fact with the same value exists, do nothing.
 * If a current fact with a different value exists, leave it (Phase 3 will handle
 * contradictions). If no current fact exists, insert.
 */
function upsertProposal(db: Database, p: FactProposal): void {
  const current = getCurrentFact(db, p.entity, p.attribute);
  if (current && current.value === p.value) return;
  if (current && current.value !== p.value) return; // Phase 3 will queue this; Phase 1 ignores.
  insertFact(db, {
    entity: p.entity,
    attribute: p.attribute,
    value: p.value,
    source: p.source,
    confidence: p.confidence,
    evidence: p.evidence,
  });
}

function formatSummary(ctx: RepoContext, proposals: FactProposal[]): string {
  if (proposals.length === 0) {
    return `# Company Brain — ${ctx.slug}\n\nNo facts detected. Add connectors with /connect or run /company-brain init again after configuring sources.\n`;
  }

  const lines: string[] = [];
  lines.push(`# Company Brain — ${ctx.slug}`);
  lines.push('');
  lines.push('Here is what I think this project is. Each fact is **unconfirmed**.');
  lines.push('Run `/review` (Phase 3) to confirm or correct.');
  lines.push('');
  lines.push('| Attribute | Value | Source | Confidence |');
  lines.push('|---|---|---|---|');
  for (const p of proposals) {
    lines.push(`| \`${p.attribute}\` | ${p.value} | ${p.source} | ${p.confidence} |`);
  }
  lines.push('');
  return lines.join('\n');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/init/run.test.ts`
Expected: PASS — all 3 tests green.

- [ ] **Step 5: Run the full test suite**

Run: `cd company-brain && npm test`
Expected: ALL tests across all files PASS.

- [ ] **Step 6: Commit**

```bash
git add company-brain/src/init/run.ts company-brain/tests/init/run.test.ts
git commit -m "feat(init): runInit orchestrator + summary output"
```

---

### Task 11: Slash command + entry script + manual end-to-end verification

**Files:**
- Create: `company-brain/scripts/init.mjs`
- Create: `company-brain/commands/company-brain-init.md`

The slash command and the script that powers it. Then a manual smoke test against a real project (the user can pick joygram or any other repo).

- [ ] **Step 1: Write `company-brain/scripts/init.mjs`**

This is the entry point invoked by the slash command. CLI takes one optional arg (project path; defaults to `cwd`).

```js
#!/usr/bin/env node
import { runInit } from '../src/init/run.js';
import { resolve } from 'node:path';

const projectPath = resolve(process.argv[2] ?? process.cwd());

try {
  const result = await runInit({ projectPath });
  console.log(result.summary);
  console.error(`\n[company-brain] init complete — ${result.factCount} fact(s) written to ${projectPath}/.company-brain/facts.sqlite`);
} catch (err) {
  console.error(`[company-brain] init failed:`, err);
  process.exit(1);
}
```

Make it executable:

```bash
chmod +x company-brain/scripts/init.mjs
```

Note: this script imports from `../src/init/run.js`. Because `package.json` has `"type": "module"` and TS files compile-check-only, we need a runtime story. Two options:

- **Option A (simpler for Phase 1):** run the script via a TS-aware runner like `tsx`. Add `tsx` as a dev dependency, change the script to use `tsx` shebang or invoke as `tsx scripts/init.ts`.
- **Option B:** add a `build` step that compiles `src/` to `dist/` and import from `../dist/init/run.js`.

Going with **Option A** for Phase 1 — fewer moving parts. Update package.json and rewrite the script as TypeScript:

- [ ] **Step 2: Add `tsx` dev dependency**

Update `company-brain/package.json` `devDependencies` to include:

```json
"tsx": "^4.19.2"
```

Run: `cd company-brain && npm install`

- [ ] **Step 3: Replace `scripts/init.mjs` with `scripts/init.ts`**

Delete `scripts/init.mjs` if you wrote it.

```bash
rm company-brain/scripts/init.mjs
```

Create `company-brain/scripts/init.ts`:

```ts
#!/usr/bin/env -S npx tsx
import { runInit } from '../src/init/run.js';
import { resolve } from 'node:path';

const projectPath = resolve(process.argv[2] ?? process.cwd());

try {
  const result = await runInit({ projectPath });
  console.log(result.summary);
  console.error(`\n[company-brain] init complete — ${result.factCount} fact(s) written to ${projectPath}/.company-brain/facts.sqlite`);
} catch (err) {
  console.error(`[company-brain] init failed:`, err);
  process.exit(1);
}
```

```bash
chmod +x company-brain/scripts/init.ts
```

- [ ] **Step 4: Write the slash command `company-brain/commands/company-brain-init.md`**

```markdown
---
description: Initialize Company Brain for the current project — scans the repo, runs configured connectors, and writes detected facts to .company-brain/facts.sqlite.
---

Run the following command from the current project directory and show the markdown summary it prints to stdout:

```bash
npx tsx <path-to-plugin>/company-brain/scripts/init.ts "$PWD"
```

After running:
1. Read the summary that was printed.
2. Tell the user: each fact listed is **unconfirmed**, and they will be confirmed in Phase 3 via the `/review` command. For now, just acknowledge what was detected.
3. If `.company-brain/facts.sqlite` did not exist before, mention that it has been created and gitignored automatically (the `.gitignore` for the plugin's working directory already covers it; in the user's project repo, they may want to add `.company-brain/` to its `.gitignore`).

If the script fails, surface the error and stop.
```

> **Important:** The exact slash-command-frontmatter shape for Claude Code plugins has evolved across versions. The format above is a reasonable default. Before relying on it in production, verify the current plugin slash-command spec — install the plugin, run `/company-brain init`, and check whether the command is recognized. If it isn't, consult the current Claude Code plugin docs for the right frontmatter / file format.

- [ ] **Step 5: Manual end-to-end smoke test**

This is the moment of truth. With the plugin installed in your Claude Code config:

```bash
# In a real project directory (any git repo will work):
cd ~/some-real-project
claude-code
```

Inside the Claude Code session, run:

```
/company-brain init
```

Expected:
- A markdown summary prints, listing detected facts (at minimum, `repo_remote` should appear if the project has a GitHub remote).
- A new `.company-brain/facts.sqlite` exists in the project directory.
- The summary explicitly says facts are **unconfirmed**.

If anything is off, debug. Common likely issues:
- Slash command not registered → check plugin install + `commands/company-brain-init.md` frontmatter.
- `npx tsx` not found → ensure it's in `devDependencies` and `npm install` ran.
- `.git/config` not parsed → check `tests/repo/scan.test.ts` actually covers the format you're testing against.

- [ ] **Step 6: Inspect the SQLite directly to verify temporal-window shape**

Run:

```bash
sqlite3 .company-brain/facts.sqlite "SELECT entity, attribute, value, valid_from, valid_to, confidence, confirmed FROM facts;"
```

Expected: one row per detected fact, with `valid_to = NULL`, `confirmed = 0`.

- [ ] **Step 7: Commit**

```bash
git add company-brain/scripts/init.ts company-brain/commands/company-brain-init.md company-brain/package.json company-brain/package-lock.json
git commit -m "feat(plugin): /company-brain init slash command + entry script"
```

---

## Phase 1 Completion Criteria

- All tests pass (`cd company-brain && npm test`).
- Typecheck passes (`cd company-brain && npm run typecheck`).
- Manual smoke test: running `/company-brain init` in a real git repo produces:
  - A markdown summary listing the GitHub remote as `repo_remote`.
  - A populated `.company-brain/facts.sqlite` file with the fact stored with `valid_to = NULL`, `confirmed = 0`, and proper `valid_from`, `last_seen_at` timestamps.
- The plugin is committed to git, ready for Phase 2 to build the SessionStart hook on top.

---

## Open Questions Surfaced for Phase 2+

These were noted during Phase 1 but deliberately not solved here:

1. **Slash command frontmatter spec** — the plugin slash-command format is the one place I'm uncertain about exact syntax. Verify during the Step 5 smoke test; iterate if needed.
2. **Multi-entity reality** — Phase 1 assumes one entity per project (the project slug). Phase 2+ may need to track multiple entities per project (e.g. `joygram.auth` vs `joygram-marketing-site.auth`). The schema already supports this; the connector contract just needs to pass an entity hint when relevant.
3. **`manifest.yaml` format** — Phase 1 doesn't write a manifest yet (no per-connector config to persist beyond what connector returns). Phase 4 introduces it when API-key connectors arrive.
