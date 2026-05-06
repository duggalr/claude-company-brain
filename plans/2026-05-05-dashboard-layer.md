# Company Brain — Dashboard Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add a Layer 2 "dashboard" on top of the existing connector layer. The dashboard is **driven by a per-project query config** that the user builds conversationally on first refresh and edits via chat thereafter — no hardcoded recipes. After running `/company-brain:dashboard --refresh`, the SessionStart digest in any future session shows aggregated metrics for each query. A `/company-brain:dashboard` slash command (no flag) shows the same data inline. A `/company-brain:dashboard-edit` slash command lets the user add / remove / edit queries via natural-language chat.

**Architecture:** **Cache + refresh, query-driven.** A YAML config file (`.company-brain/dashboard-config.yaml`) holds the user's queries. The `/dashboard --refresh` slash command reads the config, calls each query's MCP with the natural-language description, and writes results to `.company-brain/dashboard-cache.json`. The SessionStart hook reads the cache (no MCP calls — hooks run before Claude has tools) and emits one `digest_line` per cached query. Refresh is explicit for v1; Layer 3 daemon eventually replaces it with scheduled refreshes.

**Tech Stack:** Same as before (Node + TypeScript + better-sqlite3 + Vitest + the `yaml` dep). No new dependencies.

**What this plan does NOT cover (deferred):**
- Background daemon / scheduled auto-refresh — Layer 3.
- HTML dashboard with charts — defer until terminal version proves out.
- Status line dashboard surface — included as one optional task at the end; can be skipped.
- New connectors (Notion, Gmail, GCal, Drive) — orthogonal.

---

## File Structure

```
company-brain/
├── commands/
│   ├── dashboard.md              # NEW — handles /dashboard and /dashboard --refresh [target]
│   ├── dashboard-edit.md         # NEW — conversational editor for queries
│   ├── setup.md                  (existing)
│   ├── connect.md                (existing)
│   ├── status.md                 (existing)
│   └── init.md                   (existing)
├── src/
│   └── dashboard/
│       ├── config.ts             # NEW — config schema, reader, writer
│       └── cache.ts              # NEW — cache schema, reader, time formatter
├── src/digest/
│   └── format.ts                 # MODIFY — splice cached digest lines into the digest
├── tests/
│   └── dashboard/
│       ├── config.test.ts        # NEW
│       └── cache.test.ts         # NEW
└── tests/digest/
    └── format.test.ts            # MODIFY — add tests for "Today's numbers" rendering
```

The cache and config files (per project that's been refreshed):

```
<project-root>/.company-brain/
├── dashboard-config.yaml         # NEW — written on /dashboard --refresh first-run, edited by /dashboard-edit
└── dashboard-cache.json          # NEW — written by every /dashboard --refresh
```

---

## Conventions Established

### Config file shape (`.company-brain/dashboard-config.yaml`)

```yaml
version: "1.0"
queries:
  - id: sentry_unresolved
    connector: sentry
    label: "Unresolved Sentry errors"
    description: |
      Total unresolved issue count for the project, plus top 3 unresolved
      by event count (title, count, last-seen relative).
    digest_format: |
      One line, ≤80 chars: 🔥 Sentry: <count> unresolved · top = <title> (<events>, <age>)
  - id: supabase_user_tables
    connector: supabase
    label: "Supabase row counts on user tables"
    description: |
      Row counts for tables in the public schema. Skip auth.*, storage.*,
      realtime.*. Cap at 10 alphabetically.
    digest_format: |
      One line: 🗄 Supabase: <table> <rows> · <table> <rows> · ...
    disabled: false
```

Field semantics:
- `id`: stable, snake_case. Used as cache key, in `/dashboard-edit` listings, and as a CLI selector (`--refresh sentry_unresolved`).
- `connector`: must match a known connector slug (`sentry`, `supabase`, `posthog`, `github`, `ga4`). Refresh dispatches the query to that MCP.
- `label`: human-readable name shown in `/dashboard-edit` listings.
- `description`: natural-language instruction Claude executes against the MCP. The user can phrase it however they want.
- `digest_format`: natural-language hint for how to render the cached `digest_line` field (the one-line entry that goes into the SessionStart digest).
- `disabled` (optional, default false): if true, refresh skips this query and the digest renders `○ <id>: skipped (disabled in config)`.

### Cache file shape (`.company-brain/dashboard-cache.json`)

```json
{
  "version": "2.0",
  "refreshed_at": "2026-05-05T14:23:00Z",
  "project": "joygram",
  "queries": [
    {
      "id": "sentry_unresolved",
      "status": "ok",
      "digest_line": "🔥 Sentry: 7 unresolved · top = TypeError on /profile (142 events, 2h ago)",
      "inline_block": "🔥 Sentry — 7 unresolved\n  1. TypeError on /profile (142 events, 2h ago)\n  2. Failed fetch /api/messages (38 events, 5h ago)\n  3. Lock broken — Supabase auth (12 events, 1d ago)",
      "data": {
        "unresolved_count": 7,
        "top_issues": [
          { "title": "TypeError on /profile", "events": 142, "last_seen_relative": "2h ago" }
        ]
      },
      "error": null
    }
  ]
}
```

Status values:
- `ok`: query succeeded; `digest_line`, `inline_block`, `data` all populated.
- `error`: query failed (auth issue, rate limit, etc.); `digest_line` and `data` are null, `error` has the message.
- `skipped`: query's connector isn't wired or `disabled: true`; `error` explains the reason.

### Default proposed queries (used during first-run setup conversation)

These are the proposed defaults Claude offers when a user runs `/dashboard --refresh` for the first time. They get written to YAML and become editable like any other query — the defaults are a starting point, not a baked-in recipe.

| Connector | Default queries proposed |
|---|---|
| **sentry** | `sentry_unresolved`: count + top 3 unresolved |
| **supabase** | `supabase_user_tables`: row counts on user-defined tables, cap 10 |
| **posthog** | `posthog_top_events_7d`: top 5 events, last 7 days |
| **github** | `github_repo_overview`: per repo, open PRs / issues / latest commit |
| **ga4** | `ga4_overview_7d`: pageviews + sessions, last 7 days |

Full descriptions and digest formats are in `commands/dashboard.md` Step C2 below.

### Digest section format

Inserted into the SessionStart digest after the `Connectors:` section, before `Facts:`.

```
### Today's numbers (cached, refreshed 18h ago)

🔥 Sentry: 7 unresolved · top = TypeError on /profile (142 events, 2h ago)
🗄  Supabase: users 247 · messages 8,492
📈 GA4 (7d): 12,450 pageviews · 4,123 sessions

Run `/company-brain:dashboard --refresh` to update.
```

Renderer rules:
- One `digest_line` per cached query, in the order they appear in the cache.
- Queries with `status: "error"` render `⚠ <id>: refresh failed (<error>)`.
- Queries with `status: "skipped"` render `○ <id>: skipped (<reason>)`.
- If the cache is missing entirely or has zero queries, skip the section.
- Total stays well under the 10,000 char `additionalContext` limit (each line is ≤80 chars by convention).

### Slash command behavior

```
/company-brain:dashboard                              READ mode: print cached, no MCP calls.
/company-brain:dashboard --refresh                    REFRESH all enabled queries. First run = setup conversation.
/company-brain:dashboard --refresh sentry             SELECTIVE: refresh only queries with connector=sentry.
/company-brain:dashboard --refresh sentry_unresolved  SELECTIVE: refresh that one query by id.
/company-brain:dashboard-edit                         Open conversational editor.
```

---

## Tasks

### Task 1: Dashboard config module (`src/dashboard/config.ts`)

**Files:**
- Create: `company-brain/src/dashboard/config.ts`
- Create: `company-brain/tests/dashboard/config.test.ts`

Pure TypeScript module. Defines the config schema; provides reader (returns `null` on missing or invalid) and writer (atomic temp+rename). No I/O outside these two functions.

- [ ] **Step 1: Make the directories**

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/src/dashboard
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/tests/dashboard
```

- [ ] **Step 2: Write the failing test `tests/dashboard/config.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readDashboardConfig,
  writeDashboardConfig,
  type DashboardConfig,
} from '../../src/dashboard/config.js';

describe('readDashboardConfig', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cfg-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no config file exists', () => {
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when the file is malformed YAML', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), '::: not yaml :::\n  - [');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), 'queries: []\n');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when queries is not an array', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), 'version: "1.0"\nqueries: not-array\n');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when a query is missing required fields', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: foo
    connector: sentry
    label: Foo
    # description and digest_format missing
`
    );
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('parses a valid config with one query', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: sentry_unresolved
    connector: sentry
    label: "Unresolved Sentry errors"
    description: "Total unresolved count plus top 3."
    digest_format: "Single line: count + top issue."
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg).not.toBeNull();
    expect(cfg?.version).toBe('1.0');
    expect(cfg?.queries).toHaveLength(1);
    expect(cfg?.queries[0].id).toBe('sentry_unresolved');
    expect(cfg?.queries[0].connector).toBe('sentry');
    expect(cfg?.queries[0].disabled).toBeUndefined();
  });

  it('preserves the disabled flag when present', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: q1
    connector: sentry
    label: Q1
    description: "..."
    digest_format: "..."
    disabled: true
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg?.queries[0].disabled).toBe(true);
  });

  it('preserves the order of queries', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: c
    connector: sentry
    label: C
    description: "."
    digest_format: "."
  - id: a
    connector: sentry
    label: A
    description: "."
    digest_format: "."
  - id: b
    connector: sentry
    label: B
    description: "."
    digest_format: "."
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg?.queries.map((q) => q.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('writeDashboardConfig', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cfg-w-'));
    mkdirSync(join(tmp, '.company-brain'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('writes a config that round-trips through read', () => {
    const cfg: DashboardConfig = {
      version: '1.0',
      queries: [
        {
          id: 'sentry_unresolved',
          connector: 'sentry',
          label: 'Unresolved Sentry errors',
          description: 'Total unresolved count plus top 3.',
          digest_format: 'Single line: count + top issue.',
        },
        {
          id: 'supabase_users',
          connector: 'supabase',
          label: 'Users table',
          description: 'Row count of users.',
          digest_format: 'Single line: 🗄 users <n>',
          disabled: true,
        },
      ],
    };
    writeDashboardConfig(tmp, cfg);
    const round = readDashboardConfig(tmp);
    expect(round).toEqual(cfg);
  });

  it('produces a YAML file readable by humans', () => {
    const cfg: DashboardConfig = {
      version: '1.0',
      queries: [
        {
          id: 'q1',
          connector: 'sentry',
          label: 'Q1',
          description: 'desc',
          digest_format: 'fmt',
        },
      ],
    };
    writeDashboardConfig(tmp, cfg);
    const text = readFileSync(join(tmp, '.company-brain/dashboard-config.yaml'), 'utf8');
    expect(text).toMatch(/version:/);
    expect(text).toMatch(/queries:/);
    expect(text).toMatch(/id: q1/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/dashboard/config.test.ts
```
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/dashboard/config.ts`**

```ts
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface DashboardQuery {
  id: string;
  connector: string;
  label: string;
  description: string;
  digest_format: string;
  disabled?: boolean;
}

export interface DashboardConfig {
  version: string;
  queries: DashboardQuery[];
}

const CONFIG_FILENAME = 'dashboard-config.yaml';

export function dashboardConfigPath(projectPath: string): string {
  return join(projectPath, '.company-brain', CONFIG_FILENAME);
}

export function readDashboardConfig(projectPath: string): DashboardConfig | null {
  const p = dashboardConfigPath(projectPath);
  if (!existsSync(p)) return null;

  let parsed: unknown;
  try {
    parsed = parseYaml(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (!Array.isArray(obj.queries)) return null;

  const queries: DashboardQuery[] = [];
  for (const raw of obj.queries) {
    if (!raw || typeof raw !== 'object') return null;
    const q = raw as Record<string, unknown>;
    if (
      typeof q.id !== 'string' ||
      typeof q.connector !== 'string' ||
      typeof q.label !== 'string' ||
      typeof q.description !== 'string' ||
      typeof q.digest_format !== 'string'
    ) {
      return null;
    }
    const query: DashboardQuery = {
      id: q.id,
      connector: q.connector,
      label: q.label,
      description: q.description,
      digest_format: q.digest_format,
    };
    if (typeof q.disabled === 'boolean') query.disabled = q.disabled;
    queries.push(query);
  }

  return { version: obj.version, queries };
}

export function writeDashboardConfig(projectPath: string, config: DashboardConfig): void {
  const p = dashboardConfigPath(projectPath);
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, stringifyYaml(config), 'utf8');
  renameSync(tmp, p);
}
```

- [ ] **Step 5: Run test to verify it passes**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/dashboard/config.test.ts
```
Expected: PASS — all 10 tests green.

- [ ] **Step 6: Run full suite + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL pass; typecheck exit 0.

- [ ] **Step 7: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/dashboard/config.ts company-brain/tests/dashboard/config.test.ts
git commit -m "feat(dashboard): config schema + read/write"
```

---

### Task 2: Dashboard cache module (`src/dashboard/cache.ts`)

**Files:**
- Create: `company-brain/src/dashboard/cache.ts`
- Create: `company-brain/tests/dashboard/cache.test.ts`

Pure module: types describe the cache shape; `readDashboardCache(projectPath)` parses JSON and returns a typed object or null; `formatRelativeAge(iso, now?)` formats human-friendly ages.

- [ ] **Step 1: Write the failing test `tests/dashboard/cache.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDashboardCache, formatRelativeAge } from '../../src/dashboard/cache.js';

describe('readDashboardCache', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cache-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no cache file exists', () => {
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when the cache file is malformed JSON', () => {
    writeFileSync(join(brainDir, 'dashboard-cache.json'), 'not json {{');
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({ refreshed_at: 'x', project: 'p', queries: [] })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when queries is not an array', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({ version: '2.0', refreshed_at: 'x', project: 'p', queries: {} })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('parses a valid cache and returns a typed object', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '2026-05-05T14:23:00Z',
        project: 'joygram',
        queries: [
          {
            id: 'sentry_unresolved',
            status: 'ok',
            digest_line: '🔥 Sentry: 7 unresolved',
            inline_block: '🔥 Sentry — 7 unresolved\n  1. ...',
            data: { unresolved_count: 7, top_issues: [] },
            error: null,
          },
        ],
      })
    );
    const cache = readDashboardCache(tmp);
    expect(cache).not.toBeNull();
    expect(cache?.refreshed_at).toBe('2026-05-05T14:23:00Z');
    expect(cache?.project).toBe('joygram');
    expect(cache?.queries).toHaveLength(1);
    expect(cache?.queries[0].id).toBe('sentry_unresolved');
    expect(cache?.queries[0].status).toBe('ok');
  });

  it('handles cache with mixed ok / error / skipped queries', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'a', status: 'ok', digest_line: 'A', inline_block: 'A', data: {}, error: null },
          { id: 'b', status: 'error', digest_line: null, inline_block: null, data: null, error: 'PostHog 401' },
          { id: 'c', status: 'skipped', digest_line: null, inline_block: null, data: null, error: 'connector not wired' },
        ],
      })
    );
    const cache = readDashboardCache(tmp);
    expect(cache?.queries[0].status).toBe('ok');
    expect(cache?.queries[1].status).toBe('error');
    expect(cache?.queries[1].error).toBe('PostHog 401');
    expect(cache?.queries[2].status).toBe('skipped');
  });
});

describe('formatRelativeAge', () => {
  it('returns "just now" for very recent timestamps', () => {
    const now = new Date();
    expect(formatRelativeAge(now.toISOString(), now)).toBe('just now');
  });

  it('returns minutes for sub-hour ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-05T14:15:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('15m ago');
  });

  it('returns hours for sub-day ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-05T11:30:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('3h ago');
  });

  it('returns days for older ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-03T14:30:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('2d ago');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/dashboard/cache.test.ts
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/dashboard/cache.ts`**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type QueryStatus = 'ok' | 'error' | 'skipped';

export interface CachedQuery {
  id: string;
  status: QueryStatus;
  digest_line: string | null;
  inline_block: string | null;
  data: unknown;
  error: string | null;
}

export interface DashboardCache {
  version: string;
  refreshed_at: string;
  project: string;
  queries: CachedQuery[];
}

const CACHE_FILENAME = 'dashboard-cache.json';

export function readDashboardCache(projectPath: string): DashboardCache | null {
  const cachePath = join(projectPath, '.company-brain', CACHE_FILENAME);
  if (!existsSync(cachePath)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (typeof obj.refreshed_at !== 'string') return null;
  if (typeof obj.project !== 'string') return null;
  if (!Array.isArray(obj.queries)) return null;

  return obj as unknown as DashboardCache;
}

/**
 * Returns "just now" / "Nm ago" / "Nh ago" / "Nd ago" for a given ISO timestamp,
 * relative to `now` (defaults to the current time). Coarse human-friendly format.
 */
export function formatRelativeAge(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const diffMs = now.getTime() - then.getTime();
  if (diffMs < 60_000) return 'just now';
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/dashboard/cache.test.ts
```
Expected: PASS — all 10 tests green.

- [ ] **Step 5: Run full suite + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL pass; typecheck exit 0.

- [ ] **Step 6: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/dashboard/cache.ts company-brain/tests/dashboard/cache.test.ts
git commit -m "feat(dashboard): cache schema reader + relative-time formatter"
```

---

### Task 3: Render dashboard section into the SessionStart digest

**Files:**
- Modify: `company-brain/src/digest/format.ts`
- Modify: `company-brain/tests/digest/format.test.ts`

Splice a "Today's numbers" section between `Connectors:` and `Facts:` whenever a cache exists. The renderer is **layout-only** — it emits `digest_line` strings exactly as the slash command wrote them. No per-connector formatting logic.

- [ ] **Step 1: Update `src/digest/format.ts`**

Replace the entire file with:

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest, type Manifest } from '../init/manifest.js';
import { readDashboardCache, formatRelativeAge, type DashboardCache } from '../dashboard/cache.js';
import type { Database } from 'better-sqlite3';

export interface FormatDigestInput {
  projectPath: string;
}

interface FactRowRaw {
  entity: string;
  attribute: string;
  value: string;
  confirmed: number;
}

export function formatDigest(input: FormatDigestInput): string {
  const brainDir = join(input.projectPath, '.company-brain');
  if (!existsSync(brainDir)) return '';

  const manifest = readManifest(input.projectPath);
  if (!manifest) return '';

  const sqlitePath = join(brainDir, 'facts.sqlite');
  if (!existsSync(sqlitePath)) return '';

  let db: Database;
  try {
    db = openDb(sqlitePath);
  } catch {
    return '';
  }

  const rows = db
    .prepare(`SELECT entity, attribute, value, confirmed FROM facts WHERE valid_to IS NULL ORDER BY entity, attribute`)
    .all() as FactRowRaw[];

  const cache = readDashboardCache(input.projectPath);

  const lines: string[] = [];
  lines.push(`## Company Brain — ${manifest.project}`);
  lines.push('');
  lines.push(`Project root: ${input.projectPath}`);

  if (manifest.repos.length > 0) {
    const slugs = manifest.repos.map((r) => r.slug).join(', ');
    lines.push(`Repos (${manifest.repos.length}): ${slugs}`);
  }

  const connectorLines = renderConnectorsForDigest(manifest);
  if (connectorLines.length > 0) {
    lines.push('Connectors:');
    lines.push(...connectorLines);
  }

  const dashLines = renderDashboardForDigest(cache);
  if (dashLines.length > 0) {
    lines.push('');
    lines.push(...dashLines);
  }

  lines.push('');

  if (rows.length === 0) {
    lines.push('Facts: none yet.');
  } else {
    const unconfirmed = rows.filter((r) => r.confirmed === 0).length;
    lines.push(`Facts (${rows.length}, ${unconfirmed} unconfirmed):`);
    for (const r of rows) {
      lines.push(`- ${r.entity}.${r.attribute} = ${r.value}`);
    }
  }
  lines.push('');

  return lines.join('\n');
}

function renderConnectorsForDigest(manifest: Manifest): string[] {
  const lines: string[] = [];
  const connectors = manifest.connectors ?? {};

  const ga4 = connectors.ga4 as Record<string, unknown> | undefined;
  if (ga4) {
    const propertyId = typeof ga4.property_id === 'string' ? ga4.property_id : null;
    const serviceAccountPath = typeof ga4.service_account_path === 'string' ? ga4.service_account_path : null;
    if (propertyId && serviceAccountPath) {
      lines.push(`- ga4: property_id=${propertyId} (use the @ga4-analytics MCP)`);
    } else {
      lines.push(`- ga4: detected — please add connectors.ga4.property_id and connectors.ga4.service_account_path to .company-brain/manifest.yaml`);
    }
  }

  const github = connectors.github as Record<string, unknown> | undefined;
  if (github && github.auto_detected === true) {
    lines.push(`- github: detected (use the @github MCP for live repo / issue / PR queries)`);
  }

  const posthog = connectors.posthog as Record<string, unknown> | undefined;
  if (posthog) {
    const projectId = typeof posthog.project_id === 'string' ? posthog.project_id : null;
    if (projectId) {
      lines.push(`- posthog: project_id=${projectId} (use the @posthog MCP)`);
    } else {
      lines.push(`- posthog: detected (use the @posthog MCP)`);
    }
  }

  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    if (project) {
      lines.push(`- sentry: project=${project} (use the @sentry MCP, scope queries to this project)`);
    } else {
      lines.push(`- sentry: detected (project slug not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  const supabase = connectors.supabase as Record<string, unknown> | undefined;
  if (supabase) {
    const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
    if (ref) {
      lines.push(`- supabase: project_ref=${ref} (use the @supabase MCP, scope queries to this project)`);
    } else {
      lines.push(`- supabase: detected (project_ref not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  return lines;
}

/**
 * Render the "Today's numbers" section directly from the cache.
 * Layout only — does not interpret query data; just emits the digest_line
 * strings that /company-brain:dashboard --refresh wrote into the cache.
 */
function renderDashboardForDigest(cache: DashboardCache | null): string[] {
  if (!cache) return [];
  if (!cache.queries || cache.queries.length === 0) return [];

  const age = formatRelativeAge(cache.refreshed_at);
  const lines: string[] = [];
  lines.push(`### Today's numbers (cached, refreshed ${age})`);
  lines.push('');

  for (const q of cache.queries) {
    if (q.status === 'ok' && q.digest_line) {
      lines.push(q.digest_line);
    } else if (q.status === 'error') {
      lines.push(`⚠ ${q.id}: refresh failed (${q.error ?? 'unknown'})`);
    } else if (q.status === 'skipped') {
      lines.push(`○ ${q.id}: skipped (${q.error ?? 'connector not wired'})`);
    }
  }

  lines.push('');
  lines.push('Run `/company-brain:dashboard --refresh` to update.');
  return lines;
}
```

- [ ] **Step 2: Add tests for the new dashboard section in `tests/digest/format.test.ts`**

Append a new describe block at the bottom of the file:

```ts
describe("formatDigest: Today's numbers section", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-dash-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("omits the section when no cache file exists", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).not.toContain("Today's numbers");
  });

  it("emits each cached digest_line in order", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const cache = {
      version: '2.0',
      refreshed_at: new Date().toISOString(),
      project: 'tmp',
      queries: [
        {
          id: 'sentry_unresolved',
          status: 'ok',
          digest_line: '🔥 Sentry: 7 unresolved · top = TypeError on /profile (142 events, 2h ago)',
          inline_block: '...',
          data: { unresolved_count: 7 },
          error: null,
        },
        {
          id: 'supabase_user_tables',
          status: 'ok',
          digest_line: '🗄  Supabase: users 247 · messages 8,492',
          inline_block: '...',
          data: { tables: [] },
          error: null,
        },
      ],
    };
    writeFileSync(join(tmp, '.company-brain/dashboard-cache.json'), JSON.stringify(cache));

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain("Today's numbers");
    expect(digest).toContain('🔥 Sentry: 7 unresolved');
    expect(digest).toContain('🗄  Supabase: users 247');
    expect(digest).toContain('Run `/company-brain:dashboard --refresh`');

    // order preserved
    const sentryIdx = digest.indexOf('🔥 Sentry');
    const supabaseIdx = digest.indexOf('🗄  Supabase');
    expect(sentryIdx).toBeLessThan(supabaseIdx);
  });

  it("renders error queries with a refresh-failed line", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const cache = {
      version: '2.0',
      refreshed_at: new Date().toISOString(),
      project: 'tmp',
      queries: [
        {
          id: 'posthog_top_events_7d',
          status: 'error',
          digest_line: null,
          inline_block: null,
          data: null,
          error: 'PostHog returned 401',
        },
      ],
    };
    writeFileSync(join(tmp, '.company-brain/dashboard-cache.json'), JSON.stringify(cache));

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('⚠ posthog_top_events_7d: refresh failed');
    expect(digest).toContain('PostHog returned 401');
  });

  it("renders skipped queries with a skipped line", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const cache = {
      version: '2.0',
      refreshed_at: new Date().toISOString(),
      project: 'tmp',
      queries: [
        {
          id: 'stripe_mrr',
          status: 'skipped',
          digest_line: null,
          inline_block: null,
          data: null,
          error: 'connector stripe not wired',
        },
      ],
    };
    writeFileSync(join(tmp, '.company-brain/dashboard-cache.json'), JSON.stringify(cache));

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('○ stripe_mrr: skipped');
    expect(digest).toContain('connector stripe not wired');
  });

  it("shows the relative age in the section header", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const refreshed = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const cache = {
      version: '2.0',
      refreshed_at: refreshed,
      project: 'tmp',
      queries: [
        {
          id: 'sentry_unresolved',
          status: 'ok',
          digest_line: '🔥 Sentry: 0 unresolved',
          inline_block: '...',
          data: {},
          error: null,
        },
      ],
    };
    writeFileSync(join(tmp, '.company-brain/dashboard-cache.json'), JSON.stringify(cache));

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toMatch(/refreshed \dh ago/);
  });

  it("omits the section when cache has zero queries", async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const cache = {
      version: '2.0',
      refreshed_at: new Date().toISOString(),
      project: 'tmp',
      queries: [],
    };
    writeFileSync(join(tmp, '.company-brain/dashboard-cache.json'), JSON.stringify(cache));

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).not.toContain("Today's numbers");
  });
});
```

- [ ] **Step 3: Run tests + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL pass.

- [ ] **Step 4: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/digest/format.ts company-brain/tests/digest/format.test.ts
git commit -m "feat(digest): render Today's numbers section from dashboard cache"
```

---

### Task 4: `/company-brain:dashboard` slash command

**Files:**
- Create: `company-brain/commands/dashboard.md`

This is pure markdown (Claude executes it). Three modes: READ, REFRESH (with first-run setup conversation), and SELECTIVE REFRESH. No automated tests — manual e2e in Task 6.

- [ ] **Step 1: Write `commands/dashboard.md`**

Use the Write tool to create this file with the following content (the outer code fence below is shown with four backticks; the file content itself uses three):

````markdown
---
description: Show or refresh the Company Brain dashboard for this project. /dashboard reads the cache (fast, no MCP calls). /dashboard --refresh re-queries every enabled query in dashboard-config.yaml; if no config exists yet, walks you through a setup conversation. /dashboard --refresh <id-or-connector> selectively refreshes one query or all queries on one connector.
disable-model-invocation: true
arguments: [refresh_flag, target]
argument-hint: "[--refresh] [<query-id-or-connector>]"
---

You are running the Company Brain dashboard command. The user typed `/company-brain:dashboard $refresh_flag $target`.

## Step 0 — Determine mode

Trim and inspect the arguments.

- If `$refresh_flag` is `--refresh`:
  - If `$target` is empty → **REFRESH ALL** (Step C below).
  - If `$target` is non-empty → **SELECTIVE REFRESH** (Step D below).
- Otherwise (`$refresh_flag` is empty or anything else) → **READ** (Step B below).

Either mode requires a brain. Run via Bash:

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* and stop.

---

## Step A — Read manifest and config (shared prelude)

Run via Bash:

```bash
cat "$PWD/.company-brain/manifest.yaml"
test -f "$PWD/.company-brain/dashboard-config.yaml" && cat "$PWD/.company-brain/dashboard-config.yaml" || echo "NO_CONFIG"
```

Note which connectors are configured in the manifest (`connectors.<name>` blocks) and whether a dashboard config exists.

---

## Step B — READ mode

### B1. Read the cache

```bash
test -f "$PWD/.company-brain/dashboard-cache.json" && cat "$PWD/.company-brain/dashboard-cache.json" || echo "NO_CACHE"
```

If `NO_CACHE`, tell the user:
*"No dashboard cache yet for this project. Run `/company-brain:dashboard --refresh` to build a config and populate it."*
and stop.

### B2. Print the cached dashboard inline

For each query in `cache.queries`, print:
- Header line: `## Dashboard for <project> (refreshed <relative-age>)` (compute relative age from `refreshed_at`).
- One block per query, separated by blank lines:
  - If `status: "ok"`: print the query's `inline_block` field directly.
  - If `status: "error"`: print `⚠ <id>: refresh failed — <error>`.
  - If `status: "skipped"`: print `○ <id>: skipped — <error>`.
- Footer: `— Refreshed <ISO timestamp>  ·  run /company-brain:dashboard --refresh to update`.

Stop. (No MCP calls in READ mode.)

---

## Step C — REFRESH ALL mode

### C1. Decide: first-run setup or just refresh?

If Step A returned `NO_CONFIG`, run **C2 (setup conversation)** before anything else. Otherwise, skip to **C3**.

### C2. Setup conversation (only when no config exists)

Tell the user:

```
You don't have a dashboard config yet. Let me propose a default set of queries
based on the connectors you have wired. You can edit, drop, or add to it before
we run the actual queries.

Configured connectors: <list>

Proposed default queries:
```

Then list **only** the queries for connectors that are present in the manifest. The defaults are:

#### sentry default (when connectors.sentry.project is set)

```yaml
- id: sentry_unresolved
  connector: sentry
  label: "Unresolved Sentry errors"
  description: |
    Total unresolved issue count for the configured Sentry project, plus the
    top 3 unresolved issues by event count. For each issue: title, event count,
    last-seen relative time.
  digest_format: |
    One line, ≤80 chars: 🔥 Sentry: <count> unresolved · top = <title> (<events>, <age>)
```

Number this `1.` in your proposed list.

#### supabase default (when connectors.supabase.project_ref is set)

```yaml
- id: supabase_user_tables
  connector: supabase
  label: "Supabase row counts on user tables"
  description: |
    Row counts for tables in the public schema of the configured Supabase project.
    Skip auth.*, storage.*, realtime.* tables. Cap at 10 tables (alphabetical if more).
  digest_format: |
    One line: 🗄 Supabase: <table> <rows> · <table> <rows> · ... (truncate to first 5 if needed)
```

Number this `2.` (or next sequential number).

#### posthog default (when connectors.posthog is configured)

```yaml
- id: posthog_top_events_7d
  connector: posthog
  label: "Top PostHog events (7 days)"
  description: |
    Top 5 events by count in the last 7 days. For each: event name, count.
  digest_format: |
    One line: 📊 PostHog (7d): <event> <count> · <event> <count> · <event> <count> (top 3)
```

#### github default (when connectors.github is configured)

```yaml
- id: github_repo_overview
  connector: github
  label: "GitHub repo overview"
  description: |
    For each repo listed in the manifest, get: open PR count, open issue count,
    most recent commit on the default branch (subject + relative time).
  digest_format: |
    One line summarizing all repos: 🐙 GitHub: <prs> PRs / <issues> issues (<slug>) · ...
```

#### ga4 default (when both connectors.ga4.property_id and connectors.ga4.service_account_path are set)

```yaml
- id: ga4_overview_7d
  connector: ga4
  label: "GA4 traffic overview (7 days)"
  description: |
    Total pageviews and total sessions in the last 7 days for the configured property.
  digest_format: |
    One line: 📈 GA4 (7d): <pageviews> pageviews · <sessions> sessions
```

After listing, ask:

```
Reply with one of:
  - "looks good" / "go" / "yes" — accept all proposed and start refreshing
  - "drop N, M" — remove specific queries by number
  - "only keep N, M" — keep only those queries
  - "for <connector>: <change>" — modify a query (e.g. "for Supabase: only show users and messages")
  - "also: <natural language>" — add a custom query (I'll figure out which connector and shape)
  - "edit" — open the full editor instead (/company-brain:dashboard-edit)

Anything you don't want? Anything you want to add?
```

**Wait for the user's response.** Then:

- Apply each requested edit. For "also" requests, infer the connector from context (or ask if unclear) and propose a query block (id, description, digest_format) before adding — confirm with user.
- Once edits are applied, re-show the final list and ask: *"Final list — looks good?"*
- When the user confirms, write the config to disk via the Write tool:

```yaml
version: "1.0"
queries:
  - id: ...
    connector: ...
    label: ...
    description: |
      ...
    digest_format: |
      ...
  ...
```

Path: `$PWD/.company-brain/dashboard-config.yaml`. Use the Write tool, not Bash.

Tell user: *"Saved <N> queries to dashboard-config.yaml. Refreshing now..."*

Then proceed to C3.

### C3. Execute every enabled query

For each query in the config where `disabled !== true`:

1. Confirm the connector is wired (manifest has the corresponding `connectors.<name>` block AND `claude mcp list` would show it). If not, mark this query as `status: "skipped"` with `error: "connector <name> not wired"` — do not call the MCP.
2. Otherwise, call the appropriate MCP using the query's `description` as your instruction. Different connectors have different MCP tool names:
   - `sentry` → `@sentry` MCP
   - `supabase` → `@supabase` MCP
   - `posthog` → `@posthog` MCP
   - `github` → `@github` MCP
   - `ga4` → `@ga4-analytics` MCP
3. Where queries are independent (different connectors or non-overlapping concerns), run them in parallel — issue multiple tool calls in a single message.
4. For each query, capture the result and build a `CachedQuery` object:
   - `id`: from the config.
   - `status`: `"ok"` if the call succeeded, `"error"` if it threw or returned an obvious error, `"skipped"` per (1) above.
   - `data`: the structured result of the query (object with whatever fields naturally fit — e.g. `{ unresolved_count, top_issues }` for Sentry). `null` if not ok.
   - `digest_line`: a one-line string matching the query's `digest_format` hint. Render only when `status: "ok"`. Examples:
     - Sentry: `🔥 Sentry: 7 unresolved · top = TypeError on /profile (142 events, 2h ago)`
     - Supabase: `🗄  Supabase: users 247 · messages 8,492 · subscriptions 23`
     - PostHog: `📊 PostHog (7d): signup_clicked 1,840 · message_sent 1,247 · share_link_copied 412`
     - GitHub: `🐙 GitHub: 2 PRs / 1 issue (frontend) · 0 PRs / 3 issues (backend)`
     - GA4: `📈 GA4 (7d): 12,450 pageviews · 4,123 sessions`
   - `inline_block`: a multi-line string suitable for printing inline in the slash command output. Render only when `status: "ok"`. More verbose than `digest_line`. Example for Sentry:
     ```
     🔥 Sentry — 7 unresolved
       1. TypeError on /profile (142 events, 2h ago)
       2. Failed fetch /api/messages (38 events, 5h ago)
       3. Lock broken — Supabase auth (12 events, 1d ago)
     ```
   - `error`: error message string when `status !== "ok"`, otherwise `null`.

### C4. Build and write the cache

Construct:

```json
{
  "version": "2.0",
  "refreshed_at": "<ISO now>",
  "project": "<from manifest.project>",
  "queries": [<each CachedQuery in config order>]
}
```

Use the Write tool to write `$PWD/.company-brain/dashboard-cache.json`. Pretty-print (2-space indent).

### C5. Print the dashboard inline

```
## Dashboard for <project> (just refreshed)

<inline_block for query 1>

<inline_block for query 2>

...

— Refreshed <ISO timestamp>  ·  /company-brain:dashboard to read · /company-brain:dashboard-edit to customize
```

For queries with `status: "error"`: `⚠ <id>: refresh failed — <error>`
For queries with `status: "skipped"`: `○ <id>: skipped — <error>`

If this was a first-run (you ran C2 just now), append a final hint:

```
First refresh complete. Future sessions in this project will show these numbers
in the SessionStart digest. Run /company-brain:dashboard-edit anytime to add,
remove, or modify queries.
```

---

## Step D — SELECTIVE REFRESH mode

### D1. Resolve target

The user passed `$target` (e.g. `sentry` or `sentry_unresolved`). Read the existing config (Step A already did this).

If `NO_CONFIG`, tell the user *"No dashboard config yet — run `/company-brain:dashboard --refresh` (no target) to set one up first."* and stop.

Match the target:
- If any query in the config has `id === $target`: refresh just that query.
- Else if any query has `connector === $target`: refresh all queries with that connector.
- Else: tell the user *"No query or connector named '<target>' in dashboard-config.yaml. Known queries: <list of ids>. Known connectors in config: <list of connectors>."* and stop.

### D2. Read the existing cache

```bash
test -f "$PWD/.company-brain/dashboard-cache.json" && cat "$PWD/.company-brain/dashboard-cache.json" || echo "NO_CACHE"
```

If `NO_CACHE`: start with an empty cache (`queries: []`).

### D3. Execute the selected queries

Same logic as Step C3, but only for the targeted queries.

### D4. Merge into the cache and write

For each refreshed query, replace the corresponding entry in `cache.queries` (matched by `id`). For queries not in the existing cache, append. For queries that exist in cache but weren't refreshed, leave untouched.

Update `refreshed_at` to now (yes — even though only some queries were refreshed; the timestamp reflects the most recent change. The per-query `fetched_at` field is not currently used; if needed later we can re-add).

Use the Write tool to write the updated `dashboard-cache.json`.

### D5. Print the refreshed queries inline

```
## Dashboard refresh — <N> quer<y/ies> (<list of ids>)

<inline_block for each refreshed query>

— Other queries unchanged. Run /company-brain:dashboard to see all.
```

---

## Errors

If something fails catastrophically (cannot read config, cannot write cache file, all MCP calls return errors), surface the full error to the user and stop. Do not retry. If individual queries error but the cache write succeeds, the cache is the source of truth — error states are recorded per-query and the digest will show them.
````

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/commands/dashboard.md
git commit -m "feat(plugin): /company-brain:dashboard — read, refresh-with-setup, selective refresh"
```

---

### Task 5: `/company-brain:dashboard-edit` slash command

**Files:**
- Create: `company-brain/commands/dashboard-edit.md`

Conversational editor for `dashboard-config.yaml`. Lets the user add, remove, edit, enable, or disable queries via chat. Saves on each change. Offers to refresh affected queries after every save.

- [ ] **Step 1: Write `commands/dashboard-edit.md`**

Use the Write tool to create this file:

````markdown
---
description: Conversational editor for the Company Brain dashboard query config. Lists current queries; lets you add, remove, edit, enable, or disable queries via natural-language chat; offers to selectively refresh after each change.
disable-model-invocation: true
---

You are running the Company Brain dashboard editor. Your goal is to help the user iterate on the queries in `.company-brain/dashboard-config.yaml` through conversation.

## Step 1 — Verify a brain exists

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* and stop.

## Step 2 — Load config

```bash
test -f "$PWD/.company-brain/dashboard-config.yaml" && cat "$PWD/.company-brain/dashboard-config.yaml" || echo "NO_CONFIG"
cat "$PWD/.company-brain/manifest.yaml"
```

If `NO_CONFIG`, tell user:
*"No dashboard config yet — run `/company-brain:dashboard --refresh` first to walk through the setup conversation. After that, this command will let you edit your queries."*
and stop.

Note which connectors are wired (from manifest) — you'll use this to flag queries that target unwired connectors.

## Step 3 — List current queries

Print:

```
## Dashboard queries for <project>

  1. <id> · <connector> · <label> [DISABLED if disabled=true] [⚠ connector not wired if applicable]
     description: <first 80 chars of description, ellipsize if longer>

  2. ...

  N. ...

What would you like to do?
  - "add <natural language description>" — I'll propose a query block; we'll confirm and save
  - "remove N" or "remove <id>" — remove a query
  - "edit N" or "edit <id>" — change a query's description or digest format via chat
  - "disable N" / "enable N" — toggle the disabled flag
  - "rename N to <new-id>" — change the id
  - "reorder" — give me a new order (e.g. "1, 3, 2")
  - "done" — save (already saved on each change) and exit
  - "refresh" — go run /company-brain:dashboard --refresh to fetch fresh data
```

Wait for the user's response.

## Step 4 — Handle the action

### add

The user gave a natural-language description (e.g. *"add a query that shows the top 3 sentry errors from the last 24 hours"*).

1. Identify the target connector. If obvious from the description (mentions Sentry, Supabase, etc.), use that. If ambiguous, ask: *"Which connector should this query use? Configured: <list>. Or is it a connector that isn't wired yet — in which case we'll mark it disabled until you connect it."*
2. If the target connector isn't wired, ask: *"`<name>` isn't wired yet. Want me to add the query as `disabled: true` so it's ready when you connect it? Or skip for now?"*
3. Propose a query block:

```yaml
- id: <generated snake_case id, derived from the description>
  connector: <connector>
  label: <human-readable phrase>
  description: |
    <a precise restatement of what the user asked for>
  digest_format: |
    <a one-line format hint with concrete placeholders>
```

4. Show the proposal and ask: *"Looks good? Or want to tweak the description, the id, or the digest format?"*
5. On confirmation, append to the config's `queries` array. Use the Write tool to rewrite `$PWD/.company-brain/dashboard-config.yaml` (pretty-printed YAML, version key first).
6. Confirm: *"Saved. Want to refresh this query now to populate the cache? (`/company-brain:dashboard --refresh <new-id>`)"*

### remove

Confirm with user (*"Remove query #<N> (<id>)? This won't delete the cached data, just the config entry."*), then rewrite the YAML without that query and confirm.

### edit

Show the full current query block. Ask what to change. Apply, rewrite YAML, confirm. Offer to refresh that query.

### disable / enable

Toggle the `disabled` field on that query, rewrite YAML, confirm.

### rename

Validate the new id is snake_case, doesn't collide with existing ids. Rewrite YAML. Note: this orphans the old cache entry (it will eventually be overwritten on next refresh; the digest will show the renamed query under its new id once refreshed).

### reorder

Read the user's new order, validate all ids are accounted for, rewrite YAML in that order.

### done

Tell user: *"Saved. Run `/company-brain:dashboard` to read the cache or `/company-brain:dashboard --refresh` to fetch fresh data for all queries."*

### refresh

Tell user: *"Run `/company-brain:dashboard --refresh` to refresh everything, or `/company-brain:dashboard --refresh <id>` to refresh just one query. (I won't run it from here so you can see the result interactively.)"*

## Step 5 — Loop

After completing any action, re-list the current queries (Step 3) and ask "What's next?" — keep looping until the user says "done" or exits.

## Errors

If writing the YAML fails, surface the error and stop. Tell user the config file may need manual repair — point them at the exact path.
````

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/commands/dashboard-edit.md
git commit -m "feat(plugin): /company-brain:dashboard-edit — conversational query editor"
```

---

### Task 6: Manual e2e on joygram (user-driven)

**Files:** none modified.

Verifies the full flow end-to-end on a real project. The user (you, Rahul) runs these in their Claude Code session and reports back.

- [ ] **Step 1: Reload plugins**

```
/reload-plugins
```

Expected: clean reload, picks up the new `dashboard.md`, `dashboard-edit.md`, `cache.ts`, `config.ts`, and modified `format.ts`.

- [ ] **Step 2: First refresh in joygram (triggers setup conversation)**

In a fresh Claude Code session:

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

Inside the session:

```
/company-brain:dashboard --refresh
```

Expected:
- Claude detects no `dashboard-config.yaml`, lists 5 default queries (one per wired connector).
- User accepts (or edits) the defaults; Claude writes `dashboard-config.yaml`.
- Claude executes each query in parallel, writes `dashboard-cache.json`, prints the dashboard inline.

- [ ] **Step 3: Verify config and cache files written correctly**

```bash
cat /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/dashboard-config.yaml
cat /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/dashboard-cache.json
```

Expected:
- Config: valid YAML, ~5 queries with id / connector / label / description / digest_format.
- Cache: valid JSON, `version: "2.0"`, one entry per enabled query, `status: "ok"` for connected services.

- [ ] **Step 4: Verify SessionStart digest renders cached numbers**

```
/exit
```

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

Expected at session start: digest now includes a `### Today's numbers (cached, refreshed just now)` section with one line per query. Ask Claude *"what's in the dashboard right now?"* — Claude should reference the cached numbers without calling MCPs.

- [ ] **Step 5: Verify READ mode is fast and doesn't re-query**

In the same fresh session:

```
/company-brain:dashboard
```

(no `--refresh` flag.)

Expected: Claude reads the cache, prints the dashboard inline, no MCP calls. Should complete in ~1 second.

- [ ] **Step 6: Try the editor — add a custom query**

```
/company-brain:dashboard-edit
```

Then in chat: *"add a query that shows users created in the last 7 days"* (Supabase).

Expected:
- Claude proposes a query block (id, description, digest_format).
- User confirms; Claude writes updated `dashboard-config.yaml`.
- Claude offers to refresh the new query.

- [ ] **Step 7: Selective refresh of the new query**

```
/company-brain:dashboard --refresh <new-query-id>
```

Expected: Claude refreshes only that one query, merges into cache, prints just that query's `inline_block`.

- [ ] **Step 8: Verify the new query shows in the next session's digest**

```
/exit
```

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

Expected: digest's "Today's numbers" section now includes the new query line.

- [ ] **Step 9: Try removing a query via the editor**

```
/company-brain:dashboard-edit
```

Then *"remove <id>"*.

Expected: Claude confirms, rewrites YAML, the query is gone. Next `/dashboard` read shows the cache still has the old entry until next refresh — that's fine, but verify removal in the YAML.

- [ ] **Step 10: Verify error handling**

Force a connector error (e.g., temporarily revoke the GA4 service account, or pass an obviously-broken query description like *"edit ga4_overview_7d: query a metric called nonexistent_metric_xyz"*) then run `/company-brain:dashboard --refresh ga4_overview_7d`. Cache should record `status: "error"` for that query; digest should show `⚠ ga4_overview_7d: refresh failed (...)`.

(Optional — skip if you don't want to mess with credentials.)

- [ ] **Step 11: Cleanup if needed**

If the cache or config is corrupt, restart by:

```bash
rm /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/dashboard-cache.json
rm /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/dashboard-config.yaml
```

Re-run `/company-brain:dashboard --refresh` to redo the setup conversation.

- [ ] **Step 12: Report findings to controller**

- Did the setup conversation feel natural? Any clunky prompts?
- Did the first refresh complete without errors? Time taken? Any MCPs slow?
- Did the digest render cleanly in the next session? Within ~10 lines? Any overlap with claude-mem content?
- Did READ mode work?
- Did the editor flow (add / remove / edit) feel right?
- Did selective refresh work?
- Any edge cases that broke?

---

### Task 7: (OPTIONAL) Status line dashboard

**Files:**
- Create: `company-brain/scripts/statusline.ts`
- Modify: `company-brain/README.md`

**Skip this task entirely if you don't want a status line — the digest + slash commands above are fully usable without it.**

The status line lives in user settings, not the plugin manifest, so this task only ships a script + docs telling the user how to opt in. It does not modify the plugin's `plugin.json`. The script reads the cache's per-query `data` blobs — using a small set of well-known shapes per connector — and emits a single line.

- [ ] **Step 1: Write `company-brain/scripts/statusline.ts`**

```ts
#!/usr/bin/env -S npx tsx
/**
 * Company Brain status line script.
 * Reads dashboard-cache.json from the current Claude Code working dir
 * (passed via stdin JSON {cwd: ...}) and prints a one-line summary.
 *
 * Heuristics: walks the cache's queries[] array and extracts known fields
 * by connector. Silent (empty output) if no cache or nothing recognizable.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

interface StatusLineInput {
  cwd?: string;
  workspace?: { current_dir?: string };
}

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
} catch {
  process.exit(0);
}

let input: StatusLineInput = {};
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}

const cwd = input.cwd ?? input.workspace?.current_dir ?? process.cwd();
const cachePath = join(cwd, '.company-brain', 'dashboard-cache.json');
if (!existsSync(cachePath)) process.exit(0);

let cache: { queries?: Array<{ id: string; status: string; data: unknown }> };
try {
  cache = JSON.parse(readFileSync(cachePath, 'utf8'));
} catch {
  process.exit(0);
}

const queries = cache.queries ?? [];
const parts: string[] = [];

for (const q of queries) {
  if (q.status !== 'ok' || !q.data || typeof q.data !== 'object') continue;
  const d = q.data as Record<string, unknown>;

  if (q.id.startsWith('sentry') && typeof d.unresolved_count === 'number') {
    parts.push(`🔥 ${d.unresolved_count}`);
    continue;
  }

  if (q.id.startsWith('supabase') && Array.isArray(d.tables)) {
    const usersTable = (d.tables as Array<{ name: string; rows: number }>).find((t) => t.name === 'users');
    if (usersTable) parts.push(`👥 ${usersTable.rows.toLocaleString()}`);
    continue;
  }

  if (q.id.startsWith('ga4') && typeof d.pageviews_7d === 'number') {
    parts.push(`📈 ${(d.pageviews_7d / 1000).toFixed(1)}k pv/7d`);
    continue;
  }

  if (q.id.startsWith('github') && d.repos && typeof d.repos === 'object') {
    const repos = d.repos as Record<string, { open_prs?: number }>;
    const totalPRs = Object.values(repos).reduce((acc, r) => acc + (r.open_prs ?? 0), 0);
    if (totalPRs > 0) parts.push(`🐙 ${totalPRs} PRs`);
    continue;
  }
}

if (parts.length > 0) {
  process.stdout.write(parts.join(' · '));
}
```

Make executable:

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts
chmod +x /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/statusline.ts
```

- [ ] **Step 2: Add a docs section to `company-brain/README.md`**

Append a new section after "The full slash command set" table. Use the Edit tool to insert after that table. The new content:

```markdown
### Optional: status line dashboard

Want a one-line dashboard summary at the bottom of your terminal that updates after each Claude message? Add this to `~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "/Users/<YOU>/path/to/company-brain/scripts/statusline.ts"
  }
}
```

(Substitute your absolute path.) The script reads `<cwd>/.company-brain/dashboard-cache.json` and prints one line: e.g. `🔥 7 · 👥 247 · 📈 12.4k pv/7d · 🐙 2 PRs`. Silent in directories without a brain. The status line refreshes after each Claude message, but it reads cache only — to update the underlying numbers, run `/company-brain:dashboard --refresh`.
```

- [ ] **Step 3: Smoke test the script directly**

```bash
echo '{"cwd": "/Users/rahul/Documents/projects/new_projects_one/joygram"}' | \
  npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/statusline.ts
```

Expected: a single line of emoji-prefixed metrics, OR empty output if no cache exists.

- [ ] **Step 4: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/scripts/statusline.ts company-brain/README.md
git commit -m "feat(dashboard): optional status line script reading dashboard cache"
```

- [ ] **Step 5: User opts in (if desired)**

User edits `~/.claude/settings.json` per the README and starts a fresh session. Status line should show metrics.

---

## Completion criteria

- All tests pass (~141 expected total: 129 prior + 10 config + 10 cache + 6 digest dashboard).
- Typecheck clean.
- `/company-brain:dashboard --refresh` in a fresh joygram brain triggers the setup conversation; user confirms; config + cache get written; dashboard prints inline.
- A fresh session in joygram shows the `### Today's numbers` section in the digest with the cached metrics.
- `/company-brain:dashboard` (no flag) reads cache and prints inline without MCP calls.
- `/company-brain:dashboard-edit` opens conversational editor; add / remove / edit / disable / enable all work; YAML is rewritten on each change.
- `/company-brain:dashboard --refresh <id-or-connector>` refreshes only the matching queries and merges into the existing cache.
- (Optional Task 7) Status line shows a one-line summary if user opts in.

---

## Open questions for later

1. **Per-query `fetched_at`** — currently the cache only has a top-level `refreshed_at`. Selective refresh updates that timestamp even when only some queries refreshed. If users want to know "when was *this* query last refreshed," add per-query `fetched_at`. Skipped for v1 to keep the cache shape lean.
2. **Stale-cache warnings in the digest** — should we highlight queries where `refreshed_at` is older than e.g. 24h? A `(STALE)` marker. Ship without; add if it bites.
3. **Auto-add default queries when a new connector is wired** — when `/company-brain:connect notion` ships, it could prompt "want to add default Notion queries to your dashboard?" — wire this up in the connector's setup recipe once Notion lands.
4. **Auto-disable queries when a connector is removed** — if the user removes a connector from the manifest, queries targeting it become orphaned. The current behavior is `status: "skipped"` on next refresh, which is fine but doesn't proactively flag. `/company-brain:status` could surface this.
5. **Layer 3 daemon** — once we want auto-refresh on a schedule, add a `launchd` job that runs `/company-brain:dashboard --refresh` (or a non-Claude script that re-implements the queries by hitting APIs directly). The query config is the source of truth — the daemon just re-uses it.
6. **HTML dashboard** — `dashboard-cache.json` already has structured `data` per query. A separate `dashboard.html` could render charts from it. Pure layering work, no plumbing change.
7. **Selective refresh by tag** — if users group queries by purpose (e.g. "morning standup" vs "incident-time"), tags would let them refresh a subset. Punt until anyone asks.
