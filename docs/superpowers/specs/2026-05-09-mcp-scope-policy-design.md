# MCP Scope Policy Design

**Date:** 2026-05-09
**Author:** Rahul (with Claude)
**Status:** Approved, ready for implementation plan

## Problem

The `company-brain` plugin currently registers every connector MCP at `--scope user`. This means project-bound MCPs (e.g. `supabase-joygram`, `ga4-joygram`) are loaded into every Claude Code session globally, regardless of which project the user is `cd`'d into.

Concrete symptom (observed 2026-05-09): inside the `ai_educational_video_generation` project, `claude mcp list` shows `supabase-joygram` and `ga4-joygram` alongside this project's own MCPs. The joygram MCPs cannot answer questions about this project (they are hardcoded to a different Supabase project / GA4 property), so they are pure clutter and a confusion vector.

A recent feature ("per-project MCP naming for GA4 + legacy migration", commit `1917aba`) introduced per-project *naming* but did not change the *scope* — naming alone prevents collision but does not isolate per project.

## Goal

Enforce a scope policy where each connector lives at the scope level that matches its actual binding, so each project sees only the MCPs that can answer questions about it.

## Non-goals

- Sharing MCP config across collaborators via committed `.mcp.json`. This is a single-developer setup.
- Refactoring the connector flow into a generic abstraction. The current per-connector handling is fine.
- Building a long-lived migration command. This is a one-time cleanup.

## Design

### Connector taxonomy

Each connector falls into one of two classes based on whether the MCP server's *configuration* (URL or env) hardcodes a specific external project:

| Connector | What's hardcoded in the MCP config | Class | Scope |
|---|---|---|---|
| Supabase | URL contains `project_ref=<ref>` and `Authorization: Bearer <PAT>` header | Project-bound | `local` |
| GA4 | Env pins `GA4_PROPERTY_ID=<id>` + service-account JSON path | Project-bound | `local` |
| GitHub | PAT in `Authorization` header; URL is generic (`api.githubcopilot.com/mcp`) | Account-bound | `user` |
| Sentry | Org slug embedded in URL (`mcp.sentry.dev/mcp/<org-slug>`) | Account-bound (single org per dev in practice) | `user` |
| PostHog | OAuth token covers all account projects | Account-bound | `user` |

### Why `local` rather than `project` scope for project-bound MCPs

Claude Code offers three scopes:

- `user` — `~/.claude.json` top-level `mcpServers`, loaded in every session.
- `project` — `.mcp.json` in repo root, loaded only in that project, intended for sharing via git.
- `local` — `~/.claude.json` under `projects.<absolute-path>.mcpServers`, loaded only when cwd matches that path, machine-private.

`project` scope is rejected because the MCP entries contain credentials (Supabase PAT in an `Authorization` header) and committing them is unsafe. Wiring through env vars is technically possible but adds setup friction for a single-developer workflow.

`local` scope satisfies the requirements: per-project isolation + secrets stay in `~/.claude.json` (already machine-private and never committed) + no need for shareable config.

### Manifest

No schema change. The existing `connectors.<id>.mcp_name` field continues to record which MCP name to call for project-bound connectors. Dashboard, digest, status-page, and other consumers already read it.

### Code changes

In the plugin (`/Users/rahul/Documents/projects/ai_teams_testing/company-brain/`):

1. `commands/setup.md` — Supabase section (lines ~140–155) and GA4 section (line ~337): change `--scope user` to `--scope local`.
2. `commands/connect.md` — same change wherever it materially registers Supabase or GA4.
3. `docs/connectors/supabase.md` — update example commands and the explanatory paragraph about user-scope MCPs needing session restart (still true for local scope, language can stay or be tightened).
4. `docs/connectors/ga4.md` — same.
5. Account-bound connectors (`github.md`, `sentry.md`, `posthog.md`) and their corresponding sections in `setup.md` are unchanged — they remain `--scope user`.
6. Top-level `README.md` — add a short "Scope policy" section that explains the project-bound vs account-bound split and points to per-connector docs.

The "ONE LAST STEP — restart Claude Code" message that init prints after registering a new MCP applies to local scope just as much as user scope (`claude mcp add` writes to `~/.claude.json` either way; both require session boot). The wording can stay; only the *file location within `~/.claude.json`* differs between scopes.

### Migration

The four existing user-scope project-bound MCPs are wiped and re-created at `local` scope by re-running the plugin's setup flow.

One-time cleanup commands:

```
claude mcp remove ga4-joygram -s user
claude mcp remove supabase-joygram -s user
claude mcp remove ga4-ai_educational_video_generation -s user
claude mcp remove supabase-ai_educational_video_generation -s user
```

After cleanup, the user runs `/company-brain:setup` (or the equivalent connector flow) inside each project. The fixed plugin code registers Supabase and GA4 at `--scope local`, scoped to that project's path.

A persistent migration command was considered (`/company-brain:migrate-scopes`) and rejected: only two projects to migrate, the re-onboarding doubles as the test for the new flow, and the `~/.claude.json` schema is documented as version-fragile.

### Verification

Three checkpoints, run by the user after code changes land:

1. **Cleanup verifies.** Run the four `mcp remove` commands. `claude mcp list` shows no `supabase-*` or `ga4-*` at user scope. Account-bound MCPs untouched.
2. **Re-onboard joygram.** `cd ~/Documents/projects/joygram`, fresh Claude session, run setup, `/exit && claude`, `claude mcp list`. Pass criteria: `supabase-joygram` and `ga4-joygram` show ✓ Connected; `claude mcp list` from `cd ~` does NOT show them; account-bound MCPs visible everywhere.
3. **Re-onboard ai_educational_video_generation, prove isolation.** Same flow. Pass criteria: only this project's `supabase-*` and `ga4-*` are visible from this directory. `supabase-joygram` and `ga4-joygram` are NOT visible. Asking "what's our pageview count for the last 30 days?" returns this project's GA4 data.

If Checkpoint 3 passes, the policy is validated and the same pattern applies to any future project onboarded via `/company-brain:setup`.

## Open questions

None at design time. Implementation may surface edge cases — for example, whether `claude mcp add --scope local` resolves the project path correctly when invoked from inside a subdirectory of the project. The implementation plan should include a smoke test for this.
