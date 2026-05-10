# Company Brain

> Auto-load your project's context (repos, services, current state) into every Claude Code session, plus proactive agents that watch your stack and propose fixes.

---

## The problem

You start a Claude Code session in your project. Claude has the codebase, but knows nothing about what's *actually happening* right now: the Sentry errors that came in overnight, the row counts in your Supabase tables, the conversion drop PostHog flagged this morning, the recent commits across your frontend + backend repos. None of that is loaded. To get useful work done, you either:

- Re-explain your stack every session ("we use Supabase for auth, here's the schema, here's how we route requests…")
- Screenshot dashboards into the chat when you want Claude to see what's going on
- Ask Claude to call MCP tools while you explain what to look at and how to scope the call to *your* project, not someone else's

Multiply this by every project you're running. If you're a solo founder bouncing between three production codebases, every Claude session starts cold three different times. The bottleneck on AI-assisted dev work isn't the model anymore — it's getting the right context to the model at the right time. The most useful version of an AI assistant is one that already knows; the friction of *making* it know is what eats the day.

There's a deeper version of the problem too. Once Claude does have context, what could it do *proactively*? If a new Sentry error spikes overnight, you want an agent that investigates it, hypothesizes the cause, and — when it's confident — opens a PR with the fix and a regression test. Today that loop is manual. You see the error in Sentry, paste it into Claude, ask it to investigate, ask it to write a fix, write the PR yourself. Each step costs context-switching cost. The agent should be doing the legwork.

## What this is

A Claude Code plugin that addresses both halves of the problem:

1. **Per-project context, auto-loaded at every session.** A SessionStart digest at the top of each Claude Code session shows the project's repos, configured services, current Sentry / Supabase / PostHog / GA4 numbers (cached + refreshed on demand), and your structured project facts. No re-explaining, no screenshotting.

2. **Services wired as MCPs once per machine, scoped per project.** Claude has `@sentry`, `@supabase`, `@posthog`, `@github`, `@ga4-analytics` tools available in every session, and routes calls to the *right* project automatically based on the manifest. No per-session setup.

3. **Proactive agents on top.** `/triage-sentry` analyzes top unresolved errors and writes hypothesis-evidence-action proposals. `/triage-and-fix-sentry` extends that: for high-confidence fixes, the agent opens a PR (using `gh` CLI) with the code change *and* a regression test, isolated in a `git worktree` so it doesn't touch your working tree. You review, you merge.

Built for solo founders and individual developers running multiple production projects who use Claude Code daily and want it to actually know what's happening across their stack.

---

## What it looks like in practice

When you open Claude Code in a configured project, the SessionStart digest looks like:

```
## Company Brain — joygram

Project root: /Users/you/projects/joygram
Repos (2): joygram-frontend, joygram-backend
Connectors:
- sentry: project=joygram-io-backend (use the @sentry MCP)
- supabase: project_ref=fembbunbvyvrtywzdrbj (use the @supabase MCP)
- posthog: project_id=12345 (use the @posthog MCP)
- github: detected (use the @github MCP for live repo / issue / PR queries)
- ga4: property_id=495780913 (use the @ga4-analytics MCP)

### Today's numbers (cached, refreshed 2h ago)

🔥 Sentry: 6 unresolved · top = TypeError on /generate-card-preview (37 events, 41m)
🗄  Supabase: users 247 · messages 8,492 · subscriptions 23
📊 PostHog (7d): signup_clicked 1,840 · message_sent 1,247 · share_link_copied 412
🐙 GitHub: 0 PRs / 0 issues
📈 GA4 (7d): 12,450 pageviews · 4,123 sessions

Facts (3, 0 unconfirmed):
- joygram.frontend.repo_remote = git@github.com:duggalr/joygram-frontend.git
- joygram.backend.repo_remote = git@github.com:duggalr/joygram-backend.git
- joygram.active_integrations = sentry, supabase, posthog, github, ga4
```

Now ask Claude *"what's the worst Sentry error right now and is there a fix?"* and it routes the call correctly with full context. Or run `/company-brain:triage-and-fix-sentry` and the agent investigates the top 3, opens a PR for the one it can confidently fix, and writes a regression test.

---

## What's in the box

| Layer | What |
|---|---|
| **Connectors (Layer 1)** | 5 services wired via MCP: Sentry, Supabase, PostHog, GitHub, GA4. Auto-detect from `.env`, manual opt-in for the rest. |
| **Dashboard (Layer 2)** | Per-project query config + cache; SessionStart digest renders cached metrics; `/dashboard` and `/dashboard-edit` for ad-hoc and conversational refresh. |
| **Sentry triage agent** | `/triage-sentry` analyzes top unresolved issues, forms hypotheses with evidence, suggests actions, rates confidence. Read-only proposals. |
| **Sentry auto-PR agent** | `/triage-and-fix-sentry` extends triage: for High-confidence fixes, opens a PR via `gh` CLI with the code change + a regression test. Multi-repo supported. |
| **Agent lifecycle** | 7 slash commands (`/agent-list`, `/install`, `/uninstall`, `/pause`, `/resume`, `/status`, `/test`) for managing background agents via `launchd`. |

See [`company-brain/README.md`](company-brain/README.md) for the full command reference and architecture details.

---

## Install

### One-time, per machine

```text
/plugin marketplace add git@github.com:duggalr/claude-company-brain.git
/plugin install company-brain@dev-plugins
/reload-plugins
```

### Per-project setup

In any project where you want the brain:

```bash
cd ~/projects/your-project
claude
```

Then in the Claude Code session:

```text
/company-brain:setup
```

That walks you through repo detection, connector wiring (auto-detects what it can from your `.env`, asks about the rest), and final restart instructions. After setup, every session in that project auto-loads the digest.

Full per-project setup details: [`company-brain/README.md#quickstart`](company-brain/README.md#quickstart).

---

## What's shipped vs. not

**Shipped and used daily on real projects:**
- All 5 connectors, with per-project scope isolation: project-bound MCPs (Supabase, GA4) register at `--scope local` so they only load in their project's sessions; account-bound MCPs (GitHub, Sentry, PostHog) stay user-scope. See [`company-brain/README.md#scope-policy-for-connectors`](company-brain/README.md#scope-policy-for-connectors).
- Dashboard layer
- Sentry triage agent (manual)
- Sentry auto-PR agent (manual)
- Agent lifecycle framework (install/uninstall/pause/resume/test for daemons)

**Engineering complete but runtime-blocked:**
- Sentry watcher daemon — works as a manual slash command; the autonomous launchd path is blocked because `claude -p` headless mode hangs in some environments. Tracked in the roadmap.

**Roadmap (not yet shipped):**
- More analyst agents (PostHog regressions, GA4 anomalies, Supabase latency)
- More connectors (Notion, Gmail, GCal, Drive)
- `/agent-create` conversational creation flow for user-defined agents
- Interactive HTML dashboard
- Cross-project / cross-stack validation

See [`company-brain-roadmap.html`](company-brain-roadmap.html) for the detailed roadmap with sequencing.

---

## Architecture

Three design documents:

- **[`company-brain-design.html`](company-brain-design.html)** — v1 design: storage layout, manifest schema, sub-entity naming, contradiction-flagging primitives, free-text → structured-fact bridge.
- **[`company-brain-strategy.html`](company-brain-strategy.html)** — strategic framing: why this matters, the four-layer architecture (connectors → dashboards → agents → KG), three sequencing paths.
- **[`company-brain-roadmap.html`](company-brain-roadmap.html)** — current-state engineering roadmap with priorities and dependencies.

Implementation plans live at [`plans/`](plans/) — each major piece has a write-up of the design + tasks + completion criteria.

---

## Requirements

- macOS (primary target; Linux likely works for non-daemon features)
- [Claude Code](https://docs.anthropic.com/claude-code) installed and authenticated
- Node 22.5+ (uses Node's built-in `node:sqlite`; no native modules to compile)
- `gh` CLI (only needed for the auto-PR agent — `brew install gh && gh auth login`)
- A Resend account (only needed if you want email notifications from the watcher daemon — free tier is fine)

The plugin ships its own dependencies; nothing global to install beyond the above.

---

## Status

**Alpha — built for the author's own use, hardened by daily dogfooding on multiple projects.**

The plugin is being actively used. The architecture has produced two real proof points: the Sentry triage agent caught a UUID validation bug and shipped a same-day fix; the auto-PR agent ran end-to-end with the safety policy correctly identifying which issues warranted PRs vs. proposal-only.

If you want to try it: feel free to fork or install. Expect rough edges in less-tested code paths. File issues with reproduction steps and I'll read them.

---

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Short version: TDD, follow existing patterns, don't add features outside the roadmap without discussion.

---

## License

MIT — see [`LICENSE`](LICENSE).

Built by [Rahul Duggal](https://github.com/duggalr) for solo-founder use; shared as open source for anyone whose Claude sessions could benefit from project-aware context.
