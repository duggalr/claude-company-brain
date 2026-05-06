# Company Brain — Phase 4 Task 1: Sentry MCP Integration

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use `- [ ]`.

**Goal:** Make Sentry queryable from any Claude Code session in any project that has the company-brain plugin installed and Sentry configured. The plugin doesn't host the Sentry MCP — it points at the user's already-installed `mcp.sentry.dev` MCP. The plugin's job is **per-project scoping**: knowing *which* Sentry project this brain is bound to.

**Architecture:**
- One-time per user (manual, documented): user adds the Sentry MCP to their `~/.claude/settings.json`, scoped to their Sentry org (e.g. `https://mcp.sentry.dev/mcp/duggalr`). OAuth happens on first call.
- Per-project (handled by this plan): the project's `.company-brain/manifest.yaml` gains a `connectors.sentry: { project: <slug> }` field. The SessionStart digest surfaces this so Claude knows to scope `@sentry` queries.
- The data model gains a list-valued fact `<entity>.active_integrations` so confirmed integrations show up in queries about the project.

**Tech Stack:** Same as before. No new dependencies.

**What this plan does NOT cover (explicit non-goals):**
- Hosting / shipping a bundled Sentry MCP (the plugin doesn't host one — user adds it to their global config).
- Auto-pulling Sentry issues into the brain (deferred to v2 KG-maintenance work).
- Other MCPs (Supabase, PostHog, etc.) — but the schema added here is generic and they'll reuse it.

---

## File Structure

```
company-brain/
├── src/
│   ├── init/
│   │   ├── manifest.ts        # MODIFY — extend Manifest type with optional connectors block
│   │   ├── detect-env.ts      # NEW — scan .env files for SENTRY_DSN
│   │   └── run.ts             # MODIFY — wire detect-env into ensureManifest
│   ├── digest/
│   │   └── format.ts          # MODIFY — render connectors block when present
│   └── connectors/
│       └── (no changes — Sentry isn't a fact-emitting Connector in our system)
├── tests/
│   ├── init/
│   │   ├── manifest.test.ts   # MODIFY — add tests for connectors block parsing
│   │   ├── detect-env.test.ts # NEW
│   │   └── run.test.ts        # MODIFY — add tests for env-detection wiring
│   └── digest/
│       └── format.test.ts     # MODIFY — render-with-connectors test cases
├── commands/
│   └── company-brain-init.md  # MODIFY — add followup step for missing Sentry project slug
└── docs/
    └── connectors/
        └── sentry.md          # NEW — one-time MCP setup instructions
```

---

## Conventions Established

### Manifest schema extension

```yaml
project: joygram
repos:
  - path: ai-birthday-frontend
    slug: ai-birthday-frontend
  - path: ai-birthday-backend
    slug: ai-birthday-backend
connectors:                      # NEW — optional
  sentry:
    auto_detected: true          # set when init found SENTRY_DSN in .env
    project: ai-birthday-frontend  # the human-readable slug; user fills if missing
```

`connectors` is intentionally open-ended — each integration adds its own keys under its own namespace. Sentry, Supabase, PostHog will all coexist as siblings.

### Auto-detect rule

For each repo in the project, scan well-known env files (`.env`, `.env.local`, `.env.production`, `.env.development`) for `SENTRY_DSN=...`. If found at least once, the connector counts as "detected." Don't try to parse the human slug from the DSN — it isn't there. Just record presence.

### Digest extension

When `connectors.sentry` is present in the manifest, the digest gets an extra section after `Repos`:

```
Connectors:
- sentry: project=ai-birthday-frontend  (use the @sentry MCP, scope queries to this project)
```

If `project` is missing but `auto_detected: true`, the digest line says:

```
- sentry: detected (no project slug configured — edit .company-brain/manifest.yaml → connectors.sentry.project)
```

### `active_integrations` fact

A list-valued fact at the project level (entity = projectSlug). Whenever `connectors.<name>.project` is present and complete, `<name>` gets added to the integrations list. Persisted as a comma-separated string in the `value` column for now (simplicity over a join table).

```
entity:     joygram
attribute:  active_integrations
value:      sentry
```

If both Sentry and Supabase later: `value: sentry,supabase`. We sort alphabetically for stable diffs.

---

## Tasks

### Task 1: Extend manifest schema + env detection

**Files:**
- Modify: `company-brain/src/init/manifest.ts`
- Create: `company-brain/src/init/detect-env.ts`
- Modify: `company-brain/tests/init/manifest.test.ts`
- Create: `company-brain/tests/init/detect-env.test.ts`

#### Step 1.1 — Extend the `Manifest` type and parsing

- [ ] **Step A: Update `src/init/manifest.ts` Manifest type**

Replace the current `Manifest` interface and `RawManifest` interface to add optional `connectors`. The full updated content of `src/init/manifest.ts`:

```ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { scanForRepos } from './scan-repos.js';

export interface ManifestRepo {
  path: string;
  slug: string;
}

/**
 * Free-form per-connector config. Each connector defines its own keys.
 * Conventions:
 *  - `auto_detected: true` if init found a signal that the connector is wired.
 *  - Connector-specific scope keys (Sentry: `project`, Supabase: `project_ref`, etc.).
 */
export type ConnectorConfig = Record<string, unknown>;

export interface Manifest {
  project: string;
  repos: ManifestRepo[];
  connectors?: Record<string, ConnectorConfig>;
}

interface RawManifest {
  project: string;
  repos?: Array<{ path: string; slug?: string }>;
  connectors?: Record<string, ConnectorConfig>;
}

const MANIFEST_FILENAME = 'manifest.yaml';

function manifestPath(rootPath: string): string {
  return join(rootPath, '.company-brain', MANIFEST_FILENAME);
}

export function readManifest(rootPath: string): Manifest | null {
  const path = manifestPath(rootPath);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  const raw = parseYaml(text) as RawManifest;
  const projectSlug = raw.project;
  const repos: ManifestRepo[] = (raw.repos ?? []).map((r) => ({
    path: r.path,
    slug: r.slug ?? defaultSlug(r.path, projectSlug),
  }));
  return {
    project: projectSlug,
    repos,
    ...(raw.connectors ? { connectors: raw.connectors } : {}),
  };
}

export function writeManifest(rootPath: string, manifest: Manifest): void {
  const brainDir = join(rootPath, '.company-brain');
  if (!existsSync(brainDir)) mkdirSync(brainDir, { recursive: true });
  const out: RawManifest = {
    project: manifest.project,
    repos: manifest.repos.map((r) => ({ path: r.path, slug: r.slug })),
  };
  if (manifest.connectors) out.connectors = manifest.connectors;
  const text = stringifyYaml(out);
  writeFileSync(manifestPath(rootPath), text, 'utf8');
}

/**
 * Read the manifest if it exists; otherwise scan for repos and write a default
 * manifest based on what was found. Always returns a Manifest.
 *
 * NOTE: ensureManifest does NOT auto-populate connectors. That happens later
 * (during runInit) once the connector-detection scan has run.
 */
export function ensureManifest(rootPath: string): Manifest {
  const existing = readManifest(rootPath);
  if (existing) return existing;

  const project = basename(rootPath);
  const scan = scanForRepos(rootPath);

  let repos: ManifestRepo[];
  if (scan.rootIsRepo) {
    repos = [{ path: '.', slug: project }];
  } else {
    repos = scan.subdirs.map((name) => ({ path: name, slug: name }));
  }

  const manifest: Manifest = { project, repos };
  writeManifest(rootPath, manifest);
  return manifest;
}

function defaultSlug(path: string, projectSlug: string): string {
  if (path === '.') return projectSlug;
  return basename(path);
}
```

- [ ] **Step B: Add tests for connectors round-trip in `tests/init/manifest.test.ts`**

Append to the existing test file (inside the existing top-level describe, or as a new describe):

```ts
describe('manifest: connectors block', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-manifest-conn-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('parses an existing manifest with a connectors block', () => {
    writeFileSync(
      join(brainDir, 'manifest.yaml'),
      `project: joygram
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
`
    );
    const m = readManifest(tmp);
    expect(m?.connectors?.sentry).toEqual({
      auto_detected: true,
      project: 'ai-birthday-frontend',
    });
  });

  it('omits connectors block when absent (manifest still valid)', () => {
    writeFileSync(
      join(brainDir, 'manifest.yaml'),
      `project: solo\nrepos: []\n`
    );
    const m = readManifest(tmp);
    expect(m?.connectors).toBeUndefined();
  });

  it('writeManifest round-trips a connectors block faithfully', () => {
    const m: Manifest = {
      project: 'joygram',
      repos: [{ path: 'frontend', slug: 'frontend' }],
      connectors: {
        sentry: { auto_detected: true, project: 'ai-birthday-frontend' },
      },
    };
    writeManifest(tmp, m);
    expect(readManifest(tmp)).toEqual(m);
  });

  it('writeManifest with no connectors does not emit an empty key', () => {
    const m: Manifest = {
      project: 'solo',
      repos: [],
    };
    writeManifest(tmp, m);
    const text = readFileSync(join(brainDir, 'manifest.yaml'), 'utf8');
    expect(text).not.toContain('connectors');
  });
});
```

(Make sure `Manifest` and `readManifest` and `writeManifest` are imported at the top — they should already be. Add `mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync` from `node:fs` and `tmpdir` from `node:os` if not already imported.)

- [ ] **Step C: Run tests**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/init/manifest.test.ts
```
Expected: PASS — existing manifest tests + 4 new connectors tests, all green.

#### Step 1.2 — Add env-file scanner for Sentry detection

- [ ] **Step D: Write the failing test `tests/init/detect-env.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectSentryFromEnv } from '../../src/init/detect-env.js';

describe('detectSentryFromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-env-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files exist', () => {
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('returns false when env files exist but no SENTRY_DSN', () => {
    writeFileSync(join(tmp, '.env'), `OTHER_VAR=foo\nFOO=bar\n`);
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('detects SENTRY_DSN in .env', () => {
    writeFileSync(
      join(tmp, '.env'),
      `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(true);
  });

  it('detects NEXT_PUBLIC_SENTRY_DSN in .env.local', () => {
    writeFileSync(
      join(tmp, '.env.local'),
      `NEXT_PUBLIC_SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(true);
  });

  it('handles commented-out lines (does not detect)', () => {
    writeFileSync(
      join(tmp, '.env'),
      `# SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\nOTHER=foo\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('detects across multiple repos when given multiple paths', () => {
    const repoA = join(tmp, 'a');
    const repoB = join(tmp, 'b');
    mkdirSync(repoA);
    mkdirSync(repoB);
    writeFileSync(join(repoB, '.env.production'), `SENTRY_DSN=https://x@y/z\n`);
    expect(detectSentryFromEnv([repoA, repoB])).toBe(true);
  });

  it('handles missing directories gracefully', () => {
    expect(detectSentryFromEnv([join(tmp, 'does-not-exist')])).toBe(false);
  });
});
```

- [ ] **Step E: Run test to verify it fails**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/init/detect-env.test.ts
```
Expected: FAIL — module not found.

- [ ] **Step F: Implement `src/init/detect-env.ts`**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENV_FILENAMES = ['.env', '.env.local', '.env.production', '.env.development'];

const SENTRY_DSN_KEYS = [
  'SENTRY_DSN',
  'NEXT_PUBLIC_SENTRY_DSN',
  'VITE_SENTRY_DSN',
  'PUBLIC_SENTRY_DSN',
];

/**
 * Returns true if any of the well-known Sentry DSN env vars is set in any
 * .env file under any of the given paths. Commented-out lines (`#`) are
 * ignored. Missing dirs are tolerated.
 */
export function detectSentryFromEnv(searchPaths: string[]): boolean {
  for (const dir of searchPaths) {
    if (!existsSync(dir)) continue;
    for (const filename of ENV_FILENAMES) {
      const path = join(dir, filename);
      if (!existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      if (containsSentryDsn(text)) return true;
    }
  }
  return false;
}

function containsSentryDsn(envText: string): boolean {
  const lines = envText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (SENTRY_DSN_KEYS.includes(key)) return true;
  }
  return false;
}
```

- [ ] **Step G: Run test to verify it passes**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/init/detect-env.test.ts
```
Expected: PASS — 7 tests green.

- [ ] **Step H: Run the full suite to confirm nothing else broke**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test
```
Expected: ALL green. Total around 62 tests (51 prior + 4 new manifest + 7 new detect-env).

- [ ] **Step I: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/init/manifest.ts company-brain/src/init/detect-env.ts company-brain/tests/init/manifest.test.ts company-brain/tests/init/detect-env.test.ts
git commit -m "feat(init): manifest connectors block + Sentry env detection"
```

---

### Task 2: Wire env-detection into runInit + emit `active_integrations` fact

**Files:**
- Modify: `company-brain/src/init/run.ts`
- Modify: `company-brain/tests/init/run.test.ts`

- [ ] **Step A: Update `src/init/run.ts` to scan for connectors after manifest is loaded**

Replace `src/init/run.ts` with the full content below. The changes from the current version are limited to: (1) calling `detectConnectors` after `ensureManifest`, (2) merging detected connectors into the manifest, (3) emitting an `active_integrations` fact at the project-slug entity when any connector is fully configured.

```ts
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, ProjectContext, RepoContext } from '../connectors/interface.js';
import { ensureManifest, writeManifest, type Manifest } from './manifest.js';
import { detectSentryFromEnv } from './detect-env.js';

export interface RunInitInput {
  projectPath: string;
}

export interface RunInitResult {
  summary: string;
  factCount: number;
  manifest: Manifest;
}

export async function runInit(input: RunInitInput): Promise<RunInitResult> {
  const rootPath = resolve(input.projectPath);

  const brainDir = join(rootPath, '.company-brain');
  mkdirSync(brainDir, { recursive: true });

  let manifest = ensureManifest(rootPath);
  manifest = mergeDetectedConnectors(rootPath, manifest);
  writeManifest(rootPath, manifest);

  const ctx = buildProjectContext(rootPath, manifest);

  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  const integrationsFact = buildActiveIntegrationsFact(manifest);
  if (integrationsFact) proposals.push(integrationsFact);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, manifest, proposals);
  return { summary, factCount: proposals.length, manifest };
}

/**
 * Run env-file detection across all repo paths and merge detected connectors
 * into the manifest. Detection only ADDS — never overwrites existing connector
 * config the user has already filled in. So if the user already set
 * `connectors.sentry.project`, this preserves it.
 */
function mergeDetectedConnectors(rootPath: string, manifest: Manifest): Manifest {
  const repoPaths = manifest.repos.map((r) =>
    isAbsolute(r.path) ? r.path : resolve(rootPath, r.path)
  );

  const next: Manifest = { ...manifest, connectors: { ...(manifest.connectors ?? {}) } };

  if (detectSentryFromEnv(repoPaths)) {
    const existing = next.connectors!.sentry ?? {};
    next.connectors!.sentry = { auto_detected: true, ...existing };
  }

  // Drop empty connectors block to keep manifest tidy
  if (Object.keys(next.connectors!).length === 0) delete next.connectors;
  return next;
}

/**
 * Emit an `active_integrations` fact for the project entity if any connector
 * is *fully configured* (auto_detected alone is not enough — the user must
 * have provided the scoping info, e.g. project slug for Sentry).
 */
function buildActiveIntegrationsFact(manifest: Manifest): FactProposal | null {
  const integrations: string[] = [];
  const connectors = manifest.connectors ?? {};
  if (isSentryConfigured(connectors.sentry)) integrations.push('sentry');

  if (integrations.length === 0) return null;
  integrations.sort();
  return {
    entity: manifest.project,
    attribute: 'active_integrations',
    value: integrations.join(','),
    confidence: 'EXTRACTED',
    source: 'init_orchestrator',
  };
}

function isSentryConfigured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const project = (cfg as Record<string, unknown>).project;
  return typeof project === 'string' && project.length > 0;
}

function buildProjectContext(rootPath: string, manifest: Manifest): ProjectContext {
  const repos: RepoContext[] = manifest.repos.map((r) => ({
    path: isAbsolute(r.path) ? r.path : resolve(rootPath, r.path),
    slug: r.slug,
  }));
  return { rootPath, projectSlug: manifest.project, repos };
}

function buildRegistry(): ConnectorRegistry {
  const r = new ConnectorRegistry();
  r.register(new GitHubConnector());
  return r;
}

async function runConnectors(registry: ConnectorRegistry, ctx: ProjectContext): Promise<FactProposal[]> {
  const all: FactProposal[] = [];
  for (const c of registry.list()) {
    const config = await c.init(ctx);
    const result = await c.pull(config, ctx, null);
    all.push(...result.facts);
  }
  return all;
}

function upsertProposal(db: Database, p: FactProposal): void {
  const current = getCurrentFact(db, p.entity, p.attribute);
  if (current) return;
  insertFact(db, {
    entity: p.entity,
    attribute: p.attribute,
    value: p.value,
    source: p.source,
    confidence: p.confidence,
    evidence: p.evidence,
  });
}

function formatSummary(ctx: ProjectContext, manifest: Manifest, proposals: FactProposal[]): string {
  const lines: string[] = [];
  lines.push(`# Company Brain — ${ctx.projectSlug}`);
  lines.push('');

  if (manifest.repos.length === 0) {
    lines.push('No repos configured. The brain is initialized but has nothing to scan yet.');
    lines.push('Edit `.company-brain/manifest.yaml` to add repo entries, then run init again.');
    lines.push('');
    return lines.join('\n');
  }

  lines.push(`Project root: \`${ctx.rootPath}\``);
  lines.push('');
  lines.push('Repos in this brain:');
  for (const r of manifest.repos) {
    lines.push(`- \`${r.slug}\` (\`${r.path}\`)`);
  }
  lines.push('');

  const connectorLines = renderConnectorLines(manifest);
  if (connectorLines.length > 0) {
    lines.push('Connectors detected:');
    lines.push(...connectorLines);
    lines.push('');
  }

  if (proposals.length === 0) {
    lines.push('No facts detected from configured repos.');
    lines.push('');
    return lines.join('\n');
  }

  lines.push('Detected facts (each is **unconfirmed** — run `/review` in Phase 3 to confirm):');
  lines.push('');

  const byEntity = new Map<string, FactProposal[]>();
  for (const p of proposals) {
    const list = byEntity.get(p.entity) ?? [];
    list.push(p);
    byEntity.set(p.entity, list);
  }
  for (const [entity, facts] of byEntity) {
    lines.push(`### \`${entity}\``);
    lines.push('');
    lines.push('| Attribute | Value | Source | Confidence |');
    lines.push('|---|---|---|---|');
    for (const f of facts) {
      lines.push(`| \`${f.attribute}\` | ${f.value} | ${f.source} | ${f.confidence} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function renderConnectorLines(manifest: Manifest): string[] {
  const lines: string[] = [];
  const connectors = manifest.connectors ?? {};
  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    if (project) {
      lines.push(`- sentry: project=\`${project}\` (use the @sentry MCP)`);
    } else {
      lines.push(`- sentry: detected — please add \`connectors.sentry.project\` (your Sentry project slug) to \`.company-brain/manifest.yaml\``);
    }
  }
  return lines;
}
```

- [ ] **Step B: Update `tests/init/run.test.ts` with new connector cases**

Append to the existing file's main describe (after the existing tests):

```ts
describe('runInit: connectors detection', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-conn-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('detects SENTRY_DSN in a repo .env and writes connectors.sentry.auto_detected to manifest', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    const result = await runInit({ projectPath: tmp });
    const sentryConfig = result.manifest.connectors?.sentry as Record<string, unknown> | undefined;
    expect(sentryConfig).toBeDefined();
    expect(sentryConfig?.auto_detected).toBe(true);
  });

  it('does NOT emit active_integrations when sentry is detected but project slug is missing', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    const result = await runInit({ projectPath: tmp });
    const project = basename(tmp);
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    expect(listFacts(db, project).find((f) => f.attribute === 'active_integrations')).toBeUndefined();
  });

  it('emits active_integrations when sentry is fully configured (project slug set)', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);

    // First init creates the manifest
    await runInit({ projectPath: tmp });

    // Manually add the project slug
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    project: ai-birthday-frontend
`
    );

    const result = await runInit({ projectPath: tmp });
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const fact = listFacts(db, project).find((f) => f.attribute === 'active_integrations');
    expect(fact?.value).toBe('sentry');
  });

  it('preserves user-set connector config (does not overwrite project slug)', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    // First init writes auto-detect
    await runInit({ projectPath: tmp });

    // User edits manifest to add project
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
`
    );

    // Re-run init: project slug must be preserved
    const result = await runInit({ projectPath: tmp });
    const sentryConfig = result.manifest.connectors?.sentry as Record<string, unknown> | undefined;
    expect(sentryConfig?.project).toBe('ai-birthday-frontend');
    expect(sentryConfig?.auto_detected).toBe(true);
  });

  it('summary includes a hint when sentry is detected without a project slug', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    const result = await runInit({ projectPath: tmp });
    expect(result.summary).toContain('sentry: detected');
    expect(result.summary).toContain('connectors.sentry.project');
  });
});
```

- [ ] **Step C: Run tests**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test
```
Expected: ALL pass. Run.test.ts should have its existing 4 tests + 5 new ones; full suite ~67 tests.

- [ ] **Step D: Run typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm run typecheck
```
Expected: exit 0.

- [ ] **Step E: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/init/run.ts company-brain/tests/init/run.test.ts
git commit -m "feat(init): wire Sentry env-detection + active_integrations fact"
```

---

### Task 3: Render connectors in SessionStart digest + slash command followup + docs + e2e

**Files:**
- Modify: `company-brain/src/digest/format.ts`
- Modify: `company-brain/tests/digest/format.test.ts`
- Modify: `company-brain/commands/company-brain-init.md`
- Create: `company-brain/docs/connectors/sentry.md`

#### Step 3.1 — Digest extension

- [ ] **Step A: Modify `src/digest/format.ts` to render the connectors block**

Replace the current content with the following. The change is the addition of a connectors section in the rendered digest, between the repos line and the facts section. (Same logic as the runInit summary, but tighter for the session preamble.)

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest, type Manifest } from '../init/manifest.js';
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

  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    if (project) {
      lines.push(`- sentry: project=${project} (use the @sentry MCP, scope queries to this project)`);
    } else {
      lines.push(`- sentry: detected (project slug not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  return lines;
}
```

- [ ] **Step B: Add tests for connector rendering in `tests/digest/format.test.ts`**

Append to the existing test file:

```ts
describe('formatDigest: connectors rendering', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-digest-conn-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('renders configured Sentry connector with project slug', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    // Manually inject a fully-configured sentry connector into the manifest
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    project: ai-birthday-frontend
`
    );

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('Connectors:');
    expect(digest).toContain('sentry: project=ai-birthday-frontend');
    expect(digest).toContain('@sentry MCP');
  });

  it('renders detected-but-unconfigured Sentry connector with hint', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('sentry: detected');
    expect(digest).toContain('manifest.yaml');
  });

  it('omits Connectors section when manifest has no connectors block', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).not.toContain('Connectors:');
  });
});
```

(Reuse the `makeRepo` helper that already exists at the top of the test file.)

- [ ] **Step C: Run tests + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL green. ~70 tests.

#### Step 3.2 — Slash command followup + docs

- [ ] **Step D: Update `commands/company-brain-init.md` with a Sentry-followup hint**

Replace `commands/company-brain-init.md` with:

```markdown
---
description: Initialize Company Brain for the current project — scans the repo, runs configured connectors, and writes detected facts to .company-brain/facts.sqlite.
disable-model-invocation: true
---

Run the init script from the user's current project directory using the Bash tool. The script writes to the project's `.company-brain/` directory and prints a markdown summary to stdout.

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

After running:

1. Show the markdown summary that was printed exactly as it appeared.

2. Tell the user that each fact listed is **unconfirmed** and will be confirmed in Phase 3 via the `/review` command. For now, just acknowledge what was detected.

3. **Connector follow-ups.** Inspect the summary for a "Connectors detected:" section. For any connector marked as detected without a project slug — for example, "sentry: detected — please add `connectors.sentry.project`" — ask the user a single question to provide the missing scope:
   - For Sentry: ask "What's the Sentry project slug for this project? (e.g. `ai-birthday-frontend`)"
   - When the user answers, edit `.company-brain/manifest.yaml` directly using the Edit tool to add `project: <their-slug>` under the corresponding `connectors.<name>` block.
   - After editing, re-run the init script (same command above) so the `active_integrations` fact gets emitted. Show the updated summary.

4. If a new `.company-brain/facts.sqlite` was created, suggest adding `.company-brain/` to the project's `.gitignore` (don't do it automatically).

If the script exits non-zero or prints an error, show the full error and stop. Do not retry.
```

- [ ] **Step E: Create `docs/connectors/sentry.md` with one-time MCP setup**

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/docs/connectors
```

Then create `docs/connectors/sentry.md`:

```markdown
# Sentry MCP Setup (one-time per machine)

Company Brain doesn't host the Sentry MCP — it points Claude at Sentry's official one. You configure it once globally; the company-brain plugin handles per-project scoping.

## Step 1: Add the Sentry MCP to your Claude Code config

Edit `~/.claude/settings.json` (create it if missing) and add:

```json
{
  "mcpServers": {
    "sentry": {
      "url": "https://mcp.sentry.dev/mcp/<your-sentry-org-slug>"
    }
  }
}
```

Replace `<your-sentry-org-slug>` with your Sentry org slug (find it at sentry.io → Organization Settings → URL slug, e.g. `duggalr`).

For a multi-org Sentry account, define multiple entries:

```json
{
  "mcpServers": {
    "sentry-personal": { "url": "https://mcp.sentry.dev/mcp/duggalr" },
    "sentry-work":     { "url": "https://mcp.sentry.dev/mcp/acme-co" }
  }
}
```

## Step 2: Authenticate (first use only)

Restart Claude Code. The first time you (or Claude) call any Sentry tool, your browser opens for OAuth. Authorize once. Token caches to `~/.sentry/mcp.json`.

## Step 3: Tell company-brain which project this brain belongs to

Inside any project where you want Sentry scoped:

```
/company-brain:company-brain-init
```

Init auto-detects whether Sentry is wired (looks for `SENTRY_DSN` in your project's `.env*` files). If found, it asks you for the project slug and writes it to `.company-brain/manifest.yaml`:

```yaml
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
```

After that, every Claude Code session in this project sees a `Connectors:` line in the SessionStart digest pointing Claude at the right project. You can ask things like:

- "Any new Sentry issues today?"
- "Show me the top unresolved errors in the last week."
- "What's the most recent error event?"

Claude will scope the call to the right project automatically.

## Editing scope manually

Just edit `.company-brain/manifest.yaml` and change the `project:` field. The next session start picks it up. No reload needed beyond opening a new Claude Code session.

## Resetting OAuth

```bash
rm ~/.sentry/mcp.json
```

Next Sentry call will re-prompt the browser.
```

#### Step 3.3 — Commit + manual e2e

- [ ] **Step F: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/digest/format.ts company-brain/tests/digest/format.test.ts company-brain/commands/company-brain-init.md company-brain/docs/connectors/sentry.md
git commit -m "feat(digest+docs): render connectors in digest + Sentry MCP setup docs"
```

- [ ] **Step G: Manual e2e on joygram (user-driven)**

The user runs these. There's no automated check for the Claude-Code-level flow.

1. **Add Sentry MCP to global Claude Code config:**
   Edit `~/.claude/settings.json`. Add the `sentry` entry under `mcpServers` per `docs/connectors/sentry.md`. Use the org slug for whoever owns the Sentry account that joygram is in.

2. **Reload plugins:**
   ```
   /reload-plugins
   ```
   Expected: clean reload, no error.

3. **Re-run init in joygram:**
   In a fresh Claude Code session in `/Users/rahul/Documents/projects/new_projects_one/joygram`, run:
   ```
   /company-brain:company-brain-init
   ```

   Expected:
   - Summary detects Sentry as a connector (assuming the user has `SENTRY_DSN` in their joygram repo `.env` files — if not, this step is skipped, which is correct).
   - Claude asks for the Sentry project slug.
   - User answers (e.g. `ai-birthday-frontend`).
   - Claude edits `manifest.yaml` to add `connectors.sentry.project`.
   - Re-runs init. New summary shows `sentry: project=ai-birthday-frontend`.
   - SQLite has a new `joygram.active_integrations = sentry` fact.

4. **Open a brand-new session in joygram:**
   ```bash
   cd /Users/rahul/Documents/projects/new_projects_one/joygram
   claude
   ```
   Expected: SessionStart digest now includes a `Connectors:` line referencing the Sentry project.

5. **Test the actual MCP call:**
   In that session, ask:
   ```
   What are the top unresolved Sentry issues for this project right now?
   ```
   Expected: Claude calls `@sentry` with the right project scope, browser may open for OAuth on first run, returns real Sentry data.

   Once OAuth is complete, the answer should reference real issues from your Sentry project. **This is the moment Phase 4 first feels useful.**

6. **Sanity check generality:**
   In a non-Sentry-using directory (e.g. `/tmp/cb-no-sentry`), starting a Claude Code session should NOT inject any Sentry-related digest content. Init in such a dir should have no `Connectors:` block.

If any step fails — particularly OAuth flow or scope — paste the error and we'll iterate. The most likely failure modes:
- Sentry MCP URL malformed (org slug wrong) → OAuth redirects somewhere unexpected
- `~/.claude/settings.json` JSON shape wrong → `/reload-plugins` fails
- The Sentry project slug doesn't match your Sentry org's project → `@sentry` returns "project not found"

---

## Phase 4 Task 1 Completion Criteria

- All tests pass.
- Typecheck clean.
- The pre-flight script run against joygram detects Sentry from `.env` files (if present) and writes `connectors.sentry.auto_detected: true` to manifest.
- The slash command, run interactively, asks for the Sentry project slug when missing and updates the manifest.
- After full configuration, the SessionStart digest in joygram includes a Sentry connector line.
- An `active_integrations = sentry` fact exists in the brain.
- Asking Claude in a joygram session about Sentry issues actually returns real Sentry data via the `@sentry` MCP.
- A new project (e.g. PoolShark) installing the plugin and running init can configure its own Sentry scope without touching the plugin's source.

---

## Deferred / Open Questions

1. **`active_integrations` as a list type** — currently stored as a comma-separated string in the `value` column. Works for now; if we ever want to query "which projects use Sentry" cross-project, a normalized join table would be cleaner. Defer until Phase 5+ when query patterns become clearer.
2. **Scope edits without re-running init** — user can edit `manifest.yaml` directly and the next session picks it up via the digest. No reload needed. Verify this works in step 4 of the e2e.
3. **Other env vars to detect** — only Sentry-related vars are scanned for now (`SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `VITE_SENTRY_DSN`, `PUBLIC_SENTRY_DSN`). Future tasks (Supabase, PostHog, etc.) extend `detect-env.ts` with their own keys.
4. **Sub-entity active_integrations** — for multi-repo projects, each repo could have a different set of integrations. v1 attaches `active_integrations` at the project level only; if this becomes wrong, refactor in v2.
5. **`@sentry` vs `@sentry-personal` aliasing** — if a user has multiple Sentry orgs configured, the digest should reference the right MCP name. Not handled in this task (assume single `sentry` MCP); revisit if multi-org becomes a real case.
