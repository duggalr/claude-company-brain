# Company Brain — Phase 1.5: Multi-Repo Project Root Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make Company Brain work on multi-repo projects (where a "project" spans 2+ git repos in subdirectories under one parent). The brain lives at the project root — which itself doesn't need to be a git repo — and connectors operate on a `ProjectContext` containing all the project's repos.

**Architecture:** A small manifest file (`.company-brain/manifest.yaml`) declares the project slug and the list of repos that contribute to the brain. Connector contract changes from "single `RepoContext` per call" to "one `ProjectContext` containing many repos." GitHub connector iterates repos internally and emits a `repo_remote` fact per repo, scoped by sub-entity name (`joygram.frontend`, `joygram.backend`). Single-repo case remains supported (the lone repo just uses the project slug as its entity).

**Tech Stack:** Same as Phase 1 + the `yaml` npm package (small, well-maintained, no transitive deps of note) for manifest read/write.

**Why this is needed:** Phase 1 assumed one project = one git repo. All real target projects (joygram, PoolShark, Curiso) are multi-repo (frontend + backend in subdirs). Phase 1's flat model cannot represent them coherently.

**Scope discipline:** This plan does NOT add new connectors, slash commands, or query interfaces. It is a tightly-scoped refactor of the data model and orchestration so that Phase 1's primitives and Phase 2's session integration work on multi-repo projects.

---

## File Structure

```
company-brain/
├── package.json                       # MODIFY — add 'yaml' dep
├── src/
│   ├── connectors/
│   │   ├── interface.ts              # MODIFY — ProjectContext, Connector signature
│   │   └── github.ts                 # MODIFY — iterate repos
│   ├── init/
│   │   ├── run.ts                    # MODIFY — read/create manifest, build ProjectContext
│   │   ├── manifest.ts               # NEW — read/write manifest.yaml
│   │   └── scan-repos.ts             # NEW — find git subdirs
│   └── (everything else unchanged)
├── tests/
│   ├── connectors/github.test.ts     # MODIFY — new contract, multi-repo cases
│   ├── init/
│   │   ├── run.test.ts               # MODIFY — manifest auto-create, multi-repo
│   │   ├── manifest.test.ts          # NEW
│   │   └── scan-repos.test.ts        # NEW
│   └── (everything else unchanged)
```

Each new module has one job:
- `scan-repos.ts` — pure: given a root path, return the names of immediate subdirs that contain `.git/`. Plus a check for `.git/` at the root itself.
- `manifest.ts` — pure-ish: read manifest.yaml at a path, write it, create-from-scan if missing.
- `interface.ts` — types only; defines the contract every connector implements.

---

## Conventions Established (so all tasks are consistent)

### Manifest format

```yaml
project: joygram
repos:
  - path: frontend
    slug: frontend
  - path: backend
    slug: backend
```

- `path`: relative to the project root. `.` is allowed (means "the project root itself is a git repo").
- `slug`: short identifier for this repo within the project. Defaults to the basename of `path`. For `path: '.'`, defaults to the project slug.

### Project context shape

```ts
interface ProjectContext {
  rootPath: string;        // absolute path to project root
  projectSlug: string;     // e.g. 'joygram'
  repos: RepoContext[];
}
interface RepoContext {
  path: string;            // absolute path to repo dir (resolved from manifest's relative path)
  slug: string;            // 'frontend', 'backend', or === projectSlug for single-repo case
}
```

### Entity naming rule (what every connector follows)

Inside a connector, when emitting a fact about a specific repo:

- If `repo.path === ctx.rootPath` (i.e. the repo is the project root itself, single-repo case): `entity = ctx.projectSlug`.
- Otherwise: `entity = ${ctx.projectSlug}.${repo.slug}`.

This keeps single-repo projects flat and only introduces dotted sub-entities when there's actually more than one repo.

### Auto-detect rule

When `runInit` finds no manifest, it auto-creates one by scanning:

1. If `<rootPath>/.git/` exists: write manifest with `repos: [{ path: '.', slug: <project_slug> }]`. Do NOT also scan subdirs.
2. Else: scan immediate subdirectories of `<rootPath>` for `.git/`. Write manifest with one entry per match (path = subdir name, slug = subdir name).
3. If neither: write manifest with `repos: []`. Init still completes successfully — it just has no facts to emit.

`<project_slug>` is `basename(rootPath)`.

---

## Tasks

### Task 1: Add `yaml` dependency

**Files:**
- Modify: `company-brain/package.json`

No TDD — just dependency addition.

- [ ] **Step 1: Add `yaml` to dependencies**

Edit `company-brain/package.json`. The current `dependencies` is:

```json
"dependencies": {
  "better-sqlite3": "^11.5.0"
}
```

Update to:

```json
"dependencies": {
  "better-sqlite3": "^11.5.0",
  "yaml": "^2.6.0"
}
```

- [ ] **Step 2: Install**

Run: `cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm install`
Expected: `node_modules/yaml/` populated, no errors.

- [ ] **Step 3: Verify tooling still green**

Run: `npm run typecheck && npm test`
Expected: typecheck exit 0, all 29 existing tests still pass.

- [ ] **Step 4: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/package.json company-brain/package-lock.json
git commit -m "chore(deps): add yaml package for manifest parsing"
```

---

### Task 2: `scan-repos.ts` — find git subdirectories

**Files:**
- Create: `company-brain/src/init/scan-repos.ts`
- Create: `company-brain/tests/init/scan-repos.test.ts`

This is pure: given an absolute path, returns a `ScanResult` describing where `.git/` directories live.

- [ ] **Step 1: Write the failing test `tests/init/scan-repos.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanForRepos } from '../../src/init/scan-repos.js';

describe('scanForRepos', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-scan-repos-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns rootIsRepo=true and no subdirs when root has .git/', () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: true, subdirs: [] });
  });

  it('returns rootIsRepo=false and subdir names when root has no .git but children do', () => {
    mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'frontend/.git/config'), '');
    mkdirSync(join(tmp, 'backend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'backend/.git/config'), '');
    mkdirSync(join(tmp, 'docs')); // no .git, should be skipped
    const result = scanForRepos(tmp);
    expect(result.rootIsRepo).toBe(false);
    expect(result.subdirs.sort()).toEqual(['backend', 'frontend']);
  });

  it('does NOT scan subdirs when root is a repo', () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), '');
    mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'frontend/.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: true, subdirs: [] });
  });

  it('returns empty when neither root nor any subdir has .git/', () => {
    mkdirSync(join(tmp, 'docs'));
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: false, subdirs: [] });
  });

  it('does not recurse into deeper levels', () => {
    mkdirSync(join(tmp, 'services/api/.git'), { recursive: true });
    writeFileSync(join(tmp, 'services/api/.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: false, subdirs: [] });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/init/scan-repos.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/init/scan-repos.ts`**

```ts
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface ScanResult {
  /** True if the root path itself contains a .git/ directory. */
  rootIsRepo: boolean;
  /** Names (not full paths) of immediate subdirectories that contain .git/.
   *  Empty if rootIsRepo is true (we don't double-scan). */
  subdirs: string[];
}

export function scanForRepos(rootPath: string): ScanResult {
  if (existsSync(join(rootPath, '.git'))) {
    return { rootIsRepo: true, subdirs: [] };
  }

  const entries = readdirSync(rootPath);
  const subdirs: string[] = [];
  for (const name of entries) {
    if (name.startsWith('.')) continue; // skip hidden
    const full = join(rootPath, name);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (!isDir) continue;
    if (existsSync(join(full, '.git'))) {
      subdirs.push(name);
    }
  }
  return { rootIsRepo: false, subdirs };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/init/scan-repos.test.ts`
Expected: PASS — 5 tests green.

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/init/scan-repos.ts company-brain/tests/init/scan-repos.test.ts
git commit -m "feat(init): scanForRepos detects git subdirs (immediate children only)"
```

---

### Task 3: `manifest.ts` — read/write/create the project manifest

**Files:**
- Create: `company-brain/src/init/manifest.ts`
- Create: `company-brain/tests/init/manifest.test.ts`

- [ ] **Step 1: Write the failing test `tests/init/manifest.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { readManifest, writeManifest, ensureManifest, type Manifest } from '../../src/init/manifest.js';

describe('manifest', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-manifest-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  describe('readManifest', () => {
    it('returns null when manifest does not exist', () => {
      expect(readManifest(tmp)).toBeNull();
    });

    it('parses an existing manifest', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: joygram\nrepos:\n  - path: frontend\n    slug: fe\n  - path: backend\n    slug: be\n`
      );
      const m = readManifest(tmp);
      expect(m).toEqual({
        project: 'joygram',
        repos: [
          { path: 'frontend', slug: 'fe' },
          { path: 'backend', slug: 'be' },
        ],
      });
    });

    it('defaults a missing slug to basename of path', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: joygram\nrepos:\n  - path: frontend\n  - path: backend\n`
      );
      const m = readManifest(tmp);
      expect(m?.repos[0].slug).toBe('frontend');
      expect(m?.repos[1].slug).toBe('backend');
    });

    it('defaults slug to project slug when path is "."', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: solo\nrepos:\n  - path: "."\n`
      );
      const m = readManifest(tmp);
      expect(m?.repos[0].slug).toBe('solo');
    });
  });

  describe('writeManifest', () => {
    it('writes a YAML manifest readable by readManifest', () => {
      const m: Manifest = {
        project: 'joygram',
        repos: [
          { path: 'frontend', slug: 'frontend' },
          { path: 'backend', slug: 'backend' },
        ],
      };
      writeManifest(tmp, m);
      expect(existsSync(join(brainDir, 'manifest.yaml'))).toBe(true);
      expect(readManifest(tmp)).toEqual(m);
    });
  });

  describe('ensureManifest', () => {
    it('returns the existing manifest if one is present (does not overwrite)', () => {
      const existing: Manifest = {
        project: 'preset',
        repos: [{ path: 'a', slug: 'a' }],
      };
      writeManifest(tmp, existing);
      const result = ensureManifest(tmp);
      expect(result).toEqual(existing);
    });

    it('creates a single-repo manifest when root has .git/', () => {
      mkdirSync(join(tmp, '.git'));
      writeFileSync(join(tmp, '.git/config'), '');
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      expect(result.repos).toEqual([{ path: '.', slug: basename(tmp) }]);
    });

    it('creates a multi-repo manifest when subdirs have .git/', () => {
      mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
      writeFileSync(join(tmp, 'frontend/.git/config'), '');
      mkdirSync(join(tmp, 'backend/.git'), { recursive: true });
      writeFileSync(join(tmp, 'backend/.git/config'), '');
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      const slugs = result.repos.map((r) => r.slug).sort();
      expect(slugs).toEqual(['backend', 'frontend']);
      const paths = result.repos.map((r) => r.path).sort();
      expect(paths).toEqual(['backend', 'frontend']);
    });

    it('creates an empty-repos manifest when no git is found anywhere', () => {
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      expect(result.repos).toEqual([]);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd company-brain && npm test -- tests/init/manifest.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/init/manifest.ts`**

```ts
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { scanForRepos } from './scan-repos.js';

export interface ManifestRepo {
  path: string;
  slug: string;
}

export interface Manifest {
  project: string;
  repos: ManifestRepo[];
}

interface RawManifest {
  project: string;
  repos?: Array<{ path: string; slug?: string }>;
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
  return { project: projectSlug, repos };
}

export function writeManifest(rootPath: string, manifest: Manifest): void {
  const brainDir = join(rootPath, '.company-brain');
  if (!existsSync(brainDir)) mkdirSync(brainDir, { recursive: true });
  const text = stringifyYaml({
    project: manifest.project,
    repos: manifest.repos.map((r) => ({ path: r.path, slug: r.slug })),
  });
  writeFileSync(manifestPath(rootPath), text, 'utf8');
}

/**
 * Read the manifest if it exists; otherwise scan for repos and write a default
 * manifest based on what was found. Always returns a Manifest.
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

- [ ] **Step 4: Run test to verify it passes**

Run: `cd company-brain && npm test -- tests/init/manifest.test.ts`
Expected: PASS — all manifest tests green.

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/init/manifest.ts company-brain/tests/init/manifest.test.ts
git commit -m "feat(init): manifest read/write + ensureManifest auto-creation"
```

---

### Task 4: Refactor connector contract — `ProjectContext` + update GitHub connector

This is the breaking change. Done as one task because the interface and the implementation must move together.

**Files:**
- Modify: `company-brain/src/connectors/interface.ts`
- Modify: `company-brain/src/connectors/github.ts`
- Modify: `company-brain/tests/connectors/github.test.ts`

- [ ] **Step 1: Replace `src/connectors/interface.ts` with the new contract**

The new full content of `src/connectors/interface.ts`:

```ts
import type { Confidence } from '../storage/facts.js';

export type AuthType = 'auto-detect' | 'api-key' | 'mcp-bridge' | 'service-account' | 'local';

export interface RepoContext {
  /** Absolute path to a single repo directory. */
  path: string;
  /** Short identifier for this repo within the project (e.g. 'frontend'). */
  slug: string;
}

export interface ProjectContext {
  /** Absolute path to the project root. May or may not itself be a git repo. */
  rootPath: string;
  /** The project's top-level entity name (e.g. 'joygram'). */
  projectSlug: string;
  /** All repos that are part of this project. May be empty. */
  repos: RepoContext[];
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
  /** Returns connector-specific config to persist (currently unused; reserved for Phase 4). */
  init(ctx: ProjectContext): Promise<Record<string, unknown>>;
  /** Pulls data given the project's repos and any persisted config. `since` is null on first pull. */
  pull(config: Record<string, unknown>, ctx: ProjectContext, since: Date | null): Promise<PullResult>;
}

/**
 * Convention: which entity should a per-repo fact be attributed to?
 * - If repo is the project root itself (path === rootPath), use the project slug as-is.
 * - Otherwise use a sub-entity name in dot notation: "<projectSlug>.<repoSlug>".
 */
export function entityForRepo(ctx: ProjectContext, repo: RepoContext): string {
  if (repo.path === ctx.rootPath) return ctx.projectSlug;
  return `${ctx.projectSlug}.${repo.slug}`;
}
```

- [ ] **Step 2: Replace `src/connectors/github.ts` with the multi-repo implementation**

```ts
import type { Connector, ConnectorDescription, ProjectContext, PullResult, FactProposal } from './interface.js';
import { entityForRepo } from './interface.js';
import { readGitRemote } from '../repo/scan.js';

export class GitHubConnector implements Connector {
  describe(): ConnectorDescription {
    return {
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    };
  }

  async init(_ctx: ProjectContext): Promise<Record<string, unknown>> {
    // Phase 1.5: no persisted config — every pull re-reads .git/config.
    return {};
  }

  async pull(
    _config: Record<string, unknown>,
    ctx: ProjectContext,
    _since: Date | null
  ): Promise<PullResult> {
    const facts: FactProposal[] = [];
    for (const repo of ctx.repos) {
      const remote = readGitRemote(repo.path);
      if (!remote) continue;
      facts.push({
        entity: entityForRepo(ctx, repo),
        attribute: 'repo_remote',
        value: remote,
        confidence: 'EXTRACTED',
        source: 'github_connector',
      });
    }
    return { facts };
  }
}
```

- [ ] **Step 3: Replace `tests/connectors/github.test.ts` with new tests**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitHubConnector } from '../../src/connectors/github.js';
import type { ProjectContext } from '../../src/connectors/interface.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('GitHubConnector', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-gh-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('describe() returns metadata', () => {
    const c = new GitHubConnector();
    expect(c.describe()).toEqual({
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    });
  });

  it('init() returns empty config (Phase 1.5)', async () => {
    const c = new GitHubConnector();
    const ctx: ProjectContext = { rootPath: tmp, projectSlug: 'p', repos: [] };
    expect(await c.init(ctx)).toEqual({});
  });

  it('pull() emits one fact per repo with sub-entity names (multi-repo case)', async () => {
    const fePath = makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    const bePath = makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'joygram',
      repos: [
        { path: fePath, slug: 'frontend' },
        { path: bePath, slug: 'backend' },
      ],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(2);
    const byEntity = Object.fromEntries(result.facts.map((f) => [f.entity, f.value]));
    expect(byEntity['joygram.frontend']).toBe('duggalr2/joygram-frontend');
    expect(byEntity['joygram.backend']).toBe('duggalr2/joygram-backend');
    for (const fact of result.facts) {
      expect(fact.attribute).toBe('repo_remote');
      expect(fact.confidence).toBe('EXTRACTED');
      expect(fact.source).toBe('github_connector');
    }
  });

  it('pull() uses project slug (no sub-entity) when repo is the project root itself', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr2/solo.git\n`);
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'solo',
      repos: [{ path: tmp, slug: 'solo' }],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0].entity).toBe('solo');
    expect(result.facts[0].value).toBe('duggalr2/solo');
  });

  it('pull() skips repos without a GitHub remote and does not error', async () => {
    const noRemotePath = join(tmp, 'no-remote');
    mkdirSync(join(noRemotePath, '.git'), { recursive: true });
    writeFileSync(join(noRemotePath, '.git/config'), '');
    const fePath = makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'joygram',
      repos: [
        { path: noRemotePath, slug: 'no-remote' },
        { path: fePath, slug: 'frontend' },
      ],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0].entity).toBe('joygram.frontend');
  });

  it('pull() returns no facts when no repos are configured', async () => {
    const c = new GitHubConnector();
    const ctx: ProjectContext = { rootPath: tmp, projectSlug: 'empty', repos: [] };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toEqual([]);
  });
});
```

- [ ] **Step 4: Run tests — both old GitHub tests and the new ones**

Run: `cd company-brain && npm test -- tests/connectors/github.test.ts`
Expected: PASS — all 5 tests green (the file was fully rewritten; no remaining old tests).

- [ ] **Step 5: Verify the whole suite still compiles**

Run: `cd company-brain && npm run typecheck`
Expected: type errors in `src/init/run.ts` (it still imports the old `RepoContext` API). This is expected — Task 5 fixes it. Note the errors but proceed.

The runInit tests will also fail (`tests/init/run.test.ts`) — also expected. They get rewritten in Task 5.

- [ ] **Step 6: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/connectors/interface.ts company-brain/src/connectors/github.ts company-brain/tests/connectors/github.test.ts
git commit -m "refactor(connectors): ProjectContext + multi-repo GitHub connector

Breaking change to Connector interface — runInit will be updated in the next commit."
```

> **Heads-up to controller / next implementer:** the build is intentionally NOT fully green after this commit. `runInit` still imports the old contract and will fail typecheck and its own tests. Task 5 fixes this immediately — do not stop or re-review against a green build between Tasks 4 and 5.

---

### Task 5: Update `runInit` to use the manifest + `ProjectContext`

**Files:**
- Modify: `company-brain/src/init/run.ts`
- Modify: `company-brain/tests/init/run.test.ts`

- [ ] **Step 1: Replace `src/init/run.ts` with the new orchestrator**

```ts
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, ProjectContext, RepoContext } from '../connectors/interface.js';
import { ensureManifest, type Manifest } from './manifest.js';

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

  const manifest = ensureManifest(rootPath);
  const ctx = buildProjectContext(rootPath, manifest);

  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, manifest, proposals);
  return { summary, factCount: proposals.length, manifest };
}

function buildProjectContext(rootPath: string, manifest: Manifest): ProjectContext {
  const repos: RepoContext[] = manifest.repos.map((r) => ({
    path: isAbsolute(r.path) ? r.path : resolve(rootPath, r.path),
    slug: r.slug,
  }));
  return {
    rootPath,
    projectSlug: manifest.project,
    repos,
  };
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

/**
 * Idempotent upsert: if a current fact with the same value exists, do nothing.
 * If a current fact with a different value exists, leave it alone (Phase 3 will
 * queue contradictions). If no current fact exists, insert.
 */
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
```

- [ ] **Step 2: Replace `tests/init/run.test.ts` with the multi-repo tests**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { openDb } from '../../src/storage/db.js';
import { listFacts } from '../../src/storage/facts.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('runInit', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('multi-repo: auto-creates manifest, writes one fact per repo with sub-entities', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');

    const result = await runInit({ projectPath: tmp });

    // Manifest exists and contains both repos
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    expect(existsSync(manifestPath)).toBe(true);
    const manifestText = readFileSync(manifestPath, 'utf8');
    expect(manifestText).toContain('project:');
    expect(manifestText).toContain('frontend');
    expect(manifestText).toContain('backend');

    // Facts written under sub-entities
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const project = basename(tmp);
    const feFacts = listFacts(db, `${project}.frontend`);
    const beFacts = listFacts(db, `${project}.backend`);
    expect(feFacts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/joygram-frontend');
    expect(beFacts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/joygram-backend');

    // Both born unconfirmed
    expect(feFacts[0]?.confirmed).toBe(false);
    expect(beFacts[0]?.confirmed).toBe(false);

    // Summary mentions both repos
    expect(result.summary).toContain('frontend');
    expect(result.summary).toContain('backend');
    expect(result.summary).toContain('duggalr2/joygram-frontend');
    expect(result.summary).toContain('duggalr2/joygram-backend');
    expect(result.summary).toContain('unconfirmed');
    expect(result.factCount).toBe(2);
  });

  it('single-repo (root has .git): emits one fact under the project slug', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/solo.git\n`
    );

    const result = await runInit({ projectPath: tmp });
    const project = basename(tmp);

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, project);
    expect(facts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/solo');
    expect(result.factCount).toBe(1);
  });

  it('no git anywhere: completes successfully with empty repos and zero facts', async () => {
    mkdirSync(join(tmp, 'docs'));
    const result = await runInit({ projectPath: tmp });

    expect(result.factCount).toBe(0);
    expect(result.summary).toContain('No repos configured');

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    expect(existsSync(manifestPath)).toBe(true);
    const manifestText = readFileSync(manifestPath, 'utf8');
    expect(manifestText).toContain('project:');
  });

  it('idempotent: running twice does not duplicate facts and does not overwrite the manifest', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');

    await runInit({ projectPath: tmp });

    // Edit the manifest manually to drop the backend repo
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}\nrepos:\n  - path: frontend\n    slug: frontend\n`
    );

    // Run again — the existing manifest must be respected (backend not re-added)
    const result = await runInit({ projectPath: tmp });
    expect(result.manifest.repos).toHaveLength(1);
    expect(result.manifest.repos[0].slug).toBe('frontend');

    // Frontend's repo_remote fact should not duplicate
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const feFacts = listFacts(db, `${project}.frontend`);
    const repoFacts = feFacts.filter((f) => f.attribute === 'repo_remote');
    expect(repoFacts).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Run all tests**

Run: `cd company-brain && npm test`
Expected: ALL tests green across all files. Specifically:
- `tests/init/run.test.ts` — 4 tests pass (multi-repo, single-repo, no-git, idempotent)
- `tests/init/manifest.test.ts` — passes
- `tests/init/scan-repos.test.ts` — passes
- `tests/connectors/github.test.ts` — 5 tests pass (new contract)
- All other existing tests still pass

- [ ] **Step 4: Run typecheck**

Run: `cd company-brain && npm run typecheck`
Expected: clean exit 0.

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/init/run.ts company-brain/tests/init/run.test.ts
git commit -m "feat(init): runInit uses manifest + ProjectContext for multi-repo projects"
```

---

### Task 6: Manual end-to-end against joygram

**Files:** none modified — this is verification.

The user runs the script + the slash command against the real `joygram` directory. Plugin should auto-create a manifest with `repos: [frontend, backend]` and produce two facts:
- `joygram.frontend.repo_remote = <github owner>/<frontend repo name>`
- `joygram.backend.repo_remote = <github owner>/<backend repo name>`

- [ ] **Step 1: Add `.company-brain/` to joygram's gitignore (one-time hygiene)**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
grep -q '^\.company-brain/$' .gitignore || echo '.company-brain/' >> .gitignore
```

- [ ] **Step 2: Pre-flight script test (no Claude Code)**

```bash
npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/init.ts \
  /Users/rahul/Documents/projects/new_projects_one/joygram
```

Expected stdout: a markdown summary listing both `joygram.frontend` and `joygram.backend` with their `repo_remote` values.
Expected stderr: `[company-brain] init complete — 2 fact(s) written ...` (or 1 if only one repo has a GitHub remote).

- [ ] **Step 3: Inspect the manifest and SQLite**

```bash
cat /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/manifest.yaml
sqlite3 /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/facts.sqlite \
  "SELECT entity, attribute, value, confirmed FROM facts ORDER BY entity;"
```

Expected manifest: `project: joygram`, `repos:` with at least frontend and backend entries.
Expected SQLite rows: one per detected repo, entity in dotted form (`joygram.frontend`, `joygram.backend`), `confirmed = 0`.

- [ ] **Step 4: Plugin install + slash command (in Claude Code)**

Same as Phase 1's Task 11 step 5 — install the plugin into Claude Code and run `/company-brain-init` from inside `/Users/rahul/Documents/projects/new_projects_one/joygram/`. Verify the same summary appears in the conversation as in step 2.

- [ ] **Step 5: Cleanup if desired**

```bash
rm -rf /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain
```

- [ ] **Step 6: Mark Phase 1.5 complete**

No commit needed for verification step. Update plan status, move on to Phase 2.

---

## Phase 1.5 Completion Criteria

- All tests pass.
- Typecheck clean.
- The pre-flight script run against `/Users/rahul/Documents/projects/new_projects_one/joygram/` produces a manifest containing `frontend` and `backend` and writes one fact per detected repo with sub-entity names.
- The slash command in Claude Code, run inside the joygram parent directory, produces the same summary in the conversation.
- No source files in joygram, frontend, or backend were modified by the plugin (only `.gitignore` and the new `.company-brain/` directory).

---

## Deferred / Open Questions for Later Phases

1. **Interactive manifest creation** — auto-detect is silent in v1.5. Phase 4 may add a prompt flow ("I detected these repos — include all? select?").
2. **Recursive subdirectory scan** — only immediate children scanned in v1.5. If a project has `services/api/.git/`, you'd add it to `manifest.yaml` manually.
3. **Manifest schema versioning** — when v2 adds connector configs to the manifest, add a `version:` field.
4. **`listFactsForProject` helper** — for Phase 3's `/review` to list facts across `joygram` + `joygram.*`. Add when needed.
5. **Updating the design HTML** — the original design at `company-brain-design.html` doesn't reflect the multi-repo / manifest concept. Refresh it after Phase 1.5 ships if the canonical view of the design needs to stay current.
