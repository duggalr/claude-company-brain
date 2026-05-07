# Sentry triage-and-fix agent

A read+write Claude Code agent that extends the manual triage flow with auto-PR creation. For each top unresolved Sentry issue rated High confidence with a concrete code-change suggestion, the agent: applies the fix in an isolated git worktree, writes a regression test (skipped for reverts and cases where test framework is unclear), runs the test suite, and opens a PR via the `gh` CLI. Multi-repo fixes get one PR per repo with cross-references.

## What it does

For each issue triaged:
1. Same triage flow as `/triage-sentry` (writes a proposal markdown file, rates confidence).
2. **If confidence is High AND the suggested action is a concrete code change AND no open PR / user-rejected PR exists for this issue:**
   - Identifies which repo(s) and file(s) need to change
   - For each repo: creates a git worktree at `~/.company-brain/worktrees/sentry/<issue-id>-<repo-slug>/`
   - Branches from the repo's default branch as `agent/sentry/<issue-id>-<slug>`
   - Applies the fix using Edit tool
   - Writes a regression test (skipped if the fix is a revert, or if test framework conventions are unclear)
   - Runs the test suite
   - Commits + pushes
   - Opens a PR via `gh pr create` (ready if tests passed, draft if they failed)
   - For multi-repo fixes: cross-references companion PRs in each PR body
   - Cleans up the worktree
   - Updates the fix-tracker state
3. **Otherwise:** proposal markdown only (same as `/triage-sentry`).

The agent NEVER touches your working tree — it uses `git worktree` for isolation. Concurrent dev work is unaffected.

## Prerequisites

- Company Brain initialized in the project (`/company-brain:setup`)
- Sentry connector wired (`connectors.sentry.project` in manifest)
- GitHub connector wired (used for repo identification)
- `gh` CLI installed (`brew install gh`) and authed (`gh auth login`)

## Invocation

```text
/company-brain:triage-and-fix-sentry                    # triage top 3 + auto-PR for High-confidence
/company-brain:triage-and-fix-sentry --top 5            # triage top 5
/company-brain:triage-and-fix-sentry <issue-id>         # one specific issue
```

## Safety policy

The actual safety gate is **PR review** — every auto-PR goes through human review before merge. Same as any human contributor's PR.

The agent will NOT open a PR in these cases:
- Confidence is below High
- The suggested action is non-code (e.g., "Investigate further", "Mark resolved", "Watch for N more events")
- An open PR (or draft PR) already exists for this Sentry issue (no duplicates)
- The user previously rejected an auto-PR for this issue (no auto-retries on rejected fixes)
- The agent can't determine which file(s) the fix should touch

In those cases the proposal markdown is written and you decide manually.

## Sample output

```text
## Triage-and-fix complete — 3 issues assessed

### Triages

  1. issue-12345 (High) — null guard at profile/load.ts:47    → AUTO-PR
  2. issue-12346 (Medium) — needs more investigation          → proposal only
  3. issue-12347 (High, ambiguous action) — unclear path      → proposal only

### Auto-PRs opened (1)

  1. https://github.com/duggalr/joygram-frontend/pull/47 — issue-12345 (ready) — tests passed (178/178)

### Files written

  Proposals: .company-brain/agent-proposals/sentry/2026-05-07/issue-{12345,12346,12347}.md
  State:     .company-brain/agent-state/sentry-fix-tracker.json

Review the PRs at the links above. Close any that look wrong — the agent won't auto-retry rejected issues.
```

For multi-repo fixes:

```text
### Auto-PRs opened (2)

  1. https://github.com/duggalr/joygram-frontend/pull/48 — issue-12349 (ready) — tests passed (89/89)
     + companion: https://github.com/duggalr/joygram-backend/pull/22
  2. ...
```

## What's in an auto-PR

```markdown
## Triage
[full Hypothesis, Evidence, Suggested action, Confidence from the proposal]

## Fix applied
Added a null guard at frontend/src/profile/load.ts:47 — checks user.profile before accessing nested fields.

## Regression test added
Added test "should return null when user.profile is missing" to tests/profile/load.test.ts. The test reproduces the original bug (would have failed before the fix) and passes with the guard in place.

## Test run
✓ npm test — 178/178 passed

## Source
- Sentry issue: https://sentry.io/organizations/joygram/issues/JOYGRAM-IO-BACKEND-12345/
- Triage proposal: .company-brain/agent-proposals/sentry/2026-05-07/issue-12345.md

---
*Opened by company-brain agent at 2026-05-07T18:00:00Z. Confidence: High. Human review required.*
```

For multi-repo fixes, each PR's body includes a cross-reference block:

```markdown
> **This fix spans multiple repos.** Companion PRs:
> - https://github.com/duggalr/joygram-backend/pull/22
> - https://github.com/duggalr/joygram-shared/pull/15
```

## When NOT to trust it

- The agent rates High but the fix turns out to be wrong → **review the diff, close the PR**. The agent won't auto-retry the same issue.
- The agent's regression test doesn't actually exercise the bug → **rewrite the test or close the PR**.
- Multi-repo fix: the agent might miss a related change in a third repo you didn't tell it about → review carefully, add the missing change manually if needed.
- Tests passed but the fix has a subtle issue not covered by the suite → **same as any human contributor**: catch it in PR review.

## Limitations (v1)

- **Manual invocation only.** Daemon-driven auto-PR is deferred (current `claude -p` headless mode is blocked).
- **High confidence only.** Medium / Low never trigger auto-PR.
- **No auto-resolve in Sentry post-merge.** When your fix actually works, you mark the Sentry issue resolved manually.
- **Tracker stores one PR per issue.** For multi-repo fixes, the cross-references in PR bodies are how you find all the companion PRs. v2 may track multiple.
- **Branch hygiene is manual.** Configure your repo to auto-delete branches on merge, or clean them up periodically.

## Troubleshooting

- **"`gh` CLI is required"** → `brew install gh && gh auth login`
- **"Worktree already exists"** → previous run crashed. Agent force-removes stale worktrees automatically; if that fails, manually: `cd <repo>; git worktree remove --force ~/.company-brain/worktrees/sentry/<id>-<slug>`
- **PR opens as draft with tests failed** → look at "Test run" section in PR body. Either the fix has a problem (rewrite or close the draft) or the test suite has unrelated failures (re-run locally to verify, then mark ready manually).
- **Agent skipped my issue with "user rejected previous attempt"** → edit `.company-brain/agent-state/sentry-fix-tracker.json` and set that issue's `last_pr_outcome` back to `null` to allow retry.
- **Labels not applied** → if `agent-proposed` or `triage:high-confidence` labels don't exist in your repo, gh prints a warning but still creates the PR. Create the labels in your repo if you want them to stick.
