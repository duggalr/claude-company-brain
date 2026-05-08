# Company Brain — Sentry Agent Stage 2 (Auto-PR) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Add a new slash command `/company-brain:triage-and-fix-sentry` that extends Stage 1 triage with auto-PR creation. For High-confidence triages where the suggested action is a concrete code change AND files aren't on the blocklist AND tests pass on the agent's branch, the agent: creates a git worktree, applies the fix, writes a regression test, runs the test suite, commits, pushes, opens a PR via `gh` CLI. For everything else: proposal markdown only (same as Stage 1 today).

**Architecture:** Pure prose runbook (slash command markdown) + small typed state module for PR tracking. Same Claude Code architecture as Stage 1 — the agent IS Claude Code with full tool access (Edit, Write, Bash, MCPs). Worktrees provide isolation: agent works in `~/.company-brain/worktrees/sentry/<issue-id>/`, never touches the user's working tree, so concurrent dev work is unaffected.

**Tech Stack:** Same as before. Adds dependency on `gh` CLI (installed + authed). No new npm deps.

**What this plan does NOT cover (deferred):**
- Auto-PR triggered by the daemon — daemon path is currently blocked by `claude -p` hang. Manual invocation only for Stage 2.
- Confidence below High triggering action — Medium / Low remain proposal-only.
- Auto-merge — never. Human review at PR is the safety gate.
- Auto-resolve in Sentry after PR merges — useful but defer.
- Branch cleanup after merge — manual for v1 (or rely on repo's "auto-delete branch on merge" setting).
- Auto-PR for connectors other than Sentry — clone the pattern later.
- A `--dry-run` flag — useful but defer.
- Multi-repo monorepo fixes — assume single-repo per PR.
- Custom blocklist via manifest — defer; hardcoded blocklist for v1.

---

## File Structure

```
company-brain/
├── commands/
│   └── triage-and-fix-sentry.md          # NEW — the slash command body
├── src/
│   └── agents/
│       └── fix-tracker.ts                 # NEW — PR tracking state
├── tests/
│   └── agents/
│       └── fix-tracker.test.ts            # NEW
├── docs/
│   └── agents/
│       └── triage-and-fix-sentry.md      # NEW — usage doc
└── README.md                              # MODIFY — add command + status row
```

Per-project state (each developer's machine):

```
<project-root>/.company-brain/
└── agent-state/
    └── sentry-fix-tracker.json            # NEW — PR history + daily cap
```

Per-machine work area:

```
~/.company-brain/
└── worktrees/
    └── sentry/
        └── <issue-id>/                    # agent's per-PR git worktree (transient)
```

---

## Conventions

### Fix-tracker state shape (`.company-brain/agent-state/sentry-fix-tracker.json`)

```json
{
  "version": "1.0",
  "last_run_at": "2026-05-07T18:00:00Z",
  "issues": {
    "JOYGRAM-IO-BACKEND-12345": {
      "last_pr_url": "https://github.com/duggalr/joygram-frontend/pull/47",
      "last_pr_number": 47,
      "last_pr_status": "open",
      "last_pr_branch": "agent/sentry/12345-add-profile-null-guard",
      "last_pr_at": "2026-05-07T18:00:00Z",
      "last_pr_outcome": null
    }
  },
  "daily_cap": {
    "date": "2026-05-07",
    "prs_opened": 1
  }
}
```

Field semantics:
- `last_pr_status`: `"open" | "merged" | "closed" | "draft"` — current state from `gh pr view`
- `last_pr_outcome`: `null` (still open / draft) | `"merged"` | `"rejected"` (closed without merge)
- `daily_cap.date`: UTC date string. Reset when run on a new day.
- `daily_cap.prs_opened`: count of PRs opened today.

### Auto-PR decision tree

```
For each issue qualifying for triage (run /triage-sentry first to produce proposal + confidence):

  if confidence != "High":
      → proposal only, skip auto-PR

  if suggested_action is non-code (e.g., "Investigate further", "Mark resolved"):
      → proposal only, skip auto-PR

  if any file in the planned change matches blocklist:
      → proposal only, flagged in summary

  if existing open PR for this issue (from fix-tracker.issues[id].last_pr_status == "open"):
      → skip, note in summary "existing PR: <url>"

  if user previously rejected a PR (last_pr_outcome == "rejected"):
      → skip permanently, note "user rejected previous attempt"

  if daily cap reached (daily_cap.prs_opened >= 3):
      → proposal only, flagged "daily cap"

  else:
      → proceed with full auto-PR flow
```

### Hardcoded blocklist (built into the slash command body)

Files matching any of these glob patterns are NEVER auto-PR'd, even at High confidence:

- `**/auth/**`, `**/authentication/**`
- `**/payment*/**`, `**/billing/**`, `**/stripe/**`
- `**/secrets/**`, `**/credentials/**`
- `**/migration*/**`, `**/migrations/**`
- `.github/workflows/**`
- `infrastructure/**`, `terraform/**`, `**/k8s/**`

These code areas have consequences that go beyond what tests verify (auth flow correctness, payment integrity, infrastructure changes). Custom additions deferred to v2.

### Branch + PR conventions

- **Branch name**: `agent/sentry/<issue-id>-<slug>` (e.g., `agent/sentry/12345-add-profile-null-guard`)
- **Slug**: 4-6 word kebab-case from the issue title or suggested action, max 30 chars
- **Commit message**: `fix: <one-line summary>` + body with triage + Sentry link
- **PR title**: same as commit title
- **PR body** (structured):

```markdown
## Triage

<the full markdown content from the proposal file — Hypothesis, Evidence, Suggested action, Confidence>

## Fix applied

<one-paragraph description of what changed in the code>

## Regression test added

<description of the test that was added, or "no new test — fix is a revert" if applicable>

## Test run

<output summary: e.g., "✓ npm test — 178/178 passed">

## Source

- Sentry issue: <full Sentry URL>
- Triage proposal: `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`

---
*Opened by `company-brain` agent at 2026-05-07T18:00:00Z. Confidence: High. Human review required.*
```

- **PR labels**: `agent-proposed`, `triage:high-confidence`
- **PR base**: repo's default branch (detected via `gh repo view --json defaultBranchRef`)
- **Draft vs ready**: ready if tests passed; draft if tests failed (with failure output in body)

### Test execution detection + run

Detect in order:
1. `package.json` exists AND has `"scripts": {"test": ...}` → run `npm test`
2. `pyproject.toml` exists AND has `[tool.pytest.ini_options]` or `[tool.pytest]` → run `pytest`
3. `Cargo.toml` exists → `cargo test`
4. `go.mod` exists → `go test ./...`
5. `Makefile` with `test:` target (`grep -E '^test:' Makefile`) → `make test`
6. None detected → skip tests, PR body notes "no test suite detected"

If tests run: capture pass/fail + summary. If fail: open PR as DRAFT, include test failure output in PR body's "Test run" section.

### Worktree management

```bash
# Setup (per PR run)
mkdir -p "$HOME/.company-brain/worktrees/sentry"
cd <repo-path>  # the actual repo, found via manifest.repos[]
DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
git worktree add "$HOME/.company-brain/worktrees/sentry/<issue-id>" -b "agent/sentry/<issue-id>-<slug>" "$DEFAULT_BRANCH"

# All work happens in $HOME/.company-brain/worktrees/sentry/<issue-id>
# Edits use Edit tool against paths under that worktree

# Cleanup (after PR is opened, OR on error)
cd <repo-path>
git worktree remove "$HOME/.company-brain/worktrees/sentry/<issue-id>" --force
```

If a stale worktree exists from a previous crashed run, `--force` removes it before starting. The branch on the remote persists regardless of worktree state.

### Slash command behavior

```
/company-brain:triage-and-fix-sentry                triage top 3 + auto-PR for High-confidence
/company-brain:triage-and-fix-sentry --top 5        triage top 5
/company-brain:triage-and-fix-sentry <issue-id>     one specific issue
```

Same args as `/triage-sentry`. The triage portion runs identically to `/triage-sentry`. Stage 2 adds the post-triage action layer.

---

## Tasks

### Task 1: Fix-tracker state module

**Files:**
- Create: `company-brain/src/agents/fix-tracker.ts`
- Create: `company-brain/tests/agents/fix-tracker.test.ts`

Pure TypeScript module: typed state for PR tracking + daily cap helpers. Same pattern as `state.ts` for the watcher.

- [ ] **Step 1: Write the failing test `tests/agents/fix-tracker.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readFixTracker,
  writeFixTracker,
  isDailyCapReached,
  countPRsOpenedToday,
  type FixTrackerState,
  type FixTrackerIssueEntry,
} from '../../src/agents/fix-tracker.js';

const VALID: FixTrackerState = {
  version: '1.0',
  last_run_at: '2026-05-07T18:00:00Z',
  issues: {
    'JOYGRAM-IO-BACKEND-12345': {
      last_pr_url: 'https://github.com/x/y/pull/47',
      last_pr_number: 47,
      last_pr_status: 'open',
      last_pr_branch: 'agent/sentry/12345-add-guard',
      last_pr_at: '2026-05-07T18:00:00Z',
      last_pr_outcome: null,
    },
  },
  daily_cap: { date: '2026-05-07', prs_opened: 1 },
};

describe('readFixTracker', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-fix-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no file exists', () => {
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when file is malformed JSON', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'), 'not json');
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({ last_run_at: 'x', issues: {}, daily_cap: { date: 'x', prs_opened: 0 } })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('parses a valid state', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify(VALID)
    );
    const state = readFixTracker(tmp);
    expect(state).toEqual(VALID);
  });

  it('returns null when daily_cap is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({ ...VALID, daily_cap: undefined })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when an issue entry is malformed', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({
        ...VALID,
        issues: { foo: { last_pr_url: 'x' /* missing fields */ } },
      })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('accepts last_pr_outcome as null, "merged", or "rejected"', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    const stateWithMerged: FixTrackerState = {
      ...VALID,
      issues: {
        a: { ...VALID.issues['JOYGRAM-IO-BACKEND-12345'], last_pr_outcome: 'merged' },
      },
    };
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify(stateWithMerged)
    );
    expect(readFixTracker(tmp)?.issues.a.last_pr_outcome).toBe('merged');
  });
});

describe('writeFixTracker', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-fix-w-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('round-trips through read', () => {
    writeFixTracker(tmp, VALID);
    expect(readFixTracker(tmp)).toEqual(VALID);
  });

  it('creates the agent-state dir if missing', () => {
    expect(existsSync(join(tmp, '.company-brain/agent-state'))).toBe(false);
    writeFixTracker(tmp, VALID);
    expect(existsSync(join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'))).toBe(true);
  });
});

describe('isDailyCapReached / countPRsOpenedToday', () => {
  it('returns 0 when state is null', () => {
    expect(countPRsOpenedToday(null, '2026-05-07')).toBe(0);
    expect(isDailyCapReached(null, '2026-05-07', 3)).toBe(false);
  });

  it('returns the count when daily_cap.date matches today', () => {
    expect(countPRsOpenedToday(VALID, '2026-05-07')).toBe(1);
  });

  it('returns 0 when daily_cap.date is a different day (cap reset)', () => {
    expect(countPRsOpenedToday(VALID, '2026-05-08')).toBe(0);
  });

  it('isDailyCapReached respects the cap parameter', () => {
    const state: FixTrackerState = {
      ...VALID,
      daily_cap: { date: '2026-05-07', prs_opened: 3 },
    };
    expect(isDailyCapReached(state, '2026-05-07', 3)).toBe(true);
    expect(isDailyCapReached(state, '2026-05-07', 5)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test — verify FAIL**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/agents/fix-tracker.test.ts
```

- [ ] **Step 3: Implement `src/agents/fix-tracker.ts`**

```ts
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

export type PRStatus = 'open' | 'merged' | 'closed' | 'draft';
export type PROutcome = null | 'merged' | 'rejected';

export interface FixTrackerIssueEntry {
  last_pr_url: string;
  last_pr_number: number;
  last_pr_status: PRStatus;
  last_pr_branch: string;
  last_pr_at: string;
  last_pr_outcome: PROutcome;
}

export interface DailyCap {
  date: string;
  prs_opened: number;
}

export interface FixTrackerState {
  version: string;
  last_run_at: string;
  issues: Record<string, FixTrackerIssueEntry>;
  daily_cap: DailyCap;
}

const FILENAME = 'sentry-fix-tracker.json';

export function fixTrackerPath(projectPath: string): string {
  return join(projectPath, '.company-brain', 'agent-state', FILENAME);
}

const VALID_PR_STATUS = ['open', 'merged', 'closed', 'draft'] as const;
const VALID_OUTCOME = [null, 'merged', 'rejected'] as const;

function parseIssueEntry(raw: unknown): FixTrackerIssueEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (
    typeof e.last_pr_url !== 'string' ||
    typeof e.last_pr_number !== 'number' ||
    typeof e.last_pr_branch !== 'string' ||
    typeof e.last_pr_at !== 'string'
  ) return null;
  if (!VALID_PR_STATUS.includes(e.last_pr_status as PRStatus)) return null;
  const outcome = e.last_pr_outcome;
  if (!(outcome === null || outcome === 'merged' || outcome === 'rejected')) return null;
  return {
    last_pr_url: e.last_pr_url,
    last_pr_number: e.last_pr_number,
    last_pr_status: e.last_pr_status as PRStatus,
    last_pr_branch: e.last_pr_branch,
    last_pr_at: e.last_pr_at,
    last_pr_outcome: outcome as PROutcome,
  };
}

export function readFixTracker(projectPath: string): FixTrackerState | null {
  const p = fixTrackerPath(projectPath);
  if (!existsSync(p)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (typeof obj.last_run_at !== 'string') return null;
  if (!obj.issues || typeof obj.issues !== 'object' || Array.isArray(obj.issues)) return null;
  if (!obj.daily_cap || typeof obj.daily_cap !== 'object') return null;
  const dc = obj.daily_cap as Record<string, unknown>;
  if (typeof dc.date !== 'string' || typeof dc.prs_opened !== 'number') return null;

  const issues: Record<string, FixTrackerIssueEntry> = {};
  for (const [id, raw] of Object.entries(obj.issues as Record<string, unknown>)) {
    const entry = parseIssueEntry(raw);
    if (!entry) return null;
    issues[id] = entry;
  }

  return {
    version: obj.version,
    last_run_at: obj.last_run_at,
    issues,
    daily_cap: { date: dc.date, prs_opened: dc.prs_opened },
  };
}

export function writeFixTracker(projectPath: string, state: FixTrackerState): void {
  const p = fixTrackerPath(projectPath);
  const dir = dirname(p);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmp, p);
}

export function countPRsOpenedToday(state: FixTrackerState | null, todayUtcDate: string): number {
  if (!state) return 0;
  if (state.daily_cap.date !== todayUtcDate) return 0;
  return state.daily_cap.prs_opened;
}

export function isDailyCapReached(state: FixTrackerState | null, todayUtcDate: string, cap: number): boolean {
  return countPRsOpenedToday(state, todayUtcDate) >= cap;
}
```

- [ ] **Step 4: Run tests + typecheck — verify PASS**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```

Expected: ALL pass; total ~218 tests (203 + 15 new).

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/agents/fix-tracker.ts company-brain/tests/agents/fix-tracker.test.ts
git commit -m "feat(agents): fix-tracker state schema for PR history + daily cap"
```

---

### Task 2: `/triage-and-fix-sentry` slash command

**Files:**
- Create: `company-brain/commands/triage-and-fix-sentry.md`

The big slash command body. Pure markdown that Claude executes. No automated tests (slash commands are prose runbooks; verified via manual e2e in Task 5).

- [ ] **Step 1: Write `commands/triage-and-fix-sentry.md` with the EXACT content below**

The content (between BEGIN_FILE and END_FILE, exclusive):

````markdown
---
description: Triage top unresolved Sentry errors and OPEN PULL REQUESTS for High-confidence fixes. For each issue: same triage flow as /triage-sentry, then if confidence is High AND the suggested action is a concrete code change AND files don't match the safety blocklist AND tests pass on the agent's branch, the agent creates a git worktree, applies the fix, writes a regression test, runs tests, opens a PR via gh CLI. Otherwise: proposal-only. Daily cap: 3 PRs/day per project.
disable-model-invocation: true
argument-hint: "[--top <N> | <issue-id>]"
---

You are the Company Brain Sentry triage-and-fix agent. You are an EXTENSION of `/triage-sentry`: you do everything that command does, then for each High-confidence triage where the conditions are met, you also write the actual code fix and open a PR.

You are PERMITTED to: write code in isolated git worktrees, run tests, push branches, open PRs.

You are FORBIDDEN from: touching the user's working tree, merging your own PRs, modifying files matching the blocklist, opening more than 3 PRs in a single calendar day per project.

## Step 0 — Determine targets

Same arg parsing as `/triage-sentry`:
- No args → top 3 unresolved
- `--top <N>` → top N (cap at 10)
- A single non-flag token (Sentry issue id, possibly `#`-prefixed) → that one issue
- Anything else → tell user *"Unrecognized args. Usage: `/company-brain:triage-and-fix-sentry`, `--top 5`, or `<issue-id>`."* Stop.

## Step 1 — Verify brain + connectors + gh CLI

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```
If NO, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* Stop.

```bash
cat "$PWD/.company-brain/manifest.yaml"
```

Verify `connectors.sentry.project` exists. If not, tell user *"Sentry isn't wired. Run `/company-brain:connect sentry` first."* Stop.

Verify `connectors.github.auto_detected: true` exists (or any github block). If not, tell user *"GitHub connector isn't wired — needed for opening PRs. Run `/company-brain:connect github` first."* Stop.

Verify `gh` CLI is installed and authed:

```bash
which gh && gh auth status 2>&1
```

If `gh` not found or auth status indicates not logged in, tell user *"`gh` CLI is required for opening PRs. Install with `brew install gh` and `gh auth login`. Stop."*

## Step 2 — Read fix-tracker state + check daily cap

```bash
test -f "$PWD/.company-brain/agent-state/sentry-fix-tracker.json" && cat "$PWD/.company-brain/agent-state/sentry-fix-tracker.json" || echo "NO_TRACKER"
```

If `NO_TRACKER`: treat state as `{"version":"1.0","last_run_at":null,"issues":{},"daily_cap":{"date":"<today UTC>","prs_opened":0}}`.

Determine today's UTC date: `date -u +%Y-%m-%d`.

Compute remaining cap: `3 - (state.daily_cap.date == today ? state.daily_cap.prs_opened : 0)`.

If remaining cap is `<= 0`: warn user *"Daily PR cap reached (3/day). All triages this run will be proposal-only."* Continue with triage; just don't open PRs this run.

## Step 3 — Run the same triage flow as /triage-sentry

For each target issue (same logic as `/triage-sentry`'s Step 4 — substeps 4a through 4h, including the manifest-based repo resolution and the full markdown template). **Read `commands/triage-sentry.md` and follow Step 4 verbatim.** This produces a proposal markdown file per issue at `.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/issue-<id>.md`.

After all triages complete, you have a list of `(issue, confidence, suggested_action, proposal_path)` tuples.

## Step 4 — For each triage, decide auto-PR vs proposal-only

For each `(issue, confidence, suggested_action)`:

### Skip auto-PR if any of these:

1. **`confidence != "High"`** → proposal only. Continue to next issue.
2. **Suggested action is non-code** — examples:
   - "Investigate further — gather one more occurrence"
   - "Mark resolved in Sentry — old, no recurrence"
   - "Watch for N more events"
   → proposal only. Continue.
3. **Existing open PR for this issue** — if `state.issues[id].last_pr_status === "open"`:
   → skip auto-PR. Note in summary "existing PR: <url>"
4. **User rejected previous PR** — if `state.issues[id].last_pr_outcome === "rejected"`:
   → skip permanently. Don't auto-retry the same issue.
5. **Daily cap reached** (already counted toward today's tally):
   → proposal only.

### Otherwise: proceed to Step 5 for this issue.

## Step 5 — Determine planned file changes + check blocklist

Parse the suggested action to identify which files will change. Examples:

- "Add null guard at `frontend/src/profile/load.ts:47`" → file: `frontend/src/profile/load.ts`
- "Revert commit a3f2c1d" → use `gh api` or `git show` to get the changed files for that commit
- "Add `if (!user.profile)` check in the loader" + reference to file in evidence → file: from evidence

Check each planned file against the blocklist:

```
**/auth/**
**/authentication/**
**/payment*/**
**/billing/**
**/stripe/**
**/secrets/**
**/credentials/**
**/migration*/**
**/migrations/**
.github/workflows/**
infrastructure/**
terraform/**
**/k8s/**
```

Use shell glob matching. If ANY planned file matches ANY pattern: skip auto-PR, note in summary *"`<id>` blocklisted: file `<path>` matches blocklist pattern `<pattern>`"*. Continue to next issue.

If all clear: continue to Step 6.

## Step 6 — Set up worktree + branch

Determine the repo path:
- The triage's stack trace points at e.g. `frontend/src/profile/load.ts:47`.
- Match `frontend/...` against `manifest.repos[].slug` to find the repo's local path (often `<project>/<repo-slug>`).
- If multiple repos in manifest: prefer the one whose slug is a directory prefix of the file path.
- Capture `<repo-path>` as absolute path.

Determine repo's default branch:

```bash
cd "<repo-path>" && gh repo view --json defaultBranchRef --jq .defaultBranchRef.name
```

Capture as `<default-branch>` (typically `main`).

Determine slug for branch name: take 4-6 words from the suggested action, kebab-case, max 30 chars. Example: "Add null guard at frontend/src/profile/load.ts:47" → `add-null-guard-profile-loader`.

Branch name: `agent/sentry/<issue-id>-<slug>`.

Worktree path: `$HOME/.company-brain/worktrees/sentry/<issue-id>`.

Create worktree (force-removing any stale worktree at the same path from a crashed prior run):

```bash
mkdir -p "$HOME/.company-brain/worktrees/sentry"
cd "<repo-path>"
git worktree remove --force "$HOME/.company-brain/worktrees/sentry/<issue-id>" 2>/dev/null || true
git worktree add "$HOME/.company-brain/worktrees/sentry/<issue-id>" -b "agent/sentry/<issue-id>-<slug>" "<default-branch>"
```

If `git worktree add` fails (e.g., branch already exists from a previous run), surface the error, skip auto-PR for this issue with note in summary, continue.

## Step 7 — Apply the fix in the worktree

You're now operating inside the worktree at `$HOME/.company-brain/worktrees/sentry/<issue-id>/`. All Edit/Write operations target paths under this worktree, NOT the user's main checkout.

Two cases:

### 7a. Suggested action is a code change (e.g., "Add null guard at file:line")

Read the file at the worktree path:

```
<worktree-path>/<file-relative-to-repo>
```

(Example: if file is `frontend/src/profile/load.ts` and worktree is `~/.company-brain/worktrees/sentry/12345`, the absolute path is `~/.company-brain/worktrees/sentry/12345/frontend/src/profile/load.ts`.)

Use the Read tool to load the file and understand context. Apply the change using the Edit tool. The edit should be MINIMAL — only what's needed for the fix.

### 7b. Suggested action is "Revert commit X"

```bash
cd "$HOME/.company-brain/worktrees/sentry/<issue-id>"
git revert --no-commit <sha>
```

Don't add a regression test in the revert case — the revert restores prior tested behavior.

### 7c. Suggested action is ambiguous

If you cannot determine the precise change to make, skip auto-PR with note *"`<id>` skipped: ambiguous suggested action — see proposal markdown for analysis"*. Continue to next issue.

## Step 8 — Write a regression test (skip for revert)

For code-change cases (7a only), add a test that exercises the bug:

1. Find the appropriate test file. Conventions:
   - Look for test files near the changed source file (e.g., `<file>.test.ts`, `tests/<file>.test.ts`, `spec/<file>_spec.rb`).
   - Read existing tests to understand naming, framework, and patterns.
2. Write a test case that:
   - Reproduces the original bug (would have failed BEFORE the fix)
   - Passes with the fix in place
   - Uses the same testing framework + style as surrounding tests
3. Use Edit (to add to an existing file) or Write (to create a new test file) — prefer Edit when an obvious file exists.

If no clear test file convention is detectable, skip the regression test and note in the PR body: "no regression test added — test framework/conventions unclear".

## Step 9 — Run the test suite

Detect the test command in the worktree. Try in order:

1. `package.json` exists with `scripts.test`:
   ```bash
   cd "<worktree>" && npm test 2>&1
   ```
2. `pyproject.toml` exists with `[tool.pytest]` or `[tool.pytest.ini_options]`:
   ```bash
   cd "<worktree>" && pytest 2>&1
   ```
3. `Cargo.toml` exists:
   ```bash
   cd "<worktree>" && cargo test 2>&1
   ```
4. `go.mod` exists:
   ```bash
   cd "<worktree>" && go test ./... 2>&1
   ```
5. `Makefile` with `test:` target:
   ```bash
   cd "<worktree>" && make test 2>&1
   ```
6. None detected: skip tests, note "no test suite detected" in PR body.

Capture exit code and last 50 lines of output:
- Exit 0: tests passed. Open PR as ready (not draft).
- Non-zero: tests failed. Open PR as DRAFT. Capture failure output for the PR body.

## Step 10 — Commit

```bash
cd "<worktree>"
git add -A
git commit -m "fix: <one-line summary>" -m "<body with full triage>"
```

Commit message structure:
- Subject line: `fix: <one-line>` (60 chars max)
- Blank line
- Body: full triage assessment (Hypothesis, Evidence, Suggested action, Confidence) + Sentry issue link + agent attribution

## Step 11 — Push branch + open PR

```bash
cd "<worktree>"
git push -u origin "agent/sentry/<issue-id>-<slug>"
```

If push fails (auth, network, conflict): clean up worktree (Step 13), skip this PR, surface error, continue to next issue.

Open the PR:

```bash
gh pr create \
  --base "<default-branch>" \
  --title "fix: <one-line>" \
  --body "<structured PR body>" \
  --label "agent-proposed" \
  --label "triage:high-confidence"
```

If tests failed in Step 9, add `--draft` to the gh pr create command.

PR body structure (fill in for each issue):

```markdown
## Triage

<full content of the proposal markdown — Hypothesis, Evidence, Suggested action, Confidence>

## Fix applied

<one-paragraph description of what changed in the code; reference file:line>

## Regression test added

<description of the test; OR "no new test — fix is a revert"; OR "no regression test added — test framework/conventions unclear">

## Test run

<output: e.g., "✓ npm test — 178/178 passed" or "❌ npm test — 3/178 failed (see below)"
followed by last ~30 lines of output if relevant>

## Source

- Sentry issue: <full Sentry URL — derive from connectors.sentry.project + issue id>
- Triage proposal: `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`

---
*Opened by `company-brain` agent at <ISO timestamp>. Confidence: High. Human review required.*
```

If labels don't exist in the repo, gh will error — that's fine, the PR is still created. Note in summary "labels not applied (don't exist)".

Capture the PR URL from gh's output (something like `https://github.com/owner/repo/pull/47`).

## Step 12 — Update fix-tracker state

After successful PR creation, update the in-memory state:

```json
{
  "version": "1.0",
  "last_run_at": "<now ISO>",
  "issues": {
    "<issue-id>": {
      "last_pr_url": "<from gh output>",
      "last_pr_number": <parsed from URL>,
      "last_pr_status": "<draft if draft, else open>",
      "last_pr_branch": "agent/sentry/<issue-id>-<slug>",
      "last_pr_at": "<now ISO>",
      "last_pr_outcome": null
    }
    // ... preserve other issues' entries
  },
  "daily_cap": {
    "date": "<today UTC>",
    "prs_opened": <previous count + 1, OR 1 if previous date was different>
  }
}
```

Use the Write tool to save to `$PWD/.company-brain/agent-state/sentry-fix-tracker.json`. Pretty-printed (2-space indent).

## Step 13 — Cleanup worktree

```bash
cd "<repo-path>"
git worktree remove --force "$HOME/.company-brain/worktrees/sentry/<issue-id>" 2>&1 || true
```

The branch on the remote persists (that's where your PR lives). The local branch in the worktree is removed when the worktree goes away — that's fine.

## Step 14 — Continue to next issue

Loop back to Step 4 for the next triage in the run. Each issue gets its own worktree, fix, test, PR, and state update. Process serially (parallel is risky due to shared state file).

## Step 15 — Print summary to chat

After all issues processed:

```
## Triage-and-fix complete — <N> issues assessed

### Triages (<N>)

  1. issue-<id1> (High, ~<N> lines) — <one-line hypothesis>    → AUTO-PR
  2. issue-<id2> (Medium) — <one-line>                          → proposal only
  3. issue-<id3> (High, blocklisted) — <one-line>               → proposal only (auth/*)
  4. issue-<id4> (Low) — <one-line>                             → proposal only
  ...

### Auto-PRs opened (<M>)

  1. <pr-url-1> — issue-<id1> (ready / draft) — tests <passed / failed>
  2. <pr-url-2> — issue-<idX> ...
  ...

### Files written

  Proposals: .company-brain/agent-proposals/sentry/<date>/issue-{<ids>}.md
  State:     .company-brain/agent-state/sentry-fix-tracker.json (daily count: <N>/3)

Review the PRs at the links above. Close any that look wrong — the agent won't auto-retry.
```

## Errors

If `gh` push or PR creation fails for an issue, recover:
1. Clean up the worktree
2. Note the failure in the run summary
3. Continue with the next issue
4. Don't increment the daily cap (no PR was actually opened)

If everything fails (gh auth lost, network down, etc.), surface the error and stop. Don't write partial state.
````

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/commands/triage-and-fix-sentry.md
git commit -m "feat(plugin): /company-brain:triage-and-fix-sentry — auto-PR for High-confidence triages"
```

---

### Task 3: Usage doc

**Files:**
- Create: `company-brain/docs/agents/triage-and-fix-sentry.md`

Documents what the agent does, when to use it, sample output, safety policy, limitations.

- [ ] **Step 1: Write the doc**

```markdown
# Sentry triage-and-fix agent

A read+write Claude Code agent that extends the manual triage flow with auto-PR creation. For each top unresolved Sentry issue rated High confidence with a concrete code-change suggestion, the agent: applies the fix in an isolated git worktree, writes a regression test, runs the test suite, and opens a PR via the `gh` CLI.

## What it does

For each issue triaged:
1. Same triage flow as `/triage-sentry` (writes a proposal markdown file, rates confidence).
2. **If confidence is High AND files don't match the safety blocklist AND the suggested action is a concrete code change AND the daily PR cap (3/day) hasn't been reached:**
   - Creates a git worktree at `~/.company-brain/worktrees/sentry/<issue-id>/`
   - Branches from the repo's default branch as `agent/sentry/<issue-id>-<slug>`
   - Applies the fix using Edit tool
   - Writes a regression test (skipped if the fix is a revert)
   - Runs the test suite
   - Commits + pushes
   - Opens a PR via `gh pr create` (ready if tests passed, draft if they failed)
   - Cleans up the worktree
   - Updates the fix-tracker state
3. **Otherwise:** proposal markdown only (same as `/triage-sentry`).

The agent NEVER touches your working tree. It uses `git worktree` to operate on its own checkout.

## Prerequisites

- Company Brain initialized in the project (`/company-brain:setup`)
- Sentry connector wired (`connectors.sentry.project` in manifest)
- GitHub connector wired (used for `gh` operations)
- `gh` CLI installed (`brew install gh`) and authed (`gh auth login`)

## Invocation

```text
/company-brain:triage-and-fix-sentry                    # triage top 3 + auto-PR for High
/company-brain:triage-and-fix-sentry --top 5            # triage top 5
/company-brain:triage-and-fix-sentry <issue-id>         # one specific issue
```

## Safety policy (what governs auto-PR)

The agent will NOT open a PR if any of the following hold:
- Confidence is below High
- The suggested action is non-code (e.g., "Investigate further", "Mark resolved")
- Any file in the planned change matches the hardcoded blocklist:
  - `**/auth/**`, `**/authentication/**`
  - `**/payment*/**`, `**/billing/**`, `**/stripe/**`
  - `**/secrets/**`, `**/credentials/**`
  - `**/migration*/**`, `**/migrations/**`
  - `.github/workflows/**`
  - `infrastructure/**`, `terraform/**`, `**/k8s/**`
- An open PR already exists for this issue (no duplicates)
- The user previously rejected an auto-PR for this issue (no auto-retries)
- Daily cap of 3 PRs already reached for this project today

In any of these cases, the proposal markdown is written and you decide manually.

## Sample output

```text
## Triage-and-fix complete — 3 issues assessed

### Triages

  1. issue-12345 (High) — null guard at profile/load.ts:47    → AUTO-PR
  2. issue-12346 (Medium) — needs more investigation          → proposal only
  3. issue-12347 (High, blocklisted) — auth flow change       → proposal only (auth/*)

### Auto-PRs opened (1)

  1. https://github.com/duggalr/joygram-frontend/pull/47 — issue-12345 (ready) — tests passed (178/178)

### Files written

  Proposals: .company-brain/agent-proposals/sentry/2026-05-07/issue-{12345,12346,12347}.md
  State:     .company-brain/agent-state/sentry-fix-tracker.json (daily count: 1/3)

Review the PRs at the links above. Close any that look wrong — the agent won't auto-retry.
```

## What's in an auto-PR

```markdown
## Triage
[full Hypothesis, Evidence, Suggested action, Confidence from the proposal]

## Fix applied
Added a null guard at frontend/src/profile/load.ts:47 — checks user.profile before accessing nested fields.

## Regression test added
Added test "should return null when user.profile is missing" to tests/profile/load.test.ts.

## Test run
✓ npm test — 178/178 passed

## Source
- Sentry issue: https://sentry.io/organizations/joygram/issues/JOYGRAM-IO-BACKEND-12345/
- Triage proposal: .company-brain/agent-proposals/sentry/2026-05-07/issue-12345.md

---
*Opened by company-brain agent at 2026-05-07T18:00:00Z. Confidence: High. Human review required.*
```

## When NOT to trust it

- The agent rates High but the fix turns out to be wrong → **review the diff, close the PR**. The agent won't auto-retry the same issue.
- The agent's regression test doesn't actually exercise the bug → **rewrite the test or close the PR**.
- The fix touches a file you're actively editing → no conflict (the agent uses worktrees), but pull the agent's branch carefully into your local work.
- Tests passed but the fix has a subtle issue not covered by the suite → **same as any human contributor**: catch it in PR review.

## Limitations (v1)

- **Manual invocation only.** Daemon-driven auto-PR is deferred (current `claude -p` headless mode is blocked).
- **High confidence only.** Medium / Low never trigger auto-PR.
- **Daily cap of 3 PRs/project.** Hardcoded in v1; configurable later.
- **Hardcoded blocklist.** Custom additions deferred to v2.
- **No auto-resolve in Sentry post-merge.** When your fix actually works, you mark the Sentry issue resolved manually.
- **Single-repo per fix.** If the fix needs changes across multiple repos in a monorepo, the agent skips with a note.
- **Branch hygiene is manual.** Configure your repo to auto-delete branches on merge if you want them cleaned up.

## Troubleshooting

- **"`gh` CLI is required" error** → `brew install gh && gh auth login`
- **"Worktree already exists"** → likely a previous run crashed mid-flow. The agent force-removes stale worktrees, but if that fails, manually: `cd <repo>; git worktree remove --force ~/.company-brain/worktrees/sentry/<id>`
- **PR opens but tests show as failed** → look at the "Test run" section in the PR body. Either the fix has a problem, or the test suite has unrelated failures (in which case re-run or close the draft).
- **Daily cap message** → wait until tomorrow (UTC), or rerun specific issues that didn't get auto-PR'd individually as `--top 3` resets the count check (cap is enforced regardless).
- **Agent skipped my issue with "user rejected previous attempt"** → edit `.company-brain/agent-state/sentry-fix-tracker.json` and set that issue's `last_pr_outcome` back to `null` to allow retry.
```

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/docs/agents/triage-and-fix-sentry.md
git commit -m "docs(agents): triage-and-fix-sentry usage guide"
```

---

### Task 4: README update

**Files:**
- Modify: `company-brain/README.md`

Add to the Proactive agents table; add a Status row.

- [ ] **Step 1: Read the existing README to find the Proactive agents table and the Status table**

- [ ] **Step 2: Add a new row to the Proactive agents table** (after the existing `triage-sentry` and `sentry-watcher` rows):

```markdown
| `/company-brain:triage-and-fix-sentry` | Same as `/triage-sentry`, plus opens PRs for High-confidence fixes (within safety policy: blocklist + daily cap + opt-in confidence floor). See [docs/agents/triage-and-fix-sentry.md](docs/agents/triage-and-fix-sentry.md). | Yes (writes proposals, opens PRs) |
```

- [ ] **Step 3: Add a Status row for Layer 3 Task 4** (after the existing Layer 3 Task 3 row):

```markdown
| Layer 3 Task 4 — Sentry auto-PR (High-confidence fixes via gh CLI; blocklist + daily cap; manual invocation) | ✅ shipped |
```

- [ ] **Step 4: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/README.md
git commit -m "docs(readme): add /triage-and-fix-sentry; track Layer 3 Task 4 shipped"
```

---

### Task 5: Manual e2e on joygram (user-driven)

**Files:** none modified.

The user dogfoods the auto-PR flow on joygram.

- [ ] **Step 1: Reload plugins**

```text
/reload-plugins
```

- [ ] **Step 2: Verify gh CLI**

```bash
which gh && gh auth status
```

- [ ] **Step 3: Run the auto-fix command on joygram**

In a fresh Claude Code session:

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

```
/company-brain:triage-and-fix-sentry
```

Expected:
- Triages top 3 unresolved Sentry issues (same as `/triage-sentry`).
- For any High-confidence triages with non-blocklisted code-change suggestions, the agent: creates a worktree, applies the fix, writes a regression test, runs tests, opens a PR via gh.
- Prints summary with PR links.

- [ ] **Step 4: Review the auto-PRs**

Open each auto-PR in GitHub and verify:
- Branch name follows convention (`agent/sentry/<id>-<slug>`)
- PR title matches commit subject
- PR body has all 5 sections (Triage, Fix applied, Regression test, Test run, Source)
- Files changed look right
- Regression test actually exercises the bug
- Tests pass on CI (if you have CI)

- [ ] **Step 5: Try the rejection path**

Close one of the auto-PRs without merging. Run `/triage-and-fix-sentry <same-issue-id>` again. Expected: agent skips with "user rejected previous attempt" — should NOT re-attempt.

- [ ] **Step 6: Try the daily cap**

If you got 3 auto-PRs in Step 3, run `/triage-and-fix-sentry --top 5` again immediately. Expected: agent triages all 5 but only opens PRs up to the daily cap, with the rest flagged "daily cap" in the summary.

- [ ] **Step 7: Verify state file**

```bash
cat /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/agent-state/sentry-fix-tracker.json
```

Should have entries for each issue auto-PR'd, plus `daily_cap.prs_opened` reflecting today's count.

- [ ] **Step 8: Verify worktree cleanup**

```bash
ls -la ~/.company-brain/worktrees/sentry/ 2>&1
```

Should be empty (worktrees are cleaned up after each PR open).

- [ ] **Step 9: Report findings**

- Did the auto-PRs actually look correct? Were the fixes appropriate?
- Were the regression tests well-written?
- Did the safety policy (blocklist, dedup, cap) work?
- Any rough UX edges?
- How long did the full run take?

---

## Completion criteria

- All TS tests pass (~218 expected: 203 prior + 15 new fix-tracker).
- Typecheck clean.
- `/company-brain:triage-and-fix-sentry` runs end-to-end on joygram.
- For at least 1 High-confidence non-blocklisted issue: auto-PR opened with all 5 body sections.
- Fix-tracker state correctly populated.
- Worktrees cleaned up after each PR.
- Daily cap correctly enforced.
- Dedup correctly enforced (re-running same issue with open PR doesn't open a second one).

---

## Open questions for later

1. **Daily cap of 3** — is this the right default? Could be too tight during incidents (5 issues, 3 fixes), or too loose if quality is hit-or-miss. Tunable via state file in v2.
2. **Confidence threshold "High only"** — Medium-with-tests-passing might be a useful tier later. Defer until High has built track record.
3. **Custom blocklist via manifest** — `agent_pr_blocklist: [...]` in manifest.yaml so users can add project-specific exclusions.
4. **Auto-Sentry-resolution post-merge** — when a PR merges and the linked Sentry issue stops recurring, mark it resolved automatically. Useful but needs Sentry write access.
5. **Branch cleanup automation** — currently relies on repo's "auto-delete branch on merge" setting. Could add explicit cleanup for closed-without-merge cases.
6. **Multi-repo monorepo support** — current heuristic picks one repo per fix. Real monorepos might need cross-repo changes; would need careful staging.
7. **Daemon-driven auto-PR** — once the `claude -p` hang is solved, the watcher could trigger auto-PRs autonomously. Architecture is ready for this.
8. **Per-project agent budget** — daily cap is per-project today. If you install in 5 projects, you'd get up to 15 auto-PRs/day across them. Per-machine cap might be safer.
9. **Test framework heuristic improvements** — current detection is order-based. Some projects have multiple test frameworks; would need user config or smarter detection.
10. **PR template integration** — if a repo has a `.github/PULL_REQUEST_TEMPLATE.md`, the agent could honor it instead of the standard structured body.
