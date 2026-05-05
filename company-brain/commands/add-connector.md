---
description: Add a connector (Sentry, Supabase, etc.) to Company Brain — configures the global MCP plus the per-project scope in one interactive flow.
disable-model-invocation: true
---

You are running the Company Brain "add connector" flow. Your job is to interactively walk the user through configuring a connector at **two levels**:

1. **Global** — the MCP server in `~/.claude/settings.json` (one-time per machine, per connector)
2. **Per-project** — the scope in `<project-root>/.company-brain/manifest.yaml` (per project)

Both levels need to be set up for a connector to actually work. You handle both. The user does NOT edit any file by hand.

## Step 0: Identify the connector

Look at what the user typed after `/company-brain:add-connector`. The argument should be one of:

- `sentry` — currently supported
- `supabase`, `posthog`, `notion`, `gmail`, `gcal`, `drive`, `ga` — **not yet supported**, on the roadmap

If the user gave no argument, or gave an unsupported connector name, ask: *"Which connector? Currently supported: `sentry`. (Roadmap: supabase, posthog, notion, gmail, gcal, drive, ga.)"* Wait for their answer. If they pick something unsupported, tell them it's on the roadmap and stop.

If they picked `sentry`, proceed to the Sentry recipe below.

---

## Recipe: Sentry

### Step 1 — Global MCP setup in `~/.claude/settings.json`

**Read** `~/.claude/settings.json` using the Read tool. The file may not exist — that's fine, treat it as empty `{}`.

Check whether the file has `mcpServers.sentry` already.

**Case A — Sentry MCP already configured globally:**
Tell the user: *"Sentry MCP is already configured globally (`<the existing url>`). Skipping global setup."* Move on to Step 2.

**Case B — Sentry MCP not yet configured globally:**

Ask the user: *"What's your Sentry organization slug? (find it at sentry.io → Organization Settings → URL slug, e.g. `duggalr`)"*. Wait for their answer.

Now write the updated `~/.claude/settings.json`:

- If the file did not exist, create it with this exact content (replacing `<org-slug>` with what the user gave you):
  ```json
  {
    "mcpServers": {
      "sentry": {
        "url": "https://mcp.sentry.dev/mcp/<org-slug>"
      }
    }
  }
  ```
- If the file existed, MERGE the new entry into it. **Preserve every other existing key and value at every level.** Specifically:
  - If `mcpServers` exists, add `sentry` to it (preserving any other entries inside `mcpServers`).
  - If `mcpServers` does not exist, add it as a new top-level key.
  - Do not change indentation or formatting of unrelated content if you can avoid it.
  - Use the Read tool first (Edit will require this anyway), then either Edit (preferred for surgical changes) or Write (if rewriting the whole file is cleaner because the structure was complex).

Tell the user: *"Added Sentry MCP to your global Claude Code config. The browser will open for OAuth the first time you call a Sentry tool. To pick up the new MCP, run `/reload-plugins` after this command finishes."*

### Step 2 — Per-project scope in `.company-brain/manifest.yaml`

Use the Bash tool to confirm a brain exists at the user's current project root:
```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

**If `NO`:** tell the user *"No Company Brain in this directory. Run `/company-brain:company-brain-init` first, then re-run this command."* and stop.

**If `YES`:** Read `<project-root>/.company-brain/manifest.yaml`. Check whether it already has `connectors.sentry.project`.

**Case A — Sentry already scoped for this project:**
Tell the user: *"Sentry is already configured for this project (project=`<the existing slug>`). Update it?"* Wait for their answer (y/n).
- If `n`: skip the rest of Step 2 and go to Step 3.
- If `y`: continue to ask for the new slug.

**Case B — Sentry not yet scoped for this project (or user said yes to update):**

Ask: *"What's the Sentry project slug for this project? (find it in the URL of any issue at sentry.io, e.g. `ai-birthday-frontend`)"*. Wait for the answer.

Now edit `<project-root>/.company-brain/manifest.yaml` using the Edit tool to add or update the `connectors.sentry.project` field. **Preserve all other existing manifest content.** The result should look like:

```yaml
project: <existing>
repos:
  - <existing repos preserved>
connectors:
  sentry:
    project: <new slug>
    # auto_detected: true   ← preserve this if it was there
```

Notes:
- If `connectors:` block doesn't exist, add it.
- If `connectors.sentry` exists with `auto_detected: true` (or any other keys), preserve those alongside the new `project:` key.
- If you're not sure how to do this surgically with Edit, just Read the whole file, parse mentally, and Write the corrected content back.

### Step 3 — Re-run init so the `active_integrations` fact gets emitted

Run the init script via the Bash tool:

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

Show the user the markdown summary. They should see:
- A `Connectors detected:` (or similar) section in the summary mentioning Sentry with the project slug
- A new `active_integrations` fact under the project entity

### Step 4 — Confirm + tell user what's next

Wrap up:

- If Step 1 newly added Sentry to global config: *"Run `/reload-plugins` to pick up the new MCP, then open a fresh Claude Code session in this directory and try asking: 'What are the latest unresolved Sentry issues?'. The browser will open once for OAuth on first use."*
- If Step 1 was skipped (already global): *"Sentry is wired for this project. Open a fresh Claude Code session here and try asking: 'What are the latest unresolved Sentry issues?'."*

If anything in Steps 1–3 errored, surface the full error and stop.
