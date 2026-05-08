---
description: Show the current state of Company Brain in this project — which connectors are wired, partially configured, not configured, or on the roadmap. Read-only.
disable-model-invocation: true
---

You are running the Company Brain "status" report. Your job is to give the user a concise, accurate picture of what this project's brain knows about and what it doesn't. **Read-only — do not modify any files or run `claude mcp add`/`claude mcp remove`.**

The output should help the user answer two questions:
1. *"What's already wired up in this project?"*
2. *"What can company-brain do that I haven't set up yet?"*

---

## Step 1 — Check for a brain

Run via Bash:

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

**If `NO`:** print this and stop:

```
## Company Brain — no brain in this directory

This directory does not have a Company Brain configured.

To create one, run:
  /company-brain:setup

What it does: detects repos, scans .env files for known connector signals,
walks you through configuring each connector interactively.

Currently supported connectors:
- sentry, supabase, posthog, github, ga4

Roadmap (not yet supported):
- notion, gmail, gcal, drive
```

**If `YES`,** continue.

---

## Step 2 — Gather state

Run all three in sequence:

```bash
cat "$PWD/.company-brain/manifest.yaml"
claude mcp list
sqlite3 "$PWD/.company-brain/facts.sqlite" "SELECT COUNT(*) AS total, SUM(CASE WHEN confirmed = 0 THEN 1 ELSE 0 END) AS unconfirmed FROM facts WHERE valid_to IS NULL;" 2>/dev/null || echo "sqlite3 not available"
```

Parse:

- **Manifest** — note the `project` slug, `repos[]`, and any `connectors:` block. For each configured connector, also note `connectors.<id>.mcp_name` if present (this is the per-project MCP name; falls back to a legacy default if absent — see Step 3 for defaults).
- **`claude mcp list`** — note which named servers are registered. For each connector, the relevant name is `connectors.<id>.mcp_name` from the manifest, or the legacy default if no `mcp_name` is set:
  - sentry → default `sentry`
  - supabase → default `supabase` (per-project: `supabase-<project-slug>`)
  - posthog → default `posthog`
  - github → default `github`
  - ga4 → default `ga4-analytics` (per-project: `ga4-<project-slug>`)
- **Fact count** — total currently-valid facts and how many are unconfirmed.

---

## Step 3 — Print the report

Use this exact structure:

```
## Company Brain — <project slug>

**Project root:** <absolute path>
**Repos in this brain:** <list of slugs, comma-separated>
**Facts:** <total> currently valid (<unconfirmed> unconfirmed)

### Connectors

| Connector | Status | Notes |
|---|---|---|
| sentry    | ✓ wired / ⚠ partial / ○ not configured | <one-line note> |
| supabase  | ... | ... |
| posthog   | ... | ... |
| github    | ... | ... |
| ga4       | ... | ... |

### Not yet supported (roadmap)

| Service | Description |
|---|---|
| notion  | Page / database access via Notion API |
| gmail   | Email reads, label-scoped queries |
| gcal    | Event / availability queries |
| drive   | Google Doc / Sheet content access |
```

### How to determine each connector's status

For each connector, evaluate based on the manifest + `claude mcp list`. **For each connector below, the "expected MCP name" is `connectors.<id>.mcp_name` from the manifest, defaulting to the legacy name if not set.**

- **sentry** — `✓ wired` if `connectors.sentry.project` is set AND `claude mcp list` shows the MCP named in `connectors.sentry.mcp_name` (default `sentry`). `⚠ partial` if only one is true (note which side is missing). `○ not configured` if neither.
- **supabase** — `✓ wired` if `connectors.supabase.project_ref` is set AND `claude mcp list` shows the MCP named in `connectors.supabase.mcp_name` (default `supabase`; per-project: `supabase-<project-slug>`). `⚠ partial` if only one is true. `○ not configured` if neither.
  - **Migration signal**: if manifest has `mcp_name: supabase-<slug>` but `claude mcp list` only shows the legacy `supabase` (and not the per-project name), surface as `⚠ partial — legacy MCP, needs migration. Re-run /company-brain:connect supabase to migrate.`
  - Conversely, if manifest does NOT have `mcp_name` but `claude mcp list` shows `supabase` (legacy install), surface as `⚠ partial — using legacy global MCP. Re-run /company-brain:connect supabase to migrate to per-project naming.`
- **posthog** — `✓ wired` if `connectors.posthog.auto_detected: true` (or `project_id` set) AND `claude mcp list` shows the MCP named in `connectors.posthog.mcp_name` (default `posthog`). PostHog typically uses the default name (single global MCP, no per-project naming needed). `⚠/○` analogous.
- **github** — `✓ wired` if `connectors.github.auto_detected: true` AND `claude mcp list` shows the MCP named in `connectors.github.mcp_name` (default `github`). GitHub MCP doesn't bake project at registration, so typically no migration is needed — the legacy `github` name is fine. `⚠/○` analogous.
- **ga4** — `✓ wired` if `connectors.ga4.property_id` AND `connectors.ga4.service_account_path` are set AND `claude mcp list` shows the MCP named in `connectors.ga4.mcp_name` (default `ga4-analytics`; per-project: `ga4-<project-slug>`). `⚠/○` analogous.
  - **Migration signal** (same pattern as Supabase): if manifest has `mcp_name: ga4-<slug>` but `claude mcp list` only shows the legacy `ga4-analytics`, surface as `⚠ partial — legacy MCP, needs migration to per-project naming. Re-run /company-brain:connect ga4 to migrate.`
  - Conversely, if manifest does NOT have `mcp_name` but `claude mcp list` shows `ga4-analytics` (legacy install), surface as `⚠ partial — using legacy global MCP. Re-run /company-brain:connect ga4 to migrate to per-project naming.`

For "Notes" column on each row:
- ✓ wired: show the scoping value AND the MCP name in use when it's a per-project name. Examples:
  - sentry: `project=joygram-io-backend`
  - supabase: `project_ref=abc123 · mcp=@supabase-joygram` (or just `project_ref=abc123` when using the legacy global name)
  - posthog: blank or `project_id=...` (default `@posthog`)
  - github: list of repos (default `@github`)
  - ga4: `property_id=12345 · mcp=@ga4-joygram` (or just `property_id=12345` for legacy `@ga4-analytics`)
- ⚠ partial: be specific about what's missing or mismatched. Examples:
  - "manifest has project_ref but MCP not registered globally — run `/company-brain:setup` to register"
  - "MCP registered globally but no per-project scope — edit manifest or re-run setup"
  - "manifest expects @supabase-joygram but only legacy @supabase is registered — re-run `/company-brain:connect supabase` to migrate"
  - "legacy @supabase registered but manifest has no mcp_name — re-run `/company-brain:connect supabase` to migrate to per-project naming"
- ○ not configured: brief reason. Examples:
  - "no signal in .env — run `/company-brain:setup` to opt in manually"
  - "needs Google Cloud setup first — see `docs/connectors/ga4.md` prerequisites"

---

## Step 4 — Wrap-up message

Tail the report with one of these, based on what you found:

**If all 5 supported are ✓ wired:**

> Everything is wired. Ask Claude things — the connectors and their scopes are in the SessionStart digest, so Claude will route queries to the right MCP automatically.

**If any are ⚠ partial:**

> Run `/company-brain:setup` to finish the partial connector(s) — it'll detect what's already done and only ask you about the missing pieces.

**If only ○ not configured connectors remain:**

> The wired connectors are good to use. To add more, run `/company-brain:setup` — it'll ask which ones you want to wire and walk through each.

If anything looks anomalous (MCP registered but no manifest entry, manifest entry without auto_detected on a connector that requires scope, etc.), call it out plainly under a "**Anomalies**" subsection. Don't fix anything — just surface for the user.
