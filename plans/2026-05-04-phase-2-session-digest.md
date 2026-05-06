# Company Brain — Phase 2: SessionStart Digest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Auto-surface a compact digest of the project's company-brain at the top of every Claude Code session in a project that has one. Read-only — no connector pulls, no DB writes.

**Architecture:** A new `formatDigest` pure function that reads `.company-brain/manifest.yaml` and `.company-brain/facts.sqlite` and returns markdown. A small `scripts/digest.ts` entry point that calls it and prints to stdout (silent if no brain exists). A `SessionStart` hook configured in the plugin so Claude Code runs the digest script at every session start in the plugin's user.

**Tech Stack:** Same as Phases 1 + 1.5. No new dependencies.

**What this does NOT cover (deferred):**
- Auto-refresh of connectors on session start (Phase 4+ when there's data worth refreshing)
- The contradiction review queue surfacing (Phase 3)
- Slash commands for refresh/review/explain (Phases 3+)

---

## File Structure

```
company-brain/
├── .claude-plugin/
│   └── plugin.json                 # MODIFY — add hooks block
├── src/
│   └── digest/
│       └── format.ts               # NEW — pure formatter
├── scripts/
│   └── digest.ts                   # NEW — hook entry point
└── tests/
    └── digest/
        └── format.test.ts          # NEW
```

---

## Conventions Established

### Digest format

```
## Company Brain — <projectSlug>

Project root: <absolute path>
Repos (<N>): <slug1>, <slug2>, ...

Facts (<count>, <unconfirmed-count> unconfirmed):
- <entity>.<attribute> = <value>
- <entity>.<attribute> = <value>
```

If `Repos (0)`: omit the `Repos` line entirely.
If no facts: replace facts block with `Facts: none yet.`
If no brain at the path: `formatDigest` returns empty string; the entry script prints nothing and exits 0.

### Silent-by-default principle

`formatDigest` returns empty string in any of these cases:
- No `.company-brain/` directory at the path
- No `manifest.yaml` inside it
- No `facts.sqlite` inside it (corrupt or partial state)

The entry script checks for empty return value and skips printing entirely. The hook should never inject empty / whitespace-only content into Claude's session.

### `formatDigest` is pure-ish

Reads filesystem. No writes. No connector calls. No async (synchronous read of small SQLite + small YAML).

---

## Tasks

### Task 1: `formatDigest` pure function (TDD)

**Files:**
- Create: `company-brain/src/digest/format.ts`
- Create: `company-brain/tests/digest/format.test.ts`

- [ ] **Step 1: Make the test directory if needed**

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/tests/digest
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/src/digest
```

- [ ] **Step 2: Write the failing test `tests/digest/format.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { formatDigest } from '../../src/digest/format.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('formatDigest', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-digest-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns empty string when no .company-brain/ exists at the path', () => {
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('returns empty string when .company-brain/ exists but manifest is missing', () => {
    mkdirSync(join(tmp, '.company-brain'));
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('returns empty string when manifest exists but facts.sqlite is missing', () => {
    mkdirSync(join(tmp, '.company-brain'));
    writeFileSync(join(tmp, '.company-brain/manifest.yaml'), `project: solo\nrepos: []\n`);
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('renders a multi-repo digest with sub-entity facts', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr/backend.git');
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain(`Project root: ${tmp}`);
    expect(digest).toContain('Repos (2):');
    expect(digest).toContain('frontend');
    expect(digest).toContain('backend');
    expect(digest).toContain('Facts (2, 2 unconfirmed)');
    expect(digest).toContain(`${project}.frontend.repo_remote = duggalr/frontend`);
    expect(digest).toContain(`${project}.backend.repo_remote = duggalr/backend`);
  });

  it('renders a single-repo digest under the project slug (no sub-entity)', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr/solo.git\n`
    );
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain('Repos (1):');
    expect(digest).toContain('Facts (1, 1 unconfirmed)');
    expect(digest).toContain(`${project}.repo_remote = duggalr/solo`);
  });

  it('renders an empty-repos digest with "Facts: none yet."', async () => {
    mkdirSync(join(tmp, 'docs')); // not a git repo
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain('Facts: none yet.');
    // No "Repos (...)" line when there are zero repos:
    expect(digest).not.toContain('Repos (0)');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/digest/format.test.ts`
Expected: FAIL — module `../../src/digest/format.js` not found.

- [ ] **Step 4: Implement `src/digest/format.ts`**

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest } from '../init/manifest.js';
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
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/digest/format.test.ts`
Expected: PASS — all 6 tests green.

- [ ] **Step 6: Run the full suite to confirm nothing else broke**

Run: `cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test`
Expected: ALL tests green (51 total: 45 prior + 6 new).

- [ ] **Step 7: Run typecheck**

Run: `cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm run typecheck`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/digest/format.ts company-brain/tests/digest/format.test.ts
git commit -m "feat(digest): formatDigest reads brain and emits compact markdown"
```

---

### Task 2: `scripts/digest.ts` entry point

**Files:**
- Create: `company-brain/scripts/digest.ts`

No TDD — this is a thin wrapper around `formatDigest`. We verify by running it.

- [ ] **Step 1: Write `company-brain/scripts/digest.ts`**

```ts
#!/usr/bin/env -S npx tsx
import { resolve } from 'node:path';
import { formatDigest } from '../src/digest/format.js';

const projectPath = resolve(process.argv[2] ?? process.cwd());
const digest = formatDigest({ projectPath });

if (digest) {
  process.stdout.write(digest);
  if (!digest.endsWith('\n')) process.stdout.write('\n');
}

process.exit(0);
```

- [ ] **Step 2: Make it executable**

```bash
chmod +x /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/digest.ts
```

- [ ] **Step 3: Verify the script works against a directory WITHOUT a brain**

```bash
TMPDIR_TEST=$(mktemp -d)
cd "$TMPDIR_TEST"
npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/digest.ts "$TMPDIR_TEST"
echo "exit code: $?"
rm -rf "$TMPDIR_TEST"
```

Expected: no stdout output. Exit code 0.

- [ ] **Step 4: Verify the script works against the joygram brain**

```bash
npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/digest.ts /Users/rahul/Documents/projects/new_projects_one/joygram
```

Expected stdout:
```
## Company Brain — joygram

Project root: /Users/rahul/Documents/projects/new_projects_one/joygram
Repos (2): ai-birthday-backend, ai-birthday-frontend

Facts (2, 2 unconfirmed):
- joygram.ai-birthday-backend.repo_remote = duggalr/ai-birthday-backend
- joygram.ai-birthday-frontend.repo_remote = duggalr/ai-birthday-frontend
```

(Slugs may appear in alphabetical order; that's fine.)

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/scripts/digest.ts
git commit -m "feat(digest): digest.ts entry point — silent if no brain, prints markdown if present"
```

---

### Task 3: Wire SessionStart hook + manual e2e

**Files:**
- Modify: `company-brain/.claude-plugin/plugin.json`

> **CAUTION — this is the area I'm most uncertain about**: the exact JSON shape for declaring a `SessionStart` hook in a Claude Code plugin manifest has been evolving across versions. The shape below is my best guess based on the conventions used elsewhere. If the hook doesn't fire, the user / next implementer should consult `https://code.claude.com/docs/en/plugins` (or the equivalent current path) for the canonical hooks-in-plugin schema and adjust. The substantive logic (the script) is correct and tested — only the wiring needs verification.

- [ ] **Step 1: Add a `hooks` block to `plugin.json`**

Update `/Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/.claude-plugin/plugin.json`. The current content is:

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

Update to:

```json
{
  "name": "company-brain",
  "version": "0.1.0",
  "description": "Per-project memory layer for AI agents — continuously fetched, contradiction-aware, queryable.",
  "author": {
    "name": "rahul",
    "email": "duggalr42@gmail.com"
  },
  "hooks": {
    "SessionStart": [
      {
        "command": "npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/digest.ts \"$PWD\""
      }
    ]
  }
}
```

Note: the `command` uses an absolute path to the script. The user has to update this if they ever move the plugin. (Same trade-off as the slash command body — portability deferred.)

- [ ] **Step 2: Manual e2e — reload the plugin and start a fresh session in joygram**

The user runs these. There's no automated way to test a hook firing into Claude Code's session.

In the user's existing Claude Code session:
```
/reload-plugins
```

Then in a fresh terminal:
```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

**Expected behavior in the new session:**
- At the very top of the conversation, you should see (as injected system context, possibly inside a `<session-start-hook>` tag or similar):

```
## Company Brain — joygram

Project root: /Users/rahul/Documents/projects/new_projects_one/joygram
Repos (2): ai-birthday-backend, ai-birthday-frontend

Facts (2, 2 unconfirmed):
- joygram.ai-birthday-backend.repo_remote = duggalr/ai-birthday-backend
- joygram.ai-birthday-frontend.repo_remote = duggalr/ai-birthday-frontend
```

- The user can verify Claude is aware by asking something like "what do you know about this project?" — the response should reference the facts above.

- [ ] **Step 3: Verify silent behavior in a directory without a brain**

In a separate fresh terminal:
```bash
cd /tmp
mkdir cb-no-brain-test && cd cb-no-brain-test
claude
```

Expected: Claude Code starts cleanly with NO digest content injected at the top of the conversation. Hook ran, exited 0, printed nothing.

- [ ] **Step 4: Iterate if the hook didn't fire**

If Step 2 did NOT show the digest in the new session:
- Try `/plugin` to confirm `company-brain` is still installed and reloaded.
- Try invoking the hook script manually via Bash to confirm it works in isolation: `npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/digest.ts /Users/rahul/Documents/projects/new_projects_one/joygram` — should print the digest.
- If that works but the hook doesn't fire, the issue is in the hook config shape. Consult current Claude Code docs for the correct format. Likely candidates:
  - Maybe hooks live in a separate file like `.claude-plugin/hooks.json` or `hooks/hooks.json` rather than inside `plugin.json`.
  - Maybe the event name is different (`session_start` snake_case, or `onSessionStart`, etc.).
  - Maybe the command field has a different name (`run`, `script`, etc.).
- Document whatever ended up working so we can update this plan and the design HTML.

- [ ] **Step 5: Commit**

Once the hook is verified working:

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/.claude-plugin/plugin.json
git commit -m "feat(plugin): SessionStart hook prints digest at session start"
```

If iteration in Step 4 led to additional file changes (e.g., a new `hooks.json`), include those in the commit and update the commit message accordingly.

---

## Phase 2 Completion Criteria

- All tests pass (51 total expected: 45 prior + 6 new).
- Typecheck clean.
- Running `digest.ts` against a directory without a brain produces no stdout and exits 0.
- Running `digest.ts` against the joygram brain produces the expected markdown.
- Starting a fresh Claude Code session in `joygram/` injects the digest into the conversation context.
- Starting a fresh Claude Code session in a directory without a brain does NOT inject anything.
- The plugin is committed; ready for Phase 3 (review queue + contradiction interactive flow).

---

## Open Questions for Later Phases

1. **Hook wiring uncertainty** — if Task 3 required iteration, the canonical hook schema discovered there should be folded back into the design HTML and the plugin manifest convention.
2. **Auto-refresh on session start** — Phase 4 may want this once Sentry/Gmail/etc. connectors land. Add staleness check + connector re-pull then.
3. **Token budget for digest** — current digest is ~6 lines for joygram. As Phase 4 connectors add more facts, monitor token cost; consider truncating long fact lists or grouping by entity if it gets unwieldy.
4. **Proactive triggers** — Phase 5+ may want the daemon-style "Sentry fired → wake an agent" flow. The SessionStart hook is the seam; not a Phase 2 concern.
