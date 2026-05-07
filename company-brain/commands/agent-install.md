---
description: Install a Company Brain agent from the built-in catalog or a project-local YAML. Generates a launchd plist, copies the YAML if it's only in the catalog, and starts the daemon. Default schedule and config from the agent definition.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are installing a Company Brain agent.

## Step 1 — Identify the agent

Argument should be an agent id. If empty, run the equivalent of `/company-brain:agent-list` to show available + installed, then ask which to install.

## Step 2 — Verify brain + locate the YAML

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user to run `/company-brain:setup` first. Stop.

Check both locations:

```bash
test -f "$PWD/.company-brain/agents/<id>.yaml" && echo "PROJECT_HAS"
test -f "${CLAUDE_PLUGIN_ROOT}/agents/<id>.yaml" && echo "CATALOG_HAS"
```

- If `PROJECT_HAS`: use the project's existing YAML.
- Else if `CATALOG_HAS`: copy `${CLAUDE_PLUGIN_ROOT}/agents/<id>.yaml` to `$PWD/.company-brain/agents/<id>.yaml`. Use the Read tool to read the catalog YAML and the Write tool to write to the project. Tell user *"Copying `<id>` from the catalog to this project's agents dir."*
- Else: tell user *"`<id>` is not installed and not in the catalog. Run /company-brain:agent-list to see what's available."* Stop.

## Step 3 — Read the agent YAML and validate

Use the Read tool on `$PWD/.company-brain/agents/<id>.yaml`. Confirm it parses (you'll see id, description, prompt, schedule, etc.). If the schedule type is `cron`, tell the user *"`<id>` uses a cron schedule, which isn't supported in v1 of the lifecycle framework. Only interval schedules work for now. Edit the YAML to use `type: interval, seconds: N` and re-run install."* Stop.

## Step 4 — Check it's not already installed

Determine `<project-slug>` from the project path's basename (e.g. `/Users/rahul/projects/joygram` → `joygram`).

```bash
test -f "$HOME/Library/LaunchAgents/com.companybrain.<id>.<project-slug>.plist" && echo "EXISTS"
```

If `EXISTS`, tell user *"`<id>` is already installed for this project. Use /company-brain:agent-status to see its state, /agent-uninstall to remove, or /agent-pause to disable temporarily."* Stop.

## Step 5 — Copy the wrapper script to a TCC-safe location

macOS Sequoia+ blocks `launchd` from executing scripts under `~/Documents` (the TCC content protection). Since the plugin may live anywhere — including under `~/Documents` — the install command copies the wrapper script to `~/.company-brain/scripts/`, which is a plain dotfile dir not subject to TCC restrictions. Re-running `/agent-install` re-copies the wrapper, so plugin updates propagate.

For v1, the wrapper is hardcoded to `sentry-watcher.sh` (only one agent in the catalog). Stage 2 will generalize.

```bash
mkdir -p "$HOME/.company-brain/scripts"
cp "${CLAUDE_PLUGIN_ROOT}/scripts/sentry-watcher.sh" "$HOME/.company-brain/scripts/sentry-watcher.sh"
chmod +x "$HOME/.company-brain/scripts/sentry-watcher.sh"
```

Verify:

```bash
test -x "$HOME/.company-brain/scripts/sentry-watcher.sh" && echo "OK" || echo "FAIL"
```

If `FAIL`, surface the error and stop.

## Step 6 — Generate the plist

Use a Bash heredoc to write the plist directly. Substitute the values from the agent YAML:
- `<label>` = `com.companybrain.<id>.<project-slug>`
- `<wrapper-path>` = `$HOME/.company-brain/scripts/sentry-watcher.sh` (the copy made in Step 5)
- The `$PATH` interpolation in the EnvironmentVariables block captures the user's interactive shell PATH at install time. launchd's default PATH is too narrow for tools like `claude` and `npx` (which typically live under `~/.local/bin` or fnm/Homebrew paths). If the captured PATH ever decays (e.g., a fnm shim goes stale across reboots), re-run `/agent-install` to refresh.
- `<project-path>` = `$PWD`
- `<seconds>` = the agent YAML's `schedule.seconds` value
- `<out-path>` = `$HOME/.company-brain-logs/<id>-<project-slug>.out`
- `<err-path>` = `$HOME/.company-brain-logs/<id>-<project-slug>.err`

```bash
mkdir -p "$HOME/.company-brain-logs"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$HOME/Library/LaunchAgents/<label>.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string><label></string>
  <key>ProgramArguments</key>
  <array>
    <string><wrapper-path></string>
    <string><project-path></string>
  </array>
  <key>StartInterval</key>
  <integer><seconds></integer>
  <key>RunAtLoad</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$PATH</string>
  </dict>
  <key>StandardOutPath</key>
  <string><out-path></string>
  <key>StandardErrorPath</key>
  <string><err-path></string>
</dict>
</plist>
EOF
```

## Step 7 — Load it

```bash
launchctl load "$HOME/Library/LaunchAgents/<label>.plist"
```

## Step 8 — Verify

```bash
launchctl list | grep "<label>" || echo "not_loaded"
```

If `not_loaded`, surface the launchctl error and stop.

## Step 9 — Report

```
✓ Installed <id> for <project-slug>

  Plist:    ~/Library/LaunchAgents/<label>.plist
  Logs:     ~/.company-brain-logs/<id>-<project-slug>.{out,err}
  Schedule: every <seconds>s (next run in <seconds>s due to RunAtLoad: true)

If notify_via is "email", make sure ~/.company-brain/secrets.env has RESEND_API_KEY
and NOTIFY_TO_EMAIL set. See docs/agents/sentry-watcher-setup.md.

Run /company-brain:agent-status <id> to monitor.
```
