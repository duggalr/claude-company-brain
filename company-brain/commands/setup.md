---
description: First-time setup for Company Brain in this project — initializes the brain, detects repos, and walks through connector configuration interactively.
disable-model-invocation: true
---

You are running Company Brain's "setup" flow. Your job is to take the user from "no brain" to "fully configured brain, ready to use" in a single conversational flow. You handle everything: running the init script, registering global MCPs via the CLI, writing per-project scope to the manifest, and giving the user a clear final-step block.

The user does not edit any file by hand and does not run any CLI command themselves — you run them via the Bash tool, the user just answers questions.

---

## Step 1 — Run init script

Run via Bash:

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

Show the user the markdown summary verbatim.

If init reports "No repos configured" because the user is in a directory without git anywhere, stop here and tell them: *"This directory has no git repos detected. Add repos to `.company-brain/manifest.yaml` manually (or `cd` to a project that has git subdirectories) and run setup again."*

Otherwise continue.

## Step 2 — Determine which connectors need attention

Read both the **manifest** (per-project state) and the **global MCP registration list**. A connector is only "fully configured" when BOTH are in place.

```bash
cat "$PWD/.company-brain/manifest.yaml"
claude mcp list
```

For each connector in the supported list (currently: **sentry**, **supabase**), evaluate against the union:

- **Fully configured** — manifest has all required scope keys (Sentry: `project`; Supabase: `project_ref`) AND `claude mcp list` shows the corresponding MCP server registered. Tell the user: *"<name> is already configured for this project. Skipping."* Move to the next connector.
- **Manifest scope set but MCP not registered globally** — this can happen when `auto_detected: true` populated the manifest from `.env` but the user hasn't run `claude mcp add` yet. Tell the user: *"<name> manifest scope is set (e.g. project_ref=...), but the global MCP isn't registered yet. Want to register it now? (y/n)"*. If yes, run Step 3 starting from the global-registration substep (3a) — but skip the scope question since we already have it from the manifest. If no, skip and warn that `@<name>` queries won't work until they register.
- **Auto-detected but no scope** — `connectors.<name>.auto_detected: true` is set but the scope key is missing. Skip the "do you want this?" question and go straight to configuring (Step 3 fully).
- **Not configured and not auto-detected** — ask the user: *"Do you want to wire <name> for this project? (y/n)"*. If yes, proceed to Step 3. If no, skip.

Process connectors in this order: **sentry**, then **supabase**. (Roadmap: posthog, notion, gmail, gcal, drive, ga.)

---

## Step 3 — Per-connector configuration

### Sentry

#### 3a. Register Sentry MCP globally (if not already registered)

Run:

```bash
claude mcp list
```

If the output shows `sentry` already registered (any status — connected, needs authentication, etc.) tell the user: *"Sentry MCP already registered globally — skipping global step."* and move to 3b.

If `sentry` is not in the list:

Ask: *"What's your Sentry organization slug? (find it at sentry.io → Organization Settings → URL slug, e.g. `personal-ssp`)"*. Wait for the answer.

Run:

```bash
claude mcp add --transport http --scope user sentry "https://mcp.sentry.dev/mcp/<org-slug>"
```

(Substitute the user's slug.) The user approves the Bash invocation.

Verify by running `claude mcp list` again and confirming `sentry` now appears.

#### 3b. Per-project scope in manifest

Read `.company-brain/manifest.yaml`. Check whether `connectors.sentry.project` is set.

- If already set, tell the user *"Sentry already scoped to project=<slug> for this brain. Skipping."* and continue.
- If not, ask: *"What's the Sentry project slug for this project? (find it in any issue URL at sentry.io, e.g. `joygram-io-backend`)"*. Wait for answer.

Edit `.company-brain/manifest.yaml` using the Edit tool to add or update the `connectors.sentry.project` field. Preserve all existing keys, including `auto_detected: true` if present. The result should look like:

```yaml
project: <existing>
repos:
  - <existing repos preserved>
connectors:
  sentry:
    project: <new slug>
    # auto_detected: true   ← preserve if present
```

If `connectors:` doesn't exist yet, add it. If you can't do this surgically with Edit, Read the whole file and Write the corrected content back.

---

### Supabase

#### 3a. Register Supabase MCP globally (if not already registered)

Run:

```bash
claude mcp list
```

If the output shows `supabase` already registered (any status), tell the user: *"Supabase MCP already registered globally — skipping global step."* and move to 3b.

If `supabase` is not in the list:

**Step 3a.i — Project ref.** Read `.company-brain/manifest.yaml` to see if `connectors.supabase.project_ref` was auto-extracted from `.env` already.

- If yes, confirm with the user: *"I detected your Supabase project ref as `<ref>` from your `.env` files. Use that?"* (y/n)
- If no, or if the user said no, ask: *"What's your Supabase project ref? (the subdomain of your project URL — e.g. for `https://abc123.supabase.co` the ref is `abc123`. Find it at supabase.com → your project → Settings → General → Reference ID.)"*

Wait for the answer. The ref is lowercase alphanumeric/hyphen, no dots or slashes.

**Step 3a.ii — Personal Access Token.** Tell the user (verbatim):

*"Now generate a Supabase Personal Access Token. Steps:*
> *1. Open https://supabase.com/dashboard/account/tokens (or supabase.com → Account → Access Tokens).*
> *2. Click "Generate new token". Name it `claude-code-mcp` or similar. Select the scopes you want (read-only is safest — the MCP URL also enforces read_only=true).*
> *3. Copy the token (starts with `sbp_`). It's shown only once.*
> *4. Paste it here when ready.*

*The token will be stored in your local Claude Code config (`~/.claude.json`, machine-private) — never in the project's manifest or repo. Treat it like a password."*

Wait for the user to paste the PAT. (It should look like `sbp_<long-base64-ish-string>`.)

**Step 3a.iii — Register the MCP.** Run via Bash:

```bash
claude mcp add --transport http --scope user --header "Authorization: Bearer <PAT>" supabase "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```

Substitute the user's PAT and project ref. The user approves.

Verify with `claude mcp list` and confirm `supabase` now appears.

#### 3b. Per-project scope in manifest

Read `.company-brain/manifest.yaml`. Check whether `connectors.supabase.project_ref` is set.

- If already set (matches what we just registered): skip.
- If not, edit `.company-brain/manifest.yaml` to add or update `connectors.supabase.project_ref`. Preserve any existing keys including `auto_detected: true`. Result:
  ```yaml
  connectors:
    supabase:
      project_ref: <ref>
      # auto_detected: true   ← preserve if present
  ```

**DO NOT write the PAT to the manifest.** It's already stored in `~/.claude.json` by `claude mcp add`. The manifest only stores the public ref.

---

## Step 4 — Re-run init to emit active_integrations fact

If any connector was added or updated in Step 3, run init again:

```bash
npx tsx ${CLAUDE_PLUGIN_ROOT}/scripts/init.ts "$PWD"
```

Show the user the relevant lines from the summary that confirm:
- A `Connectors detected:` section with the configured connector's project scope
- An `active_integrations` fact under the project entity

(Skip this step if no connectors were touched in Step 3.)

---

## Step 5 — Final wrap-up

Print this block verbatim to the user (substitute the project name from manifest if helpful):

```
═══════════════════════════════════════════════════════════════════════
✅ Company Brain setup complete for <project-name>.

ONE LAST STEP — only if you added a new MCP just now (e.g. Sentry):

  1.  /exit                     ← close this Claude Code session
  2.  claude                    ← start a fresh one (in any terminal)
  3.  /mcp                      ← find any MCPs marked "needs authentication",
                                  press Enter, choose Authenticate, complete OAuth
                                  in your browser.

User-scope MCPs added via `claude mcp add` are only loaded at session boot,
so a fresh `claude` process is required. /reload-plugins is not enough.

After step 3 (one-time), you can ask Claude:
  • "What are the latest unresolved Sentry issues for this project?"
  • "Summarize the brain — what do we know about <project>?"
  • "What facts is this brain currently tracking?"

If you only updated existing connector scopes (no new MCPs were registered),
the restart is not strictly required — just `/reload-plugins` is fine.
═══════════════════════════════════════════════════════════════════════
```

If anything in steps 1–4 errored, surface the full error and stop. Don't try to recover by editing `~/.claude.json` or `~/.claude/settings.json` directly — Claude Code's user-scope schema is strict and version-fragile. Always use the `claude mcp add` / `claude mcp remove` CLI.
