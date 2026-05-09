# MCP Scope Policy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move project-bound MCPs (Supabase, GA4) from `--scope user` to `--scope local` so each Claude Code session only loads MCPs relevant to its current project; account-bound MCPs (GitHub, Sentry, PostHog) stay at `--scope user`.

**Architecture:** All changes are documentation-driven. The `company-brain` plugin is markdown slash-commands; "implementation" means editing the `claude mcp add ...` invocations that the LLM runs during `/company-brain:setup` and `/company-brain:connect`. No TypeScript code changes; no manifest schema changes. The runtime effect comes from `claude mcp add --scope local` writing to `~/.claude.json` under `projects.<absolute-path>.mcpServers` instead of the top-level `mcpServers`.

**Tech Stack:** Markdown (plugin commands + connector docs), Bash (verification greps + cleanup commands), `claude mcp` CLI.

**Spec:** `docs/superpowers/specs/2026-05-09-mcp-scope-policy-design.md`

---

## File Map

**Plugin commands (drive the LLM during setup):**
- Modify: `company-brain/commands/setup.md` — Supabase + GA4 register/migrate blocks; Step 5 wrap-up wording
- Modify: `company-brain/commands/connect.md` — Step 5 wrap-up wording

**Connector documentation:**
- Modify: `company-brain/docs/connectors/supabase.md` — five `--scope user` example invocations
- Modify: `company-brain/docs/connectors/ga4.md` — three `--scope user` example invocations

**README:**
- Modify: `company-brain/README.md` — add a "Scope policy" subsection

**Cleanup commands (one-time, no file change):**
- Run from current shell: `claude mcp remove ...` for the four stale user-scope project-bound MCPs

**Re-onboarding (user-driven, in fresh Claude sessions outside this plan):**
- joygram, ai_educational_video_generation

---

## Task 1: Flip Supabase scope in setup.md

**Files:**
- Modify: `company-brain/commands/setup.md` (Step 3c.iii, lines 142–153)

- [ ] **Step 1: Verify the current state**

Run:

```bash
grep -n "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md | grep -E "supabase|line 14[6-9]|line 15[0-3]"
```

Expected: two lines, around 146 and 152, both registering `supabase-<project-slug>`.

Also confirm the broader Supabase block boundaries with:

```bash
sed -n '140,155p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: shows the MIGRATE branch (`claude mcp remove supabase` then `claude mcp add ... supabase-<project-slug>`) and the FRESH branch (just the `claude mcp add ...`), both with `--scope user`.

- [ ] **Step 2: Edit the MIGRATE branch**

In `company-brain/commands/setup.md`, replace this block:

````markdown
If MIGRATE mode (legacy `supabase` exists):

```bash
claude mcp remove supabase
claude mcp add --transport http --scope user --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```
````

with:

````markdown
If MIGRATE mode (legacy `supabase` exists):

```bash
claude mcp remove supabase
claude mcp add --transport http --scope local --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```
````

(Only `--scope user` → `--scope local`. Everything else identical.)

- [ ] **Step 3: Edit the FRESH branch**

In the same file, replace:

````markdown
If FRESH mode:

```bash
claude mcp add --transport http --scope user --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```
````

with:

````markdown
If FRESH mode:

```bash
claude mcp add --transport http --scope local --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```
````

- [ ] **Step 4: Verify Supabase block now uses local scope**

Run:

```bash
sed -n '140,155p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md | grep -c "scope local"
```

Expected: `2` (one MIGRATE, one FRESH).

```bash
sed -n '140,155p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md | grep -c "scope user"
```

Expected: `0`.

- [ ] **Step 5: Confirm Sentry/PostHog/GitHub still use user scope**

Run:

```bash
grep -n "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: lines around 67 (Sentry), 192 (PostHog), 250 (GitHub). NO Supabase or GA4 lines.

- [ ] **Step 6: Commit**

```bash
cd /Users/rahul/Documents/projects/ai_teams_testing
git add company-brain/commands/setup.md
git commit -m "$(cat <<'EOF'
fix(setup): Supabase MCP registers at --scope local, not user

Project-bound MCPs (URL contains a specific project_ref) only make
sense in the project they target. Local scope keeps them out of
unrelated projects' sessions while preserving credentials in the
machine-private ~/.claude.json.

See spec: docs/superpowers/specs/2026-05-09-mcp-scope-policy-design.md
EOF
)"
```

---

## Task 2: Flip GA4 scope in setup.md

**Files:**
- Modify: `company-brain/commands/setup.md` (Step 3d.ii, lines 333–350)

- [ ] **Step 1: Inspect the current GA4 block**

Run:

```bash
sed -n '331,353p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: shows MIGRATE branch (`claude mcp remove ga4-analytics` + `claude mcp add ga4-<project-slug> --scope user ...`) and FRESH branch (just the add), both with `--scope user`.

- [ ] **Step 2: Edit the MIGRATE branch**

Replace this block:

````markdown
If MIGRATE mode (legacy `ga4-analytics` exists):

```bash
claude mcp remove ga4-analytics
claude mcp add ga4-<project-slug> --scope user --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```
````

with:

````markdown
If MIGRATE mode (legacy `ga4-analytics` exists):

```bash
claude mcp remove ga4-analytics
claude mcp add ga4-<project-slug> --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```
````

- [ ] **Step 3: Edit the FRESH branch**

Replace:

````markdown
If FRESH mode:

```bash
claude mcp add ga4-<project-slug> --scope user --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```
````

with:

````markdown
If FRESH mode:

```bash
claude mcp add ga4-<project-slug> --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```
````

- [ ] **Step 4: Verify GA4 block now uses local scope**

Run:

```bash
sed -n '331,353p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md | grep -c "scope local"
```

Expected: `2`.

```bash
sed -n '331,353p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md | grep -c "scope user"
```

Expected: `0`.

- [ ] **Step 5: Verify the file-level scope distribution**

Run:

```bash
grep -nE "scope user|scope local" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: 4 `--scope local` lines (2 Supabase + 2 GA4) and 3 `--scope user` lines (Sentry around 67, PostHog around 192, GitHub around 250).

- [ ] **Step 6: Commit**

```bash
git add company-brain/commands/setup.md
git commit -m "$(cat <<'EOF'
fix(setup): GA4 MCP registers at --scope local, not user

Each GA4 MCP is hardcoded to a single GA4_PROPERTY_ID via env, so it
belongs to one project. Local scope keeps it isolated to that project's
Claude Code sessions.

See spec: docs/superpowers/specs/2026-05-09-mcp-scope-policy-design.md
EOF
)"
```

---

## Task 3: Update wrap-up wording in setup.md

**Files:**
- Modify: `company-brain/commands/setup.md` (Step 5, lines ~409–410)

- [ ] **Step 1: Find the line to change**

Run:

```bash
grep -n "User-scope MCPs added via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: one match around line 409.

- [ ] **Step 2: Reword to cover both user AND local scopes**

Replace:

```text
User-scope MCPs added via `claude mcp add` are only loaded at session boot,
so a fresh `claude` process is required. /reload-plugins is not enough.
```

with:

```text
MCPs registered via `claude mcp add` (at any scope — user or local) are only
loaded at session boot, so a fresh `claude` process is required.
/reload-plugins is not enough.
```

The behavioral statement is the same; the new wording avoids implying user-scope is the only option.

- [ ] **Step 3: Verify**

Run:

```bash
grep -n "User-scope MCPs added via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: no matches.

```bash
grep -n "MCPs registered via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/setup.md
```

Expected: one match in the Step 5 block.

- [ ] **Step 4: Commit**

```bash
git add company-brain/commands/setup.md
git commit -m "$(cat <<'EOF'
docs(setup): wrap-up explains both user and local scope require restart

Local-scope MCPs require the same session restart as user-scope MCPs to
load — both are stored in ~/.claude.json and read at session boot.
Reword so the message stays accurate now that Supabase/GA4 are local.
EOF
)"
```

---

## Task 4: Update wrap-up wording in connect.md

**Files:**
- Modify: `company-brain/commands/connect.md` (Step 5, lines 102–103)

- [ ] **Step 1: Find the line**

Run:

```bash
grep -n "User-scope MCPs added via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/connect.md
```

Expected: one match around line 102.

- [ ] **Step 2: Reword**

Replace:

```text
User-scope MCPs added via `claude mcp add` are only loaded at session boot,
so a fresh `claude` process is required. /reload-plugins is not enough.
```

with:

```text
MCPs registered via `claude mcp add` (at any scope — user or local) are only
loaded at session boot, so a fresh `claude` process is required.
/reload-plugins is not enough.
```

- [ ] **Step 3: Verify**

```bash
grep -c "User-scope MCPs added via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/connect.md
```

Expected: `0`.

```bash
grep -c "MCPs registered via" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/commands/connect.md
```

Expected: `1`.

- [ ] **Step 4: Commit**

```bash
git add company-brain/commands/connect.md
git commit -m "$(cat <<'EOF'
docs(connect): wrap-up explains both user and local scope require restart

Mirror the wording fix from setup.md so /company-brain:connect's final
block stays accurate for local-scope MCPs.
EOF
)"
```

---

## Task 5: Update docs/connectors/supabase.md examples

**Files:**
- Modify: `company-brain/docs/connectors/supabase.md` (lines 18, 52, 73, 104, 108)

- [ ] **Step 1: Inspect all `--scope user` lines in the file**

Run:

```bash
grep -n "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/supabase.md
```

Expected: five matches (lines 18, 52, 73, 104, 108).

Also read the surrounding context to confirm none of these are documenting *account-bound* usage:

```bash
sed -n '14,25p;48,80p;100,115p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/supabase.md
```

All five examples should be project-bound Supabase invocations (URL contains `project_ref=`).

- [ ] **Step 2: Replace all five occurrences**

Use the Edit tool with `replace_all: true` to swap `--scope user` for `--scope local` across this file. The string is unambiguous in this doc — every occurrence is a project-bound Supabase invocation.

- [ ] **Step 3: Verify**

```bash
grep -c "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/supabase.md
```

Expected: `0`.

```bash
grep -c "scope local" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/supabase.md
```

Expected: `5`.

- [ ] **Step 4: Skim for stale prose**

Read lines 22–32 and 60–66 of the file. Look for sentences like "user-scope MCPs added via..." that explain why a restart is needed; these statements are still accurate (local scope also requires restart) but feel free to soften any explicit "user scope" mention to "local scope" in the Supabase context.

If you find a paragraph that *only* makes sense for user scope (e.g. "stored in ~/.claude.json under `mcpServers` top-level"), update it to "stored in ~/.claude.json under `projects.<your-path>.mcpServers`". Otherwise leave the prose alone.

- [ ] **Step 5: Commit**

```bash
git add company-brain/docs/connectors/supabase.md
git commit -m "$(cat <<'EOF'
docs(supabase): examples use --scope local for project-bound MCP

Match the new scope policy: Supabase MCPs are project-bound and live at
local scope, not user scope. Examples updated for consistency with
setup.md and connect.md.
EOF
)"
```

---

## Task 6: Update docs/connectors/ga4.md examples

**Files:**
- Modify: `company-brain/docs/connectors/ga4.md` (lines 138, 183, 187)

- [ ] **Step 1: Inspect all `--scope user` lines**

```bash
grep -n "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/ga4.md
```

Expected: three matches (138, 183, 187).

```bash
sed -n '135,145p;180,195p' /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/ga4.md
```

Confirm each is a project-bound `claude mcp add ga4-...` invocation. The `ga4-prod` and `ga4-staging` examples (lines 183, 187) are the multi-environment example — both are still project-bound (each pinned to a specific GA4 property).

- [ ] **Step 2: Replace all three**

Use Edit with `replace_all: true` — every `--scope user` in this file is a project-bound GA4 invocation.

- [ ] **Step 3: Verify**

```bash
grep -c "scope user" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/ga4.md
```

Expected: `0`.

```bash
grep -c "scope local" /Users/rahul/Documents/projects/ai_teams_testing/company-brain/docs/connectors/ga4.md
```

Expected: `3`.

- [ ] **Step 4: Commit**

```bash
git add company-brain/docs/connectors/ga4.md
git commit -m "$(cat <<'EOF'
docs(ga4): examples use --scope local for project-bound MCP

GA4 MCPs are pinned to one property via env, so they're project-bound
and belong at local scope. Examples updated.
EOF
)"
```

---

## Task 7: Add scope-policy section to company-brain/README.md

**Files:**
- Modify: `company-brain/README.md` (insert after the Quickstart section)

- [ ] **Step 1: Find the insertion point**

Run:

```bash
grep -n "^### Proactive agents\|^## " /Users/rahul/Documents/projects/ai_teams_testing/company-brain/README.md | head -10
```

Look for the line *before* "### Proactive agents" — that's a good place to insert a new "### Scope policy" subsection at the same heading depth, so it sits between the slash-command set and the agents section.

If "### Proactive agents" is at line 71, insert the new section just before it.

- [ ] **Step 2: Insert the new section**

Insert this block immediately before the "### Proactive agents" line:

```markdown
### Scope policy for connectors

The plugin places each connector's MCP at the Claude Code scope that matches its actual binding:

| Connector | What's hardcoded in the MCP | Scope | Visible from |
|---|---|---|---|
| **Supabase** | `project_ref` in URL + PAT in header | `local` | only the project that owns it |
| **GA4** | `GA4_PROPERTY_ID` in env + service-account JSON path | `local` | only the project that owns it |
| **GitHub** | PAT only (URL is generic) | `user` | every Claude Code session |
| **Sentry** | Org slug in URL | `user` | every Claude Code session |
| **PostHog** | OAuth covers all account projects | `user` | every Claude Code session |

**Why:** project-bound MCPs (Supabase, GA4) cannot answer questions about projects they aren't pointed at, so registering them globally just clutters every session. Local scope writes them to `~/.claude.json` keyed by the project's absolute path — they only load when you `cd` into that project. Account-bound MCPs (GitHub, Sentry, PostHog) work everywhere with one auth, so they stay user-scope.

Both scopes store entries in `~/.claude.json` (machine-private, never committed). Both require a `claude` session restart to load — `claude mcp add` writes to the config but Claude Code only reads it at session boot.
```

- [ ] **Step 3: Verify the heading lands at the right level**

Run:

```bash
grep -n "^### " /Users/rahul/Documents/projects/ai_teams_testing/company-brain/README.md
```

Expected: a new `### Scope policy for connectors` line immediately before `### Proactive agents`.

- [ ] **Step 4: Commit**

```bash
git add company-brain/README.md
git commit -m "$(cat <<'EOF'
docs(readme): document scope policy for connectors

Explain which connectors are project-bound vs account-bound and why
they live at different Claude Code scopes. Closes the loop on the
recent --scope local migration.
EOF
)"
```

---

## Task 8: Wipe stale user-scope project-bound MCPs

**Files:** none (one-time CLI cleanup)

This task affects user state — destructive. Do not skip the inspection step.

- [ ] **Step 1: Inspect what's currently registered at user scope**

```bash
claude mcp list 2>&1 | grep -E "supabase-|ga4-"
```

Expected: at least these four, with `Connected` or similar status:

- `supabase-joygram`
- `ga4-joygram`
- `supabase-ai_educational_video_generation`
- `ga4-ai_educational_video_generation`

(There may be additional `supabase-*` or `ga4-*` entries if the user has onboarded more projects. The cleanup must remove ALL user-scope project-bound MCPs to enforce the new policy. List them out before proceeding.)

- [ ] **Step 2: Confirm intent before deletion**

Tell the user: *"I'm about to remove the following user-scope MCPs: \<list>. They will be re-created at local scope when you run `/company-brain:setup` in each project. The PATs and env paths are stored in `~/.claude.json` and will need to be re-entered during setup. OK to proceed?"*

Wait for explicit confirmation.

- [ ] **Step 3: Remove them**

For each `supabase-*` and `ga4-*` entry from Step 1, run:

```bash
claude mcp remove <name> -s user
```

For the four known entries:

```bash
claude mcp remove ga4-joygram -s user
claude mcp remove supabase-joygram -s user
claude mcp remove ga4-ai_educational_video_generation -s user
claude mcp remove supabase-ai_educational_video_generation -s user
```

- [ ] **Step 4: Verify cleanup**

```bash
claude mcp list 2>&1 | grep -E "supabase-|ga4-"
```

Expected: no output (zero matches).

```bash
claude mcp list 2>&1 | grep -E "^github|^sentry|^posthog"
```

Expected: still shows the user-scope account-bound MCPs — `github`, `sentry`, and/or `posthog`. These are NOT touched.

This task does not commit anything (no file changes). Move to Task 9.

---

## Task 9: Re-onboard joygram (Verification Checkpoints 1 + 2)

**Files:** none (user-driven verification in fresh Claude sessions)

This task cannot be performed by the implementing agent — `/company-brain:setup` is interactive and requires the user to paste credentials. Mark as complete only after the user reports success.

- [ ] **Step 1: User opens a fresh Claude session in joygram**

Tell the user:

```bash
cd ~/Documents/projects/joygram
claude
```

Then in that session: `/company-brain:setup` (or `/company-brain:connect supabase` followed by `/company-brain:connect ga4` if they only want to test those two).

- [ ] **Step 2: User completes the connector flow**

The plugin will prompt for the Supabase PAT and GA4 property/service-account path. The user pastes them and confirms. The fixed plugin code runs `claude mcp add ... --scope local`.

- [ ] **Step 3: User restarts Claude Code**

```text
/exit
claude
```

- [ ] **Step 4: Verify joygram session sees its MCPs**

In the joygram Claude session:

```bash
claude mcp list
```

Expected pass criteria:
- `supabase-joygram` shows ✓ Connected
- `ga4-joygram` shows ✓ Connected
- `github`, `sentry`, `posthog` still show (user-scope, unchanged)

- [ ] **Step 5: Verify isolation — joygram MCPs do NOT leak to home directory**

In a different terminal or after `cd ~`:

```bash
cd ~ && claude mcp list 2>&1 | grep -E "supabase-joygram|ga4-joygram"
```

Expected: no output. The joygram-named MCPs are invisible from outside the joygram project.

- [ ] **Step 6: Verify ~/.claude.json structure**

```bash
python3 -c "import json; d = json.load(open('/Users/rahul/.claude.json')); top = list(d.get('mcpServers', {}).keys()); proj = list(d.get('projects', {}).get('/Users/rahul/Documents/projects/joygram', {}).get('mcpServers', {}).keys()); print('TOP:', top); print('JOYGRAM:', proj)"
```

Expected:
- `TOP:` includes `github`, `sentry`, and/or `posthog` — but NOT `supabase-joygram` or `ga4-joygram`.
- `JOYGRAM:` includes `supabase-joygram` and `ga4-joygram`.

- [ ] **Step 7: User confirms checkpoint passes**

If all the above checks pass, this task is complete. If any fail, capture the failing output before troubleshooting.

---

## Task 10: Re-onboard ai_educational_video_generation (Verification Checkpoint 3)

**Files:** none (user-driven verification)

This is the cross-project isolation test — proves that Project A's MCPs don't leak into Project B's session.

- [ ] **Step 1: User opens a fresh Claude session in ai_educational_video_generation**

```bash
cd ~/Documents/projects/ai_educational_video_generation
claude
```

Then `/company-brain:setup` and complete the connector flow with this project's Supabase PAT + GA4 credentials.

- [ ] **Step 2: User restarts Claude Code**

```text
/exit
claude
```

- [ ] **Step 3: Verify this project's MCPs are present and isolated**

In the new session:

```bash
claude mcp list
```

Expected pass criteria:
- `supabase-ai_educational_video_generation` ✓ Connected
- `ga4-ai_educational_video_generation` ✓ Connected
- `github`, `sentry`, `posthog` (user-scope, present)
- **`supabase-joygram` is NOT in the list**
- **`ga4-joygram` is NOT in the list**

That last bullet is the critical isolation check — this is what was broken before the migration.

- [ ] **Step 4: Functional test — query GA4 from this project**

In the same Claude session, ask:

```text
What's our pageview count for the last 30 days?
```

Expected: Claude calls `mcp__ga4-ai_educational_video_generation__get_ga4_data` and returns this project's GA4 data. NOT joygram's.

If Claude tries to call `mcp__ga4-joygram__*`, the isolation is broken — capture that output before troubleshooting.

- [ ] **Step 5: Verify ~/.claude.json structure**

```bash
python3 -c "import json; d = json.load(open('/Users/rahul/.claude.json')); proj = list(d.get('projects', {}).get('/Users/rahul/Documents/projects/ai_educational_video_generation', {}).get('mcpServers', {}).keys()); print('AVG:', proj)"
```

Expected: `AVG:` includes `supabase-ai_educational_video_generation` and `ga4-ai_educational_video_generation`.

- [ ] **Step 6: User confirms all checkpoints pass**

If Step 3 shows isolation and Step 4 returns this project's data, the policy works end-to-end. The plan is complete.

---

## Self-review notes

- **Spec coverage:** every section of the spec maps to a task. Architecture → Tasks 1, 2 (code) + 3, 4 (wording) + 5, 6, 7 (docs). Migration → Task 8. Verification → Tasks 9, 10. Open question (path resolution from subdirectory) is exercised by Task 9 Step 6 / Task 10 Step 5 — the `python3` snippet checks the absolute project path key.
- **No placeholders:** every step has a concrete command, expected output, or exact text replacement. The "if you find a paragraph that only makes sense for user scope" guidance in Task 5 Step 4 is the closest to a judgment call but is bounded.
- **Type/name consistency:** scope name (`local`), MCP names (`supabase-<project-slug>`, `ga4-<project-slug>`), and file paths are consistent across tasks.
- **Tasks 9 and 10 require user action.** They cannot be batch-executed by an agent. Whichever execution mode runs the plan must pause and hand control back to Rahul for those tasks.
