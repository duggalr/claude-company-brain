---
description: Pause a Company Brain agent without uninstalling it. Stops the daemon and marks the agent as disabled in its YAML. Use /company-brain:agent-resume to re-enable.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are pausing a Company Brain agent.

## Step 1 — Identify

Argument is the agent id. If empty, ask.

## Step 2 — Verify it's installed

```bash
test -f "$PWD/.company-brain/agents/<id>.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user the agent isn't installed. Stop.

## Step 3 — Determine slug + label

`<project-slug>` = basename of `$PWD`.
`<label>` = `com.companybrain.<id>.<project-slug>`.

## Step 4 — Unload the daemon

```bash
launchctl unload "$HOME/Library/LaunchAgents/<label>.plist" 2>&1 || true
```

(Use `|| true` because we want pause to be idempotent.)

## Step 5 — Mark as disabled in the YAML

Use the Read tool to read `$PWD/.company-brain/agents/<id>.yaml`. Set or add `disabled: true` in the YAML body. Use the Write tool to write the updated YAML back. Preserve all other fields and ordering as faithfully as possible.

## Step 6 — Report

```
⏸ Paused <id> for <project-slug>

  Daemon stopped, YAML marked disabled: true.
  Plist preserved at ~/Library/LaunchAgents/<label>.plist.
  State + proposals + logs preserved.

To resume: /company-brain:agent-resume <id>
```
