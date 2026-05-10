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

#### 3a. Compute the per-project MCP name

Read `.company-brain/manifest.yaml` to get the project slug from the `project` field. The Supabase MCP for THIS project will be named `supabase-<project-slug>` (e.g., `supabase-joygram` for a project named `joygram`).

This per-project naming lets multiple projects on the same machine each have their own Supabase MCP without collision. The manifest's `connectors.supabase.mcp_name` field records which name this project uses.

#### 3b. Check current state

Run:

```bash
claude mcp list
```

Identify which of these is true:

- **A. `supabase-<project-slug>` already registered** — already migrated/installed. Move to 3d to verify the manifest matches.
- **B. Legacy `supabase` registered, per-project `supabase-<project-slug>` is NOT** — this is the migration case (the user previously installed before per-project naming shipped). Tell them: *"Found legacy global 'supabase' MCP without project naming. Migrating to 'supabase-<project-slug>' for cross-project safety. The PAT and project_ref are preserved; only the MCP name changes."* Then proceed to 3c with `MIGRATE` mode.
- **C. Neither registered** — fresh install. Proceed to 3c with `FRESH` mode.

#### 3c. Register the MCP under the per-project name

**Step 3c.i — Project ref.** Read `.company-brain/manifest.yaml` to see if `connectors.supabase.project_ref` was auto-extracted from `.env` already.

- If yes, confirm with the user: *"I detected your Supabase project ref as `<ref>` from your `.env` files. Use that?"* (y/n)
- If no, or if the user said no, ask: *"What's your Supabase project ref? (the subdomain of your project URL — e.g. for `https://abc123.supabase.co` the ref is `abc123`. Find it at supabase.com → your project → Settings → General → Reference ID.)"*

Wait for the answer. The ref is lowercase alphanumeric/hyphen, no dots or slashes.

**Step 3c.ii — Personal Access Token.** Tell the user (verbatim):

*"Now generate a Supabase Personal Access Token. Steps:*
> *1. Open https://supabase.com/dashboard/account/tokens (or supabase.com → Account → Access Tokens).*
> *2. Click "Generate new token". Name it `claude-code-mcp` or similar. Select the scopes you want (read-only is safest — the MCP URL also enforces read_only=true).*
> *3. Copy the token (starts with `sbp_`). It's shown only once.*
> *4. Paste it here when ready.*

*The token will be stored in your local Claude Code config (`~/.claude.json`, machine-private) — never in the project's manifest or repo. Treat it like a password."*

Wait for the user to paste the PAT. (It should look like `sbp_<long-base64-ish-string>`.)

**Step 3c.iii — Register or migrate.**

If MIGRATE mode (legacy `supabase` exists):

```bash
claude mcp remove supabase
claude mcp add --transport http --scope local --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```

If FRESH mode:

```bash
claude mcp add --transport http --scope local --header "Authorization: Bearer <PAT>" supabase-<project-slug> "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"
```

Substitute the user's PAT, project ref, and the computed per-project slug. The user approves.

Verify with `claude mcp list` and confirm `supabase-<project-slug>` now appears.

#### 3d. Per-project scope in manifest

Read `.company-brain/manifest.yaml`. Update the `connectors.supabase` block to ensure both `project_ref` and `mcp_name` are set:

```yaml
connectors:
  supabase:
    project_ref: <ref>
    mcp_name: supabase-<project-slug>
    # auto_detected: true   ← preserve if present
```

Use the Write tool to rewrite the manifest with these updates. Preserve any existing keys including `auto_detected: true`.

**DO NOT write the PAT to the manifest.** It's already stored in `~/.claude.json` by `claude mcp add`. The manifest only stores the public ref + the MCP name.

---

### PostHog

#### 3a. Register PostHog MCP globally (if not already registered)

Run:

```bash
claude mcp list
```

If `posthog` is already registered, tell the user *"PostHog MCP already registered globally — skipping global step."* and move to 3b.

If not, register it (no scope info needed in URL — single MCP serves all PostHog projects, OAuth handles account scoping on first use):

```bash
claude mcp add --transport http --scope user posthog "https://mcp.posthog.com/mcp"
```

Verify with `claude mcp list`. Then tell the user:

*"PostHog MCP registered. After this command finishes and you restart Claude Code, run `/mcp` and authenticate `posthog` (browser-based OAuth, similar to Sentry). Token will cache for future sessions."*

#### 3b. Per-project scope in manifest

Read `.company-brain/manifest.yaml`. Check whether `connectors.posthog` exists.

- If `connectors.posthog.auto_detected: true` is already there from init: that's fine, no action needed (PostHog doesn't require a per-project scope key).
- If not present, ask the user (only if they explicitly asked to add PostHog without auto-detect): *"Optional — what's your PostHog project ID? (find it at app.posthog.com → Project Settings → Project ID. You can skip this if you only have one PostHog project; the MCP defaults to the OAuth-scoped account.)"* Wait. If they skip, just write `auto_detected: true`. If they provide an ID, write both `auto_detected: true` and `project_id: <id>`.

The manifest end-state:

```yaml
connectors:
  posthog:
    auto_detected: true
    project_id: <id>   # optional
```

---

### GitHub (live API MCP)

> Note: this is the GitHub *live API* MCP — separate from the existing GitHub *fact emitter* (which auto-detects `repo_remote` from `.git/config`). The fact emitter keeps working unchanged. This MCP gives Claude live access to issues, PRs, code search, etc.

#### 3a. Register GitHub MCP globally (if not already registered)

Run:

```bash
claude mcp list
```

If `github` is already registered, tell the user *"GitHub MCP already registered globally — skipping global step."* and move to 3b.

If not:

**Step 3a.i — Personal Access Token.** Tell the user (verbatim):

*"Now generate a GitHub Personal Access Token. Steps:*
> *1. Open https://github.com/settings/tokens (or GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)). Use a **classic** token — fine-grained tokens don't currently work with the Copilot MCP endpoint.*
> *2. Click "Generate new token (classic)". Name it `claude-code-mcp` or similar.*
> *3. Set expiration (60 or 90 days recommended — calendar-reminder yourself to rotate).*
> *4. Select scopes — minimum: `repo`. Optional additional: `read:org`, `gist`. (Avoid `delete_repo` and other destructive scopes.)*
> *5. Click Generate. Copy the token (starts with `ghp_`). Shown only once.*
> *6. Paste it here when ready.*

*The token gets stored in `~/.claude.json` (machine-private) — never in the project's manifest or repo. Treat it like a password."*

Wait for the PAT.

**Step 3a.ii — Register the MCP.** Run:

```bash
claude mcp add --transport http --scope user --header "Authorization: Bearer <PAT>" github "https://api.githubcopilot.com/mcp"
```

Verify with `claude mcp list`.

#### 3b. Per-project manifest

GitHub MCP has no per-project scope (PAT controls visibility — it can see all repos the PAT has access to). Just record the auto_detected signal:

```yaml
connectors:
  github:
    auto_detected: true
```

If the manifest already has this from init, no action needed.

---

### GA4 (Google Analytics 4)

> GA4 has the most involved setup of any supported connector — it requires a Google Cloud service account JSON file. **Before running this connector setup**, the user needs to complete prerequisites at [docs/connectors/ga4.md](../docs/connectors/ga4.md). If they haven't, point them there and skip GA4 in this run.

#### 3a. Confirm prerequisites

Ask the user: *"GA4 setup requires a Google Cloud service account JSON file and your GA4 property ID. Have you already done this setup? (See `company-brain/docs/connectors/ga4.md` for the full prerequisites — Google Cloud project, Analytics Data API enabled, service account created and granted Viewer access on the GA4 property, JSON key downloaded.)"*

- If user says **no**, tell them: *"Skipping GA4 for now. When you've completed the prerequisites in `docs/connectors/ga4.md`, re-run `/company-brain:setup` and it'll pick up GA4 then."* Continue to Step 4.
- If user says **yes**, proceed.

#### 3b. Install the GA4 MCP package into a dedicated venv

First check if the venv already exists:

```bash
test -x ~/.venvs/ga4-mcp/bin/ga4-mcp-server && echo "INSTALLED" || echo "MISSING"
```

If the output is `INSTALLED`, the package is already installed in the right place. Tell the user: *"GA4 MCP package already installed in `~/.venvs/ga4-mcp/`."*

If the output is `MISSING`, install it now (creates an isolated venv to avoid polluting system Python):

```bash
python3 -m venv ~/.venvs/ga4-mcp && ~/.venvs/ga4-mcp/bin/pip install google-analytics-mcp
```

Verify the entry point:

```bash
ls -la ~/.venvs/ga4-mcp/bin/ga4-mcp-server
```

It should show an executable file. The MCP entry point is the console script `ga4-mcp-server` shipped with the package — **not** `python3 -m google_analytics_mcp` (that fails because the published docs are wrong about the module name; the actual module is `ga4_mcp`, but the console script bypasses that confusion).

#### 3c. Compute the per-project MCP name + check current state

Read `.company-brain/manifest.yaml` to get the project slug from the `project` field. The GA4 MCP for THIS project will be named `ga4-<project-slug>` (e.g., `ga4-joygram` for a project named `joygram`).

This per-project naming lets multiple projects on the same machine each have their own GA4 MCP without collision. The manifest's `connectors.ga4.mcp_name` field records which name this project uses.

Run:

```bash
claude mcp list
```

Identify which of these is true:

- **A. `ga4-<project-slug>` already registered** — already migrated/installed. Move to 3e to verify the manifest matches.
- **B. Legacy `ga4-analytics` registered, per-project `ga4-<project-slug>` is NOT** — migration case. Tell the user: *"Found legacy global 'ga4-analytics' MCP without project naming. Migrating to 'ga4-<project-slug>' for cross-project safety. The service account path and property_id are preserved; only the MCP name changes."* Then proceed to 3d with `MIGRATE` mode.
- **C. Neither registered** — fresh install. Proceed to 3d with `FRESH` mode.

#### 3d. Gather property_id + service account path, then register

**Step 3d.i — Property ID and service account path.** Read `.company-brain/manifest.yaml`. Check if `connectors.ga4.property_id` and `connectors.ga4.service_account_path` are already populated (from auto-detection of `GA4_PROPERTY_ID` and `GOOGLE_APPLICATION_CREDENTIALS` env vars).

- If both present, confirm with user: *"Detected GA4 property_id=`<id>` and service_account_path=`<path>` from your env. Use these?"* (y/n)
- If user says no or values are missing, ask:
  - *"What's your GA4 property ID? (numeric, e.g. `123456789` — find it at GA4 Admin → Property settings → Property ID. NOT the Measurement ID starting with `G-`.)"*
  - *"What's the absolute path to your service account JSON key? (e.g. `/Users/you/.config/ga4-service-account.json`)"*

**Step 3d.ii — Register or migrate.**

If MIGRATE mode (legacy `ga4-analytics` exists):

```bash
claude mcp remove ga4-analytics
claude mcp add ga4-<project-slug> --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```

If FRESH mode:

```bash
claude mcp add ga4-<project-slug> --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="<service-account-absolute-path>" \
  --env GA4_PROPERTY_ID="<property-id>" \
  -- /Users/<USERNAME>/.venvs/ga4-mcp/bin/ga4-mcp-server
```

(Note the `--` separator before the command for stdio MCPs — that distinguishes flags from the subprocess arguments. Substitute the user's actual `<project-slug>`, paths, and property ID. Expand `~` in paths to absolute since the MCP runtime may not expand it.)

Verify with `claude mcp list`. Should show `ga4-<project-slug>` with type `stdio`.

If the user reports the GA4 UI rejected their service-account email (Step 5 of prerequisites threw "doesn't match a Google Account"), point them at the **v1alpha API fallback** section of `docs/connectors/ga4.md` and stop — they need to complete the access binding before the MCP can work.

#### 3e. Per-project manifest

Edit `.company-brain/manifest.yaml` to ensure `property_id`, `service_account_path`, AND `mcp_name` are all set:

```yaml
connectors:
  ga4:
    property_id: "<id>"
    service_account_path: "<path>"
    mcp_name: ga4-<project-slug>
    # auto_detected: true   ← preserve if present
```

Use the Write tool to rewrite the manifest with these updates. Preserve any existing keys including `auto_detected: true`.

**DO NOT** copy the contents of the service account JSON into the manifest. Only the *path* to the file. The file itself stays where it was downloaded (typically outside the repo).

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

MCPs registered via `claude mcp add` (at any scope — user or local) are only
loaded at session boot, so a fresh `claude` process is required.
/reload-plugins is not enough.

After step 3 (one-time), you can ask Claude:
  • "What are the latest unresolved Sentry issues for this project?"
  • "Summarize the brain — what do we know about <project>?"
  • "What facts is this brain currently tracking?"

If you only updated existing connector scopes (no new MCPs were registered),
the restart is not strictly required — just `/reload-plugins` is fine.
═══════════════════════════════════════════════════════════════════════
```

If anything in steps 1–4 errored, surface the full error and stop. Don't try to recover by editing `~/.claude.json` or `~/.claude/settings.json` directly — Claude Code's user-scope schema is strict and version-fragile. Always use the `claude mcp add` / `claude mcp remove` CLI.
