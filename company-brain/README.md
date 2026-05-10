# Company Brain

A Claude Code plugin that gives any project a per-project memory layer. Auto-loads project context (repos, connectors, confirmed facts) at every session start so Claude already knows what your project is when you open it.

## What it does, end-to-end

In any Claude Code session inside a configured project, the SessionStart digest shows Claude (and you) the project's repos, configured connectors, and confirmed facts. You can ask Claude things like *"what are the latest Sentry issues?"* and Claude scopes the call to the right project automatically — no per-session setup, no screenshotting.

The plugin handles two concerns:

- **Per-project memory** — manifest, structured facts (with temporal validity windows + confidence tags), sub-entity naming for multi-repo projects.
- **Connector wiring** — for each supported external service (Sentry, etc.), the plugin walks you through global MCP registration + per-project scope.

## Quickstart

### One-time install (per machine)

```text
/plugin marketplace add git@github.com:duggalr/claude-company-brain.git
/plugin install company-brain@dev-plugins
/reload-plugins
```

(See [Claude Code plugin docs](https://code.claude.com/docs/en/plugins) for marketplace mechanics. The marketplace name `dev-plugins` is set in `.claude-plugin/marketplace.json` at the repo root.)

### Per-project setup

In any project directory:

```bash
cd ~/projects/your-project
claude
```

Then in that Claude Code session:

```text
/company-brain:setup
```

This walks you through:

1. **Init** — detects repos (multi-repo projects supported — frontend + backend subdirs work fine), writes a manifest at `.company-brain/manifest.yaml`.
2. **Connector wiring** — for each supported connector that's auto-detected (e.g. `SENTRY_DSN` in `.env`) or that you opt into manually, asks for the scope info (org/project slugs), runs the right `claude mcp add` CLI invocation, and writes per-project scope to the manifest.
3. **Final restart instructions** — explicit `/exit`, `claude`, `/mcp` block at the end, with explanation of why.

After setup, in a fresh terminal:

```bash
/exit
claude
/mcp           # find any "needs authentication" MCPs, press Enter, Authenticate, OAuth
```

That's it. Future sessions in the project auto-load the digest at session start.

### The full slash command set

| Command | Purpose | Modifies state? |
|---|---|---|
| `/company-brain:setup` | First-time setup or add more — walks through every supported connector interactively | Yes |
| `/company-brain:connect <name>` | Targeted: connect just one connector (e.g. `/company-brain:connect supabase`) | Yes |
| `/company-brain:init` | Non-interactive refresh — re-runs detection, rewrites manifest auto-detect signals, refreshes facts. Use after manually editing the manifest. | Yes |
| `/company-brain:status` | Read-only report — shows ✓ wired / ⚠ partial / ○ not configured for each supported connector + roadmap | No |
| `/company-brain:status-page` | Generate a self-contained HTML snapshot of the project's brain (connectors, dashboard, agents, proposals, PRs, facts) and open it in your browser. Read-only; re-run to refresh. | Yes (writes `.company-brain/status.html`) |

Typical flow for a new project: `/company-brain:setup` → answer prompts → done.

Typical flow when adding one connector to an existing brain: `/company-brain:status` to see what's missing, then `/company-brain:connect <name>` to wire it.

### Scope policy for connectors

The plugin places each connector's MCP at the Claude Code scope that matches its actual binding:

| Connector | What's hardcoded in the MCP | Scope | Visible from |
|---|---|---|---|
| **Supabase** | `project_ref` in URL + PAT in header | `local` | only the project that owns it |
| **GA4** | `GA4_PROPERTY_ID` in env + service-account JSON path | `local` | only the project that owns it |
| **GitHub** | PAT only (URL is generic) | `user` | every Claude Code session |
| **Sentry** | Org slug in URL | `user` | every Claude Code session |
| **PostHog** | OAuth covers all account projects | `user` | every Claude Code session |

**Why:** project-bound MCPs (Supabase, GA4) cannot answer questions about projects they aren't pointed at, so registering them globally just clutters every session. Local scope writes them to `~/.claude.json` keyed by the project's absolute path — they only load when you `cd` into that project. Account-bound MCPs (GitHub, Sentry, PostHog) work everywhere with one auth, so they stay user-scope.

Both scopes store entries in `~/.claude.json` (machine-private, never committed). Both require a `claude` session restart to load — `claude mcp add` writes to the config but Claude Code only reads it at session boot.

### Proactive agents

| Command | Purpose | Modifies state? |
|---|---|---|
| `/company-brain:triage-sentry` | Drafts an analyst-flavored assessment for top unresolved Sentry errors. Writes per-issue markdown files to `.company-brain/agent-proposals/sentry/<date>/`. Read-only against external services. | Yes (writes proposal files) |
| `/company-brain:sentry-watcher` | Daemon-invoked watcher. Diffs Sentry state, triages new/escalating issues, writes proposals + emits JSON summary. Designed to run via `launchd` every 15 min with a Bash wrapper. See [docs/agents/sentry-watcher-setup.md](docs/agents/sentry-watcher-setup.md). | Yes (writes proposals + state) |
| `/company-brain:triage-and-fix-sentry` | Same as `/triage-sentry`, plus opens PRs (via `gh` CLI) for High-confidence fixes. Uses git worktrees for isolation; supports multi-repo fixes with cross-referenced PRs. See [docs/agents/triage-and-fix-sentry.md](docs/agents/triage-and-fix-sentry.md). | Yes (writes proposals + opens PRs) |

See [docs/agents/triage-sentry.md](docs/agents/triage-sentry.md) for details and sample output.

### Lifecycle commands

Agents are managed through these slash commands. Each operates on agent definitions in `.company-brain/agents/<id>.yaml`.

| Command | Purpose | Modifies state? |
|---|---|---|
| `/company-brain:agent-list` | Show all installed agents + available pre-built agents from the catalog. | No |
| `/company-brain:agent-status <id>` | Detailed status for one agent: last run, next run, recent logs, JSON summary. | No |
| `/company-brain:agent-install <id>` | Install an agent. Copies the YAML from the catalog (if needed), generates a launchd plist, starts the daemon. | Yes |
| `/company-brain:agent-uninstall <id>` | Stop and remove the daemon. Asks whether to also remove the agent YAML. | Yes |
| `/company-brain:agent-pause <id>` | Stop the daemon, mark `disabled: true` in the YAML. | Yes |
| `/company-brain:agent-resume <id>` | Clear `disabled`, restart the daemon. | Yes |
| `/company-brain:agent-test <id>` | Run the agent's prompt once in your interactive session (no daemon, no email). | Sometimes (if the prompt writes state/proposals) |

The plugin ships with a built-in agent catalog at `<plugin>/agents/`. Currently includes:
- `sentry-watcher` — Polls Sentry every 15 min; triages new/escalating issues.

User-creatable agents (via `/company-brain:agent-create`) are on the roadmap but deferred.

## Supported connectors

| Connector | Status | Setup details |
|---|---|---|
| **Sentry** | ✅ working | [docs/connectors/sentry.md](docs/connectors/sentry.md) |
| **Supabase** | ✅ working | [docs/connectors/supabase.md](docs/connectors/supabase.md) |
| **PostHog** | ✅ working | [docs/connectors/posthog.md](docs/connectors/posthog.md) |
| **GitHub** (live API) | ✅ working | [docs/connectors/github.md](docs/connectors/github.md) |
| **Google Analytics 4** | ✅ working | [docs/connectors/ga4.md](docs/connectors/ga4.md) |
| Notion | 🛣 roadmap | — |
| Gmail | 🛣 roadmap | — |
| Google Calendar | 🛣 roadmap | — |
| Google Drive | 🛣 roadmap | — |

Each new connector follows the same shape: edit `commands/setup.md` to add a new recipe block, write a `docs/connectors/<name>.md` setup guide. The data model and digest extension are connector-agnostic.

## What lives where

```
.company-brain/                  ← in each configured project
├── manifest.yaml                ← project name, repos[], connectors{}
├── facts.sqlite                 ← structured fact store (temporal windows, confidence tags)
└── notes/                       ← free-form markdown (manual + Claude-written)
```

`.company-brain/` should be added to your project's `.gitignore` (the brain is per-developer state).

## Architecture

See [`../company-brain-design.html`](../company-brain-design.html) for the full v1 design — storage layout, manifest schema, sub-entity naming for multi-repo, contradiction-flagging primitives, free-text → structured-fact bridge, etc.

Implementation plans live at [`../plans/`](../plans/).

## Status

| Phase | Status |
|---|---|
| 1 — Foundation (plugin scaffold, SQLite + temporal facts, GitHub auto-detect connector, init command) | ✅ shipped |
| 1.5 — Multi-repo project root (manifest + ProjectContext refactor + sub-entity naming) | ✅ shipped |
| 2 — SessionStart digest (auto-injects project context at every session start) | ✅ shipped |
| 4 Task 1 — Sentry MCP integration (interactive setup via `/company-brain:setup`) | ✅ shipped |
| 4 Task 2 — Supabase MCP integration (PAT-based auth, project-ref scoping) | ✅ shipped |
| 4 Task 3 — PostHog + GitHub + GA4 (OAuth, PAT, service-account-JSON respectively) | ✅ shipped |
| Layer 2 — Dashboard layer (config, cache, digest section, slash commands) | ✅ shipped |
| Layer 3 Task 1 — Sentry triage agent (manual slash command) | ✅ shipped |
| Layer 3 Task 2 — Sentry watcher daemon (Stage 1: read-only, email notifications) | ✅ shipped |
| Layer 3 Task 3 — Agent lifecycle framework (install/uninstall/pause/resume/list/status/test) | ✅ shipped |
| Layer 3 Task 4 — Sentry auto-PR (High-confidence fixes via gh CLI; multi-repo support; manual invocation) | ✅ shipped |
| Layer 2.5 — Status page HTML (visual project snapshot, read-only, generated on demand) | ✅ shipped |
| Layer 1.5 — Per-project MCP naming (Supabase / GA4 scoped per project for cross-project safety) | ✅ shipped |
| 3 — `/review` UX (interactive contradiction loop) | 🛣 next |
| 4 Tasks 4+ — Notion, Gmail, GCal, Drive | 🛣 incremental |
| 5 — Free-text / notes side (chunks, embeddings, BM25) | 🛣 |
| 6 — Local MCP server exposing brain to Claude as tools | 🛣 |
| 7 — LLM extractor bridge (prose → structured fact proposals) | 🛣 |
