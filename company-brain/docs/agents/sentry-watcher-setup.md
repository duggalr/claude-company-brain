# Sentry watcher setup

The watcher is a launchd-driven agent that runs every 15 minutes, polls Sentry for new and escalating issues, and emails you a summary of fresh triages.

## Prerequisites

- Company Brain initialized in the target project (`/company-brain:setup`).
- Sentry connector wired (`connectors.sentry.project` in `manifest.yaml`).
- GitHub connector wired (used by the underlying triage agent).
- Working `claude` CLI on `$PATH` (interactive Claude Code already installed).

## Step 1 — Get a Resend API key

Resend handles email delivery. Free tier covers 100 emails/day, no credit card required.

1. Go to https://resend.com and sign up (or log into an existing account).
2. Visit https://resend.com/api-keys and create a key (starts with `re_...`).
3. The default sending domain is `onboarding@resend.dev` — fine for personal use. If you've verified your own domain, you can use that instead.

## Step 2 — Save secrets

```bash
mkdir -p ~/.company-brain
chmod 700 ~/.company-brain
cat > ~/.company-brain/secrets.env <<'EOF'
RESEND_API_KEY=re_xxxxxxxxxxxxx
NOTIFY_TO_EMAIL=you@example.com
NOTIFY_FROM_EMAIL='Company Brain <bot@yourdomain.com>'
EOF
chmod 600 ~/.company-brain/secrets.env
```

**Note:** single-quote any value containing `<`, `>`, spaces, or other shell-special characters. The wrapper script does `set -a; source secrets.env; set +a`, which means values are parsed by bash — unquoted special characters cause syntax errors. Display-name email addresses like `Company Brain <bot@yourdomain.com>` MUST be quoted.

The wrapper script reads this on every run; it never goes into any repo.

## Step 3 — Install the agent

In a Claude Code session inside your project (e.g., joygram):

```text
/company-brain:agent-install sentry-watcher
```

That's it. The slash command:
1. Copies the agent's YAML from the plugin's catalog to `.company-brain/agents/sentry-watcher.yaml`.
2. Generates a launchd plist at `~/Library/LaunchAgents/com.companybrain.sentry-watcher.<project-slug>.plist`.
3. `launchctl load` the plist (which fires the first run immediately due to `RunAtLoad: true`).
4. Confirms with the next-run timing.

## Step 4 — Verify

```text
/company-brain:agent-status sentry-watcher
```

Shows: state (running), schedule, last run, recent stdout/stderr, and the most recent JSON summary.

If the first run found new issues, you'll get an email at `NOTIFY_TO_EMAIL` within ~30 seconds.

## Step 5 — Day-to-day controls

```text
/company-brain:agent-list                   # see all installed agents
/company-brain:agent-pause sentry-watcher   # temporarily disable
/company-brain:agent-resume sentry-watcher  # re-enable
/company-brain:agent-test sentry-watcher    # run once in foreground (no email)
/company-brain:agent-uninstall sentry-watcher  # stop and remove
```

## Troubleshooting

- **No email arrives but the watcher ran successfully.** Check `RESEND_API_KEY` and `NOTIFY_TO_EMAIL` in `secrets.env`. Visit https://resend.com/emails for delivery status.
- **`agent-status` shows logs with "claude: command not found".** The plist runs in a minimal shell environment without your usual `$PATH`. You can edit the plist to add an `EnvironmentVariables` block, or symlink `claude` into `/usr/local/bin`.
- **Watcher consistently triages the same issue every run.** State file at `.company-brain/agent-state/sentry-watcher.json` may be corrupted. Delete it (next run rebuilds from scratch).
- **Resend rate limit.** Free tier is 100/day. Hits visible in Resend's dashboard.
- **Plugin path changed (you moved or updated the plugin).** Run `/company-brain:agent-install sentry-watcher` again — it regenerates the plist with the current path.

## Limitations (Stage 1)

- Read-only — no PRs, no code changes.
- Email-only — no push notifications.
- Polling-based, latency up to 15 min.
- One agent install per project. (You can install the same agent in multiple projects; each gets its own plist via the project-slug suffix.)
- First run after install can be noisy — populates state from scratch and may triage up to 5 currently-unresolved issues at once.
