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

- **Manifest** — note the `project` slug, `repos[]`, and any `connectors:` block.
- **`claude mcp list`** — note which named servers are registered: `sentry`, `supabase`, `posthog`, `github`, `ga4-analytics` are the names we care about.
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

For each connector, evaluate based on the manifest + `claude mcp list`:

- **sentry** — `✓ wired` if `connectors.sentry.project` is set AND `claude mcp list` shows `sentry`. `⚠ partial` if only one is true (note which side is missing). `○ not configured` if neither.
- **supabase** — `✓ wired` if `connectors.supabase.project_ref` is set AND `claude mcp list` shows `supabase`. `⚠/○` analogous.
- **posthog** — `✓ wired` if `connectors.posthog.auto_detected: true` (or `project_id` set) AND `claude mcp list` shows `posthog`. `⚠/○` analogous.
- **github** — `✓ wired` if `connectors.github.auto_detected: true` AND `claude mcp list` shows `github`. `⚠/○` analogous.
- **ga4** — `✓ wired` if `connectors.ga4.property_id` AND `connectors.ga4.service_account_path` are set AND `claude mcp list` shows `ga4-analytics`. `⚠/○` analogous.

For "Notes" column on each row:
- ✓ wired: show the scoping value (e.g. `project=joygram-io-backend` for sentry, `project_ref=...` for supabase, blank or `project_id=...` for posthog).
- ⚠ partial: be specific about what's missing. Examples:
  - "manifest has project_ref but MCP not registered globally — run `/company-brain:setup` to register"
  - "MCP registered globally but no per-project scope — edit manifest or re-run setup"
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
