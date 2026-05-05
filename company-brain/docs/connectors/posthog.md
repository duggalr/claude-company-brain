# PostHog

Adds PostHog as a live MCP connector. Claude can read events, build queries against your PostHog data, look up feature flags, inspect funnels — all via OAuth-authenticated access to your PostHog account.

## Set it up

The fastest way is the unified setup command:

```text
/company-brain:setup
```

When it gets to PostHog (auto-detected if any `POSTHOG_*` env var is in your project's `.env` files), it'll:

1. Check `claude mcp list`. If `posthog` isn't registered, run:
   ```bash
   claude mcp add --transport http --scope user posthog "https://mcp.posthog.com/mcp"
   ```
2. Optionally ask for a project ID if you want to pin to a specific PostHog project (skip if you only have one).
3. Edit `.company-brain/manifest.yaml` to record `connectors.posthog.auto_detected: true` (and `project_id` if you provided one).
4. Tell you to `/exit`, restart Claude Code, then `/mcp` to authenticate.

## OAuth (one-time, after restart)

1. `/exit` your current Claude Code session.
2. `claude` (fresh).
3. `/mcp` → find `posthog · ! Needs authentication` → Enter → Authenticate → browser opens → log into PostHog → authorize → close browser.
4. Token caches in PostHog's standard MCP token store. Future sessions reuse it.

## Use it

```
What were our top 5 events by volume in the last 7 days?
Show me the conversion funnel for signup → first action.
Are there any feature flags that have been on for >30 days with low usage?
```

Claude calls `@posthog`, scoped automatically to your OAuth-authorized account (or to the project_id you pinned if you set one).

## Multi-project users

If you have multiple PostHog projects under one account, the OAuth-authenticated MCP can switch between them via the `switch-project` tool. If you set `connectors.posthog.project_id` in your manifest, the MCP pins to that project and the switch tools become unavailable in this project's brain (Claude knows it's scoped). Either pattern works — pinning is recommended when you've decided which project this Claude Brain corresponds to.

To pin manually (after running the setup command), edit `.company-brain/manifest.yaml`:

```yaml
connectors:
  posthog:
    auto_detected: true
    project_id: "your-posthog-project-id"
```

Then `/exit` and restart. The digest will reflect the pinned scope.

## What gets written, where

| File | Scope | What |
|---|---|---|
| `~/.claude.json` | per-machine, all projects | The PostHog MCP entry (`posthog`, type `http`, URL `https://mcp.posthog.com/mcp`). |
| `<project-root>/.company-brain/manifest.yaml` | per project | `connectors.posthog.auto_detected: true` (and optional `project_id`) |
| `<project-root>/.company-brain/facts.sqlite` | per project | A row contributing `posthog` to `active_integrations`. |
| PostHog token store | per-machine | Cached OAuth token after first `/mcp` Authenticate. |

## Removing

```bash
claude mcp remove posthog
```

To clear the OAuth token: log into PostHog → Account Settings → Active sessions → revoke the MCP grant. Then re-running `claude mcp add` and `/mcp` Authenticate produces a new one.

## Why OAuth-not-API-key

PostHog supports both. We pick OAuth because:
- The user doesn't have to navigate to a settings page and copy a key (less friction).
- OAuth tokens auto-refresh; API keys require manual rotation.
- The token gets stored by the PostHog MCP itself (not in plaintext in `~/.claude.json` like Supabase).

If you prefer API key for some reason (e.g. CI environments), edit `~/.claude.json` after `claude mcp add` and add an `Authorization: Bearer <key>` header — but for personal Claude Code, OAuth is cleaner.
