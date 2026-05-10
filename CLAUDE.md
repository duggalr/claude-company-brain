# Claude Code instructions for this repo

`claude-company-brain` is an open-source Claude Code plugin published at github.com:duggalr/claude-company-brain. When working here, follow the practices below in addition to the conventions in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Branching: never commit directly to `main`

For any change beyond a single-character typo, create a feature branch off `main`:

```bash
git checkout -b feat/<short-name>      # new feature
git checkout -b fix/<short-name>       # bug fix
git checkout -b docs/<short-name>      # docs-only change
git checkout -b chore/<short-name>     # tooling, deps, refactor
```

Push the branch (`git push -u origin <branch>`) and open a PR with `gh pr create`. Land it via the GitHub UI (squash-merge preferred). Delete the branch after merge.

If you find yourself about to `git commit` while still on `main`, stop — branch first.

## Tests: run before every commit that touches TypeScript

The plugin's vitest suite lives at `company-brain/tests/`. From the repo root:

```bash
cd company-brain
npm test          # full suite — must pass
npm run typecheck # tsc --noEmit — must pass
```

Both must be green before you commit. If you changed anything in `company-brain/src/`, you should have either added new tests or updated existing ones — see `CONTRIBUTING.md` § "Conventions" for the TDD pattern (write failing test first, see `tests/dashboard/config.test.ts` as the canonical example).

Slash command bodies (`company-brain/commands/*.md`) and connector docs (`company-brain/docs/connectors/*.md`) have no automated tests. Exercise them by running the relevant slash command end-to-end on a real project before claiming done.

## Pull requests: small, focused, with a test plan

A good PR for this repo:

- One concern per PR. If you find unrelated WIP in your working tree, stash or branch it before staging.
- Title is conventional-commit style: `feat(connectors): add Notion connector`.
- Body has **Summary** (1–3 bullets) and **Test plan** (checklist of how you verified). For the implementation plan template, see `gh pr create --help` examples in this repo's recent PR history.
- Don't bundle the spec, the plan, and the implementation into one PR if they were committed separately on the branch — let the commit history carry the structure.

Before opening:

```bash
git status                           # only intended files modified
git diff --stat origin/main..HEAD    # sanity-check total diff size
git log --oneline origin/main..HEAD  # commit history reads cleanly
```

## Spec → plan → implement (for non-trivial work)

The repo uses the `superpowers` skill flow for substantive features:

1. **Spec** at `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md` (via `superpowers:brainstorming`).
2. **Plan** at `docs/superpowers/plans/YYYY-MM-DD-<topic>.md` (via `superpowers:writing-plans`).
3. **Implement** task-by-task on the feature branch (`superpowers:subagent-driven-development` or `superpowers:executing-plans`).
4. Open PR for review.

A tiny one-line fix doesn't need a spec; anything that touches more than one file, introduces a new connector, or changes the slash-command surface should go through the full flow. The `2026-05-09-mcp-scope-policy-design.md` spec + plan are the working example to mimic.

## Working in flight, not on main

If you discover uncommitted changes in the working tree that aren't yours (or aren't part of your current task), do not bundle them into your commit. Either:

- Stash them: `git stash push -m "<note>" <files>`, do your work, `git stash pop` afterward.
- Branch them: `git stash`, `git checkout -b feat/<their-feature>`, `git stash pop`, leave them on that branch, return to your branch.

This keeps each branch's history coherent and means PR reviewers see only the diff that belongs to the PR.

## Anti-patterns to avoid

- ❌ `git commit` on `main` for anything beyond a typo.
- ❌ Skipping `npm test` / `npm run typecheck` because "the change is small."
- ❌ One PR with three unrelated concerns ("while I was in there…"). Split it.
- ❌ Adding emoji to code, commit messages, or docs unless the surrounding context already uses them (the dashboard digest uses emoji for visual grouping; everything else is plain text).
- ❌ Silent failures. If something can't proceed, surface the error — see `CONTRIBUTING.md` § "No silent failures".
