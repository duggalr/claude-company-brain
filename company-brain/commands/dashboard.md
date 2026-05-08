---
description: Show or refresh the Company Brain dashboard for this project. /dashboard reads the cache (fast, no MCP calls). /dashboard --refresh re-queries every enabled query in dashboard-config.yaml; if no config exists yet, walks you through a setup conversation. /dashboard --refresh <id-or-connector> selectively refreshes one query or all queries on one connector.
disable-model-invocation: true
argument-hint: "[--refresh] [<query-id-or-connector>]"
---

You are running the Company Brain dashboard command.

## Step 0 — Determine mode

Look at what the user typed after `/company-brain:dashboard`. Read all the args the user passed (Claude Code passes them through as part of the slash invocation).

- If the args include `--refresh` AND no other non-flag token follows it → **REFRESH ALL** (Step C below).
- If the args include `--refresh` AND a non-flag token follows it (e.g. `--refresh sentry` or `--refresh sentry_unresolved`) → **SELECTIVE REFRESH** (Step D below). Treat the second token as the target.
- Otherwise (args empty or no `--refresh`) → **READ** (Step B below).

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

### C3. Execute every query in the config

For each query in the config:

**If `disabled === true`:** do NOT call any MCP. Build a `CachedQuery` with `status: "skipped"`, `data: null`, `digest_line: null`, `inline_block: null`, and `error: "disabled in config"`. Skip to the next query.

**Otherwise:**

1. Confirm the connector is wired by checking the manifest has the corresponding `connectors.<name>` block. If not, mark this query as `status: "skipped"` with `error: "connector <name> not wired"` — do not call the MCP.
2. Otherwise, call the appropriate MCP using the query's `description` as your instruction. **Read the MCP name from the manifest's `connectors.<id>.mcp_name` field for the connector** (defaults below if absent). Different connectors have different MCP tool names:
   - `sentry` → `@<manifest.connectors.sentry.mcp_name ?? "sentry">` MCP (default: `@sentry`)
   - `supabase` → `@<manifest.connectors.supabase.mcp_name ?? "supabase">` MCP (default: `@supabase`; per-project: `@supabase-<project-slug>`)
   - `posthog` → `@<manifest.connectors.posthog.mcp_name ?? "posthog">` MCP (default: `@posthog`)
   - `github` → `@<manifest.connectors.github.mcp_name ?? "github">` MCP (default: `@github`)
   - `ga4` → `@<manifest.connectors.ga4.mcp_name ?? "ga4-analytics">` MCP (default: `@ga4-analytics`; per-project: `@ga4-<project-slug>`)
   
   For example, if the manifest has `connectors.supabase.mcp_name: supabase-joygram`, queries on the supabase connector go through `@supabase-joygram`, NOT `@supabase`.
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

The user passed a target token (e.g. `sentry` or `sentry_unresolved`) after `--refresh`. Read the existing config (Step A already did this).

If `NO_CONFIG`, tell the user *"No dashboard config yet — run `/company-brain:dashboard --refresh` (no target) to set one up first."* and stop.

Match the target:
- If any query in the config has `id` matching the target: refresh just that query.
- Else if any query has `connector` matching the target: refresh all queries with that connector.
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
