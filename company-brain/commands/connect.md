---
description: Connect a single connector (sentry, supabase, posthog, github, ga4) to Company Brain. Targeted alternative to /company-brain:setup — only runs the recipe for the named connector. Use after seeing ⚠ or ○ in /company-brain:status.
disable-model-invocation: true
argument-hint: "<connector-name>"
---

You are connecting **one** specific connector to Company Brain. This is the targeted alternative to `/company-brain:setup` (which iterates through all connectors). Use it when the user already knows which one they want and doesn't need the full walk-through.

## Step 0 — Identify the target connector

Look at what the user typed after `/company-brain:connect`. The argument should be one of (case-sensitive): `sentry`, `supabase`, `posthog`, `github`, `ga4`.

**If the argument is empty:** show an interactive picker. First gather state:

```bash
test -f "$PWD/.company-brain/manifest.yaml" && cat "$PWD/.company-brain/manifest.yaml" || echo "NO_BRAIN"
claude mcp list
```

Then print a numbered list showing each connector with its current status (✓ / ⚠ / ○ — same logic as `/company-brain:status`). Ask the user *"Which one would you like to connect? (type the number or name)"*. Wait. Once they pick, proceed.

**If the argument is invalid (not in the supported list):** tell the user *"`<arg>` isn't supported yet. Currently supported: sentry, supabase, posthog, github, ga4. Roadmap (not yet supported): notion, gmail, gcal, drive. Run `/company-brain:status` to see roadmap details."* Stop.

**If the argument is one of the roadmap services (`notion`, `gmail`, `gcal`, `drive`):** tell the user *"`<arg>` is on the roadmap but not yet supported by the plugin. When it's added, this command will work. For now, running it isn't possible."* Stop.

## Step 1 — Verify brain exists

Run:

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory yet. Run `/company-brain:setup` first to create one — it'll detect repos and walk through full setup. After that, `/company-brain:connect <name>` works for adding additional connectors one at a time."* Stop.

## Step 2 — Check current state for this connector

Run (you may have already done this in Step 0; reuse the output if so):

```bash
cat "$PWD/.company-brain/manifest.yaml"
claude mcp list
```

Evaluate the target connector based on the manifest's `connectors.<name>` block AND `claude mcp list`:

| State | Meaning | Action |
|---|---|---|
| **✓ Fully wired** | manifest has the required scope key (sentry: `project`; supabase: `project_ref`; posthog: `auto_detected: true` or `project_id`; github: `auto_detected: true`; ga4: both `property_id` and `service_account_path`) AND `claude mcp list` shows the corresponding MCP server registered | Tell user *"<name> is already fully wired. Nothing to do."* Stop. |
| **⚠ Partial** | one side is set but the other isn't | Run only the missing piece — skip the side that's already done. E.g. if manifest scope is set but MCP isn't registered, run the global registration only. If MCP is registered but no manifest scope, edit the manifest only. |
| **○ Not configured** | neither side has anything | Run the full recipe from Step 3. |

**Per-project MCP naming (Supabase, GA4):** these connectors use per-project named MCPs. The "MCP server registered" check should look for the name stored in `manifest.connectors.<id>.mcp_name` (defaults: `supabase` for legacy, `supabase-<project-slug>` after migration; `ga4-analytics` for legacy, `ga4-<project-slug>` after migration). If the manifest has `mcp_name` set but `claude mcp list` shows ONLY the legacy name, this is the migration case — surface ⚠ partial and recommend re-running the recipe to migrate. If the manifest does NOT have `mcp_name` and only legacy is registered, recommend re-running the recipe to migrate to per-project naming.

## Step 3 — Run the recipe

Read the file at `${CLAUDE_PLUGIN_ROOT}/commands/setup.md` and find the section under "## Step 3 — Per-connector configuration" titled `### <connector>`. The exact headings to look for:

- `### Sentry`
- `### Supabase`
- `### PostHog`
- `### GitHub (live API MCP)`
- `### GA4 (Google Analytics 4)`

Follow ONLY that connector's recipe block (its "3a", "3b", "3c" etc. substeps). Skip:
- Step 1 (init script run) of setup.md — we've already established the brain exists
- Step 2 of setup.md — we already determined the target connector's state in Step 2 above
- All other connectors' recipes
- Step 4 of setup.md (re-run init) — we'll do that ourselves in Step 4 below
- Step 5 of setup.md (final wrap-up) — we'll handle that ourselves in Step 5 below

If the connector is in **⚠ Partial** state, skip whichever sub-step is already done (e.g. skip "3a Register MCP globally" if `claude mcp list` shows it registered; skip "3b Per-project manifest" if the manifest scope is already set).

## Step 4 — Refresh facts

Once the recipe completes, run init to refresh the `active_integrations` fact:

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

Show the user the relevant lines (the `active_integrations` fact and the connector's line in the `Connectors detected:` section). Skip the rest of the summary.

## Step 5 — Final wrap-up

**If a new MCP was registered globally in Step 3** (i.e. `claude mcp add` was run for the first time on this connector), print this block exactly:

```
═══════════════════════════════════════════════════════════════════════
✅ <connector-name> wired for this project.

ONE LAST STEP — because we registered a new global MCP:

  1.  /exit                     ← close this Claude Code session
  2.  claude                    ← start a fresh one (in any terminal)
  3.  /mcp                      ← only if <connector-name> uses OAuth
                                  (sentry, posthog) — find it, press Enter,
                                  Authenticate, complete browser flow.
                                  PAT/JSON-based ones (supabase, github, ga4)
                                  are ready immediately on session start.

MCPs registered via `claude mcp add` (at any scope — user or local) are only
loaded at session boot, so a fresh `claude` process is required.
/reload-plugins is not enough.
═══════════════════════════════════════════════════════════════════════
```

**If you only edited the manifest** (no new MCP registered — e.g. for ⚠ Partial → ✓ where MCP was already registered, only the project scope needed to be added), tell the user:

```
✅ <connector-name> manifest scope set for this project.

No restart needed — just open a fresh Claude Code session here to pick up
the updated SessionStart digest. The global MCP was already registered.
```

If anything errored along the way, surface the full error and stop. Don't try to recover by editing `~/.claude.json` directly — that's version-fragile. Suggest the user re-run `/company-brain:connect <name>` after addressing the underlying issue.
