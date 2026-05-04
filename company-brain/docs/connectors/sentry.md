# Sentry MCP Setup (one-time per machine)

Company Brain doesn't host the Sentry MCP — it points Claude at Sentry's official one. You configure it once globally; the company-brain plugin handles per-project scoping.

## Step 1: Add the Sentry MCP to your Claude Code config

Edit `~/.claude/settings.json` (create it if missing) and add:

```json
{
  "mcpServers": {
    "sentry": {
      "url": "https://mcp.sentry.dev/mcp/<your-sentry-org-slug>"
    }
  }
}
```

Replace `<your-sentry-org-slug>` with your Sentry org slug (find it at sentry.io → Organization Settings → URL slug, e.g. `duggalr`).

For a multi-org Sentry account, define multiple entries:

```json
{
  "mcpServers": {
    "sentry-personal": { "url": "https://mcp.sentry.dev/mcp/duggalr" },
    "sentry-work":     { "url": "https://mcp.sentry.dev/mcp/acme-co" }
  }
}
```

## Step 2: Authenticate (first use only)

Restart Claude Code. The first time you (or Claude) call any Sentry tool, your browser opens for OAuth. Authorize once. Token caches to `~/.sentry/mcp.json`.

## Step 3: Tell company-brain which project this brain belongs to

Inside any project where you want Sentry scoped:

```
/company-brain:company-brain-init
```

Init auto-detects whether Sentry is wired (looks for `SENTRY_DSN` in your project's `.env*` files). If found, it asks you for the project slug and writes it to `.company-brain/manifest.yaml`:

```yaml
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
```

After that, every Claude Code session in this project sees a `Connectors:` line in the SessionStart digest pointing Claude at the right project. You can ask things like:

- "Any new Sentry issues today?"
- "Show me the top unresolved errors in the last week."
- "What's the most recent error event?"

Claude will scope the call to the right project automatically.

## Editing scope manually

Just edit `.company-brain/manifest.yaml` and change the `project:` field. The next session start picks it up. No reload needed beyond opening a new Claude Code session.

## Resetting OAuth

```bash
rm ~/.sentry/mcp.json
```

Next Sentry call will re-prompt the browser.
