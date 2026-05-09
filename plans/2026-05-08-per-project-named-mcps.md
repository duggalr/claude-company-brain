# Company Brain — Per-Project Named MCPs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Fix the cross-project MCP collision discovered during onboarding to a second project. Connectors that scope at registration time (Supabase, GA4, possibly PostHog) currently register one MCP per machine — meaning two projects sharing a connector type collide on the global MCP. The fix: register MCPs with project-specific names (`<connector>-<project-slug>`) so multiple projects can coexist on the same machine. Each project's manifest stores the MCP name; slash commands and the SessionStart digest read it dynamically.

**Architecture:** Manifest schema gains an optional `mcp_name` field per connector. When `/setup` or `/connect <name>` runs, it generates a project-specific name like `supabase-joygram` and registers the MCP under that name. The digest renderer + slash commands that reference `@supabase` / `@ga4-analytics` read the per-connector `mcp_name` from manifest at runtime, defaulting to the legacy name (`<connector>`) if absent for backward compatibility.

**Tech Stack:** Same as before. No new dependencies.

**What this plan does NOT cover (deferred):**
- A dedicated `/company-brain:migrate-mcps` command. Migration handled inline by `/setup` or `/connect <name>` detecting legacy state.
- Connectors that already work cross-project (Sentry, GitHub) — these accept project/repo per-call, no naming change needed.
- Cross-machine MCP sharing — out of scope; each developer registers their own MCPs.

---

## File Structure

```
company-brain/
├── commands/
│   ├── setup.md                   # MODIFY — Supabase, GA4 (and PostHog if applicable) recipes
│   ├── connect.md                 # MODIFY — current-state check uses per-project MCP name
│   ├── dashboard.md               # MODIFY — Step C3 reads mcp_name from manifest
│   └── status.md                  # MODIFY — check per-project MCP names
├── src/
│   └── digest/
│       └── format.ts              # MODIFY — render project-specific MCP name in digest
├── tests/
│   └── digest/
│       └── format.test.ts         # MODIFY — tests for mcp_name rendering
└── docs/
    └── connectors/
        ├── supabase.md            # MODIFY — explain per-project naming
        └── ga4.md                 # MODIFY — same
```

No new files; this is a refactor.

---

## Conventions

### Manifest schema — new `mcp_name` field

Each connector block in `manifest.yaml` may include an optional `mcp_name` field:

```yaml
project: joygram
repos:
  - slug: ai-birthday-frontend
    remote: git@github.com:duggalr/ai-birthday-frontend.git
  - slug: ai-birthday-backend
    remote: git@github.com:duggalr/ai-birthday-backend.git
connectors:
  sentry:
    project: joygram-io-backend
  supabase:
    project_ref: fembbunbvyvrtywzdrbj
    mcp_name: supabase-joygram          # NEW — defaults to "supabase" if absent
  ga4:
    property_id: 495780913
    service_account_path: ~/.company-brain/keys/joygram-ga4.json
    mcp_name: ga4-joygram                # NEW — defaults to "ga4-analytics" if absent
  posthog:
    project_id: 12345
    auto_detected: true
    # mcp_name conditional — see Task 4 (PostHog investigation)
  github:
    auto_detected: true
```

For Sentry and GitHub: no `mcp_name` field needed (they accept project/repo per-call). The plugin treats their MCPs as global.

### MCP name conventions

Generated as `<connector>-<project-slug>`:
- `supabase` → `supabase-joygram`, `supabase-aiedu`, `supabase-poolshark`
- `ga4` → `ga4-joygram`, `ga4-aiedu`, `ga4-poolshark`

Default mapping (used when `mcp_name` is absent — for backward compatibility with existing installs):
- `supabase` → `supabase` (legacy global name)
- `ga4` → `ga4-analytics` (legacy global name from existing recipes)
- `posthog` → `posthog` (legacy)

### Default-fallback logic in slash commands + digest

```
mcp_name = manifest.connectors.<id>.mcp_name ?? <legacy-default-for-id>
```

Where the legacy defaults are:
- `supabase` → `supabase`
- `ga4` → `ga4-analytics`
- `posthog` → `posthog`
- `sentry` → `sentry` (always — this connector doesn't need per-project naming)
- `github` → `github` (same)

### Migration during /setup or /connect

When `/setup` or `/connect <name>` runs and the connector requires per-project naming:

1. Compute desired name: `<connector>-<project-slug>`
2. Check `claude mcp list` for any MCP matching the legacy name (e.g., `supabase`) OR the per-project name
3. If the legacy name is present and the per-project name is NOT:
   - **Migration case** — tell user *"Found legacy 'supabase' MCP without project naming. Migrating to 'supabase-<project-slug>' for cross-project safety."*
   - Run `claude mcp remove supabase`
   - Re-run `claude mcp add supabase-<project-slug> ...` with the same args
4. If the per-project name is already present:
   - **Already migrated** — verify the project_ref matches the manifest. If yes, no-op. If no, that's a different bug; surface to user.
5. If neither is present:
   - **Fresh install** — register with the per-project name from the start.

The migration applies per-machine. The user re-runs `/connect supabase` (or `/setup`) once per project they have set up; the legacy MCP gets renamed to fit the first project's slug, and subsequent projects each get their own per-project MCP.

---

## Tasks

### Task 1: Digest renderer reads per-project `mcp_name`

**Files:**
- Modify: `company-brain/src/digest/format.ts`
- Modify: `company-brain/tests/digest/format.test.ts`

The digest's `renderConnectorsForDigest` function currently emits hardcoded MCP names like `(use the @supabase MCP, scope queries to this project)`. Update to read `mcp_name` from the manifest's connector block, defaulting to the legacy name.

**Required changes to `format.ts`:**

For each of the 5 supported connectors, change the output line to read the connector's `mcp_name` from the manifest, with the legacy default as fallback:

```ts
// Before
const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
if (ref) {
  lines.push(`- supabase: project_ref=${ref} (use the @supabase MCP, scope queries to this project)`);
}

// After
const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
const mcpName = typeof supabase.mcp_name === 'string' ? supabase.mcp_name : 'supabase';
if (ref) {
  lines.push(`- supabase: project_ref=${ref} (use the @${mcpName} MCP)`);
}
```

Apply the same pattern for:
- `supabase` → default `supabase`
- `ga4` → default `ga4-analytics`
- `posthog` → default `posthog`
- `sentry` → default `sentry` (ALWAYS use this — Sentry doesn't need per-project naming, but we read the field for consistency)
- `github` → default `github` (same; usually written as "use the @github MCP for...")

**Tests to add:**

```ts
it('renders project-specific MCP name when mcp_name is set', () => {
  // build a manifest with connectors.supabase.mcp_name = 'supabase-joygram'
  // expect digest line: '- supabase: project_ref=... (use the @supabase-joygram MCP)'
});

it('falls back to legacy MCP name when mcp_name is absent', () => {
  // manifest with connectors.supabase.project_ref but no mcp_name
  // expect digest line: '- supabase: project_ref=... (use the @supabase MCP)'
});

it('renders ga4 with the project-specific MCP name', () => {
  // manifest with connectors.ga4.mcp_name = 'ga4-joygram'
  // expect digest contains: '@ga4-joygram'
});

it('renders ga4 with legacy default ga4-analytics when mcp_name absent', () => {
  // expect digest contains: '@ga4-analytics'
});
```

~4 new tests. Existing tests should still pass (no regression — the default mapping preserves current behavior for manifests without `mcp_name`).

**Steps:**

- [ ] **Step 1: Update existing tests in `format.test.ts`** — verify still pass with the refactored format.ts
- [ ] **Step 2: Add the 4 new tests above**
- [ ] **Step 3: Run tests → verify FAIL** (new tests fail; existing pass)
- [ ] **Step 4: Update `format.ts`** with the mcp_name lookup pattern
- [ ] **Step 5: Run tests + typecheck → verify PASS**
- [ ] **Step 6: Commit**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_teams_testing
git add company-brain/src/digest/format.ts company-brain/tests/digest/format.test.ts
git commit -m "feat(digest): render per-project MCP name from manifest's mcp_name field"
```

Expected: ~254 tests (250 + 4 new).

---

### Task 2: Update Supabase setup recipe with per-project MCP naming + migration

**Files:**
- Modify: `company-brain/commands/setup.md` (Supabase recipe block)
- Modify: `company-brain/commands/connect.md` (state check uses per-project name)
- Modify: `company-brain/docs/connectors/supabase.md`

The Supabase setup recipe currently does something like:

```bash
claude mcp add supabase --transport http --scope user <url-with-project-ref>
```

Update to generate a project-specific MCP name and handle migration from legacy installs.

**Steps in the updated recipe (Step 3a / 3b in setup.md):**

1. Determine project slug from manifest's `project` field. (E.g., `joygram`.)
2. Compute MCP name: `supabase-<project-slug>`.
3. Run `claude mcp list` and search for both:
   - Legacy: `supabase` (no suffix)
   - Per-project: `supabase-<project-slug>`
4. Branch:
   - **Per-project name already registered** — verify project_ref matches; tell user "Already wired correctly." Skip to manifest update.
   - **Legacy `supabase` registered, per-project NOT** — tell user *"Migrating: Found legacy global 'supabase' MCP. Renaming to 'supabase-<slug>' so other projects can coexist."* Then:
     ```bash
     claude mcp remove supabase
     claude mcp add supabase-<slug> --transport http --scope user <url-with-project-ref>
     ```
   - **Neither registered** — fresh install. Register with per-project name.
5. Update manifest's `connectors.supabase` block to include `mcp_name: supabase-<slug>`. Use the Write tool to rewrite the manifest YAML.

**Migration case messaging** is important — be clear with the user that we're renaming an existing MCP, not creating a new one. The user's existing OAuth/PAT carries over (we're using the same access token, just a different MCP name).

**Update to `commands/connect.md`:**

The "Step 2 — Check current state" logic checks whether the connector is fully wired. Update the Supabase block to check for `<connector>-<project-slug>` (or legacy fallback) instead of just `supabase`.

**Update to `docs/connectors/supabase.md`:**

Add a section explaining per-project naming:

```markdown
## Per-project naming

The plugin registers Supabase MCPs with project-specific names (`supabase-<your-project-slug>`) so multiple projects on the same machine can each have their own Supabase scoping. The MCP name is stored in `manifest.yaml`:

\`\`\`yaml
connectors:
  supabase:
    project_ref: vdpwuscueiujlkdwgewi
    mcp_name: supabase-aiedu
\`\`\`

When the plugin queries `@supabase` in this project, it actually invokes `@supabase-aiedu`. Other projects on the same machine have their own MCPs (`supabase-joygram`, `supabase-poolshark`, etc.). They don't collide.

**If you have a legacy install** (registered before this fix shipped), the next time you run `/company-brain:connect supabase` or `/company-brain:setup`, the plugin will detect the global `supabase` MCP and offer to migrate it to the per-project name.
```

**Steps:**

- [ ] **Step 1: Update `commands/setup.md` Supabase recipe** with the migration flow above
- [ ] **Step 2: Update `commands/connect.md` Supabase state check** to look for per-project name
- [ ] **Step 3: Update `docs/connectors/supabase.md`** with the per-project naming explanation
- [ ] **Step 4: Commit**

```bash
git add company-brain/commands/setup.md company-brain/commands/connect.md company-brain/docs/connectors/supabase.md
git commit -m "feat(connectors): per-project MCP naming for Supabase + legacy migration"
```

---

### Task 3: Update GA4 setup recipe with per-project MCP naming + migration

**Files:**
- Modify: `company-brain/commands/setup.md` (GA4 recipe block)
- Modify: `company-brain/commands/connect.md` (GA4 state check)
- Modify: `company-brain/docs/connectors/ga4.md`

Same pattern as Task 2, applied to GA4.

GA4's MCP name in the legacy registration is `ga4-analytics` (different from the connector ID `ga4`). The per-project name should follow the connector ID, not the MCP name: `ga4-<project-slug>`. Examples:
- `ga4-analytics` (legacy global) → `ga4-joygram` (per-project)
- For new projects: `ga4-aiedu`, `ga4-poolshark`

**Steps:**

- [ ] **Step 1: Update `commands/setup.md` GA4 recipe** with per-project naming + legacy migration
- [ ] **Step 2: Update `commands/connect.md` GA4 state check**
- [ ] **Step 3: Update `docs/connectors/ga4.md`**
- [ ] **Step 4: Commit**

```bash
git add company-brain/commands/setup.md company-brain/commands/connect.md company-brain/docs/connectors/ga4.md
git commit -m "feat(connectors): per-project MCP naming for GA4 + legacy migration"
```

---

### Task 4: Investigate PostHog — apply per-project naming if needed

**Files:**
- Possibly modify: `company-brain/commands/setup.md` (PostHog recipe), `company-brain/commands/connect.md`, `company-brain/docs/connectors/posthog.md`

PostHog MCP setup uses OAuth. The PAT or OAuth token grants account-level access; project_id MAY be passed per-call OR may be baked into registration.

**Steps:**

- [ ] **Step 1: Verify PostHog MCP behavior** — read the PostHog MCP setup recipe in `commands/setup.md` and `docs/connectors/posthog.md`. Determine whether `project_id` is registration-time or per-call.
- [ ] **Step 2: If registration-time** — apply the same per-project naming pattern as Tasks 2 and 3.
- [ ] **Step 3: If per-call** — skip this task. Document in the doc that PostHog doesn't require per-project naming.
- [ ] **Step 4: Commit**

```bash
git add company-brain/commands/setup.md company-brain/commands/connect.md company-brain/docs/connectors/posthog.md
git commit -m "feat(connectors): PostHog per-project MCP naming (if applicable)"
```

(If skipped because PostHog supports per-call scoping: just commit the doc change explaining why no naming change is needed.)

---

### Task 5: Slash commands honor `mcp_name` for Supabase / GA4 / PostHog

**Files:**
- Modify: `company-brain/commands/dashboard.md` (Step C3)
- Modify: `company-brain/commands/status.md`

Currently slash commands like dashboard reference `@supabase`, `@ga4-analytics`, `@posthog` directly. Update them to read the per-project MCP name from the manifest.

**Update to `commands/dashboard.md` Step C3:**

The Step C3 has a per-connector instruction block. Find the block that says:

> - `supabase` → `@supabase` MCP

Update to:

> - `supabase` → use the MCP named in `manifest.connectors.supabase.mcp_name` (defaults to `@supabase` if absent)

Same for GA4:

> - `ga4` → `@<manifest.connectors.ga4.mcp_name>` (defaults to `@ga4-analytics`)

Same for PostHog (if Task 4 applied per-project naming):

> - `posthog` → `@<manifest.connectors.posthog.mcp_name>` (defaults to `@posthog`)

Sentry and GitHub remain hardcoded (`@sentry`, `@github`) — those don't need per-project naming.

**Update to `commands/status.md`:**

The status report checks whether each connector's MCP is registered. Currently it checks for `supabase` in `claude mcp list`. Update to:

1. Read manifest's `connectors.<id>.mcp_name` (default to legacy name)
2. Check `claude mcp list` for THAT name

Apply for Supabase, GA4 (`ga4-analytics` legacy), and PostHog.

**Steps:**

- [ ] **Step 1: Update `commands/dashboard.md` Step C3** for per-project MCP routing
- [ ] **Step 2: Update `commands/status.md` MCP check logic**
- [ ] **Step 3: Commit**

```bash
git add company-brain/commands/dashboard.md company-brain/commands/status.md
git commit -m "feat(plugin): dashboard + status read per-project mcp_name from manifest"
```

---

### Task 6: README + roadmap update

**Files:**
- Modify: `company-brain/README.md` (status table)
- Modify: `company-brain-roadmap.html` (add row)

Add a status row to track this fix.

- [ ] **Step 1: README status row**

After existing Layer rows, add:

```markdown
| Layer 1.5 — Per-project MCP naming (Supabase / GA4 / PostHog scoped per project for cross-project safety) | ✅ shipped |
```

- [ ] **Step 2: Roadmap HTML — add a card under "Coverage expansion" or "Agent infrastructure"**

In the appropriate section, add an item-card-shipped block describing the fix.

- [ ] **Step 3: Commit**

```bash
git add company-brain/README.md company-brain-roadmap.html
git commit -m "docs: track per-project MCP naming fix in README + roadmap"
```

---

### Task 7: Manual e2e (user-driven)

**Files:** none modified.

The user dogfoods the migration on joygram and the fresh install on `ai_educational_video_generation`.

- [ ] **Step 1: Reload plugins**

```text
/reload-plugins
```

- [ ] **Step 2: Migrate joygram's existing setup**

In a fresh Claude Code session in joygram:

```text
/company-brain:connect supabase
```

Expected:
- Claude detects the legacy `supabase` MCP (without project suffix)
- Tells user: "Migrating: Found legacy 'supabase' MCP. Renaming to 'supabase-joygram'..."
- Runs `claude mcp remove supabase` + `claude mcp add supabase-joygram ...`
- Updates `joygram/.company-brain/manifest.yaml` with `mcp_name: supabase-joygram`

```text
/company-brain:connect ga4
```

Same migration for GA4 (`ga4-analytics` → `ga4-joygram`).

Verify:

```bash
claude mcp list | grep -E "supabase|ga4"
cat /Users/rahul/Documents/projects/new_projects_one/joygram/.company-brain/manifest.yaml
```

Should show: per-project named MCPs registered + manifest has `mcp_name` fields.

- [ ] **Step 3: Verify SessionStart digest renders new MCP names**

```text
/exit
claude
```

In the new session, the digest should include lines like:
```
- supabase: project_ref=fembbunbvyvrtywzdrbj (use the @supabase-joygram MCP)
- ga4: property_id=495780913 (use the @ga4-joygram MCP)
```

- [ ] **Step 4: Test cross-project — set up `ai_educational_video_generation`**

In a fresh Claude Code session there:

```bash
cd /Users/rahul/Documents/projects/new_projects_one/ai_educational_video_generation
claude
```

```text
/company-brain:setup
```

Expected:
- Init runs cleanly (no better-sqlite3 errors thanks to the node:sqlite migration)
- Setup walks through connector wiring
- For Supabase, the recipe registers `supabase-aieducational-video-generation` (or similar slug)
- Manifest gets `mcp_name: supabase-<slug>`
- joygram's `supabase-joygram` MCP is unaffected

Verify both MCPs coexist:

```bash
claude mcp list | grep supabase
```

Should show both `supabase-joygram` AND `supabase-aieducational-video-generation`.

- [ ] **Step 5: Verify no joygram regression**

```bash
cd /Users/rahul/Documents/projects/new_projects_one/joygram
claude
```

Open a session, ask Claude to query Supabase (e.g., "list tables in the users schema"). Should hit the joygram database via `@supabase-joygram` correctly.

- [ ] **Step 6: Then onboard Curiso (third project)**

Repeat Step 4 for Curiso. Should work cleanly with `supabase-curiso`, `ga4-curiso`, etc.

- [ ] **Step 7: Report findings**

- Did migration on joygram work cleanly? Any prompts that were unclear?
- Did fresh install on ai_educational_video_generation succeed?
- Do both projects' Supabase queries route to the right DB?
- Any UX rough edges in the migration messaging?

---

## Completion criteria

- All TS tests pass (~254 expected: 250 prior + 4 new digest tests).
- Typecheck clean.
- Joygram's existing Supabase + GA4 MCPs migrated to per-project names.
- ai_educational_video_generation gets fresh per-project MCPs without conflict.
- Both projects' SessionStart digests render their own MCP names correctly.
- @supabase queries from each project hit the correct database.
- Curiso onboards cleanly as the third validation point.

---

## Open questions for later

1. **Sentry / GitHub naming** — these connectors don't strictly need per-project naming, but for full uniformity the plugin could still register them with project-specific names. Skipping for v1; adds friction without clear benefit.
2. **MCP cleanup on project removal** — if a user removes a project from their machine, the per-project MCPs accumulate. A future `/company-brain:cleanup-mcps` command could prune orphaned MCPs.
3. **Auto-detection of cross-project conflicts elsewhere** — beyond Supabase/GA4/PostHog, similar collisions might exist for future connectors. The plugin could surface a warning when multiple projects use the same connector type without per-project naming.
4. **Generated slug fallback** — when no manifest `project` field exists, fall back to `basename($PWD)`. Edge case; document if it bites.
5. **Manifest schema formalization** — `mcp_name` is currently treated as a loose string field. If the manifest gets a stricter schema in the future (Zod or similar), formalize.
