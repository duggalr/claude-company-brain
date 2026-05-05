# Sentry MCP — one-command setup

Company Brain doesn't host the Sentry MCP — it points Claude Code at Sentry's official one (`mcp.sentry.dev`). You configure it once globally; the plugin handles per-project scoping.

The fastest way to set everything up is the bundled slash command:

```
/company-brain:add-connector sentry
```

This walks you through both pieces in one flow:

1. Adds `sentry` to your `~/.claude/settings.json` `mcpServers` (asks for your Sentry org slug, preserves all other entries).
2. Adds `connectors.sentry.project` to the current project's `.company-brain/manifest.yaml` (asks for the project slug).
3. Re-runs init so the `active_integrations` fact gets emitted.

After running it once per machine + per project, a brand-new Claude Code session in that project will:
- See the Sentry scope in its SessionStart digest
- Be able to call `@sentry` tools scoped to your project

Then ask things like *"What are the latest unresolved Sentry issues?"* — Claude calls the MCP with the right project filter automatically.

## What gets written, where

`~/.claude/settings.json` (your machine, all projects):
```json
{
  "mcpServers": {
    "sentry": {
      "url": "https://mcp.sentry.dev/mcp/<your-sentry-org-slug>"
    }
  }
}
```

`<project-root>/.company-brain/manifest.yaml` (this project only):
```yaml
connectors:
  sentry:
    project: <your-sentry-project-slug>
```

## First use: OAuth

The first time Claude (or you) calls any Sentry tool in a session, your browser opens for OAuth. Authorize once. Token caches to `~/.sentry/mcp.json` and is reused thereafter.

After running `/company-brain:add-connector sentry` for the first time, run `/reload-plugins` so Claude Code picks up the new MCP. Then open a fresh session — OAuth fires on first call.

## Manual edits (rare — prefer the slash command)

If you want to bypass the slash command:

- Add the global `mcpServers.sentry.url` block to `~/.claude/settings.json` by hand. `/reload-plugins` to pick up.
- Add `connectors.sentry.project: <slug>` to `.company-brain/manifest.yaml`. The next session start picks it up via the digest.

The slash command exists to spare you both of these.

## Multi-org Sentry accounts

If you work across multiple Sentry orgs, configure them as separate MCP servers in `~/.claude/settings.json`:

```json
{
  "mcpServers": {
    "sentry-personal": { "url": "https://mcp.sentry.dev/mcp/duggalr" },
    "sentry-work":     { "url": "https://mcp.sentry.dev/mcp/acme-co" }
  }
}
```

Per-project, you'd then reference whichever name matches in the manifest. (For v1 the plugin assumes a single MCP named `sentry`; multi-org alias support is on the roadmap if it becomes a real need.)

## Resetting OAuth

```bash
rm ~/.sentry/mcp.json
```

The next Sentry call re-prompts the browser.
