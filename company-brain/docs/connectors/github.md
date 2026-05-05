# GitHub (live API MCP)

Adds the **GitHub live API** as an MCP connector. Claude can query issues, PRs, branches, commits, code search, repo metadata — anything in the GitHub REST/GraphQL API that your token can access.

> **Not the same as the existing GitHub fact emitter.** Company Brain already detects your repo's GitHub remote (via `.git/config`) and emits a `repo_remote` fact at init time. That's a static identity fact. This connector is different — it's the live API connector for asking Claude things like *"what PRs are open right now?"*. They coexist; setting up this MCP doesn't disturb the fact emitter.

## Set it up

The fastest way is the unified setup command:

```text
/company-brain:setup
```

When it gets to GitHub (auto-detected if `GITHUB_TOKEN`, `GITHUB_PAT`, or `GH_TOKEN` is in your project's `.env`), it'll:

1. Ask you to **generate a GitHub Personal Access Token** (instructions below).
2. Run `claude mcp add --transport http --scope user --header "Authorization: Bearer <PAT>" github "https://api.githubcopilot.com/mcp"`.
3. Edit `.company-brain/manifest.yaml` to record `connectors.github.auto_detected: true`.
4. Tell you to `/exit` and restart so the MCP loads.

## Generating a Personal Access Token

1. Open https://github.com/settings/tokens (or **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)**).
2. Use a **classic** token — fine-grained tokens currently don't work with the Copilot MCP endpoint.
3. Click **Generate new token (classic)**. Name it `claude-code-mcp` or similar.
4. **Expiration**: 60 or 90 days. Set a calendar reminder to rotate before it expires (no auto-refresh).
5. **Scopes**:
   - **Required**: `repo` (read/write on accessible repos).
   - **Recommended**: `read:org` (org repos), `gist` (gist access).
   - **Avoid**: `delete_repo` and any other destructive scopes you don't actually need.
6. Click **Generate token**. **Copy it immediately** — shown only once. Starts with `ghp_`.

## Use it

```
What's the diff on PR #42 in this repo?
Show me all open PRs across the joygram org.
Are there any issues labeled "bug" that have been open >30 days?
What was the last commit on main?
Search the org for any code that uses our deprecated auth pattern.
```

Claude calls `@github`, scoped automatically to whatever your PAT has access to.

## Why one global MCP works

Unlike Supabase (one MCP per project) or Sentry (one MCP per org), GitHub's MCP is **single global** — the PAT controls visibility. If your PAT has access to all your orgs and repos, the same MCP serves all your projects. No per-project URL tweaks.

## Multi-account users

If you have multiple GitHub accounts (personal + work), register them as separate MCPs:

```bash
claude mcp add --transport http --scope user --header "Authorization: Bearer <pat-personal>" \
  github-personal "https://api.githubcopilot.com/mcp"
claude mcp add --transport http --scope user --header "Authorization: Bearer <pat-work>" \
  github-work "https://api.githubcopilot.com/mcp"
```

The plugin's setup command currently assumes a single MCP named `github`. Multi-account alias support is on the roadmap.

## Token rotation

Classic PATs expire. When yours does:

1. Go to GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic).
2. Generate a new token with the same scopes.
3. Run:
   ```bash
   claude mcp remove github
   claude mcp add --transport http --scope user --header "Authorization: Bearer <new-pat>" \
     github "https://api.githubcopilot.com/mcp"
   ```
4. `/exit` and restart Claude Code.

## What gets written, where

| File | Scope | What |
|---|---|---|
| `~/.claude.json` | per-machine, all projects | GitHub MCP entry, including the PAT in the Authorization header. |
| `<project-root>/.company-brain/manifest.yaml` | per project | `connectors.github.auto_detected: true` |
| `<project-root>/.company-brain/facts.sqlite` | per project | A row contributing `github` to `active_integrations`. |

## PAT security

The PAT is stored in plaintext in `~/.claude.json`. Treat it like AWS credentials:
- `~/.claude.json` is in your home directory — don't commit, don't share.
- Use the minimum scopes needed.
- Set short expiration (60 days max recommended).
- If the laptop is compromised, revoke the PAT in GitHub → Developer settings → Personal access tokens → Revoke. Then `claude mcp remove github` to clear the local copy.

## Why classic and not fine-grained PATs

The Copilot MCP endpoint (`https://api.githubcopilot.com/mcp`) currently only accepts classic PATs. Fine-grained tokens fail authentication. This may change in the future; if so, the plugin will recommend fine-grained at that point. For now: classic PAT, scoped tightly.
