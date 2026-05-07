# Company Brain — Sentry Triage Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Add a `/company-brain:triage-sentry` slash command that walks Claude through triaging the top unresolved Sentry errors for the current project. For each error, the agent forms a hypothesis (likely cause + evidence), recommends an action, and writes a per-issue markdown file to `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`. Read-only — no external actions, just analysis.

**Architecture:** Pure prose runbook (slash command markdown body). Claude reads `manifest.yaml`, queries `@sentry` MCP for full issue details (stack trace, frequency, breadcrumbs), queries `@github` MCP for recent commits to relevant files, optionally reads `facts.sqlite` for related known facts, then drafts an analyst-flavored assessment per issue. Same architecture as `/dashboard --refresh` — no new TS, no new infrastructure.

**Tech Stack:** Same as before. No new dependencies. Slash command is markdown only.

**What this plan does NOT cover (deferred):**
- **Daemon** — scheduled triage with no human in the loop. v2 (after we're confident the agent's assessments are reliably useful).
- **Other connectors** — generalizing the agent pattern to PostHog regressions, GA4 drops, Supabase latency spikes. Same shape, different connectors. Future.
- **Action authority** — filing GitHub issues, commenting on Sentry, opening PRs. Read-only for v1.
- **Writing structured facts** — the agent could discover facts ("this error correlates with uploads >5MB") but writing them requires the `/review` UX (Phase 3, deferred). Reading existing facts only.

---

## File Structure

```
company-brain/
├── commands/
│   └── triage-sentry.md          # NEW
├── docs/
│   └── agents/
│       └── triage-sentry.md      # NEW — usage doc + sample output
└── README.md                     # MODIFY — add to slash command table, new "Proactive agents" section
```

Per-project output (each developer's machine):

```
<project-root>/.company-brain/
└── agent-proposals/
    └── sentry/
        └── 2026-05-06/
            ├── issue-12345.md
            ├── issue-12346.md
            └── ...
```

---

## Conventions

### Slash command behavior

```
/company-brain:triage-sentry                    triage top 3 unresolved Sentry issues
/company-brain:triage-sentry --top 5            triage top 5 unresolved
/company-brain:triage-sentry <sentry-issue-id>  triage one specific issue by id
```

If multiple issues are triaged, each gets its own file. If the same issue is re-triaged on the same day, the file is overwritten (running the agent twice gives you a fresh take, not a history).

### Triage assessment format

For each issue, write a markdown file to `.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/issue-<id>.md`:

```markdown
# <Issue title>

**Sentry issue:** #<id>
**First seen:** <date>
**Last seen:** <date> (<relative>)
**Events:** <count>
**Triaged by:** company-brain agent at <ISO timestamp>

## Hypothesis

<One-paragraph statement of what the agent thinks is happening, in plain language.>

## Evidence

- **Stack trace points at:** <file>:<line>
- **Recent commits to that file:** <sha> "<subject>" (<author>, <relative time>); add up to 3
- **Frequency pattern:** <e.g. "climbing — 50 events in last 24h vs 5 in week prior", or "stable — handful per day for past month">
- **Affected users:** <if available from Sentry — authenticated only? all? specific user agents?>
- **Related known facts:** <pulls from facts.sqlite if any match — otherwise "none">

## Suggested action

<Specific recommendation, e.g.:
  - "Revert commit <sha>" — when timing + scope point clearly at a regression
  - "Add null guard at <file>:<line>" — when the bug is obvious from the stack trace
  - "File a GitHub issue and assign to <area>" — when scope unclear, needs human triage
  - "Mark resolved in Sentry — old, no recurrence in 30+ days"
  - "Investigate further — <specific data needed>" — when confidence is low
>

## Confidence

<High | Medium | Low> — <one-sentence justification>
```

### Confidence guidance (the agent must be willing to be wrong)

The agent should commit to a position:

- **High** — multiple lines of evidence converge (timing + stack trace + scope of affected users all line up). Suggested action should be concrete.
- **Medium** — strong stack trace match but no smoking gun in recent commits, OR a clear recent commit but ambiguous symptoms. Suggested action may be "verify by doing X first."
- **Low** — speculative. State what additional info would shift confidence (e.g. "if this recurs after the next deploy, look at the upload path"). Suggested action should be "Watch for N more events" or "Investigate further" — never a code-change recommendation.

If confidence is genuinely Low, do NOT recommend a code change. State what's needed to raise it.

### Inline chat output

After writing the per-issue files, print a summary:

```
## Triage complete — <N> issues assessed

Files written:
  .company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md
  .company-brain/agent-proposals/sentry/2026-05-06/issue-12346.md

### Top-line hypotheses

  1. issue-12345 (High) — Likely regression from a3f2c1d. Suggest revert.
  2. issue-12346 (Medium) — Stack trace at upload/handler.ts:88 but no recent commits there. Suggest investigate breadcrumbs.

Read the full assessments in the files above, or paste an issue id back to discuss.
```

---

## Tasks

### Task 1: Slash command — `commands/triage-sentry.md`

**Files:**
- Create: `company-brain/commands/triage-sentry.md`

Single markdown file. No tests (slash command body is prose).

- [ ] **Step 1: Write `commands/triage-sentry.md` with the EXACT content below**

````markdown
---
description: Triage the top unresolved Sentry errors for this project. For each, drafts an analyst-flavored assessment (hypothesis, evidence, suggested action, confidence) and writes a per-issue markdown file to .company-brain/agent-proposals/sentry/<date>/issue-<id>.md. Read-only — no external actions. No args triages top 3; --top N triages top N; <id> triages one specific issue.
disable-model-invocation: true
argument-hint: "[--top <N> | <issue-id>]"
---

You are the Company Brain Sentry triage agent. Your job is to draft an **analyst-flavored** assessment for each of a small number of unresolved Sentry issues — hypothesis + evidence + suggested action + confidence. You are read-only. You write proposal files to disk and print a summary to chat. You do NOT file GitHub issues, comment on Sentry, or take any external action.

## Step 0 — Determine mode

Look at the args the user passed after `/company-brain:triage-sentry`.

- No args → **TOP-N mode** with N=3.
- `--top <N>` → **TOP-N mode** with N as specified (cap at 10).
- A single non-flag token that looks like a Sentry issue id (digits, possibly prefixed with `#`) → **SPECIFIC mode** with that issue id.
- Anything else → tell the user *"Unrecognized args. Usage: `/company-brain:triage-sentry`, `/company-brain:triage-sentry --top 5`, or `/company-brain:triage-sentry <issue-id>`."* and stop.

## Step 1 — Verify brain + Sentry connector

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* and stop.

```bash
cat "$PWD/.company-brain/manifest.yaml"
```

Look for a `connectors.sentry.project` block. If missing, tell user *"Sentry isn't wired in this project's brain. Run `/company-brain:connect sentry` first."* and stop.

Note the `connectors.sentry.project` value — you'll scope all Sentry queries to it.

## Step 2 — Load context

Run via Bash (in parallel where independent):

```bash
sqlite3 "$PWD/.company-brain/facts.sqlite" "SELECT entity, attribute, value FROM facts WHERE valid_to IS NULL;" 2>/dev/null || echo "no_facts"
```

Capture the current facts. You'll scan them later for any that match the file/function/area implicated by each issue.

## Step 3 — Pull Sentry issues

### TOP-N mode

Use the `@sentry` MCP. Query: list unresolved issues for the configured Sentry project, sorted by event count descending, limit N. For each, get: issue id, title, first seen, last seen, event count, affected user count if available.

### SPECIFIC mode

Use the `@sentry` MCP. Query: get the issue by id, scoped to the configured Sentry project.

If the issue id doesn't exist or returns an error, tell the user *"Sentry returned no issue with id `<id>` for project `<slug>`. Double-check the id."* and stop.

## Step 4 — For each issue, gather full details and triage

For each issue (whether 1 from SPECIFIC mode or N from TOP-N mode), do the following. Run **per-issue work in parallel** where the steps are independent (the Sentry detail fetch + the GitHub commit fetch can run concurrently per issue, and across issues).

### 4a. Pull full issue details from Sentry

Get for this issue:
- Full stack trace (top frame's file path + line number is what matters most)
- Recent breadcrumbs / events (the last 5–10 events with timestamps and any user/request context)
- Frequency pattern: events over the last 24h, 7d, 30d if available

### 4b. Pull recent commits to the implicated file from GitHub

Identify the file from the top stack frame (e.g. `frontend/src/upload/handler.ts:88`). Determine which repo this file belongs to using `manifest.repos[]` — match by directory prefix (e.g. `frontend/...` → repo with slug `frontend` or `<project>-frontend`). If it's not obvious, take the best guess and note the uncertainty in the Evidence section.

Use the `@github` MCP. Query: commits to that file path on the default branch in the last 7 days. Get up to 3, with sha, subject, author, and relative time.

### 4c. Scan facts for relevance

From the facts captured in Step 2, surface any whose `entity` or `attribute` mentions the file path, the function name visible in the stack trace, or the general area (e.g. "upload", "auth"). If none match, "none."

### 4d. Form the hypothesis

In plain language, state what you think is happening. Examples of well-formed hypotheses:

- *"Regression introduced by commit a3f2c1d (4h before first event). The new profile loader doesn't null-check `user.profile`; the old code defaulted it to `{}`."*
- *"Intermittent timeout fetching from Cloudflare R2 — pattern matches a known intermittent issue documented in the brain. Not new code."*
- *"Stack trace at `verify-card-password` and the password value being non-bcrypt suggest legacy users from before the bcrypt migration. Affects ~3 events over 4 days; likely a small data-migration cleanup."*

A hypothesis must say *what* you think is happening, not just describe symptoms. If you cannot form one, say so explicitly and rate Confidence Low.

### 4e. Determine confidence

Apply the rubric in the plan:

- **High** — multiple lines of evidence converge.
- **Medium** — partial evidence, but the leading explanation is much more plausible than alternatives.
- **Low** — speculative. State what would raise confidence.

If Low, the suggested action MUST be "Investigate further — <specific>" or "Watch for N more events", NEVER a code change.

### 4f. Decide on a suggested action

Concrete and specific. Examples:

- "Revert commit a3f2c1d. The profile loader rewrite needs a null guard before relanding."
- "Add `if (!user.profile) return null;` at `frontend/src/profile/load.ts:47`. One-line hotfix."
- "Mark resolved in Sentry — last event 47 days ago, no recurrence."
- "File a GitHub issue against the backend repo and assign to the upload area. Need someone with R2 context to investigate the timeout pattern."
- "Investigate further. The 3 events span 4 days with no clear trigger; gather one more occurrence with breadcrumbs before acting."

Do not say "consider X" or "you might want to Y" — be willing to recommend.

### 4g. Format the assessment as markdown

Build the file content per this template:

```markdown
# <Issue title>

**Sentry issue:** #<id>
**First seen:** <date>
**Last seen:** <date> (<relative>)
**Events:** <count>
**Triaged by:** company-brain agent at <ISO timestamp>

## Hypothesis

<your hypothesis from 4d>

## Evidence

- **Stack trace points at:** <file>:<line>
- **Recent commits to that file:** <sha> "<subject>" (<author>, <relative time>); list up to 3, or "none in last 7 days"
- **Frequency pattern:** <from 4a>
- **Affected users:** <from 4a, or "not available">
- **Related known facts:** <from 4c, or "none">

## Suggested action

<your suggested action from 4f>

## Confidence

<your confidence from 4e> — <one-sentence justification>
```

### 4h. Write the file to disk

Use the **Write tool** (never Bash) to create:

`$PWD/.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/issue-<id>.md`

Where `<YYYY-MM-DD>` is today's date (UTC). Create the directories implicitly via the Write tool (it handles intermediate dirs).

If a file already exists at that path, overwrite it (running the agent twice in a day refreshes the assessment).

## Step 5 — Print summary to chat

```
## Triage complete — <N> issues assessed

Files written:
  .company-brain/agent-proposals/sentry/<date>/issue-<id1>.md
  .company-brain/agent-proposals/sentry/<date>/issue-<id2>.md
  ...

### Top-line hypotheses

  1. issue-<id1> (<confidence>) — <one-line summary of hypothesis>. <one-line summary of suggested action>.
  2. issue-<id2> (<confidence>) — ...
  ...

Read the full assessments in the files above, or paste an issue id back to discuss.
```

## Errors

If the `@sentry` MCP fails entirely (auth issue, network, etc.), surface the error and stop. Do not write empty proposal files.

If a single issue's GitHub commit lookup fails (e.g. file path doesn't map cleanly to a repo), continue — note "could not determine repo for file path" in the Evidence section and lower confidence accordingly.

If `facts.sqlite` is missing or empty, that's fine — note "none" in Related known facts and proceed.
````

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/commands/triage-sentry.md
git commit -m "feat(plugin): /company-brain:triage-sentry — analyst-flavored Sentry triage agent"
```

---

### Task 2: Usage doc — `docs/agents/triage-sentry.md`

**Files:**
- Create: `company-brain/docs/agents/triage-sentry.md`

Documents the agent's purpose, how it's invoked, what it produces, and when NOT to trust it. New `docs/agents/` sibling to `docs/connectors/`.

- [ ] **Step 1: Write `docs/agents/triage-sentry.md`**

```markdown
# Sentry triage agent

A read-only Claude Code agent that drafts analyst-flavored assessments for unresolved Sentry errors in the current project.

## What it does

For each issue triaged, the agent:
1. Pulls full details from Sentry (stack trace, breadcrumbs, frequency).
2. Identifies the file from the top stack frame and pulls recent commits to it from GitHub.
3. Scans `facts.sqlite` for known facts that might be related.
4. Forms a hypothesis, suggests an action, and rates confidence (High / Medium / Low).
5. Writes a per-issue markdown file to `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`.
6. Prints a summary to the chat.

The agent does NOT file GitHub issues, comment on Sentry, or take any other external action.

## Prerequisites

- Company Brain initialized in the project (`/company-brain:setup`).
- Sentry connector wired (`connectors.sentry.project` in `manifest.yaml`).
- GitHub connector wired (used to look up recent commits).

## Invocation

```text
/company-brain:triage-sentry                    # triage top 3 unresolved
/company-brain:triage-sentry --top 5            # triage top 5 unresolved
/company-brain:triage-sentry <sentry-issue-id>  # triage one specific issue
```

## Sample output (file)

`.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md`:

```markdown
# TypeError: Cannot read 'profile' of null

**Sentry issue:** #12345
**First seen:** 2026-05-06 04:12 UTC
**Last seen:** 2026-05-06 09:47 UTC (2h ago)
**Events:** 142
**Triaged by:** company-brain agent at 2026-05-06T10:00:00Z

## Hypothesis

Regression from commit a3f2c1d ("refactor: rewrite profile loader") which landed
4 hours before the first event. The new code paths null-check `user` but not
`user.profile`, while the old code defaulted profile to `{}`. All 142 events are
from authenticated users.

## Evidence

- **Stack trace points at:** frontend/src/profile/load.ts:47
- **Recent commits to that file:** a3f2c1d "refactor: rewrite profile loader" (rahul, 4h ago)
- **Frequency pattern:** climbing — 142 events in last 6h, none prior
- **Affected users:** authenticated users only
- **Related known facts:** none

## Suggested action

Revert commit a3f2c1d. The rewrite needs a null guard at line 47 before relanding.

## Confidence

High — timing, stack trace, scope of affected users all line up; only one recent commit to that file.
```

## When NOT to trust it

The agent is most useful when it commits to a position. It is **wrong** sometimes. Specifically watch for:

- **Overconfidence on regression hypotheses** when the stack trace just happens to fall on a recently-touched file unrelated to the bug. Cross-check by reading the actual commit diff.
- **Confident-sounding hypotheses that explain only the most recent events** but ignore that the same error has been recurring for weeks. Check the "Frequency pattern" line.
- **Hypotheses that ignore the "Related known facts" line.** If the brain already documents this issue, the agent should reference it. If it doesn't, the assessment is missing context.

If the agent is wrong about a specific issue, edit the proposal file with the correct take — it's there for *you*, not for the agent. Future runs overwrite the file but you can grep history (the file is in your project's `.company-brain/`, which is per-developer state, not in the repo).

## Limitations (v1)

- Manual invocation only — no daemon yet (planned).
- Read-only — no Sentry/GitHub mutation (planned later, after trust is built).
- One agent at a time — running twice in parallel may collide on the same date directory.
- Doesn't call other agents — pure analysis loop, no chained handoff.
```

- [ ] **Step 2: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/docs/agents/triage-sentry.md
git commit -m "docs(agents): triage-sentry usage guide"
```

---

### Task 3: Update README

**Files:**
- Modify: `company-brain/README.md`

Add a row to the slash command table; add a "Proactive agents" section that introduces this as the first one.

- [ ] **Step 1: Update the slash command table**

Find the existing table that lists `/company-brain:setup`, `/company-brain:connect`, `/company-brain:init`, `/company-brain:status`, plus the dashboard commands. Add a new section ABOVE or BELOW the existing table called "Proactive agents" with a smaller table for agent commands (currently just one):

```markdown
### Proactive agents

| Command | Purpose | Modifies state? |
|---|---|---|
| `/company-brain:triage-sentry` | Drafts an analyst-flavored assessment for top unresolved Sentry errors. Writes per-issue markdown files to `.company-brain/agent-proposals/sentry/<date>/`. Read-only against external services. | Yes (writes proposal files) |

See [docs/agents/triage-sentry.md](docs/agents/triage-sentry.md) for details and sample output.
```

- [ ] **Step 2: Add a "Status" row**

In the existing Status table (Phase 1 / 1.5 / 2 / etc.), add:

```markdown
| Layer 3 Task 1 — Sentry triage agent (manual slash command) | ✅ shipped |
```

(Position it between the existing Phase 4 rows and the "next" rows.)

- [ ] **Step 3: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/README.md
git commit -m "docs(readme): add /triage-sentry to commands; track Layer 3 Task 1 shipped"
```

---

### Task 4: Manual e2e on joygram (user-driven)

**Files:** none modified.

The user runs the agent against the timeout error from the dashboard and verifies the output is useful.

- [ ] **Step 1: Reload plugins**

```text
/reload-plugins
```

- [ ] **Step 2: Run in joygram**

In a fresh Claude Code session in joygram:

```text
/company-brain:triage-sentry
```

Expected:
- Claude reads manifest, confirms Sentry is wired.
- Calls `@sentry` for top 3 unresolved.
- For each issue (in parallel where possible): pulls full details, identifies file, calls `@github` for recent commits, scans `facts.sqlite`, drafts assessment.
- Writes 3 files to `.company-brain/agent-proposals/sentry/2026-05-06/`.
- Prints summary to chat.

- [ ] **Step 3: Specifically check the `/generate-card-preview` timeout assessment**

Open the file for the BadRequestError timeout issue. Verify:
- Hypothesis is concrete (not "could be many things").
- Evidence section actually has the stack trace file/line.
- Recent commits section either lists relevant commits or says "none".
- Suggested action is actionable.
- Confidence is appropriate to the evidence.

- [ ] **Step 4: Try a specific issue id**

Pick one of the issue ids from the dashboard (e.g. the bcrypt password rejection one) and run:

```text
/company-brain:triage-sentry <id>
```

Verify only that one is triaged, file is written, summary shows just that one.

- [ ] **Step 5: Try `--top 5`**

```text
/company-brain:triage-sentry --top 5
```

Verify 5 files are written.

- [ ] **Step 6: Report findings**

- Was the triage accurate? (Did the hypotheses match what you actually believe is happening?)
- Was the confidence appropriate? (High where you'd expect High; Low where the evidence really is thin?)
- Was the suggested action actionable?
- Did the agent over- or under-rely on recent commits?
- Did the agent surface any related facts?
- Anything that broke (MCP errors, missing fields, weird formatting)?
- Time taken? Acceptable?

---

## Completion criteria

- `/company-brain:triage-sentry` runs to completion in joygram without errors.
- Top 3 unresolved Sentry issues each have a per-issue assessment file written under `.company-brain/agent-proposals/sentry/<date>/`.
- Each assessment contains all 5 sections (header metadata, Hypothesis, Evidence, Suggested action, Confidence).
- Inline chat output summarizes the run with file paths and top-line hypotheses.
- `--top N` and `<issue-id>` modes both work.
- Manual e2e validates the assessments are subjectively useful.

---

## Open questions for later

1. **Daemon** — wrap the same logic in a launchd job that runs every morning. Drops files in `agent-proposals/` for review at standup. Architecturally a thin wrapper around the same agent prompt.
2. **Cross-issue patterns** — the agent currently treats each issue independently. Future: detect "these 3 issues share commit X as a likely root cause; recommend addressing that one first."
3. **Action authority** — once you trust the assessments, opt-in to "agent files a GitHub issue tagged `triage:agent`" or similar. Defer until at least 10 manual triage runs have built confidence.
4. **Other connectors as analyst agents** — `/company-brain:triage-posthog` for conversion regressions, `/company-brain:triage-ga4` for traffic anomalies, `/company-brain:triage-supabase` for query latency spikes. Each is a clone of this command's structure with different inputs.
5. **Feedback loop** — let the user mark a proposal as "good", "bad", or "wrong-but-useful." Aggregate over time to improve the prompt. Manual for now.
6. **Linking proposals to facts** — when an assessment turns out to be correct, the user could promote it to a structured fact via `/review`. Closes the loop between observation and brain.
