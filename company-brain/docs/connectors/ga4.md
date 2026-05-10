# Google Analytics 4 (GA4)

Adds GA4 as a live MCP connector. Claude can read your property's analytics — pageviews, sessions, conversion funnels, top sources/mediums, audience reports — scoped to a single GA4 property per Company Brain.

> **GA4 has the most involved setup of any supported connector.** It requires a Google Cloud service account JSON key (Google's API auth model — not OAuth, not API key). Plan ~10–15 minutes for the prerequisites the first time.

## Prerequisites — one-time per Google account

Do these steps **before** running `/company-brain:setup` for GA4. The slash command's GA4 step assumes these are already complete.

### 1. Create or pick a Google Cloud project

1. Go to https://console.cloud.google.com/.
2. Create a new project, or pick an existing one. Name doesn't matter — this is just where the API and service account live.

### 2. Enable the Google Analytics Data API

1. In your Google Cloud project, go to **APIs & Services → Library**.
2. Search for "Google Analytics Data API". Click it.
3. Click **Enable**.

### 3. Create a service account

1. Go to **APIs & Services → Credentials**.
2. Click **Create credentials → Service account**.
3. Name: `claude-code-ga4-mcp` (or similar).
4. Click **Create**. Grant it no roles in the IAM step (we'll grant access at the GA4 property level instead). Click **Continue** then **Done**.

### 4. Download the service account JSON key

1. Click into the service account you just created.
2. **Keys** tab → **Add key → Create new key → JSON**.
3. Click **Create**. The JSON file downloads to your machine.
4. **Move it to a safe location outside any git repo.** Recommended: `~/.config/ga4-service-account.json` (or wherever you keep credentials).
5. Note the **service account email** (looks like `claude-code-ga4-mcp@<project>.iam.gserviceaccount.com`). You'll need it in the next step.

### 5. Grant the service account access to your GA4 property

⚠️ **Heads up — Google has tightened this and the GA4 UI may reject service-account emails.** If you see *"This email doesn't match a Google Account"* when you try to add the service account in the GA4 UI, you'll need to use the API fallback below instead. This isn't your fault — it's a recent Google policy change with no UI workaround.

**Try the UI first:**

1. Go to https://analytics.google.com/.
2. **Admin → Property → Property access management**.
3. Click **+ → Add user**.
4. Email: paste the service account email from Step 4.
5. Role: **Viewer** (read-only is enough; the MCP doesn't need write access).
6. Save.

**If the UI rejects with "This email doesn't match a Google Account":** use the API fallback instead.

#### Fallback: API-based access binding (using OAuth Playground)

The GA4 Admin API can grant access bindings even when the UI refuses. Use the **v1alpha** endpoint specifically — Google's published v1beta path 404s for `accessBindings.create` despite the docs.

1. Open https://developers.google.com/oauthplayground/ (Google's OAuth Playground — uses a Google-verified developer client with the right scope permissions).
2. In **Step 1 — Select & authorize APIs**, paste this scope into the input box: `https://www.googleapis.com/auth/analytics.manage.users`.
3. Click **Authorize APIs**. Sign in as the Google account that owns/admins the GA4 property. Approve the consent screen.
4. In **Step 2**, click **Exchange authorization code for tokens**. Copy the **Access token**.
5. In a terminal, run (substituting your property ID, service account email, and access token):

   ```bash
   curl -X POST \
     "https://analyticsadmin.googleapis.com/v1alpha/properties/<PROPERTY_ID>/accessBindings" \
     -H "Authorization: Bearer <ACCESS_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{
       "user": "<service-account-email>",
       "roles": ["predefinedRoles/viewer"]
     }'
   ```

   Note: `v1alpha` (not `v1beta`). The published v1beta endpoint returns an HTML 404 from Google's edge gateway — the route only exists at v1alpha. There's no public note about this; it's a published-docs bug.

6. A 200 OK response with an `accessBindings/...` resource means access is granted. Verify by GET-ing it:

   ```bash
   curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     "https://analyticsadmin.googleapis.com/v1alpha/properties/<PROPERTY_ID>/accessBindings"
   ```

   You should see your service account in the list with `predefinedRoles/viewer`.

The OAuth Playground access token expires in ~1 hour — but you only need it for this one-time grant. Once the binding is created, the service account JSON works forever (until you rotate it).

> Don't try `gcloud auth application-default login --scopes=...` for this — gcloud's well-known OAuth client has a scope allowlist that doesn't include `analytics.edit` or `analytics.manage.users` for end users. You'll get `invalid_scope` or "This app is blocked." OAuth Playground works because it's a Google-verified developer client. Use it for this step specifically.

### 6. Note your GA4 Property ID

1. Still in **Admin → Property settings**.
2. Copy the **Property ID** — a numeric value like `123456789`.
3. ⚠️ **Do not** use the Measurement ID (the one starting with `G-`). The MCP needs the numeric Property ID.

### 7. (Optional) Add to your project's `.env` for auto-detection

If you put these env vars in your project's `.env*` files, the slash command auto-detects them:

```bash
GA4_PROPERTY_ID=123456789
GOOGLE_APPLICATION_CREDENTIALS=/Users/you/.config/ga4-service-account.json
```

(`.env` should be gitignored, of course — the service account JSON path is sensitive context.)

### 8. (Required) Python 3.10+ + a virtual environment

The GA4 MCP runs as a Python subprocess. Confirm:

```bash
python3 --version    # 3.10 or newer
```

If you're on macOS without a recent Python, install via `brew install python@3.12` or similar.

**Create a dedicated venv** (recommended — installing this MCP into system Python pollutes your global Python and can break future installs):

```bash
python3 -m venv ~/.venvs/ga4-mcp
~/.venvs/ga4-mcp/bin/pip install google-analytics-mcp
```

The venv lives at `~/.venvs/ga4-mcp/`. The MCP entry point is the console script at `~/.venvs/ga4-mcp/bin/ga4-mcp-server` (a real binary you can invoke directly — no `-m` magic needed).

---

## Set it up (after prerequisites)

```text
/company-brain:setup
```

When it gets to GA4, it'll:

1. Confirm you've done the prerequisites above (venv created, JSON downloaded, access binding granted, property ID known). If not, it stops and tells you to come back when ready.
2. Auto-detect (or ask for) your `GA4_PROPERTY_ID` and `GOOGLE_APPLICATION_CREDENTIALS` path.
3. Run:
   ```bash
   claude mcp add ga4-analytics --scope local --transport stdio \
     --env GOOGLE_APPLICATION_CREDENTIALS="/path/to/key.json" \
     --env GA4_PROPERTY_ID="123456789" \
     -- ~/.venvs/ga4-mcp/bin/ga4-mcp-server
   ```
4. Edit `.company-brain/manifest.yaml` to record `connectors.ga4.{property_id, service_account_path}`.
5. Tell you to `/exit` and restart so the MCP loads.

**Note on the entry point:** the published docs sometimes say to run `python3 -m google_analytics_mcp`. That's wrong — the package's installed module name is `ga4_mcp` (no underscore-prefix), and the cleanest invocation is the console script `ga4-mcp-server` shipped with the package (lives in `<venv>/bin/`).

## Use it

```
What's our pageview count for the last 30 days?
Show me top sources by sessions this week.
What's the conversion rate from /signup to /onboarding-complete?
```

Claude calls `@ga4-analytics`, scoped automatically to your property.

## Per-project naming

The plugin registers GA4 MCPs with project-specific names (`ga4-<your-project-slug>`) so multiple projects on the same machine can each have their own GA4 property scoping. The MCP name is stored in `manifest.yaml`:

```yaml
connectors:
  ga4:
    property_id: "495780913"
    service_account_path: ~/.config/ga4-service-account.json
    mcp_name: ga4-aiedu
```

When the plugin queries `@ga4-analytics` in this project, it actually invokes `@ga4-aiedu`. Other projects on the same machine have their own MCPs (`ga4-joygram`, `ga4-poolshark`, etc.). They don't collide.

### Migrating from a legacy install

If you set up the plugin before per-project naming shipped, you'll have a global `ga4-analytics` MCP that's tied to one specific project's `property_id`. Re-run `/company-brain:connect ga4` (or `/company-brain:setup`) on each project that uses GA4. The recipe will detect the legacy MCP, rename it to `ga4-<project-slug>` (preserving the property_id and service account path), and write `mcp_name` to the manifest.

For multiple projects, repeat per project — each gets its own per-project named MCP.

## Multi-property setup

If you analyze multiple GA4 properties (e.g. joygram-prod + joygram-staging), each needs its own MCP entry with a distinct name:

```bash
claude mcp add ga4-prod --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="/path" --env GA4_PROPERTY_ID=PROD_ID \
  -- python3 -m google_analytics_mcp

claude mcp add ga4-staging --scope local --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="/path" --env GA4_PROPERTY_ID=STAGING_ID \
  -- python3 -m google_analytics_mcp
```

The plugin's setup command assumes a single MCP named `ga4-analytics` for v1.

## What gets written, where

| File | Scope | What |
|---|---|---|
| `~/.claude.json` | per-machine, this project | GA4 MCP entry under `projects.<your-path>.mcpServers` (local scope) — stdio transport, env vars include `GOOGLE_APPLICATION_CREDENTIALS` (path) and `GA4_PROPERTY_ID`. |
| `<project-root>/.company-brain/manifest.yaml` | per project | `connectors.ga4.{property_id, service_account_path, auto_detected?}`. **No JSON contents — only the path.** |
| `<project-root>/.company-brain/facts.sqlite` | per project | A row contributing `ga4` to `active_integrations` once both fields are set. |
| The service account JSON | wherever you saved it | Sensitive — treat like an SSH private key. Outside any repo. |

## Common issues

- **GA4 UI says "This email doesn't match a Google Account"** when adding the service account: this is a recent Google policy tightening. Use the v1alpha API fallback in Step 5 of prerequisites — the GA4 UI path is broken for service-account emails.
- **`ModuleNotFoundError: google_analytics_mcp`** when the MCP starts: you tried to invoke `python3 -m google_analytics_mcp`. That's wrong — the actual module is `ga4_mcp`, but the simpler fix is to use the console script `<venv>/bin/ga4-mcp-server` directly (which is what the slash command does).
- **`pip install` fails or pollutes system Python**: you're not using a venv. Create one: `python3 -m venv ~/.venvs/ga4-mcp && ~/.venvs/ga4-mcp/bin/pip install google-analytics-mcp`.
- **gcloud auth says "invalid_scope" or "This app is blocked"** when granting access via gcloud: don't use `gcloud auth application-default login --scopes=...` for this. Its OAuth client has a scope allowlist that excludes the analytics edit scopes for end users. Use **OAuth Playground** instead (Step 5 fallback above) — it works because it's a Google-verified developer client.
- **Google's v1beta accessBindings endpoint returns HTML 404**: the route doesn't exist at v1beta despite the published docs. Use **v1alpha** (`https://analyticsadmin.googleapis.com/v1alpha/properties/<id>/accessBindings`). Same property, same token, just the alpha path.
- **"Permission denied" or "User does not have access to property"** from the MCP at runtime: the service account binding wasn't actually created. Verify with `curl ... v1alpha/.../accessBindings` (the GET form from Step 5 fallback).
- **"Property not found" or empty results**: you used the Measurement ID (`G-XXX`) instead of the numeric Property ID. Use the numeric one.
- **Path expansion**: env vars like `$HOME` may not expand in the Claude Code MCP runtime — use absolute paths in `claude mcp add --env` (e.g. `/Users/you/.config/...`, not `~/.config/...`). The same applies to the `ga4-mcp-server` path: use `/Users/you/.venvs/ga4-mcp/bin/ga4-mcp-server` instead of `~/.venvs/...` if invocation fails.
- **Token rotation**: the service account JSON doesn't expire by default, but if you rotate the key in Google Cloud, you need to update `GOOGLE_APPLICATION_CREDENTIALS` to point at the new file. `claude mcp remove ga4-analytics` and re-add with the new path.

## Why service account and not OAuth

OAuth is supported by GA4 but requires per-user authorization through a redirect flow that's awkward for an MCP context. Service account JSON is the standard headless-API pattern and what most production tools use. The downside is the involved Google Cloud setup; the upside is it's stable, doesn't need rotation, and works reliably across sessions.
