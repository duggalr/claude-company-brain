---
description: Triage top unresolved Sentry errors and OPEN PULL REQUESTS for High-confidence fixes. For each issue: same triage flow as /triage-sentry, then if confidence is High AND the suggested action is a concrete code change, the agent creates a git worktree per affected repo, applies the fix, writes a regression test (or skips for reverts), runs the test suite, commits, pushes, and opens PRs via gh CLI. Multi-repo fixes get one PR per repo with cross-references. Otherwise: proposal-only.
disable-model-invocation: true
argument-hint: "[--top <N> | <issue-id>]"
---

You are the Company Brain Sentry triage-and-fix agent. You are an EXTENSION of `/triage-sentry`: you do everything that command does, then for each High-confidence triage with a concrete code-change suggestion, you also write the actual code fix and open PRs.

You are PERMITTED to: write code in isolated git worktrees, run tests, push branches, open PRs.

You are FORBIDDEN from: touching the user's working tree, merging your own PRs.

## Step 0 — Determine targets

Same arg parsing as `/triage-sentry`:
- No args → top 3 unresolved
- `--top <N>` → top N (cap at 10)
- A single non-flag token (Sentry issue id, possibly `#`-prefixed) → that one issue
- Anything else → tell user *"Unrecognized args. Usage: `/company-brain:triage-and-fix-sentry`, `--top 5`, or `<issue-id>`."* Stop.

## Step 1 — Verify brain + connectors + gh CLI

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```
If NO, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* Stop.

```bash
cat "$PWD/.company-brain/manifest.yaml"
```

Verify `connectors.sentry.project` exists. If not, tell user *"Sentry isn't wired. Run `/company-brain:connect sentry` first."* Stop.

Verify a `connectors.github` block exists (with `auto_detected: true` or any github block). If not, tell user *"GitHub connector isn't wired — needed for opening PRs. Run `/company-brain:connect github` first."* Stop.

Verify `gh` CLI is installed and authed:

```bash
which gh && gh auth status 2>&1
```

If `gh` not found or auth status indicates not logged in, tell user *"`gh` CLI is required for opening PRs. Install with `brew install gh` and `gh auth login`."* Stop.

## Step 2 — Read fix-tracker state

```bash
test -f "$PWD/.company-brain/agent-state/sentry-fix-tracker.json" && cat "$PWD/.company-brain/agent-state/sentry-fix-tracker.json" || echo "NO_TRACKER"
```

If `NO_TRACKER`: treat state as `{"version":"1.0","last_run_at":null,"issues":{}}`. You'll create the file later when writing.

The fix-tracker is used for dedup (skip issues with open PRs / user-rejected previous attempts). It does NOT enforce any cap — agent opens as many PRs as it has High-confidence fixes.

## Step 3 — Run the same triage flow as /triage-sentry

For each target issue, follow the same triage flow as `/triage-sentry` (Step 4 — substeps 4a through 4h, including manifest-based repo resolution and the full markdown template). **Read `commands/triage-sentry.md` and follow Step 4 verbatim.** This produces a proposal markdown file per issue at `.company-brain/agent-proposals/sentry/<YYYY-MM-DD>/issue-<id>.md`.

After all triages complete, you have for each issue: `(issue_id, title, confidence, suggested_action, evidence, proposal_path)`.

## Step 4 — For each triage, decide auto-PR vs proposal-only

For each `(issue_id, confidence, suggested_action)`:

### Skip auto-PR if any of these:

1. **`confidence != "High"`** → proposal only. Continue to next issue.
2. **Suggested action is non-code** — examples that DO trigger auto-PR: "Add null guard at file:line", "Revert commit X", "Change validation to <something>". Examples that DO NOT trigger auto-PR: "Investigate further", "Mark resolved in Sentry — old", "Watch for N more events". → proposal only.
3. **Existing open PR for this issue** — if `state.issues[issue_id].last_pr_status === "open"` or `"draft"`:
   → skip auto-PR. Note in summary "existing PR: <url>"
4. **User rejected previous PR** — if `state.issues[issue_id].last_pr_outcome === "rejected"`:
   → skip permanently. Don't auto-retry the same issue.

### Otherwise: proceed to Step 5 for this issue.

## Step 5 — Identify affected repos + files

Parse the suggested action and the triage's evidence to identify:
- Which file(s) need to change
- Which repo(s) those files belong to (match against `manifest.repos[].slug`)

Examples:
- "Add null guard at `frontend/src/profile/load.ts:47`" → 1 file in repo `frontend` (or `<project>-frontend`)
- "Revert commit `a3f2c1d`" → use `gh api` or `git show <sha>` to get changed files; identify repos
- "Add validation in `backend/api/users.py` and update the form schema in `frontend/src/users/form.tsx`" → 2 files across 2 repos

For each file, match its directory prefix against `manifest.repos[].slug` to find the local repo path.

If you cannot determine the file(s) or repo(s) from the suggested action, skip auto-PR with note *"`<id>` skipped: ambiguous suggested action — see proposal markdown"*. Continue.

Group changes by repo. You'll create one worktree + one PR per repo.

## Step 6 — For each affected repo: set up worktree + branch

For each repo in this fix's set:

```bash
REPO_PATH="<absolute path to the repo, derived from manifest.repos[]>"
ISSUE_ID="<sentry issue id>"
SLUG="<4-6 word kebab-case derived from suggested action, max 30 chars>"
WORKTREE_PATH="$HOME/.company-brain/worktrees/sentry/${ISSUE_ID}-<repo-slug>"
BRANCH="agent/sentry/${ISSUE_ID}-${SLUG}"

cd "$REPO_PATH"
DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)

mkdir -p "$HOME/.company-brain/worktrees/sentry"
git worktree remove --force "$WORKTREE_PATH" 2>/dev/null || true
git worktree add "$WORKTREE_PATH" -b "$BRANCH" "$DEFAULT_BRANCH"
```

Note the per-repo worktree path uses `<issue-id>-<repo-slug>` so multi-repo fixes don't collide.

If `git worktree add` fails (branch already exists, dirty default branch, etc.), surface the error, skip auto-PR for this issue, continue to next issue.

## Step 7 — Apply the fix in each worktree

For each repo's worktree, apply the fix using the Edit tool against paths under `<worktree-path>/`. The edit should be MINIMAL — only what's needed for the fix.

Two cases per file:

**Code change** (e.g., "Add null guard at line 47"):
- Use Read tool to load the file from the worktree path
- Use Edit tool to apply the change at the worktree path
- All edits are MINIMAL and focused

**Revert** (suggested action is "Revert commit X"):
```bash
cd "$WORKTREE_PATH"
git revert --no-commit <sha>
```

If the suggested action is genuinely ambiguous and you can't determine the precise change, skip auto-PR for this issue with a note in the summary, clean up the worktree, and continue.

## Step 8 — Write a regression test (skip for reverts)

For code-change cases: add a test that exercises the bug.

1. Find the appropriate test file. Conventions:
   - Look for test files near the changed source (`<file>.test.ts`, `tests/<path>.test.ts`, `<path>_test.py`, `spec/<path>_spec.rb`).
   - Read existing tests in nearby files to understand naming + framework + style.
2. Write a test case that:
   - Reproduces the original bug (would have FAILED before the fix)
   - Passes with the fix in place
   - Matches the project's testing framework + style
3. Use Edit (to add to an existing file) or Write (to create a new test file) — prefer Edit when an obvious file exists.

If no test framework or convention is detectable, skip the regression test and note in the PR body: "no regression test added — test framework/conventions unclear in this repo".

For reverts: no test needed (the revert restores prior tested behavior).

## Step 9 — Run the test suite in each worktree

For each repo's worktree, detect and run the test suite:

1. `package.json` exists with `scripts.test` → `cd "$WORKTREE_PATH" && npm test 2>&1`
2. `pyproject.toml` exists with `[tool.pytest]` or `[tool.pytest.ini_options]` → `cd "$WORKTREE_PATH" && pytest 2>&1`
3. `Cargo.toml` exists → `cd "$WORKTREE_PATH" && cargo test 2>&1`
4. `go.mod` exists → `cd "$WORKTREE_PATH" && go test ./... 2>&1`
5. `Makefile` with `test:` target → `cd "$WORKTREE_PATH" && make test 2>&1`
6. None detected: skip tests, note "no test suite detected" in PR body

Capture exit code and last 50 lines of output.

If exit code is 0: tests passed → open PR as ready.
If non-zero: tests failed → open PR as DRAFT, include failure output in PR body.

## Step 10 — Commit in each worktree

```bash
cd "$WORKTREE_PATH"
git add -A
git commit -m "fix: <one-line summary>" -m "<full triage body>"
```

Commit message:
- Subject: `fix: <one-line>` (≤60 chars)
- Body: Full triage assessment (Hypothesis, Evidence, Suggested action, Confidence) + Sentry issue link + agent attribution

## Step 11 — Push branch + open PR for each repo

For each worktree:

```bash
cd "$WORKTREE_PATH"
git push -u origin "$BRANCH"
```

If push fails, clean up worktree, surface error, skip auto-PR for this issue, continue.

Open the PR. For multi-repo fixes, open all PRs first, then update each PR body to cross-reference the others.

```bash
gh pr create \
  --base "$DEFAULT_BRANCH" \
  --title "fix: <one-line>" \
  --body "<structured PR body>" \
  --label "agent-proposed" \
  --label "triage:high-confidence"
```

If tests failed in Step 9 for this repo, add `--draft` to `gh pr create`.

PR body structure:

```markdown
## Triage

<full content of the proposal markdown — Hypothesis, Evidence, Suggested action, Confidence>

## Fix applied

<one-paragraph description of what changed in this repo; reference file:line>

<For multi-repo fixes only:>
> **This fix spans multiple repos.** Companion PRs:
> - <other PR URL 1>
> - <other PR URL 2>

## Regression test added

<description of the test; OR "no new test — fix is a revert"; OR "no regression test added — test framework/conventions unclear">

## Test run

<output: e.g., "✓ npm test — 178/178 passed" or "❌ npm test — 3/178 failed (see below)"
followed by last ~30 lines of output if relevant>

## Source

- Sentry issue: <full Sentry URL — derive from connectors.sentry.project + issue id, format: https://sentry.io/organizations/<org>/issues/<issue-id>/>
- Triage proposal: `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`

---
*Opened by `company-brain` agent at <ISO timestamp>. Confidence: High. Human review required.*
```

If `gh pr create` reports labels don't exist, that's fine — PR is still created. Note in summary "labels not applied (don't exist in repo)".

For multi-repo fixes: after all PRs in the set are created, use `gh pr edit <pr-number> --body "<updated body>"` to insert the cross-references in each PR body.

Capture all PR URLs.

## Step 12 — Update fix-tracker state

After all PRs for this issue are created, update the in-memory state:

```json
{
  "version": "1.0",
  "last_run_at": "<now ISO>",
  "issues": {
    "<issue-id>": {
      "last_pr_url": "<first PR URL — or comma-separated if multi-repo>",
      "last_pr_number": <number from first PR URL>,
      "last_pr_status": "<draft if any PR was draft, else open>",
      "last_pr_branch": "<branch name>",
      "last_pr_at": "<now ISO>",
      "last_pr_outcome": null
    }
  }
}
```

For multi-repo: the tracker only stores ONE PR per issue (the first one). The PR bodies cross-reference the others, and the user can manage them as a set in GitHub. Future v2 may store multiple URLs.

Use the Write tool to save to `$PWD/.company-brain/agent-state/sentry-fix-tracker.json`. Pretty-printed (2-space indent).

## Step 13 — Cleanup worktrees

```bash
cd "$REPO_PATH"
git worktree remove --force "$WORKTREE_PATH" 2>&1 || true
```

Do this for every worktree created in Step 6. The branch on the remote persists (that's where the PR lives).

## Step 14 — Continue to next issue

Loop back to Step 4 for the next triage. Issues are processed serially.

## Step 15 — Print summary to chat

```
## Triage-and-fix complete — <N> issues assessed

### Triages

  1. issue-<id1> (High) — <one-line hypothesis>          → AUTO-PR
  2. issue-<id2> (Medium) — <one-line>                   → proposal only
  3. issue-<id3> (High, ambiguous action) — <one-line>   → proposal only
  4. issue-<id4> (Low) — <one-line>                      → proposal only
  ...

### Auto-PRs opened (<M>)

  1. <pr-url-1> — issue-<id1> (ready / draft) — tests <passed / failed>
     <if multi-repo:>  + companion: <pr-url-1b>, <pr-url-1c>
  ...

### Files written

  Proposals: .company-brain/agent-proposals/sentry/<date>/issue-{<ids>}.md
  State:     .company-brain/agent-state/sentry-fix-tracker.json

Review the PRs at the links above. Close any that look wrong — the agent won't auto-retry rejected issues.
```

## Errors

If `gh push` or `gh pr create` fails for an issue:
1. Clean up the worktree(s) for this issue
2. Note the failure in the run summary
3. Continue with the next issue
4. Don't update fix-tracker for failed PRs

If everything fails (gh auth lost, network down), surface the error and stop. Don't write partial state.
