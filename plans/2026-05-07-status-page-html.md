# Company Brain — Status Page HTML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Add `/company-brain:status-page` slash command that generates a self-contained HTML snapshot of the project's brain — connectors, dashboard, installed agents, recent agent proposals, PR history, and project facts — written to `<project>/.company-brain/status.html` and opened in the user's browser. Read-only (no JS / no fetch / no server). Re-run the slash command to refresh.

**Architecture:** Static HTML generator. The slash command invokes a TS script that reads all per-project state files, builds a typed `StatusData` shape, renders an HTML string, and writes to disk. Slash command then `open`s the file in the browser. Same visual style as `company-brain-design.html` / `strategy.html` / `roadmap.html` — cream background, sage green accents, Instrument Serif display + Newsreader body + JetBrains Mono code (loaded via Google Fonts CDN). All data is embedded inline at generation time; no runtime fetches.

**Tech Stack:** Node + TypeScript (existing). Uses `better-sqlite3` for facts.sqlite read (already a dep). No new dependencies.

**What this plan does NOT cover (deferred):**
- Live data via local HTTP server — defer until v2 if static-page friction emerges.
- Browser-side JS fetch / interactive controls — defer; user re-runs slash command instead.
- Linux / Windows browser-open support — Mac (`open`) only for v1.
- Charts / visualizations — text + tables for v1; chart library would require larger HTML surface.
- Editing dashboard config / installing agents from the page — the page is read-only by design.

---

## File Structure

```
company-brain/
├── commands/
│   └── status-page.md              # NEW — slash command
├── scripts/
│   └── render-status.ts             # NEW — CLI wrapper
├── src/
│   └── status-page/
│       ├── aggregate.ts             # NEW — reads state, builds StatusData
│       └── render.ts                # NEW — StatusData → HTML string
└── tests/
    └── status-page/
        ├── aggregate.test.ts        # NEW
        └── render.test.ts           # NEW
```

Per-project output:

```
<project>/.company-brain/status.html  # NEW — generated; gitignored via existing .company-brain/ exclusion
```

---

## Conventions

### `StatusData` shape (the data contract between aggregator and renderer)

```ts
export interface StatusData {
  project: {
    slug: string;
    rootPath: string;
    repos: { slug: string; remote: string | null }[];
    generatedAt: string;          // ISO
  };
  connectors: ConnectorStatus[];   // 5 supported + 4 roadmap, each tagged
  dashboard: DashboardStatus | null;  // null if no config exists
  agents: {
    installed: InstalledAgentStatus[];
    available: { id: string; description: string }[];  // catalog minus installed
    recentProposals: ProposalSummary[];                // last 7 days
  };
  prHistory: PRHistoryEntry[];     // from sentry-fix-tracker.json
  facts: { entity: string; attribute: string; value: string; confirmed: boolean }[];
}

export type ConnectorTag = 'wired' | 'partial' | 'not_configured' | 'roadmap';

export interface ConnectorStatus {
  id: string;                       // sentry, supabase, posthog, github, ga4, notion, gmail, gcal, drive
  label: string;
  tag: ConnectorTag;
  scopeNote: string;                // e.g., "project=joygram-io-backend" or "—"
  setupDocPath: string | null;      // relative path to setup doc, or null for roadmap connectors
}

export interface DashboardStatus {
  refreshedAt: string;              // ISO
  refreshedAge: string;              // "2h ago", "just now", etc.
  queries: DashboardQueryStatus[];
}

export interface DashboardQueryStatus {
  id: string;
  label: string;
  connector: string;
  digestLine: string | null;        // null if status !== 'ok'
  inlineBlock: string | null;       // the multiline view; expandable
  data: unknown;                    // raw query result
  status: 'ok' | 'error' | 'skipped';
  error: string | null;
}

export interface InstalledAgentStatus {
  id: string;
  description: string;
  scheduleSummary: string;           // "every 15m" or "9am daily" or "—"
  state: 'running' | 'paused' | 'not_loaded' | 'error';
  lastRunAt: string | null;          // from log file mtime, ISO
  lastRunAge: string | null;         // "2h ago"
}

export interface ProposalSummary {
  filename: string;
  relPath: string;                   // for href
  mtime: string;                      // ISO
  ageRelative: string;                // "2h ago"
  preview: string;                    // first ~120 chars of file body
  confidence: 'High' | 'Medium' | 'Low' | null;
}

export interface PRHistoryEntry {
  issueId: string;
  prUrl: string;
  prNumber: number;
  status: 'open' | 'merged' | 'closed' | 'draft';
  outcome: null | 'merged' | 'rejected';
  branch: string;
  openedAt: string;
}
```

### Connector status determination

Pure manifest-based — does NOT shell out to `launchctl mcp list`. Same approach as `formatDigest`. The terminal `/company-brain:status` command is for the live MCP-cross-checked view; the HTML status page is the snapshot view.

For each of the 5 supported connectors:
- `wired` — manifest has `connectors.<id>` AND has the required scope key (sentry: `project`; supabase: `project_ref`; posthog: `auto_detected: true` or `project_id`; github: `auto_detected: true`; ga4: `property_id` AND `service_account_path`)
- `partial` — manifest has `connectors.<id>` but missing the scope key
- `not_configured` — manifest doesn't have `connectors.<id>` block

For the 4 roadmap connectors (notion, gmail, gcal, drive): always `roadmap`.

### Agent state determination

Read each `<project>/.company-brain/agents/<id>.yaml` for installed agents.

For each installed agent, determine state via `launchctl list` (call from TS script):
- Run `launchctl list | grep "com.companybrain.<id>.<project-slug>"` to find the launchd entry
- If found, parse PID + last-exit columns
- Cross-reference with the YAML's `disabled` flag

State values:
- `running` — launchd entry present, YAML doesn't have `disabled: true`
- `paused` — YAML has `disabled: true`
- `not_loaded` — no launchd entry but YAML exists (uninstalled but config kept)
- `error` — launchd entry shows non-zero last exit code

For the "available pre-builts" list: read the plugin's `agents/` directory (passed via CLI arg as `--plugin-path`). Subtract the installed ones.

### Recent proposals — last 7 days

Walk `<project>/.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/` for date directories within the last 7 calendar days. For each `.md` file in those directories, build a `ProposalSummary`:
- mtime from `fs.stat`
- preview: first 120 chars of file body, stripping the markdown header
- confidence: scan for `**Confidence:**` line, extract the rating

### HTML output structure

Match the existing 3 HTMLs' visual style. Reuse the same:
- Google Fonts links (Instrument Serif, Newsreader, JetBrains Mono)
- CSS variable palette (cream background `#f6f1e8`, sage green accent `#1a4d3a`, ink `#1f1a14`, etc.)
- Section pattern (`h2.section` with numbered prefix)

Top-level structure:

```html
<!doctype html>
<html lang="en">
<head>...inline <style>...</head>
<body>
  <div class="shell">

    <header class="header">
      <span class="status-pill">Brain Snapshot · <date>${generatedAt}</date></span>
      <h1 class="title">${project.slug}<em>.</em></h1>
      <p class="subtitle">Project root: ${project.rootPath}</p>
      <div class="meta-strip">
        Repos: ${project.repos}
        Generated: ${generatedAt}
      </div>
    </header>

    <section id="connectors">         <!-- 01 -->
    <section id="dashboard">          <!-- 02 -->
    <section id="agents">             <!-- 03 -->
    <section id="prs">                <!-- 04 -->
    <section id="facts">              <!-- 05 -->

    <footer>
      Generated by /company-brain:status-page · re-run to refresh
    </footer>
  </div>
</body>
</html>
```

### Expandable dashboard sections

Use native HTML `<details>` / `<summary>` — no JS required.

```html
<details class="dashboard-query">
  <summary>
    <span class="emoji">🔥</span>
    <span class="digest-line">Sentry: 7 unresolved · top = TypeError on /profile (142 events, 2h ago)</span>
    <span class="age">refreshed 2h ago</span>
  </summary>
  <div class="dashboard-query-body">
    <!-- inline_block rendered as <pre>, plus structured data table -->
  </div>
</details>
```

Default state: collapsed (digest line only). Click summary to expand.

### Slash command behavior

```
/company-brain:status-page
```

No args. The command:
1. Verifies `<project>/.company-brain/manifest.yaml` exists. Bail if not.
2. Runs `npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/render-status.ts "$PWD" --plugin-path "${CLAUDE_PLUGIN_ROOT}"` via Bash.
3. The script writes `<project>/.company-brain/status.html`.
4. Slash command runs `open <path>` to open the file in the user's default browser.
5. Prints the file path + a "re-run to refresh" hint.

---

## Tasks

### Task 1: State aggregator (`src/status-page/aggregate.ts`)

**Files:**
- Create: `company-brain/src/status-page/aggregate.ts`
- Create: `company-brain/tests/status-page/aggregate.test.ts`

Pure-ish module: reads all per-project state files, returns a typed `StatusData`. Cross-shells out to `launchctl list` for agent state (mockable in tests).

- [ ] **Step 1: Write the failing test `tests/status-page/aggregate.test.ts`**

The test should cover:
- Empty project (only manifest, no dashboard, no agents, no facts) → returns valid StatusData with empty/null fields where appropriate
- Project with all 5 connectors wired → connector tags all `wired`
- Project with partial connector setup (sentry block but no `project` key) → `partial`
- Project with dashboard cache → returns dashboard queries with data
- Project with installed agents → returns `installed` array with metadata
- Project with proposal files in last 7 days → returns proposals with previews
- Project with PR history → returns `prHistory` entries

Ten or so tests covering the major branches. Use `mkdtempSync` + fixture writes per test.

- [ ] **Step 2: Run test → verify FAIL**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain && npm test -- tests/status-page/aggregate.test.ts
```

- [ ] **Step 3: Implement `src/status-page/aggregate.ts`**

Exports:

```ts
export interface AggregateInput {
  projectPath: string;
  pluginPath: string;
  now?: Date;          // injectable for deterministic tests
  launchctlList?: () => string;  // injectable for deterministic tests
}

export async function aggregateStatus(input: AggregateInput): Promise<StatusData>;
```

The function:
1. Reads manifest via `readManifest`
2. Reads facts from `facts.sqlite` (currently valid)
3. Reads `dashboard-config.yaml` and `dashboard-cache.json` if present
4. Walks `.company-brain/agents/` for installed agent YAMLs
5. Walks `<plugin-path>/agents/` for catalog YAMLs
6. Calls `launchctlList()` (default: `child_process.execSync('launchctl list', {encoding: 'utf8'})`) to get state
7. Walks `agent-proposals/sentry/<YYYY-MM-DD>/` for last 7 days
8. Reads `agent-state/sentry-fix-tracker.json` for PR history
9. Returns the assembled `StatusData`

Helpers (private):
- `determineConnectorTag(manifest, connectorId): ConnectorTag`
- `formatRelativeAge(iso, now): string` (reuse from `dashboard/cache.ts` if accessible)
- `extractProposalSummary(filepath, mtime, now): ProposalSummary`

- [ ] **Step 4: Run tests + typecheck → verify PASS**

Total test count: ~226 expected (216 prior + ~10 new).

- [ ] **Step 5: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/status-page/aggregate.ts company-brain/tests/status-page/aggregate.test.ts
git commit -m "feat(status-page): aggregate state into typed StatusData"
```

---

### Task 2: HTML renderer (`src/status-page/render.ts`)

**Files:**
- Create: `company-brain/src/status-page/render.ts`
- Create: `company-brain/tests/status-page/render.test.ts`

Pure function: takes `StatusData`, returns a complete `<!doctype html>` string. No I/O.

- [ ] **Step 1: Write the failing test `tests/status-page/render.test.ts`**

Tests focus on substring presence (not full snapshot — brittle). Sample test cases:
- Output starts with `<!doctype html>`
- Contains the project slug in the header
- Each connector with `tag: 'wired'` produces a row with ✓ marker
- Each connector with `tag: 'roadmap'` produces a row with 🛣 marker
- Dashboard section renders one `<details>` per query
- Each query's `digest_line` appears in the `<summary>`
- Each query's `inline_block` appears inside the `<details>` body
- Empty state — no installed agents — renders an "(none installed)" message rather than an empty section
- Recent proposals: one row per proposal with confidence badge and age
- Output is self-contained: no `<script>` tags, no external `<img>` other than fonts CSS

~15 tests. Use small fixture `StatusData` objects per test.

- [ ] **Step 2: Run test → verify FAIL**

- [ ] **Step 3: Implement `src/status-page/render.ts`**

Exports:

```ts
export function renderStatusHtml(data: StatusData): string;
```

Internal structure:
- `STYLE_BLOCK` constant — the inline `<style>` content. Copy CSS variables + section/card styles from `company-brain-roadmap.html`. Add status-page-specific styles (connector rows, dashboard query expandable, proposal cards, PR history, facts list).
- One function per section: `renderHeader`, `renderConnectors`, `renderDashboard`, `renderAgents`, `renderPRs`, `renderFacts`, `renderFooter`.
- Main `renderStatusHtml(data)` composes them.

HTML escaping: small inline helper `esc(s: string): string` that escapes `&`, `<`, `>`, `"` for content interpolation. Stack traces / commit messages may contain those characters.

- [ ] **Step 4: Run tests + typecheck → verify PASS**

Total: ~241 (226 + ~15 new).

- [ ] **Step 5: Commit**

```bash
git add company-brain/src/status-page/render.ts company-brain/tests/status-page/render.test.ts
git commit -m "feat(status-page): HTML renderer matching design.html visual style"
```

---

### Task 3: CLI wrapper (`scripts/render-status.ts`)

**Files:**
- Create: `company-brain/scripts/render-status.ts`

Tiny: parses CLI args, calls `aggregateStatus`, calls `renderStatusHtml`, writes to disk. No tests (CLI orchestration).

- [ ] **Step 1: Write `company-brain/scripts/render-status.ts`**

```ts
#!/usr/bin/env -S npx tsx
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregateStatus } from '../src/status-page/aggregate.js';
import { renderStatusHtml } from '../src/status-page/render.js';

async function main() {
  const args = process.argv.slice(2);
  const projectPath = args[0];
  const pluginPathFlag = args.indexOf('--plugin-path');
  const pluginPath = pluginPathFlag >= 0 ? args[pluginPathFlag + 1] : '';

  if (!projectPath) {
    console.error('usage: render-status.ts <project-path> --plugin-path <plugin-path>');
    process.exit(2);
  }
  if (!pluginPath) {
    console.error('error: --plugin-path is required');
    process.exit(2);
  }

  const data = await aggregateStatus({ projectPath, pluginPath });
  const html = renderStatusHtml(data);
  const outPath = join(projectPath, '.company-brain', 'status.html');
  writeFileSync(outPath, html, 'utf8');
  console.log(outPath);
}

main().catch((e) => {
  console.error(`render-status: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
```

- [ ] **Step 2: Smoke test (optional, manual)**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing/company-brain
npx tsx scripts/render-status.ts /Users/rahul/Documents/projects/new_projects_one/joygram --plugin-path .
```

Should write `joygram/.company-brain/status.html` and print the path.

- [ ] **Step 3: Commit**

```bash
git add company-brain/scripts/render-status.ts
git commit -m "feat(status-page): CLI script that renders status.html to project dir"
```

---

### Task 4: Slash command (`commands/status-page.md`)

**Files:**
- Create: `company-brain/commands/status-page.md`

Markdown body that Claude executes. Verifies brain, runs the script, opens the result.

- [ ] **Step 1: Write the slash command body**

```markdown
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

If the script exits non-zero, surface the error and stop.

## Step 3 — Open in browser

```bash
open "$PWD/.company-brain/status.html"
```

If `open` fails (non-Mac), surface a fallback hint: *"Couldn't auto-open. Open this file manually: \<path\>"*.

## Step 4 — Print summary

```
✓ Status page generated and opened.

Path: $PWD/.company-brain/status.html
Re-run /company-brain:status-page anytime to refresh.

The page includes:
  - Connectors (wired / partial / not configured / roadmap)
  - Dashboard (cached query results, expandable per query)
  - Installed agents (state, last run)
  - Recent agent proposals (last 7 days)
  - Sentry auto-PR history
  - Project facts
```
```

- [ ] **Step 2: Commit**

```bash
git add company-brain/commands/status-page.md
git commit -m "feat(plugin): /company-brain:status-page — generates HTML status snapshot"
```

---

### Task 5: README + roadmap update

**Files:**
- Modify: `company-brain/README.md` — add row to slash command table
- Modify: `company-brain-roadmap.html` — add a row to status / "what's shipped"

- [ ] **Step 1: Update plugin README**

In the slash command set table (the one with `/setup`, `/connect`, `/init`, `/status`), add a row:

```markdown
| `/company-brain:status-page` | Generate a self-contained HTML snapshot of the project's brain (connectors, dashboard, agents, proposals, PRs, facts) and open it in your browser. Read-only; re-run to refresh. | Yes (writes `status.html`) |
```

- [ ] **Step 2: Update roadmap HTML**

Add a status row in the existing roadmap status table — right after Layer 3 Task 4:

```markdown
| Layer 2.5 — Status page HTML (visual project snapshot, read-only, generated on demand) | ✅ shipped |
```

(Layer 2.5 is a small numbering choice — it's a surface, not a new layer. Could also call it "polish" or skip the layer naming.)

- [ ] **Step 3: Commit**

```bash
git add company-brain/README.md company-brain-roadmap.html
git commit -m "docs: add /status-page to commands table; track in roadmap"
```

---

### Task 6: Manual e2e on joygram (user-driven)

**Files:** none modified.

- [ ] **Step 1: Reload plugins**

```text
/reload-plugins
```

- [ ] **Step 2: Run the command in joygram**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

```text
/company-brain:status-page
```

Expected:
- Slash command runs the script, prints success
- Browser opens to `.company-brain/status.html`
- Page renders all sections cleanly

- [ ] **Step 3: Verify each section**

Walk through visually and confirm:
- **Header** — joygram name + path + repos shown
- **Connectors** — all 5 marked ✓ wired with correct scope notes; the 4 roadmap shown as 🛣
- **Dashboard** — if cache exists, shows queries; expandable details show structured data
- **Agents** — sentry-watcher shown as installed (state may be "paused" or "not_loaded" given current daemon issues); recent proposals from yesterday's test runs visible
- **PR history** — empty (no auto-PRs opened on joygram yet) or shows whatever's in fix-tracker
- **Facts** — currently valid facts displayed grouped by entity

- [ ] **Step 4: Verify expandable sections**

Click a dashboard query's summary line → details should expand to show the multi-line `inline_block`. Click again → collapses.

- [ ] **Step 5: Test re-run for refresh**

In the same Claude Code session:

```text
/company-brain:status-page
```

Should regenerate. Reload the browser tab → updated content.

- [ ] **Step 6: Report findings**

- Visual issues / things that look broken?
- Missing data anywhere?
- Performance / generation time?
- Useful or noise?
- Any sections that should be added / removed?

---

## Completion criteria

- All TS tests pass (~241 expected: 216 prior + ~10 aggregate + ~15 render).
- Typecheck clean.
- `/company-brain:status-page` runs end-to-end on joygram, generates `.company-brain/status.html`, opens in browser.
- Page renders all 5+1 sections (header + connectors + dashboard + agents + prs + facts) without console errors.
- Dashboard `<details>` elements expand/collapse on click.
- Re-running the command refreshes the HTML.

---

## Open questions for later

1. **Project name on the page** — uses manifest's `project` field. Could later add a custom display name.
2. **Auto-refresh / live mode** — defer; use re-run for now. If friction surfaces, add a local server (option B from the design discussion).
3. **Linking to dashboard data sources** — the page could link directly to Sentry / Supabase web UIs for each connector. v2.
4. **Time-series / charts** — current shows latest values only. Adding sparklines or a trend graph would need a chart library; defer until clearly needed.
5. **Agent proposal preview length** — currently 120 chars; tune based on feedback.
6. **Mobile layout** — copy responsive rules from existing HTMLs (`@media (max-width: 720px)`); should already work since we're reusing CSS.
7. **Renaming the project / plugin from "Company Brain" to something else** — separate decision; doesn't affect this plan.
