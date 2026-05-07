---
description: Show detailed status for one Company Brain agent — last run, next run, recent log lines, recent JSON summary. Read-only. Pass the agent id as the argument.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are showing detailed status for one agent.

## Step 1 — Identify the agent

Look at what the user typed after `/company-brain:agent-status`. The argument should be an agent id (e.g. `sentry-watcher`). If empty, run the equivalent of `/company-brain:agent-list` to show installed agents and ask the user which one.

## Step 2 — Verify it's installed

```bash
test -f "$PWD/.company-brain/agents/<id>.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"Agent `<id>` is not installed in this project. Run `/company-brain:agent-list` to see installed agents and `/company-brain:agent-install <id>` to install one from the catalog."* and stop.

## Step 3 — Read agent YAML

Use the Read tool on `$PWD/.company-brain/agents/<id>.yaml`. Note:
- `disabled` flag (true / false / absent)
- `schedule.type` and either `seconds` or `expression`
- `budget_usd_per_run`
- `notify_via`
- `authority`

## Step 4 — Determine slug + check launchctl state

`<project-slug>` = basename of `$PWD`.

```bash
launchctl list | grep "com.companybrain.<id>.<project-slug>" || echo "not_loaded"
```

If `not_loaded`: state is "paused" (if YAML has `disabled: true`) or "uninstalled" (otherwise — but this command only runs if the YAML exists, so really "stopped without disable flag" = error).

If loaded: parse the line. PID `-` means loaded but not currently executing (typical between runs); numeric means it's currently running.

## Step 5 — Read recent logs

```bash
tail -n 20 "$HOME/.company-brain-logs/<id>-<project-slug>.out" 2>/dev/null || echo "(no stdout log yet)"
tail -n 20 "$HOME/.company-brain-logs/<id>-<project-slug>.err" 2>/dev/null || echo "(no stderr log yet)"
```

## Step 6 — Render the report

```
## Agent: <id>

State:        <running | paused | not loaded>
Schedule:     interval (every <N> seconds) | cron (<expression>)
Budget cap:   $<budget_usd_per_run> per run
Notify via:   <notify_via>
Authority:    <authority>

Last run:     <timestamp from most recent .out line> (or "never")
Next run:     <"in ~Ns" for interval | "—" if paused | "?" if uncomputable>

Recent stdout (last 20 lines):
<paste the .out tail>

Recent stderr (last 20 lines):
<paste the .err tail, or "(empty)">

Last JSON summary (if found):
<extract the most recent line from .out matching ^\{.*\}$>
<or print "(no JSON summary in recent log)" if not found>
```

## Errors

If the YAML is malformed (Read tool returns content but it doesn't parse), surface the parse error and tell the user the YAML at `.company-brain/agents/<id>.yaml` may need manual repair. Do not attempt to repair.
