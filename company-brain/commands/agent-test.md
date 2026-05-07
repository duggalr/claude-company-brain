---
description: Run a Company Brain agent's prompt once in your current session, in the foreground. Useful for smoke-testing the prompt before installing as a daemon, or after editing the agent YAML. Does NOT install the agent — just runs its prompt.
disable-model-invocation: true
argument-hint: "<agent-id>"
---

You are running a Company Brain agent's prompt for testing.

## Step 1 — Identify

Argument is the agent id. If empty, ask.

## Step 2 — Find the agent YAML

Look in both places (project first):

```bash
test -f "$PWD/.company-brain/agents/<id>.yaml" && echo "PROJECT"
test -f "${CLAUDE_PLUGIN_ROOT}/agents/<id>.yaml" && echo "CATALOG"
```

If neither has it, tell user *"Agent `<id>` not found in project or catalog. Run /company-brain:agent-list to see what's available."* Stop.

If only the catalog has it, tell user *"`<id>` is in the catalog but not installed. You can /agent-test it without installing — the test runs the prompt in your session, no daemon. Continuing..."*

## Step 3 — Read the prompt

Use the Read tool to read the YAML (whichever location you found it in). Extract the `prompt` field.

## Step 4 — Run the prompt in this session

Two cases:

**If the prompt starts with `/`** (i.e., it's a slash command): execute that slash command directly. For example, if `prompt: /company-brain:sentry-watcher`, you'll execute `/company-brain:sentry-watcher` (which means: read its body and follow the instructions).

**If the prompt is free-form text**: follow the prompt's instructions directly. Treat the prompt body as your task for the rest of this session.

## Step 5 — Disclaimer (after running)

After the prompt completes, tell the user:

```
Test run complete. Note: this ran in your interactive session, not as a daemon.
- Any state file mutations (e.g. .company-brain/agent-state/<id>.json) ARE persisted.
- Any proposal files written ARE persisted.
- No email was sent (the daemon's wrapper sends email; foreground test bypasses it).

To wire up scheduled runs + email: /company-brain:agent-install <id>
```
