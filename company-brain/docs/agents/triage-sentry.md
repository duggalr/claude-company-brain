# Sentry triage agent

A read-only Claude Code agent that drafts analyst-flavored assessments for unresolved Sentry errors in the current project.

## What it does

For each issue triaged, the agent:
1. Pulls full details from Sentry (stack trace, breadcrumbs, frequency).
2. Identifies the file from the top stack frame and pulls recent commits to it from GitHub.
3. Scans `facts.sqlite` for known facts that might be related.
4. Forms a hypothesis, suggests an action, and rates confidence (High / Medium / Low).
5. Writes a per-issue markdown file to `.company-brain/agent-proposals/sentry/<date>/issue-<id>.md`.
6. Prints a summary to the chat.

The agent does NOT file GitHub issues, comment on Sentry, or take any other external action.

## Prerequisites

- Company Brain initialized in the project (`/company-brain:setup`).
- Sentry connector wired (`connectors.sentry.project` in `manifest.yaml`).
- GitHub connector wired (used to look up recent commits).

## Invocation

```text
/company-brain:triage-sentry                    # triage top 3 unresolved
/company-brain:triage-sentry --top 5            # triage top 5 unresolved
/company-brain:triage-sentry <sentry-issue-id>  # triage one specific issue
```

## Sample output (file)

`.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md`:

```markdown
# TypeError: Cannot read 'profile' of null

**Sentry issue:** #12345
**First seen:** 2026-05-06 04:12 UTC
**Last seen:** 2026-05-06 09:47 UTC (2h ago)
**Events:** 142
**Triaged by:** company-brain agent at 2026-05-06T10:00:00Z

## Hypothesis

Regression from commit a3f2c1d ("refactor: rewrite profile loader") which landed
4 hours before the first event. The new code paths null-check `user` but not
`user.profile`, while the old code defaulted profile to `{}`. All 142 events are
from authenticated users.

## Evidence

- **Stack trace points at:** frontend/src/profile/load.ts:47
- **Recent commits to that file:** a3f2c1d "refactor: rewrite profile loader" (rahul, 4h ago)
- **Frequency pattern:** climbing — 142 events in last 6h, none prior
- **Affected users:** authenticated users only
- **Related known facts:** none

## Suggested action

Revert commit a3f2c1d. The rewrite needs a null guard at line 47 before relanding.

## Confidence

High — timing, stack trace, scope of affected users all line up; only one recent commit to that file.
```

## When NOT to trust it

The agent is most useful when it commits to a position. It is **wrong** sometimes. Specifically watch for:

- **Overconfidence on regression hypotheses** when the stack trace just happens to fall on a recently-touched file unrelated to the bug. Cross-check by reading the actual commit diff.
- **Confident-sounding hypotheses that explain only the most recent events** but ignore that the same error has been recurring for weeks. Check the "Frequency pattern" line.
- **Hypotheses that ignore the "Related known facts" line.** If the brain already documents this issue, the agent should reference it. If it doesn't, the assessment is missing context.

If the agent is wrong about a specific issue, edit the proposal file with the correct take — it's there for *you*, not for the agent. Future runs overwrite the file but you can grep history (the file is in your project's `.company-brain/`, which is per-developer state, not in the repo).

## Limitations (v1)

- Manual invocation only — no daemon yet (planned).
- Read-only — no Sentry/GitHub mutation (planned later, after trust is built).
- One agent at a time — running twice in parallel may collide on the same date directory.
- Doesn't call other agents — pure analysis loop, no chained handoff.
