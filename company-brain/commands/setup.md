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

Read the current state of the manifest to see what's already configured:

```bash
cat "$PWD/.company-brain/manifest.yaml"
```

For each connector in the supported list (currently: **sentry**), evaluate against the manifest:

- **Already fully configured** — `connectors.<name>` has all required scope keys (Sentry: `project`). Tell the user: *"<name> is already configured for this project. Skipping."* Move to the next connector.
- **Auto-detected but needs scope** — `connectors.<name>.auto_detected: true` is set but the scope key is missing. Skip the "do you want this?" question and go straight to configuring (Step 3).
- **Not configured and not auto-detected** — ask the user: *"Do you want to wire <name> for this project? (y/n)"*. If yes, proceed to Step 3. If no, skip.

Currently the only supported connector is **sentry**. (Roadmap: supabase, posthog, notion, gmail, gcal, drive, ga.)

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
