---
description: Uninstall a Company Brain agent. Stops the daemon, removes the launchd plist, and asks whether to delete the agent's YAML config. Logs and state files are preserved.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are uninstalling a Company Brain agent.

## Step 1 — Identify

Argument is the agent id. If empty, ask.

## Step 2 — Determine project slug + plist path

`<project-slug>` = basename of `$PWD`.
`<label>` = `com.companybrain.<id>.<project-slug>`.

## Step 3 — Verify it's installed

```bash
test -f "$HOME/Library/LaunchAgents/<label>.plist" && echo "YES" || echo "NO"
```

If `NO`, tell user *"`<id>` is not installed for this project."* Stop.

## Step 4 — Unload and remove plist

```bash
launchctl unload "$HOME/Library/LaunchAgents/<label>.plist" 2>&1 || true
rm "$HOME/Library/LaunchAgents/<label>.plist"
```

(Use `|| true` on unload because launchctl errors if the plist is already unloaded.)

## Step 5 — Ask about the YAML

The agent's YAML at `.company-brain/agents/<id>.yaml` may contain customizations (edited budget, schedule, etc.). Ask:

*"Do you also want to remove `.company-brain/agents/<id>.yaml`? (Type 'y' to delete, anything else to keep — keep is safer if you may reinstall.)"*

If user says yes (or 'y'), delete the YAML via Bash:
```bash
rm "$PWD/.company-brain/agents/<id>.yaml"
```

## Step 6 — Report

```
✓ Uninstalled <id> for <project-slug>

  Plist removed: ~/Library/LaunchAgents/<label>.plist
  YAML:          <kept | removed>
  State file:    .company-brain/agent-state/<id>.json (preserved)
  Proposals:     .company-brain/agent-proposals/ (preserved)
  Logs:          ~/.company-brain-logs/<id>-<project-slug>.{out,err} (preserved)

To reinstall: /company-brain:agent-install <id>
```
