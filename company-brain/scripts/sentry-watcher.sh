#!/usr/bin/env bash
# sentry-watcher.sh — daemon wrapper.
# Invoked by launchd every ~15 min with the project path as $1.
# Loads secrets, runs the watcher slash command headlessly, pipes
# the JSON summary to notify-email.ts.

set -uo pipefail

PROJECT_PATH="${1:-}"
if [ -z "$PROJECT_PATH" ]; then
  echo "usage: $0 <absolute-project-path>" >&2
  exit 2
fi

if [ ! -d "$PROJECT_PATH" ]; then
  echo "sentry-watcher: project path does not exist: $PROJECT_PATH" >&2
  exit 2
fi

# Load secrets if present
SECRETS_FILE="$HOME/.company-brain/secrets.env"
if [ -f "$SECRETS_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$SECRETS_FILE"
  set +a
fi

# Resolve script's own dir so notify-email.ts is locatable
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Run the watcher slash command headlessly.
# --no-session-persistence: don't pollute the user's session list with daemon runs.
# --output-format text: we extract the JSON from the last line of stdout.
# Note (v1): no --max-budget-usd cap. On Pro/Max subscriptions the flag is a synthetic
# limit that doesn't reflect actual billing (subscription quota, not per-token). API-key
# users may want to add `--max-budget-usd <N>` here as a circuit breaker.
cd "$PROJECT_PATH"
WATCHER_OUTPUT=$(claude -p "/company-brain:sentry-watcher" \
  --no-session-persistence \
  --output-format text 2>&1)
WATCHER_EXIT=$?

if [ "$WATCHER_EXIT" -ne 0 ]; then
  echo "sentry-watcher: claude -p exited with $WATCHER_EXIT" >&2
  echo "$WATCHER_OUTPUT" >&2
  exit "$WATCHER_EXIT"
fi

# Extract the LAST JSON object from stdout (the slash command emits the summary
# as the final thing it prints — a single line).
SUMMARY_JSON=$(echo "$WATCHER_OUTPUT" | grep -Eo '^\{.*\}$' | tail -n 1)

if [ -z "$SUMMARY_JSON" ]; then
  echo "sentry-watcher: could not find JSON summary in claude output" >&2
  echo "$WATCHER_OUTPUT" >&2
  exit 1
fi

# Pipe to notify-email
echo "$SUMMARY_JSON" | npx tsx "$SCRIPT_DIR/notify-email.ts"
NOTIFY_EXIT=$?

if [ "$NOTIFY_EXIT" -ne 0 ]; then
  echo "sentry-watcher: notify-email exited with $NOTIFY_EXIT" >&2
fi

exit 0
