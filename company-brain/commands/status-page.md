---
description: Generate an HTML snapshot of this project's Company Brain — connectors, dashboard, agents, recent proposals, PR history, facts. Writes to .company-brain/status.html and opens in your default browser. Read-only; re-run to refresh.
disable-model-invocation: true
---

You are generating the Company Brain status page for this project.

## Step 1 — Verify brain exists

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* Stop.

## Step 2 — Run the renderer script

```bash
npx tsx "${CLAUDE_PLUGIN_ROOT}/scripts/render-status.ts" "$PWD" --plugin-path "${CLAUDE_PLUGIN_ROOT}"
```

The script writes `$PWD/.company-brain/status.html` and prints the path on stdout.

If the script exits non-zero, surface the full error from stderr and stop. Common failure modes:
- Manifest is malformed → user should fix `.company-brain/manifest.yaml`
- `facts.sqlite` is missing or corrupted → user can delete it and re-run `/company-brain:init`
- Plugin path resolution fails → confirm the plugin was installed via `/plugin install`

## Step 3 — Open in browser (Mac)

```bash
open "$PWD/.company-brain/status.html"
```

If `open` fails (e.g., on Linux): tell user *"Couldn't auto-open. Open this file manually in your browser: <full path>"*. Don't error out — the file is still written and usable.

## Step 4 — Print summary

```
✓ Status page generated and opened.

Path: <full absolute path>
Re-run /company-brain:status-page anytime to refresh.

The page includes:
  - Connectors: wired / partial / not configured / roadmap
  - Dashboard: cached query results (expandable per query)
  - Agents: installed (state + last run) + available pre-builts
  - Recent proposals: agent triages from the last 7 days
  - Sentry auto-PRs: PR history per Sentry issue
  - Project facts: currently-valid structured facts

The page is a static HTML file in your project's .company-brain/ directory
(gitignored — stays on your machine, not in the repo).
```
