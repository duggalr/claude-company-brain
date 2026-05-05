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

1. Go to https://analytics.google.com/.
2. **Admin → Property → Property access management**.
3. Click **+ → Add user**.
4. Email: paste the service account email from Step 4.
5. Role: **Viewer** (read-only is enough; the MCP doesn't need write access).
6. Save.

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

### 8. (Required) Python 3.10+ on your PATH

The GA4 MCP runs as a Python subprocess. Confirm:

```bash
python3 --version    # 3.10 or newer
```

If you're on macOS without a recent Python, install via `brew install python@3.12` or similar.

---

## Set it up (after prerequisites)

```text
/company-brain:setup
```

When it gets to GA4, it'll:

1. Confirm you've done the prerequisites above. If not, it stops and tells you to come back when ready.
2. Install the Python MCP package: `python3 -m pip install google-analytics-mcp`.
3. Auto-detect (or ask for) your `GA4_PROPERTY_ID` and `GOOGLE_APPLICATION_CREDENTIALS` path.
4. Run:
   ```bash
   claude mcp add ga4-analytics --scope user --transport stdio \
     --env GOOGLE_APPLICATION_CREDENTIALS="/path/to/key.json" \
     --env GA4_PROPERTY_ID="123456789" \
     -- python3 -m google_analytics_mcp
   ```
5. Edit `.company-brain/manifest.yaml` to record `connectors.ga4.{property_id, service_account_path}`.
6. Tell you to `/exit` and restart so the MCP loads.

## Use it

```
What's our pageview count for the last 30 days?
Show me top sources by sessions this week.
What's the conversion rate from /signup to /onboarding-complete?
```

Claude calls `@ga4-analytics`, scoped automatically to your property.

## Multi-property setup

If you analyze multiple GA4 properties (e.g. joygram-prod + joygram-staging), each needs its own MCP entry with a distinct name:

```bash
claude mcp add ga4-prod --scope user --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="/path" --env GA4_PROPERTY_ID=PROD_ID \
  -- python3 -m google_analytics_mcp

claude mcp add ga4-staging --scope user --transport stdio \
  --env GOOGLE_APPLICATION_CREDENTIALS="/path" --env GA4_PROPERTY_ID=STAGING_ID \
  -- python3 -m google_analytics_mcp
```

The plugin's setup command assumes a single MCP named `ga4-analytics` for v1.

## What gets written, where

| File | Scope | What |
|---|---|---|
| `~/.claude.json` | per-machine, all projects | GA4 MCP entry — stdio transport, env vars include `GOOGLE_APPLICATION_CREDENTIALS` (path) and `GA4_PROPERTY_ID`. |
| `<project-root>/.company-brain/manifest.yaml` | per project | `connectors.ga4.{property_id, service_account_path, auto_detected?}`. **No JSON contents — only the path.** |
| `<project-root>/.company-brain/facts.sqlite` | per project | A row contributing `ga4` to `active_integrations` once both fields are set. |
| The service account JSON | wherever you saved it | Sensitive — treat like an SSH private key. Outside any repo. |

## Common issues

- **"Permission denied" or "User does not have access to property"**: the service account email isn't added as a Viewer on the GA4 property (Step 5 of prerequisites). Double-check.
- **"Property not found" or empty results**: you used the Measurement ID (`G-XXX`) instead of the numeric Property ID. Use the numeric one.
- **`ModuleNotFoundError: google_analytics_mcp`**: the Python package didn't install. Run `python3 -m pip install google-analytics-mcp` manually.
- **Path expansion**: env vars like `$HOME` may not expand in the Claude Code MCP runtime — use absolute paths in `claude mcp add --env` (e.g. `/Users/you/.config/...`, not `~/.config/...`).
- **Token rotation**: the service account JSON doesn't expire by default, but if you rotate the key in Google Cloud, you need to update `GOOGLE_APPLICATION_CREDENTIALS` to point at the new file. `claude mcp remove ga4-analytics` and re-add with the new path.

## Why service account and not OAuth

OAuth is supported by GA4 but requires per-user authorization through a redirect flow that's awkward for an MCP context. Service account JSON is the standard headless-API pattern and what most production tools use. The downside is the involved Google Cloud setup; the upside is it's stable, doesn't need rotation, and works reliably across sessions.
