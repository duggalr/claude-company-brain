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
/plugin marketplace add /path/to/marketplace-parent-dir
/plugin install company-brain@<marketplace-name>
/reload-plugins
```

(See [Claude Code plugin docs](https://code.claude.com/docs/en/plugins) for marketplace mechanics. Once published to a public marketplace, this becomes a single `/plugin install` step.)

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

### Re-running and inspecting

- `/company-brain:setup` is idempotent — re-run anytime to add more connectors, update scopes, or reconfigure.
- `/company-brain:init` is the non-interactive refresh — use it after manually editing `.company-brain/manifest.yaml`.
- `/company-brain:status` is a read-only report — shows which connectors are wired (✓), partially configured (⚠), or not yet set up (○), plus what's on the roadmap. Use this when you want to answer "what does this project's brain know about, and what could it know that I haven't wired?"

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
| 3 — `/review` UX (interactive contradiction loop) | 🛣 next |
| 4 Tasks 4+ — Notion, Gmail, GCal, Drive | 🛣 incremental |
| 5 — Free-text / notes side (chunks, embeddings, BM25) | 🛣 |
| 6 — Local MCP server exposing brain to Claude as tools | 🛣 |
| 7 — LLM extractor bridge (prose → structured fact proposals) | 🛣 |
