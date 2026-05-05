# Sentry MCP — one-command setup

Company Brain doesn't host the Sentry MCP — it points Claude Code at Sentry's official one (`mcp.sentry.dev`). You configure it once globally; the plugin handles per-project scoping.

The fastest way to set everything up is the bundled slash command:

```
/company-brain:add-connector sentry
```

This walks you through both pieces in one flow:

1. Registers `sentry` as an HTTP MCP at user scope via `claude mcp add` (asks for your Sentry org slug, runs the right CLI command for you).
2. Adds `connectors.sentry.project` to the current project's `.company-brain/manifest.yaml` (asks for the project slug).
3. Re-runs init so the `active_integrations` fact gets emitted.

After running it once per machine + per project, you'll need to do two things manually one time:

- **Fully restart Claude Code** (`/exit`, then `claude` again). User-scope MCPs added via the CLI are only loaded at session boot — `/reload-plugins` reloads plugin-distributed MCPs but does *not* pick up CLI-registered user-scope ones.
- **`/mcp`** in the fresh session — find `sentry` in the list (will show `! Needs authentication`), press Enter, choose Authenticate. Browser opens for OAuth. Token caches to `~/.sentry/mcp.json`.

Then a brand-new Claude Code session in that project will:
- See the Sentry scope in its SessionStart digest
- Be able to call `@sentry` tools scoped to your project

Ask things like *"What are the latest unresolved Sentry issues?"* — Claude calls the MCP with the right project filter automatically.

## What gets written, where

The CLI command takes care of registering the MCP. Under the hood it stores it in `~/.claude.json` at user scope (don't edit that file directly — Claude Code's schema is strict and version-dependent; always use `claude mcp add` / `claude mcp remove`).

`<project-root>/.company-brain/manifest.yaml` (this project only) gets:

```yaml
connectors:
  sentry:
    project: <your-sentry-project-slug>
```

## What the slash command actually runs

For curiosity / debugging — these are the commands the slash command runs on your behalf:

```bash
# 1. List existing MCPs to check whether sentry is already registered
claude mcp list

# 2. If not, register it
claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<your-org-slug>"

# 3. Verify
claude mcp list
```

You can run these manually if you prefer, then come back and run `/company-brain:add-connector sentry` to do just the per-project portion (it'll detect Sentry's already registered globally and skip Step 1).

## Manual edits (rare — prefer the slash command)

If you absolutely want to bypass the slash command:

- Run `claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<your-org-slug>"` from any shell.
- Add `connectors.sentry.project: <slug>` to `.company-brain/manifest.yaml` by hand.
- Re-run `/company-brain:company-brain-init` to refresh facts.
- Run `/mcp` to authorize OAuth.
- Run `/reload-plugins`.

The slash command exists to spare you all of this.

## Multi-org Sentry accounts

If you work across multiple Sentry orgs, register them as separate MCPs with distinct names:

```bash
claude mcp add --transport http --scope user sentry-personal "https://mcp.sentry.dev/mcp/duggalr"
claude mcp add --transport http --scope user sentry-work     "https://mcp.sentry.dev/mcp/acme-co"
```

(Per-project, the plugin assumes a single MCP named `sentry` for v1; multi-org alias support is on the roadmap if it becomes a real need.)

## Removing or updating

Claude Code doesn't have an in-place update for MCPs. To change the URL (e.g. fix a typo in your org slug), remove and re-add:

```bash
claude mcp remove sentry
claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<correct-slug>"
```

## Resetting OAuth

```bash
rm ~/.sentry/mcp.json
```

The next Sentry call re-prompts the browser.

## Why this changed since earlier docs

In earlier Claude Code versions, the recommendation was to edit `~/.claude/settings.json` directly with a top-level `mcpServers` key. **That is no longer accepted** in Claude Code 2.1.126 — the schema rejects it. The current canonical interface is the `claude mcp add` CLI, which writes to `~/.claude.json` (different file) under user scope. The slash command uses the CLI for forward-compatibility — even if Claude Code changes the underlying file format again, the CLI surface should remain stable.
