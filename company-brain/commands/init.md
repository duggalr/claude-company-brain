---
description: Run Company Brain init for this project — scans repos, writes manifest, refreshes facts. Non-interactive — use /company-brain:setup for first-time setup or to wire connectors.
disable-model-invocation: true
---

Run the init script:

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

Show the markdown summary verbatim.

After showing the summary:

- If this looks like a first-time run (no `connectors:` section in the summary, or there's a `Connectors detected:` block hinting at unconfigured Sentry/etc.), tell the user: *"Run `/company-brain:setup` to walk through connector configuration interactively. This command (`init`) only refreshes existing brain state."*
- Otherwise just acknowledge the refresh.

If the script fails, show the full error and stop.
