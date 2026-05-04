---
description: Initialize Company Brain for the current project — scans the repo, runs configured connectors, and writes detected facts to .company-brain/facts.sqlite.
disable-model-invocation: true
---

Run the init script from the user's current project directory using the Bash tool. The script writes to the project's `.company-brain/` directory and prints a markdown summary to stdout.

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

After running:

1. Show the markdown summary that was printed exactly as it appeared.

2. Tell the user that each fact listed is **unconfirmed** and will be confirmed in Phase 3 via the `/review` command. For now, just acknowledge what was detected.

3. **Connector follow-ups.** Inspect the summary for a "Connectors:" section. For any connector marked as detected without a project slug — for example, "sentry: detected — please add `connectors.sentry.project`" — ask the user a single question to provide the missing scope:
   - For Sentry: ask "What's the Sentry project slug for this project? (e.g. `ai-birthday-frontend`)"
   - When the user answers, edit `.company-brain/manifest.yaml` directly using the Edit tool to add `project: <their-slug>` under the corresponding `connectors.<name>` block.
   - After editing, re-run the init script (same command above) so the `active_integrations` fact gets emitted. Show the updated summary.

4. If a new `.company-brain/facts.sqlite` was created, suggest adding `.company-brain/` to the project's `.gitignore` (don't do it automatically).

If the script exits non-zero or prints an error, show the full error and stop. Do not retry.
