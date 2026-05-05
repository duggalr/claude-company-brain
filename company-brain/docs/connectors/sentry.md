# Sentry

Adds Sentry as a live MCP connector. Claude can read recent issues, error trends, and stack traces for the project's Sentry project, scoped automatically per project.

## Set it up

The fastest way is the unified setup command — it asks the right questions and runs the right commands:

```text
/company-brain:setup
```

When it gets to Sentry, it'll:

1. Run `claude mcp list` to check if Sentry is already registered globally. If not, ask for your Sentry **org slug** and run `claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<org-slug>"`.
2. Read your project's `.company-brain/manifest.yaml`. If Sentry's project scope isn't set, ask for the **project slug** and edit the manifest to add `connectors.sentry.project: <slug>`.
3. Re-run init so the `active_integrations` fact gets emitted.
4. Tell you to `/exit`, restart Claude Code, then run `/mcp` to authenticate.

## Final manual step (one-time, after setup)

User-scope MCPs added via `claude mcp add` are only loaded at session boot, not at `/reload-plugins`. So:

1. `/exit` your current Claude Code session.
2. Start a fresh one: `claude` (in any terminal, in any project).
3. In the fresh session: `/mcp`. Find `sentry` (will show `! Needs authentication`). Press Enter → Authenticate → browser opens for OAuth → log into Sentry → authorize the org → close the redirect tab.
4. Run `claude mcp list` to confirm `sentry` shows `✓ Connected` instead of `! Needs authentication`.

The OAuth token caches to `~/.sentry/mcp.json` and is reused across all future sessions.

## Use it

In any Claude Code session in a project that has Sentry configured (i.e. its manifest has `connectors.sentry.project: <slug>`), the SessionStart digest tells Claude what scope to use. Then ask things like:

- *"What are the latest unresolved Sentry issues for this project?"*
- *"Show me the top 5 errors in the last 24 hours."*
- *"Has there been a spike in any error in the past week?"*

Claude calls the `sentry` MCP scoped to your project's slug automatically.

## What gets written, where

| File | Scope | Written by | What |
|---|---|---|---|
| `~/.claude.json` | per-machine, all projects | `claude mcp add` CLI | The Sentry MCP entry under user-scope `mcpServers`. Don't edit by hand — Claude Code's schema is version-fragile. |
| `<project-root>/.company-brain/manifest.yaml` | per project | `/company-brain:setup` (Edit tool) | `connectors.sentry.project: <slug>` |
| `<project-root>/.company-brain/facts.sqlite` | per project | `init` script | A row: `entity=<project>`, `attribute=active_integrations`, `value=sentry,...` |
| `~/.sentry/mcp.json` | per-machine | Sentry MCP itself, on first OAuth | Cached OAuth token |

## Updating / removing

To **change the org slug** (e.g. fix a typo): there's no in-place edit; remove and re-add.

```bash
claude mcp remove sentry
claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<correct-slug>"
```

To **change the per-project scope**: re-run `/company-brain:setup`. It'll detect the existing scope and ask if you want to update.

To **reset OAuth** (e.g. switching Sentry accounts):

```bash
rm ~/.sentry/mcp.json
```

The next Sentry call re-prompts the browser.

## Multi-org Sentry accounts

If you work across multiple Sentry orgs, register them as separate MCPs with distinct names:

```bash
claude mcp add --transport http --scope user sentry-personal "https://mcp.sentry.dev/mcp/duggalr"
claude mcp add --transport http --scope user sentry-work     "https://mcp.sentry.dev/mcp/acme-co"
```

(Per-project, the plugin's setup command currently assumes a single MCP named `sentry`. Multi-org alias support is on the roadmap.)

## Why these patterns

- **`claude mcp add` not editing `settings.json` directly** — Claude Code 2.1.126's schema rejects top-level `mcpServers` in `~/.claude/settings.json`. The CLI writes to `~/.claude.json` instead and is the supported interface across versions.
- **Full session restart for OAuth** — user-scope MCPs are loaded at session boot from `~/.claude.json`. `/reload-plugins` only reloads plugin-distributed MCPs, not user-scope CLI ones.
