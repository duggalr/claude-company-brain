---
description: List all Company Brain agents installed in this project, plus available pre-built agents from the catalog. Shows running/paused/error state and last/next run times. Read-only.
disable-model-invocation: true
---

You are listing Company Brain agents for this project.

## Step 1 — Verify brain exists

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* and stop.

## Step 2 — Gather state

Run all in parallel via Bash:

```bash
ls -1 "$PWD/.company-brain/agents/" 2>/dev/null || true
ls -1 "${CLAUDE_PLUGIN_ROOT}/agents/" 2>/dev/null || true
launchctl list | grep "com\.companybrain\." || true
```

Parse:
- The first ls gives installed agent YAML filenames in the project (one per agent, e.g. `sentry-watcher.yaml`).
- The second gives catalog YAML filenames from the plugin's built-in agents.
- The launchctl output shows which agents are currently loaded. Format: `<PID>  <exit-code>  <label>`. PID column is `-` if loaded but not currently running; numeric if executing.

For each installed agent (from the first ls), use the Read tool to read `$PWD/.company-brain/agents/<id>.yaml` so you can inspect the `disabled` field.

## Step 3 — Determine project slug

`<project-slug>` = basename of `$PWD`.

## Step 4 — Render the report

Use this exact structure:

```
## Agents in <project-slug>

  <agent-id>    <state>     last: <timestamp>    next: <timestamp>
  ...

Available pre-built agents (from catalog):
  <id>    not installed     run /company-brain:agent-install <id> to add
```

State values:
- `✓ running` — installed, plist loaded (launchctl shows `com.companybrain.<id>.<slug>`), `disabled: false` or absent in YAML
- `⏸ paused` — installed, plist NOT loaded (launchctl absent), AND `disabled: true` in YAML
- `⚠ error` — installed, plist absent BUT YAML doesn't have `disabled: true`, OR the YAML is malformed
- `○ not installed` — appears in catalog but not in `.company-brain/agents/`

For "last" and "next" timestamps:
- "last": parse the most recent line from `~/.company-brain-logs/<id>-<slug>.out` if the file exists. If empty or missing, "never".
- "next": for interval schedules, "in <N>m" where N is computed from the schedule's seconds and the launchctl-recorded last invocation if visible (or just "≤ <N>m" using the schedule's seconds as a ceiling). For paused, "—".

(The exact computation of "next" is best-effort. If you can't compute precisely, fall back to the agent's interval: e.g. "every 15m".)

## Step 5 — Empty states

If `.company-brain/agents/` is empty AND the catalog is empty:
```
No agents installed. The plugin's catalog is empty.
```

If `.company-brain/agents/` is empty but the catalog has entries:
```
No agents installed yet. Available pre-built agents:
  sentry-watcher    run /company-brain:agent-install sentry-watcher to add
```

If installed list has entries but catalog list adds nothing new (i.e., all catalog entries are already installed): skip the "Available pre-built agents" section entirely.
