---
description: Add a connector (Sentry, Supabase, etc.) to Company Brain — configures the global MCP plus the per-project scope in one interactive flow.
disable-model-invocation: true
---

You are running the Company Brain "add connector" flow. Your job is to interactively walk the user through configuring a connector at **two levels**:

1. **Global** — register the MCP server with Claude Code via the `claude mcp add` CLI (one-time per machine, per connector). Stored at user scope so it works across all the user's projects.
2. **Per-project** — the scope in `<project-root>/.company-brain/manifest.yaml` (per project).

You handle both. The user does not edit any file by hand and does not run any CLI command themselves — you run them via the Bash tool, the user just answers questions.

---

## Step 0: Identify the connector

Look at what the user typed after `/company-brain:add-connector`. The argument should be one of:

- `sentry` — currently supported
- `supabase`, `posthog`, `notion`, `gmail`, `gcal`, `drive`, `ga` — **not yet supported**, on the roadmap

If the user gave no argument, or gave an unsupported connector name, ask: *"Which connector? Currently supported: `sentry`. (Roadmap: supabase, posthog, notion, gmail, gcal, drive, ga.)"* Wait for their answer. If they pick something unsupported, tell them it's on the roadmap and stop.

If they picked `sentry`, proceed to the Sentry recipe below.

---

## Recipe: Sentry

### Step 1 — Register Sentry MCP globally via `claude mcp add`

Sentry's MCP is HTTP-transport with OAuth. We register it at user scope so it's available in all the user's projects.

#### 1a. Check if it's already registered

Run:

```bash
claude mcp list
```

Look at the output. If a server named `sentry` is already in the list (with type `http`), tell the user: *"Sentry MCP is already registered globally. Skipping global setup."* and move on to Step 2.

If `sentry` is not in the list, proceed.

#### 1b. Ask for the user's Sentry org slug

Ask the user: *"What's your Sentry organization slug? (find it at sentry.io → Organization Settings → URL slug, e.g. `personal-ssp`. The MCP URL will scope to this org.)"*

Wait for their answer. Sanity-check it: an org slug is lowercase alphanumeric with hyphens, no spaces, no slashes.

#### 1c. Register the MCP via the CLI

Run:

```bash
claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<their-org-slug>"
```

Substitute the user's slug into the URL. Use the Bash tool — the user will be prompted to approve.

Verify the result by running:

```bash
claude mcp list
```

The output should now include a `sentry` row with type `http` and scope `user`. Show the user the new line so they know it's registered.

If `claude mcp list` still doesn't show sentry, surface the error and stop. Don't try to fix it by editing `~/.claude.json` or `~/.claude/settings.json` directly — those file-level edits are version-fragile and rejected by current Claude Code's schema. The CLI is the supported interface.

#### 1d. Tell the user about OAuth

Tell the user:

*"Sentry MCP is registered globally at user scope. **Two follow-ups you need to do manually after this command finishes:***

> *1. **Fully restart your Claude Code session** (`/exit`, then `claude` again). User-scope MCPs added via `claude mcp add` are only loaded at session boot — `/reload-plugins` only handles plugin-distributed MCPs, not CLI-registered user-scope ones. Different code path.*
> *2. In the fresh session, run `/mcp`, find `sentry` in the list (it'll show `! Needs authentication`), press Enter, choose Authenticate. Browser opens, you authorize the `personal-ssp` org once, token caches to `~/.sentry/mcp.json`.*

*Both of these need to happen once. After that, Sentry just works in any session."*

### Step 2 — Per-project scope in `.company-brain/manifest.yaml`

Use the Bash tool to confirm a brain exists at the user's current project root:

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

**If `NO`:** tell the user *"No Company Brain in this directory. Run `/company-brain:company-brain-init` first, then re-run this command."* and stop.

**If `YES`:** Read `<project-root>/.company-brain/manifest.yaml`. Check whether it already has `connectors.sentry.project`.

**Case A — Sentry already scoped for this project:**
Tell the user: *"Sentry is already configured for this project (project=`<the existing slug>`). Update it?"* Wait for their answer (y/n).
- If `n`: skip the rest of Step 2, go to Step 3.
- If `y`: continue to ask for the new slug.

**Case B — Sentry not yet scoped for this project (or user said yes to update):**

Ask: *"What's the Sentry project slug for this project? (find it in the URL of any issue at sentry.io, e.g. `joygram-io-backend`)"*. Wait for the answer.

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
- A `Connectors detected:` section in the summary mentioning Sentry with the project slug
- A new `active_integrations` fact under the project entity

### Step 4 — Wrap up

Tell the user:

*"Sentry is now wired for this project. Two follow-ups (one-time, only if you haven't done them already):*
> *1. **Fully restart Claude Code** — `/exit` and then `claude` again. The new user-scope MCP only appears in fresh sessions; `/reload-plugins` is not enough.*
> *2. In the fresh session, run `/mcp`, find `sentry`, hit Enter, choose Authenticate, complete OAuth in your browser.*

*Then ask things like 'What are the latest unresolved Sentry issues?' — Claude will scope the call to `<the-project-slug-the-user-gave>` automatically via the digest."*

If anything in Steps 1–3 errored, surface the full error and stop. Don't try to recover by editing `~/.claude.json` or `~/.claude/settings.json` directly — that's version-fragile. Better to bubble up the error and let the user re-run after addressing it.
