---
description: Resume a paused Company Brain agent. Clears the disabled flag in the YAML and restarts the daemon.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are resuming a paused Company Brain agent.

## Step 1 — Identify

Argument is the agent id. If empty, ask.

## Step 2 — Verify

```bash
test -f "$PWD/.company-brain/agents/<id>.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user the agent isn't installed. Stop.

## Step 3 — Determine slug + label

`<project-slug>` = basename of `$PWD`.
`<label>` = `com.companybrain.<id>.<project-slug>`.

## Step 4 — Verify the plist still exists

```bash
test -f "$HOME/Library/LaunchAgents/<label>.plist" && echo "YES" || echo "NO"
```

If `NO`, tell user *"The plist for `<id>` is missing — likely it was uninstalled, not paused. Run /company-brain:agent-install <id> to reinstall."* Stop.

## Step 5 — Clear disabled flag in the YAML

Use the Read tool to read `$PWD/.company-brain/agents/<id>.yaml`. Set `disabled: false` (or remove the field — both are equivalent semantically). Use the Write tool to save.

## Step 6 — Load the daemon

```bash
launchctl load "$HOME/Library/LaunchAgents/<label>.plist"
```

## Step 7 — Verify

```bash
launchctl list | grep "<label>" || echo "not_loaded"
```

If `not_loaded`, surface the error and stop.

## Step 8 — Report

```
✓ Resumed <id> for <project-slug>

  Daemon started. Schedule: every <seconds>s (next run in <seconds>s due to RunAtLoad).

Run /company-brain:agent-status <id> to monitor.
```
