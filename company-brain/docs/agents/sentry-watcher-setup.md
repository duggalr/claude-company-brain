# Sentry watcher setup

The watcher is a `launchd` daemon that runs every 15 minutes, polls Sentry for new or escalating issues in a configured project, and emails you a summary of fresh triages.

## Prerequisites

- Company Brain initialized in the target project (`/company-brain:setup`).
- Sentry connector wired (`connectors.sentry.project` in `manifest.yaml`).
- GitHub connector wired (used by the underlying triage agent).
- Working `claude` CLI on `$PATH` (interactive Claude Code already installed).

## Step 1 — Get a Resend API key

Resend handles email delivery. Free tier covers 100 emails/day, no credit card required.

1. Go to https://resend.com and sign up.
2. Visit https://resend.com/api-keys and create a key.
3. Copy the key (starts with `re_...`).

The default sending domain is `onboarding@resend.dev` — fine for personal use. You can verify your own domain later if you want emails to come from `you@yourdomain.com`.

## Step 2 — Save secrets

Create `~/.company-brain/secrets.env`:

```bash
mkdir -p ~/.company-brain
chmod 700 ~/.company-brain
cat > ~/.company-brain/secrets.env <<'EOF'
RESEND_API_KEY=re_xxxxxxxxxxxxx
NOTIFY_TO_EMAIL=you@example.com
NOTIFY_FROM_EMAIL=onboarding@resend.dev
EOF
chmod 600 ~/.company-brain/secrets.env
```

The file is loaded by the watcher's wrapper script; it never goes into any repo.

## Step 3 — Install the launchd plist

For each project you want to watch, install one plist:

```bash
mkdir -p ~/.company-brain-logs
mkdir -p ~/Library/LaunchAgents

# Example: watch joygram. Adjust the slug, project path, and plugin path.
PLUGIN_PATH="/absolute/path/to/company-brain"   # the plugin source dir
PROJECT_PATH="/absolute/path/to/joygram"
PROJECT_SLUG="joygram"

cat > ~/Library/LaunchAgents/com.companybrain.sentry-watcher.${PROJECT_SLUG}.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.companybrain.sentry-watcher.${PROJECT_SLUG}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PLUGIN_PATH}/scripts/sentry-watcher.sh</string>
    <string>${PROJECT_PATH}</string>
  </array>
  <key>StartInterval</key>
  <integer>900</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${HOME}/.company-brain-logs/sentry-watcher-${PROJECT_SLUG}.out</string>
  <key>StandardErrorPath</key>
  <string>${HOME}/.company-brain-logs/sentry-watcher-${PROJECT_SLUG}.err</string>
</dict>
</plist>
EOF

launchctl load ~/Library/LaunchAgents/com.companybrain.sentry-watcher.${PROJECT_SLUG}.plist
```

## Step 4 — Verify

The plist has `RunAtLoad true`, so the first run fires immediately on `launchctl load`. Within ~30 seconds:

- `~/.company-brain-logs/sentry-watcher-<slug>.out` should have the watcher's stdout.
- `~/.company-brain-logs/sentry-watcher-<slug>.err` should be empty (or contain claude/notify-email logs, not errors).

If the run found new issues, you'll get an email at `NOTIFY_TO_EMAIL` within a minute.

If the first run found 0 new issues (which is unlikely — the state file starts empty so the FIRST run records all currently-unresolved issues as "new" but capped at 5 per the watcher's rate limit), you'll get an email summarizing up to 5 currently-unresolved top issues. After that, the state file is populated and subsequent runs only fire on real new/escalating issues.

> **Tip:** to avoid getting spammed on the first run, manually invoke the watcher once with a clean state file before installing the plist. That populates state without triaging, and subsequent runs fire only on genuine deltas. (TODO: add a `--initial-sync` mode in v1.1.)

## Step 5 — To uninstall

```bash
launchctl unload ~/Library/LaunchAgents/com.companybrain.sentry-watcher.<slug>.plist
rm ~/Library/LaunchAgents/com.companybrain.sentry-watcher.<slug>.plist
```

State file at `<project>/.company-brain/agent-state/sentry-watcher.json` is preserved so you can re-enable later without re-triaging.

## Troubleshooting

- **No email arrives, but `.out` log shows watcher ran successfully.** Check `RESEND_API_KEY` and `NOTIFY_TO_EMAIL` in `secrets.env`. Then check Resend's dashboard at https://resend.com/emails for the actual delivery status.
- **`.err` log says "claude: command not found".** The plist runs in a minimal shell environment without your usual `$PATH`. Edit the plist to add an `EnvironmentVariables` block with `PATH` set to your interactive shell's `$PATH`.
- **Watcher consistently triages the same issue every run.** State file may be corrupted. Inspect `<project>/.company-brain/agent-state/sentry-watcher.json` — should be valid JSON. If not, delete it (next run rebuilds from scratch).
- **Resend rate limit.** Free tier is 100/day. If you hit it, the email script will fail; check Resend's dashboard for the limit reset.

## Limitations (Stage 1)

- Read-only — no PRs, no code changes.
- Email-only — no push notifications. Stage 2 may add Pushover or ntfy.
- Polling-based, not webhook-driven. Latency: up to 15 min.
- One plist per project. No multi-project orchestration.
- First run after install can be noisy (triages up to 5 currently-unresolved issues at once). See Step 4's tip.
