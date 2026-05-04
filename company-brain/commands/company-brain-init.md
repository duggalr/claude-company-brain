---
description: Initialize Company Brain for the current project — scans the repo, runs configured connectors, and writes detected facts to .company-brain/facts.sqlite.
---

Run the following command from the current project directory and show the markdown summary it prints to stdout:

```bash
npx tsx <path-to-plugin>/company-brain/scripts/init.ts "$PWD"
```

After running:
1. Read the summary that was printed.
2. Tell the user: each fact listed is **unconfirmed**, and they will be confirmed in Phase 3 via the `/review` command. For now, just acknowledge what was detected.
3. If `.company-brain/facts.sqlite` did not exist before, mention that it has been created and gitignored automatically (the `.gitignore` for the plugin's working directory already covers it; in the user's project repo, they may want to add `.company-brain/` to its `.gitignore`).

If the script fails, surface the error and stop.
