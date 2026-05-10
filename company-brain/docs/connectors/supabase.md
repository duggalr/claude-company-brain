# Supabase

Adds Supabase as a live MCP connector. Claude can query the project's database (schema, table contents, row counts), inspect storage, and run read-only SQL — all scoped to the right Supabase project automatically.

## Set it up

The fastest way is the unified setup command:

```text
/company-brain:setup
```

When it gets to Supabase, it'll:

1. Run `claude mcp list` to check if Supabase is already registered globally. If not:
   - Auto-detect (or ask for) your **Supabase project ref** — the subdomain of your project URL. For `https://abc123.supabase.co` the ref is `abc123`. Find it at supabase.com → Settings → General → Reference ID.
   - Ask for a **Supabase Personal Access Token** (PAT). Generate one at https://supabase.com/dashboard/account/tokens. Treat it like a password — it's stored locally in `~/.claude.json`, never in the manifest or repo.
   - Run `claude mcp add --transport http --scope local --header "Authorization: Bearer <pat>" supabase "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"`.
2. Read your project's `.company-brain/manifest.yaml`. If Supabase's project ref isn't set, edit the manifest to add `connectors.supabase.project_ref: <ref>`.
3. Re-run init so the `active_integrations` fact gets emitted.
4. Tell you to `/exit`, restart Claude Code (so the new local-scope MCP is loaded).

## Final manual step (one-time, after setup)

Same as Sentry — local-scope MCPs added via `claude mcp add` are only loaded at session boot, not at `/reload-plugins`. So:

1. `/exit` your current Claude Code session.
2. Start a fresh one: `claude`.
3. Run `claude mcp list` from a shell to confirm `supabase` shows up.

Note: Supabase's MCP uses the PAT directly — there's no separate OAuth step like Sentry. Once `claude mcp add` writes the header to `~/.claude.json`, the MCP is authenticated as long as the token is valid.

## Use it

In any Claude Code session in a project that has Supabase configured (i.e. its manifest has `connectors.supabase.project_ref: <ref>`), the SessionStart digest tells Claude what scope to use. Then ask things like:

- *"What tables exist in this project's database?"*
- *"How many users signed up in the last 7 days?"*
- *"Show me the schema for the `messages` table."*
- *"Summarize the structure of all tables."*

Claude calls the `supabase` MCP scoped to your project's ref automatically.

## Read-only by default

The setup command uses `read_only=true` in the URL. This forces all queries through a Postgres read-only role, preventing accidental writes from Claude. **This is intentional and recommended** — the LLM-driven query path should be read-only.

If you actually need write access from Claude (e.g. seeding data, running migrations conversationally), you can re-register without the flag:

```bash
claude mcp remove supabase
claude mcp add --transport http --scope local \
  --header "Authorization: Bearer <pat>" \
  supabase "https://mcp.supabase.com/mcp?project_ref=<ref>"
```

Note the URL no longer has `&read_only=true`. Use cautiously — Claude can now mutate your database.

## What gets written, where

| File | Scope | Written by | What |
|---|---|---|---|
| `~/.claude.json` | per-machine, this project | `claude mcp add` CLI | The Supabase MCP entry under `projects.<your-path>.mcpServers` (local scope), including the PAT header. |
| `<project-root>/.company-brain/manifest.yaml` | per project | `/company-brain:setup` (Edit tool) | `connectors.supabase.project_ref: <ref>` — the public ref, no token. |
| `<project-root>/.company-brain/facts.sqlite` | per project | `init` script | A row: `entity=<project>`, `attribute=active_integrations`, `value=...,supabase,...` |

## Updating / removing

To **change the project ref or PAT** (e.g. fix a typo, rotate token): there's no in-place edit; remove and re-add.

```bash
claude mcp remove supabase
claude mcp add --transport http --scope local \
  --header "Authorization: Bearer <new-pat>" \
  supabase "https://mcp.supabase.com/mcp?project_ref=<correct-ref>&read_only=true"
```

To **change the per-project scope** (different ref for this Company Brain): re-run `/company-brain:setup`. It'll detect the existing config and ask if you want to update.

## Per-project naming

The plugin registers Supabase MCPs with project-specific names (`supabase-<your-project-slug>`) so multiple projects on the same machine can each have their own Supabase scoping. The MCP name is stored in `manifest.yaml`:

```yaml
connectors:
  supabase:
    project_ref: vdpwuscueiujlkdwgewi
    mcp_name: supabase-aiedu
```

When the plugin queries `@supabase` in this project, it actually invokes `@supabase-aiedu`. Other projects on the same machine have their own MCPs (`supabase-joygram`, `supabase-poolshark`, etc.). They don't collide.

### Migrating from a legacy install

If you set up the plugin before per-project naming shipped, you'll have a global `supabase` MCP that's tied to one specific project's `project_ref`. Re-run `/company-brain:connect supabase` (or `/company-brain:setup`) on each project that uses Supabase. The recipe will detect the legacy MCP, rename it to `supabase-<project-slug>` (preserving the PAT and project_ref), and write `mcp_name` to the manifest.

For multiple projects, repeat per project — each gets its own per-project named MCP.

## Multi-project Supabase users

Supabase's MCP requires the project ref to be baked into the URL — so each Supabase project = one MCP entry. If you work across multiple Supabase projects (joygram-prod, joygram-staging, sandbox), register them with distinct names:

```bash
claude mcp add --transport http --scope local \
  --header "Authorization: Bearer <pat>" \
  supabase-prod "https://mcp.supabase.com/mcp?project_ref=PROD_REF&read_only=true"

claude mcp add --transport http --scope local \
  --header "Authorization: Bearer <pat>" \
  supabase-staging "https://mcp.supabase.com/mcp?project_ref=STAGING_REF&read_only=true"
```

The plugin's setup command currently assumes a single MCP named `supabase`. Multi-project alias support (multiple Supabase MCPs per project's brain) is on the roadmap.

## PAT security

The PAT is stored in plaintext in `~/.claude.json`. That's a known limitation of MCP HTTP auth currently. Treat the file like AWS credentials:

- Don't commit it (your home dir isn't a repo).
- Don't share it.
- Rotate the PAT periodically (and re-run `claude mcp remove` + `claude mcp add` with the new one).
- If the laptop is compromised, regenerate the token in Supabase and run `claude mcp remove supabase` to clear the stored copy.
