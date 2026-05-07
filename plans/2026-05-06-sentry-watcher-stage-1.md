# Company Brain — Sentry Watcher (Stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Add a polling daemon that detects new and escalating Sentry issues for a configured project, runs the existing triage agent against each via headless `claude -p`, writes per-issue proposal files to disk (same as today's `/triage-sentry`), and sends an email summary to the user. **Read-only.** No code changes. No PR creation. That comes in Stage 2 after we have a week of watcher data validating the assessments.

**Architecture:**

```
launchd (every 15 min)
   ↓
sentry-watcher.sh <project-path>
   ↓
claude -p "/company-brain:sentry-watcher"   # headless, inherits all MCPs + plugins
   ↓ (slash command body)
   diff against state file → list new/escalating issues
   for each: run the same triage flow as /triage-sentry, write proposal
   update state file
   emit JSON summary on stdout
   ↓ (Bash captures the JSON)
notify-email.ts → POST to Resend API → email lands in inbox
```

The agent stays inside Claude Code. Same auth, same MCPs, same plugins. The daemon is just a polling loop around `claude -p`. Email is a separate small TypeScript script that posts to Resend.

**Tech Stack:** Node + TypeScript (existing). Bash for the daemon wrapper. launchd for scheduling. Resend HTTP API for email (no new npm dep — uses native `fetch`). No new dependencies.

**What this plan does NOT cover (deferred to Stage 2):**
- Writing code or opening PRs.
- Push notifications (Pushover, ntfy). Email-only for v1.
- Webhook trigger (real-time). Polling only.
- Multi-project coordination from one daemon. One plist per project for v1.
- Reply-to-email handling (e.g., "re-triage this one"). Future.
- Dead-man's-switch alerting (agent hasn't run in N hours). Future.

---

## File Structure

```
company-brain/
├── commands/
│   └── sentry-watcher.md              # NEW — the agent slash command
├── src/
│   └── agents/
│       └── state.ts                   # NEW — state file schema + read/write
├── tests/
│   └── agents/
│       └── state.test.ts              # NEW
├── scripts/
│   ├── sentry-watcher.sh              # NEW — daemon wrapper
│   └── notify-email.ts                # NEW — Resend email sender
├── docs/
│   └── agents/
│       └── sentry-watcher-setup.md    # NEW — install + config guide
└── README.md                          # MODIFY — add to Proactive agents section
```

Per-project state (each developer's machine):

```
<project-root>/.company-brain/
├── agent-state/
│   └── sentry-watcher.json            # NEW — per-issue last-seen + last-triaged
└── agent-proposals/
    └── sentry/<date>/issue-<id>.md    # SAME as /triage-sentry — reused
```

Per-machine secrets (NOT in any repo):

```
~/.company-brain/
└── secrets.env                        # NEW — RESEND_API_KEY, NOTIFY_TO_EMAIL
```

Per-machine logs:

```
~/.company-brain-logs/
├── sentry-watcher-<project>.out
└── sentry-watcher-<project>.err
```

---

## Conventions

### State file shape (`.company-brain/agent-state/sentry-watcher.json`)

```json
{
  "version": "1.0",
  "last_run_at": "2026-05-06T14:30:00Z",
  "issues": {
    "12345": {
      "last_seen_at": "2026-05-06T14:30:00Z",
      "last_event_count": 142,
      "last_triaged_at": "2026-05-06T14:30:00Z",
      "last_proposal_path": ".company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md"
    }
  }
}
```

### Trigger rules

The watcher triages an issue when:

- **New:** issue id not in `issues` map → triage.
- **Escalating:** issue id in map, current `event_count > last_event_count * 2.0`, AND `last_triaged_at` was > 1 hour ago → triage.
- **Skip:** already in map and not escalating → skip (just update `last_seen_at` + `last_event_count`).

These rules are baked into the slash command body. Adjustable per project later by editing the slash command (or v2: per-project config in manifest).

### Email format (sent via Resend)

```
Subject: [company-brain] <project>: <N> new Sentry issue(s) triaged

The watcher agent triaged <N> new/escalating issue(s) for <project>:

1. issue-12345 — <title> (High confidence)
   Hypothesis: <one-line summary>
   Proposal: <relative path to proposal file>

2. issue-12346 — <title> (Low confidence)
   Hypothesis: <one-line>
   Proposal: <path>

Run /company-brain:dashboard in <project> for current state.

— company-brain agent at <ISO timestamp>
```

If 0 issues were triaged, NO email is sent. Inbox stays clean during quiet periods.

### Secrets and config (`~/.company-brain/secrets.env`)

Plain shell-style env file:

```
RESEND_API_KEY=re_xxxxxxxxxxxxx
NOTIFY_TO_EMAIL=duggalr42@gmail.com
NOTIFY_FROM_EMAIL=onboarding@resend.dev
```

`NOTIFY_FROM_EMAIL` defaults to `onboarding@resend.dev` (Resend's verified default domain — works for personal use without verifying your own domain). User can override later.

### launchd plist (per project)

Location: `~/Library/LaunchAgents/com.companybrain.sentry-watcher.<project-slug>.plist`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.companybrain.sentry-watcher.<slug></string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/<you>/path/to/company-brain/scripts/sentry-watcher.sh</string>
    <string><absolute-project-path></string>
  </array>
  <key>StartInterval</key>
  <integer>900</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/Users/<you>/.company-brain-logs/sentry-watcher-<slug>.out</string>
  <key>StandardErrorPath</key>
  <string>/Users/<you>/.company-brain-logs/sentry-watcher-<slug>.err</string>
</dict>
</plist>
```

User installs once per project via `launchctl load <path>`.

---

## Tasks

### Task 1: State module — `src/agents/state.ts`

**Files:**
- Create: `company-brain/src/agents/state.ts`
- Create: `company-brain/tests/agents/state.test.ts`

Pure TypeScript module: types describe the state file shape, plus typed reader (returns null on missing/malformed) and writer (atomic temp+rename). Same pattern as `src/dashboard/config.ts`.

- [ ] **Step 1: Make the directories**

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/src/agents
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/tests/agents
```

- [ ] **Step 2: Write the failing test `tests/agents/state.test.ts`**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readSentryWatcherState,
  writeSentryWatcherState,
  type SentryWatcherState,
} from '../../src/agents/state.js';

describe('readSentryWatcherState', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-watcher-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no state file exists', () => {
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when the state file is malformed JSON', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'), 'not json {{');
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({ last_run_at: 'x', issues: {} })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when issues is not an object', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({ version: '1.0', last_run_at: 'x', issues: [] })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('parses a valid state file', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: '2026-05-06T14:30:00Z',
        issues: {
          '12345': {
            last_seen_at: '2026-05-06T14:30:00Z',
            last_event_count: 142,
            last_triaged_at: '2026-05-06T14:30:00Z',
            last_proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md',
          },
        },
      })
    );
    const state = readSentryWatcherState(tmp);
    expect(state).not.toBeNull();
    expect(state?.version).toBe('1.0');
    expect(state?.last_run_at).toBe('2026-05-06T14:30:00Z');
    expect(state?.issues['12345'].last_event_count).toBe(142);
  });

  it('returns null when an issue entry is missing required fields', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: {
          '12345': { last_seen_at: 'x' /* missing event_count, triaged_at, proposal_path */ },
        },
      })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });
});

describe('writeSentryWatcherState', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-watcher-w-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('round-trips through read', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: '2026-05-06T14:30:00Z',
      issues: {
        '12345': {
          last_seen_at: '2026-05-06T14:30:00Z',
          last_event_count: 142,
          last_triaged_at: '2026-05-06T14:30:00Z',
          last_proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md',
        },
      },
    };
    writeSentryWatcherState(tmp, state);
    expect(readSentryWatcherState(tmp)).toEqual(state);
  });

  it('creates the agent-state directory if missing', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: 'x',
      issues: {},
    };
    expect(existsSync(join(tmp, '.company-brain/agent-state'))).toBe(false);
    writeSentryWatcherState(tmp, state);
    expect(existsSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'))).toBe(true);
  });

  it('writes pretty-printed JSON', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: 'x',
      issues: {},
    };
    writeSentryWatcherState(tmp, state);
    const text = readFileSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'), 'utf8');
    expect(text).toContain('\n');
    expect(text).toContain('  ');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/agents/state.test.ts
```
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `src/agents/state.ts`**

```ts
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

export interface SentryWatcherIssueEntry {
  last_seen_at: string;
  last_event_count: number;
  last_triaged_at: string;
  last_proposal_path: string;
}

export interface SentryWatcherState {
  version: string;
  last_run_at: string;
  issues: Record<string, SentryWatcherIssueEntry>;
}

const STATE_FILENAME = 'sentry-watcher.json';

export function sentryWatcherStatePath(projectPath: string): string {
  return join(projectPath, '.company-brain', 'agent-state', STATE_FILENAME);
}

export function readSentryWatcherState(projectPath: string): SentryWatcherState | null {
  const p = sentryWatcherStatePath(projectPath);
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

  const issues: Record<string, SentryWatcherIssueEntry> = {};
  for (const [id, raw] of Object.entries(obj.issues as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as Record<string, unknown>;
    if (
      typeof e.last_seen_at !== 'string' ||
      typeof e.last_event_count !== 'number' ||
      typeof e.last_triaged_at !== 'string' ||
      typeof e.last_proposal_path !== 'string'
    ) {
      return null;
    }
    issues[id] = {
      last_seen_at: e.last_seen_at,
      last_event_count: e.last_event_count,
      last_triaged_at: e.last_triaged_at,
      last_proposal_path: e.last_proposal_path,
    };
  }

  return { version: obj.version, last_run_at: obj.last_run_at, issues };
}

export function writeSentryWatcherState(projectPath: string, state: SentryWatcherState): void {
  const p = sentryWatcherStatePath(projectPath);
  const dir = dirname(p);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmp, p);
}
```

- [ ] **Step 5: Run test to verify it passes**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/agents/state.test.ts
```
Expected: PASS — all 9 tests green.

- [ ] **Step 6: Run full suite + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL pass; total ~169 tests (160 + 9 new).

- [ ] **Step 7: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/agents/state.ts company-brain/tests/agents/state.test.ts
git commit -m "feat(agents): sentry-watcher state schema + read/write"
```

---

### Task 2: Watcher slash command — `commands/sentry-watcher.md`

**Files:**
- Create: `company-brain/commands/sentry-watcher.md`

Markdown only. Walks Claude through: read state, query @sentry MCP, diff for new/escalating, run triage on each, write proposals + update state, emit JSON summary on stdout.

- [ ] **Step 1: Write `commands/sentry-watcher.md` with the EXACT content below**

Use the Write tool. The full file:

````markdown
---
description: Sentry watcher agent — invoked by the daemon (or manually). Diffs current Sentry state against the per-project state file, triages new and escalating issues using the same flow as /triage-sentry, writes proposal files to disk, updates state. Emits a JSON summary to stdout for the daemon to parse. Read-only against external services.
disable-model-invocation: true
---

You are the Company Brain Sentry watcher agent. You are invoked by a daemon (or manually for testing) once every ~15 minutes. Your job:

1. Diff current Sentry state against the project's state file.
2. For each new or escalating issue, run the same triage flow as `/triage-sentry`.
3. Write proposal files to disk; update state file.
4. Emit a JSON summary to stdout for the wrapping daemon to use for notifications.

You are **read-only against all external services**. You write only to the project's `.company-brain/` directory. No code changes. No GitHub PRs. Stage 2 will add those.

## Step 1 — Verify brain + Sentry connector

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, emit this JSON to stdout and stop:

```json
{ "status": "error", "reason": "no_brain", "triaged": [], "skipped": [] }
```

```bash
cat "$PWD/.company-brain/manifest.yaml"
```

Look for `connectors.sentry.project`. If missing, emit:

```json
{ "status": "error", "reason": "sentry_not_wired", "triaged": [], "skipped": [] }
```

and stop. Otherwise note the project slug.

## Step 2 — Read state file

Use the **Read tool** to read `.company-brain/agent-state/sentry-watcher.json` if it exists. Parse the JSON. If the file does not exist, treat state as empty: `{"version":"1.0","last_run_at":null,"issues":{}}`.

If the file exists but is malformed JSON, emit:

```json
{ "status": "error", "reason": "state_corrupted", "triaged": [], "skipped": [] }
```

and stop. Do NOT overwrite it — the daemon's logs will surface this and the user can manually repair.

## Step 3 — Query Sentry for current unresolved issues

Use the `@sentry` MCP. Get the top 30 unresolved issues for the configured project, sorted by event count descending. For each: id, title, first_seen, last_seen, event_count, level.

If the MCP fails, emit:

```json
{ "status": "error", "reason": "sentry_mcp_failed", "error": "<message>", "triaged": [], "skipped": [] }
```

and stop.

## Step 4 — Compute diff

For each Sentry issue from Step 3:

- **NEW** — `id` is not in `state.issues`. Mark for triage.
- **ESCALATING** — `id` IS in `state.issues` AND `current.event_count > state.issues[id].last_event_count * 2.0` AND `now - state.issues[id].last_triaged_at > 1 hour`. Mark for triage.
- **SKIP** — issue exists, not escalating. Just update `last_seen_at` and `last_event_count` in state; don't triage.

Cap the number of triages per run at **5** to prevent runaway during incidents (e.g., 20 new errors at once → triage 5, defer the rest to the next run).

## Step 5 — Triage each marked issue

For each NEW or ESCALATING issue, follow the **exact same flow as `/triage-sentry`** (see `commands/triage-sentry.md` Step 4 substeps 4a through 4h). To save context, the canonical steps are:

- **4a:** Pull full issue details from Sentry — stack trace, breadcrumbs, frequency.
- **4b:** Pull recent commits to the implicated file from GitHub via `@github` (last 7 days, up to 3).
- **4c:** Scan `facts.sqlite` for relevance.
- **4d:** Form a hypothesis (must say WHAT, not just symptoms).
- **4e:** Determine confidence (High / Medium / Low; Low → no code-change recommendation).
- **4f:** Decide on a suggested action.
- **4g:** Format as the 5-section markdown template.
- **4h:** Use the **Write tool** to save to `$PWD/.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/issue-<id>.md` (UTC date, overwrite if exists).

Run per-issue work in parallel where possible (different MCPs for different issues).

If an issue's triage fails (MCP timeout, etc.), record the error in the run summary but continue with the others. Do NOT halt the whole run.

## Step 6 — Update state file

Build the new state:

```json
{
  "version": "1.0",
  "last_run_at": "<now ISO>",
  "issues": {
    "<id>": {
      "last_seen_at": "<now ISO>",
      "last_event_count": <current event count>,
      "last_triaged_at": "<now ISO if triaged this run, else preserved from old state>",
      "last_proposal_path": "<new path if triaged this run, else preserved>"
    }
  }
}
```

Include EVERY issue that appeared in Step 3's Sentry query, even ones that were SKIP. Drop entries from the old state whose `id` is no longer in Sentry's top-30 unresolved (likely resolved or dropped off).

Use the **Write tool** to save to `$PWD/.company-brain/agent-state/sentry-watcher.json` (pretty-printed, 2-space indent).

## Step 7 — Emit JSON summary on stdout

Print this exact JSON shape on stdout (the daemon parses it):

```json
{
  "status": "ok",
  "project": "<from manifest>",
  "ran_at": "<now ISO>",
  "triaged": [
    {
      "id": "12345",
      "title": "<issue title>",
      "confidence": "High",
      "hypothesis_summary": "<one-line hypothesis>",
      "proposal_path": ".company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md",
      "trigger": "new"
    },
    {
      "id": "12346",
      "title": "<title>",
      "confidence": "Low",
      "hypothesis_summary": "<one-line>",
      "proposal_path": ".company-brain/agent-proposals/sentry/2026-05-06/issue-12346.md",
      "trigger": "escalating"
    }
  ],
  "skipped": [
    { "id": "12347", "reason": "no_change" },
    { "id": "12348", "reason": "rate_limit_capped" }
  ],
  "errors": []
}
```

`trigger` is `"new"` or `"escalating"`. `reason` for skipped is `"no_change"` or `"rate_limit_capped"` or `"already_triaged_recently"`.

The summary is the LAST thing you emit. Do NOT print any other text after the JSON. The daemon parses your stdout's last line.

## Errors

If anything fails before Step 7, emit a JSON error envelope (per the formats in Steps 1, 2, 3) and stop. The daemon's wrapper will log stderr separately. Do not retry.
````

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/commands/sentry-watcher.md
git commit -m "feat(plugin): /company-brain:sentry-watcher — daemon-invoked watcher slash command"
```

---

### Task 3: Email notification script — `scripts/notify-email.ts`

**Files:**
- Create: `company-brain/scripts/notify-email.ts`
- Create: `company-brain/tests/scripts/notify-email.test.ts`

Reads the watcher's JSON summary from stdin, formats an email, POSTs to Resend's API, exits. No npm dep — uses native `fetch`. Tests mock fetch.

- [ ] **Step 1: Make the test directory**

```bash
mkdir -p /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/tests/scripts
```

- [ ] **Step 2: Write the failing test `tests/scripts/notify-email.test.ts`**

```ts
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { formatEmailBody, formatEmailSubject, sendNotification, type WatcherSummary } from '../../scripts/notify-email.js';

describe('formatEmailSubject', () => {
  it('uses singular form for one issue', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [{ id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' }],
      skipped: [],
      errors: [],
    };
    expect(formatEmailSubject(summary)).toBe('[company-brain] joygram: 1 new Sentry issue triaged');
  });

  it('uses plural form for multiple issues', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
        { id: '2', title: 't', confidence: 'Low', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    expect(formatEmailSubject(summary)).toBe('[company-brain] joygram: 2 new Sentry issues triaged');
  });
});

describe('formatEmailBody', () => {
  it('includes a numbered entry per triaged issue', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '2026-05-06T14:30:00Z',
      triaged: [
        { id: '12345', title: 'TypeError on /generate-card-preview', confidence: 'High', hypothesis_summary: 'Likely regression from a3f2c1d.', proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md', trigger: 'new' },
        { id: '12346', title: 'Lock broken on Supabase auth', confidence: 'Low', hypothesis_summary: 'Speculative — needs more data.', proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12346.md', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    const body = formatEmailBody(summary);
    expect(body).toContain('joygram');
    expect(body).toContain('1. issue-12345');
    expect(body).toContain('TypeError on /generate-card-preview');
    expect(body).toContain('High confidence');
    expect(body).toContain('Likely regression from a3f2c1d');
    expect(body).toContain('2. issue-12346');
    expect(body).toContain('Lock broken on Supabase auth');
    expect(body).toContain('Low confidence');
    expect(body).toContain('— company-brain agent at 2026-05-06T14:30:00Z');
  });

  it('marks escalating triggers visibly', () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '12345', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'escalating' },
      ],
      skipped: [],
      errors: [],
    };
    expect(formatEmailBody(summary)).toContain('escalating');
  });
});

describe('sendNotification', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'email_test_id' }),
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not send when triaged is empty', async () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'fake_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('POSTs to Resend with correct headers and body', async () => {
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
      ],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'fake_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer fake_key',
          'Content-Type': 'application/json',
        }),
      })
    );
    const callBody = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(callBody.from).toBe('c@d.com');
    expect(callBody.to).toEqual(['a@b.com']);
    expect(callBody.subject).toContain('joygram');
  });

  it('returns sent:false when Resend returns non-2xx', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    });
    const summary: WatcherSummary = {
      status: 'ok',
      project: 'joygram',
      ran_at: '...',
      triaged: [
        { id: '1', title: 't', confidence: 'High', hypothesis_summary: 'h', proposal_path: 'p', trigger: 'new' },
      ],
      skipped: [],
      errors: [],
    };
    const result = await sendNotification(summary, {
      apiKey: 'bad_key',
      to: 'a@b.com',
      from: 'c@d.com',
    });
    expect(result.sent).toBe(false);
    expect(result.error).toContain('401');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/scripts/notify-email.test.ts
```
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `scripts/notify-email.ts`**

```ts
#!/usr/bin/env -S npx tsx
/**
 * Reads a WatcherSummary JSON object from stdin, sends a Resend email
 * if any issues were triaged. Reads RESEND_API_KEY, NOTIFY_TO_EMAIL,
 * NOTIFY_FROM_EMAIL from env (loaded by the wrapper from ~/.company-brain/secrets.env).
 */
import { readFileSync } from 'node:fs';

export interface TriageEntry {
  id: string;
  title: string;
  confidence: 'High' | 'Medium' | 'Low';
  hypothesis_summary: string;
  proposal_path: string;
  trigger: 'new' | 'escalating';
}

export interface SkipEntry {
  id: string;
  reason: string;
}

export interface WatcherSummary {
  status: string;
  project: string;
  ran_at: string;
  triaged: TriageEntry[];
  skipped: SkipEntry[];
  errors: unknown[];
}

export interface NotifyConfig {
  apiKey: string;
  to: string;
  from: string;
}

export interface NotifyResult {
  sent: boolean;
  error?: string;
}

export function formatEmailSubject(summary: WatcherSummary): string {
  const n = summary.triaged.length;
  const word = n === 1 ? 'issue' : 'issues';
  return `[company-brain] ${summary.project}: ${n} new Sentry ${word} triaged`;
}

export function formatEmailBody(summary: WatcherSummary): string {
  const lines: string[] = [];
  lines.push(`The watcher agent triaged ${summary.triaged.length} new/escalating issue(s) for ${summary.project}:`);
  lines.push('');

  summary.triaged.forEach((t, i) => {
    const triggerNote = t.trigger === 'escalating' ? ' (escalating)' : '';
    lines.push(`${i + 1}. issue-${t.id} — ${t.title}${triggerNote} (${t.confidence} confidence)`);
    lines.push(`   Hypothesis: ${t.hypothesis_summary}`);
    lines.push(`   Proposal: ${t.proposal_path}`);
    lines.push('');
  });

  lines.push(`Run /company-brain:dashboard in ${summary.project} for current state.`);
  lines.push('');
  lines.push(`— company-brain agent at ${summary.ran_at}`);
  return lines.join('\n');
}

export async function sendNotification(summary: WatcherSummary, config: NotifyConfig): Promise<NotifyResult> {
  if (summary.triaged.length === 0) {
    return { sent: false };
  }

  const body = {
    from: config.from,
    to: [config.to],
    subject: formatEmailSubject(summary),
    text: formatEmailBody(summary),
  };

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errText = response.text ? await response.text() : '';
      return { sent: false, error: `Resend ${response.status}: ${errText}` };
    }

    return { sent: true };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function main() {
  const stdinText = readFileSync(0, 'utf8').trim();
  let summary: WatcherSummary;
  try {
    summary = JSON.parse(stdinText);
  } catch (e) {
    console.error('notify-email: invalid JSON on stdin');
    process.exit(1);
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_TO_EMAIL;
  const from = process.env.NOTIFY_FROM_EMAIL ?? 'onboarding@resend.dev';

  if (!apiKey || !to) {
    console.error('notify-email: missing RESEND_API_KEY or NOTIFY_TO_EMAIL');
    process.exit(1);
  }

  const result = await sendNotification(summary, { apiKey, to, from });
  if (result.sent) {
    console.log(`notify-email: sent for ${summary.triaged.length} issue(s)`);
  } else if (result.error) {
    console.error(`notify-email: failed — ${result.error}`);
    process.exit(1);
  } else {
    console.log('notify-email: skipped (no issues triaged)');
  }
}

// Only run main if invoked directly (not when imported by tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
```

- [ ] **Step 5: Run test + typecheck**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test && npm run typecheck
```
Expected: ALL pass; total ~176 tests (169 + 7 new).

- [ ] **Step 6: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/scripts/notify-email.ts company-brain/tests/scripts/notify-email.test.ts
git commit -m "feat(agents): notify-email script — Resend integration via fetch"
```

---

### Task 4: Daemon wrapper — `scripts/sentry-watcher.sh`

**Files:**
- Create: `company-brain/scripts/sentry-watcher.sh`

Bash script. Loads secrets, invokes `claude -p`, parses output, pipes to notify-email.

- [ ] **Step 1: Write `scripts/sentry-watcher.sh`**

```bash
#!/usr/bin/env bash
# sentry-watcher.sh — daemon wrapper.
# Invoked by launchd every ~15 min with the project path as $1.
# Loads secrets, runs the watcher slash command headlessly, pipes
# the JSON summary to notify-email.ts.

set -uo pipefail

PROJECT_PATH="${1:-}"
if [ -z "$PROJECT_PATH" ]; then
  echo "usage: $0 <absolute-project-path>" >&2
  exit 2
fi

if [ ! -d "$PROJECT_PATH" ]; then
  echo "sentry-watcher: project path does not exist: $PROJECT_PATH" >&2
  exit 2
fi

# Load secrets if present
SECRETS_FILE="$HOME/.company-brain/secrets.env"
if [ -f "$SECRETS_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$SECRETS_FILE"
  set +a
fi

# Resolve script's own dir so notify-email.ts is locatable
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Run the watcher slash command headlessly.
# --no-session-persistence: don't pollute the user's session list with daemon runs.
# --max-budget-usd: per-run cost cap; protects against runaway during incidents.
# --output-format text: we extract the JSON from the last line of stdout.
cd "$PROJECT_PATH"
WATCHER_OUTPUT=$(claude -p "/company-brain:sentry-watcher" \
  --max-budget-usd 1.00 \
  --no-session-persistence \
  --output-format text 2>&1)
WATCHER_EXIT=$?

if [ "$WATCHER_EXIT" -ne 0 ]; then
  echo "sentry-watcher: claude -p exited with $WATCHER_EXIT" >&2
  echo "$WATCHER_OUTPUT" >&2
  exit "$WATCHER_EXIT"
fi

# Extract the LAST JSON object from stdout (the slash command emits the summary
# as the final thing it prints).
SUMMARY_JSON=$(echo "$WATCHER_OUTPUT" | grep -Eo '^\{.*\}$' | tail -n 1)

if [ -z "$SUMMARY_JSON" ]; then
  echo "sentry-watcher: could not find JSON summary in claude output" >&2
  echo "$WATCHER_OUTPUT" >&2
  exit 1
fi

# Pipe to notify-email
echo "$SUMMARY_JSON" | npx tsx "$SCRIPT_DIR/notify-email.ts"
NOTIFY_EXIT=$?

if [ "$NOTIFY_EXIT" -ne 0 ]; then
  echo "sentry-watcher: notify-email exited with $NOTIFY_EXIT" >&2
fi

exit 0
```

- [ ] **Step 2: Make executable**

```bash
chmod +x /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/sentry-watcher.sh
```

- [ ] **Step 3: Smoke test (manually, not commit-blocking)**

In a project that has Company Brain set up:

```bash
SECRETS_FILE_DOES_NOT_EXIST=true /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/sentry-watcher.sh /Users/rahul/Documents/projects/new_projects_one/joygram
```

Expected: runs `claude -p`, prints output, attempts notify-email which fails because no secrets — that's fine. The point is to verify the script flow works.

- [ ] **Step 4: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/scripts/sentry-watcher.sh
git commit -m "feat(agents): sentry-watcher daemon wrapper script"
```

---

### Task 5: Setup doc — `docs/agents/sentry-watcher-setup.md`

**Files:**
- Create: `company-brain/docs/agents/sentry-watcher-setup.md`

Walks the user through: signing up for Resend, saving secrets, installing the launchd plist.

- [ ] **Step 1: Write the doc**

```markdown
# Sentry watcher setup

The watcher is a `launchd` daemon that runs every 15 minutes, polls Sentry for new or escalating issues in a configured project, and emails you a summary of fresh triages.

## Prerequisites

- Company Brain initialized in the target project (`/company-brain:setup`).
- Sentry connector wired (`connectors.sentry.project` in `manifest.yaml`).
- GitHub connector wired (used by the underlying triage agent).
- Working `claude` CLI on `$PATH` (interactive Claude Code already installed).

## Step 1 — Get a Resend API key

Resend handles email delivery. Free tier covers 100 emails/day, no credit card required.

1. Go to https://resend.com and sign up.
2. Visit https://resend.com/api-keys and create a key.
3. Copy the key (starts with `re_...`).

The default sending domain is `onboarding@resend.dev` — fine for personal use. You can verify your own domain later if you want emails to come from `you@yourdomain.com`.

## Step 2 — Save secrets

Create `~/.company-brain/secrets.env`:

```bash
mkdir -p ~/.company-brain
chmod 700 ~/.company-brain
cat > ~/.company-brain/secrets.env <<'EOF'
RESEND_API_KEY=re_xxxxxxxxxxxxx
NOTIFY_TO_EMAIL=you@example.com
NOTIFY_FROM_EMAIL=onboarding@resend.dev
EOF
chmod 600 ~/.company-brain/secrets.env
```

The file is loaded by the watcher's wrapper script; it never goes into any repo.

## Step 3 — Install the launchd plist

For each project you want to watch, install one plist:

```bash
mkdir -p ~/.company-brain-logs
mkdir -p ~/Library/LaunchAgents

# Example: watch joygram. Adjust the slug, project path, and plugin path.
PLUGIN_PATH="/absolute/path/to/company-brain"   # the plugin source dir
PROJECT_PATH="/absolute/path/to/joygram"
PROJECT_SLUG="joygram"

cat > ~/Library/LaunchAgents/com.companybrain.sentry-watcher.${PROJECT_SLUG}.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.companybrain.sentry-watcher.${PROJECT_SLUG}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PLUGIN_PATH}/scripts/sentry-watcher.sh</string>
    <string>${PROJECT_PATH}</string>
  </array>
  <key>StartInterval</key>
  <integer>900</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${HOME}/.company-brain-logs/sentry-watcher-${PROJECT_SLUG}.out</string>
  <key>StandardErrorPath</key>
  <string>${HOME}/.company-brain-logs/sentry-watcher-${PROJECT_SLUG}.err</string>
</dict>
</plist>
EOF

launchctl load ~/Library/LaunchAgents/com.companybrain.sentry-watcher.${PROJECT_SLUG}.plist
```

## Step 4 — Verify

The plist has `RunAtLoad true`, so the first run fires immediately on `launchctl load`. Within ~30 seconds:

- `~/.company-brain-logs/sentry-watcher-<slug>.out` should have the watcher's stdout.
- `~/.company-brain-logs/sentry-watcher-<slug>.err` should be empty (or contain claude/notify-email logs, not errors).

If the run found new issues, you'll get an email at `NOTIFY_TO_EMAIL` within a minute.

If the first run found 0 new issues (likely — the state file starts empty so the FIRST run records everything as new but subsequent runs only catch deltas... wait, actually the first run will triage every issue currently visible because state is empty), you'll get an email summarizing all currently-unresolved top issues. After that, the state file is populated and subsequent runs only fire on real new/escalating issues.

> **Tip:** to avoid getting spammed on the first run, manually invoke the watcher once with a clean state file before installing the plist. That populates state without triaging, and subsequent runs fire only on genuine deltas. (TODO: add a `--initial-sync` mode in v1.1.)

## Step 5 — To uninstall

```bash
launchctl unload ~/Library/LaunchAgents/com.companybrain.sentry-watcher.<slug>.plist
rm ~/Library/LaunchAgents/com.companybrain.sentry-watcher.<slug>.plist
```

State file at `<project>/.company-brain/agent-state/sentry-watcher.json` is preserved so you can re-enable later without re-triaging.

## Troubleshooting

- **No email arrives, but `.out` log shows watcher ran successfully.** Check `RESEND_API_KEY` and `NOTIFY_TO_EMAIL` in `secrets.env`. Then check Resend's dashboard at https://resend.com/emails for the actual delivery status.
- **`.err` log says "claude: command not found".** The plist runs in a minimal shell environment without your usual `$PATH`. Edit the plist to add an `EnvironmentVariables` block with `PATH` set to your interactive shell's `$PATH`.
- **Watcher consistently triages the same issue every run.** State file may be corrupted. Inspect `<project>/.company-brain/agent-state/sentry-watcher.json` — should be valid JSON. If not, delete it (next run rebuilds from scratch).
- **Resend rate limit.** Free tier is 100/day. If you hit it, the email script will fail; check Resend's dashboard for the limit reset.

## Limitations (Stage 1)

- Read-only — no PRs, no code changes.
- Email-only — no push notifications. Stage 2 may add Pushover or ntfy.
- Polling-based, not webhook-driven. Latency: up to 15 min.
- One plist per project. No multi-project orchestration.
- First run after install can be noisy (triages everything currently in Sentry). See Step 4's tip.
```

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/docs/agents/sentry-watcher-setup.md
git commit -m "docs(agents): sentry-watcher setup guide"
```

---

### Task 6: README update

**Files:**
- Modify: `company-brain/README.md`

Add a row for `sentry-watcher` to the Proactive agents table; add a Layer 3 Task 2 status row.

- [ ] **Step 1: Edit README**

In the Proactive agents table, add a second row:

```markdown
| `/company-brain:sentry-watcher` | Daemon-invoked watcher. Diffs Sentry state, triages new/escalating issues, writes proposals + emits JSON summary. Designed to run via `launchd` every 15 min with a Bash wrapper. See [docs/agents/sentry-watcher-setup.md](docs/agents/sentry-watcher-setup.md). | Yes (writes proposals + state) |
```

In the Status table, add a row for Layer 3 Task 2 right after the Task 1 row:

```markdown
| Layer 3 Task 2 — Sentry watcher daemon (Stage 1: read-only, email notifications) | ✅ shipped |
```

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/README.md
git commit -m "docs(readme): add sentry-watcher to commands; track Layer 3 Task 2 shipped"
```

---

### Task 7: Manual e2e on joygram (user-driven)

**Files:** none modified.

The user installs and validates Stage 1 end-to-end on joygram.

- [ ] **Step 1: Sign up for Resend, get API key, save to secrets.env** (per setup doc Step 1–2).
- [ ] **Step 2: Manually invoke the watcher slash command first**, with NO state file:

```text
/company-brain:sentry-watcher
```

This is the "first run is noisy" run — it will triage every currently-unresolved issue. Verify:
- 5 (rate-limit cap) issues triaged.
- Proposal files at `.company-brain/agent-proposals/sentry/<date>/issue-*.md`.
- State file populated at `.company-brain/agent-state/sentry-watcher.json`.
- JSON summary printed at end of slash command output.

- [ ] **Step 3: Run again immediately** — should show 0 triaged (everything already triaged) and a list of skipped issues with reason `no_change`.

- [ ] **Step 4: Smoke-test the wrapper script directly** (without launchd yet):

```bash
/Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/sentry-watcher.sh /Users/rahul/Documents/projects/new_projects_one/joygram
```

- [ ] **Step 5: Install the plist** (per setup doc Step 3).

- [ ] **Step 6: Verify the daemon ran** by checking `~/.company-brain-logs/sentry-watcher-joygram.out` after `launchctl load`.

- [ ] **Step 7: Force an escalation**: in Sentry, find a low-event issue, manually mark it as resolved then re-open or trigger a few more events to push it into "escalating" territory. Wait 15 min for the next watcher cycle. Verify an email arrives.

- [ ] **Step 8: Report findings**:
- Did the first run produce a useful email?
- Were the triages accurate? Did the agent over-trigger (running too often) or under-trigger (missing real escalations)?
- Did the email format read well in your inbox?
- Were any errors logged to `.err` over a 24h period?
- Was the cost (visible in Anthropic billing dashboard) reasonable?

---

## Completion criteria

- All TS tests pass (~176 expected: 160 prior + 9 state + 7 notify).
- Typecheck clean.
- `/company-brain:sentry-watcher` invokable manually; emits valid JSON summary; correctly triages new/escalating issues; updates state file.
- `scripts/sentry-watcher.sh` runs end-to-end; pipes JSON to `notify-email.ts`; sends email when there's something to report.
- launchd plist installed; runs every 15 min; logs cleanly.
- Email arrives in the user's inbox when the watcher finds new/escalating issues.
- Manual e2e validates the system on joygram.

---

## Open questions for later (Stage 1.5+)

1. **`--initial-sync` mode** — populate state without triaging on first install. Avoids the noisy first-run email.
2. **Per-project trigger thresholds** — currently hardcoded (2x event count, 1h cooldown). Could move to manifest if projects need different sensitivities.
3. **Multi-project orchestration** — one plist that watches all projects. Probably not worth it; users tend to dogfood one project at a time.
4. **Push notifications** — Pushover / ntfy in addition to email.
5. **Reply-to-email handling** — agent receives "re-triage this" replies, runs targeted re-triage. Requires inbound email infra; far future.
6. **Dead-man's-switch** — agent emails you if it hasn't successfully run in N hours. Useful once you actually depend on it.
7. **Stage 2 — code-write + PR creation** — the next major plan, after one week of Stage 1 watcher data validates the assessments are useful.
