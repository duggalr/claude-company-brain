---
description: Initialize Company Brain for the current project — scans the repo, runs configured connectors, and writes detected facts to .company-brain/facts.sqlite.
disable-model-invocation: true
---

Run the init script from the user's current project directory using the Bash tool. The script writes to the project's `.company-brain/` directory and prints a markdown summary to stdout.

```bash
npx tsx /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain/scripts/init.ts "$PWD"
```

After running:
1. Show the markdown summary that was printed exactly as it appeared.
2. Tell the user that each fact listed is **unconfirmed** and will be confirmed in Phase 3 via the `/review` command. For now, just acknowledge what was detected.
3. If a new `.company-brain/facts.sqlite` was created, suggest adding `.company-brain/` to the project's `.gitignore` (don't do it automatically).

If the script exits non-zero or prints an error, show the full error and stop. Do not retry.
