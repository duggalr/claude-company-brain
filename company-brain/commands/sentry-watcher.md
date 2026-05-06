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
