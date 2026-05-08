# Contributing

Short version: TDD, follow existing patterns, don't ship features outside the roadmap without discussion. The longer version below.

## Repo layout

```
.claude-plugin/
└── marketplace.json              # marketplace metadata for /plugin install

company-brain/                    # the plugin itself
├── .claude-plugin/
│   └── plugin.json
├── agents/                       # built-in agent catalog
├── commands/                     # slash command bodies (markdown)
├── docs/                         # connector + agent setup guides
├── hooks/                        # SessionStart hook
├── scripts/                      # daemon wrapper, init, digest
├── src/                          # TypeScript modules
└── tests/                        # vitest tests

company-brain-design.html         # v1 design document
company-brain-strategy.html       # strategic framing
company-brain-roadmap.html        # current engineering roadmap

plans/                            # per-feature implementation plans
```

## Dev setup

```bash
git clone git@github.com:duggalr/claude-company-brain.git
cd claude-company-brain/company-brain
npm install
npm test          # run the full vitest suite
npm run typecheck # tsc --noEmit
```

Tests use [vitest](https://vitest.dev). Typecheck uses TypeScript strict mode. Both should pass on every commit.

## Conventions

- **TDD when adding TypeScript modules** — write the failing test first, then the implementation. See `src/dashboard/config.ts` + `tests/dashboard/config.test.ts` for the established pattern.
- **Slash command bodies are markdown prose runbooks.** Claude reads them at runtime. They have no automated tests — verify with manual e2e on a real project.
- **YAML schema modules follow the `read*` / `write*` pattern.** Reader returns `null` on missing or malformed input. Writer is atomic via `temp + renameSync`. Field validation uses explicit `typeof` narrowing — see `src/agents/state.ts` for an example.
- **No silent failures.** When a thing can't proceed, throw or surface the error. The plugin's UX promise is "something is broken AND you'll know what."
- **No emoji in commit messages, in code, or in docs unless the existing context already uses them.** The dashboard digest output uses emoji for visual grouping; everything else is plain text.

## Adding a connector

Each connector follows the same shape:

1. Add a recipe block to [`company-brain/commands/setup.md`](company-brain/commands/setup.md) under "Step 3 — Per-connector configuration".
2. Add detection logic to `src/init/detect-env.ts` (env var names to scan for).
3. Add a setup doc at `company-brain/docs/connectors/<name>.md` with prerequisites + manual steps.
4. Add per-connector dashboard query defaults if the connector has dashboard-relevant data.
5. Update the README's connectors table.

The data model and SessionStart digest are connector-agnostic — they read whatever's in the manifest.

## Adding an agent

Two paths:

- **Built-in agent** (ships with the plugin): write the agent's slash command at `company-brain/commands/<name>.md`, add a YAML to `company-brain/agents/<name>.yaml`, document at `company-brain/docs/agents/<name>.md`, add to README's Proactive agents table.
- **User-created agent** (per-project): once `/agent-create` ships (roadmap), users will define agents conversationally. The catalog approach above is for agents the plugin author wants to ship to everyone.

## Issues + PRs

- File issues with reproduction steps. "It doesn't work on my project" without details is hard to act on.
- Small PRs are easier to review than large ones. If you're considering a substantial change, open an issue first to discuss the approach.
- The roadmap (`company-brain-roadmap.html`) is the source of truth for what's planned. Out-of-roadmap features may be declined to keep scope tight.

## License

By contributing, you agree your contributions are licensed under the project's MIT license.
