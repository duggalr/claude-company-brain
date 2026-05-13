# Proactive Knowledge & Agency Design

**Date:** 2026-05-12
**Author:** Rahul (with Claude)
**Status:** Discovery — V2 architecture (post-research, 2026-05-12 PM). The body below was V1; substantive corrections live in the `## Refined V2 architecture` section below + the companion synthesis HTML.

**Companion artifacts:**
- `2026-05-12-proactive-knowledge-tier-3-mockup.html` — visualises what a tier-3 brain enables (current vs proactive SessionStart digest)
- `2026-05-12-proactive-knowledge-research-synthesis.html` — research dispatch synthesising Glean, GraphRAG family, recent arxiv KG papers, and production memory systems; lays out the V2 architecture in eight layers with citations

## Motivation

Today `company-brain` is reactive: every Sentry triage, every dashboard refresh, every status-page update happens when the user invokes a slash command in a session. Two adjacent capabilities would compound the plugin's value:

1. **Proactive knowledge** — passively building and maintaining a per-project knowledge store from conversations + connector data, so each new session inherits what the previous sessions and the external world have surfaced.
2. **Proactive agency** — event-driven action: a Sentry issue fires, the brain diagnoses it within N minutes, drafts a PR if appropriate, and flags it for human review.

Observed primary usage today (2026-05-12): Sentry issue triage, user-data questions (counts, trends), and adding content to the project status page. All three are episodic and well-bounded, which is why the current reactive model works for them — but also why none of them compound across sessions.

## Decision: sequencing

(1) lands first. (2) is only as good as the agent's available context — without a rich knowledge substrate, a proactive Sentry agent has to re-discover code structure, ownership, and recent changes every time it wakes up, and the diagnoses will be poor enough that trust erodes. (1) is the substrate that makes (2) trustworthy.

## Decomposition of (1)

Three independent feeders into the existing facts store (`company-brain/src/storage/schema.sql` — temporal triple store with confidence + confirmation):

### A — Conversation harvest *(in scope, design next)*

A `Stop` or `SessionEnd` hook runs a harvester subagent over the session transcript. The harvester emits proposed facts as `confidence=INFERRED, confirmed=0`, with the transcript turn cited in `evidence`. The digest already counts unconfirmed facts; extend it to surface the top N with a one-line batch-accept/reject affordance. Hardest sub-problem is the extraction prompt — it has to keep durable, surprising, cross-session-useful facts and reject ephemeral task state. Mirror the rules from Claude Code's own auto-memory section, which were tuned for exactly this.

### B — Connector harvest *(in scope, design next)*

Generalize the `sentry-watcher` daemon pattern into per-connector watchers that refresh time-bound facts on a schedule. PostHog → user counts and signup trends; GA4 → traffic; Sentry → error volume; Supabase → schema version. Each watcher closes the previous fact (`valid_to = now`) and writes a new one — the existing schema's temporal validity windows already handle this. Auto-confirm measurement facts (high-trust connectors) so they bypass the conversation-harvest confirmation gate.

### C — Code/doc structural harvest *(deferred — future follow-on)*

Tree-sitter AST extraction per repo, persisted as `.company-brain/graph.json`, exposed via the digest so sessions can answer "what calls handleWebhook?" without grepping. `safishamsi/graphify` is the closest off-the-shelf fit (tree-sitter for 29 languages, LLM for docs, MCP server with `query_graph`/`get_neighbors`/`shortest_path`). This is what makes a future proactive PR-fixer actually able to diagnose stack traces against code structure — but we can ship A and B first and they're independently valuable.

## Cross-cutting design decisions

These apply across A and B and need answers before either lands:

1. **Confirmation UX.** Where on the spectrum from "auto-promote inferred → confirmed after N sightings" to "every fact needs explicit user approval"? Working assumption: auto-confirm B (measurement from trusted connectors), keep A unconfirmed until user accepts via the digest.

2. **Entity canonicalization.** `entity` is free-text today. `joygram`, `Joygram`, `joygram-app` would currently be three entities. Working assumption: defer canonicalization, add a `merge-entities` command later when the pain shows up.

3. **Privacy / redaction.** What must *never* be auto-extracted to the fact store? Secrets, PII, credentials. Needs an explicit deny-list at extraction time.

4. **Contradiction handling.** When B writes `joygram.weekly_active_users` and the new value differs from the current one, the watcher closes the prior fact (`valid_to`) and writes a new one — clean. But when A extracts a conversation fact that contradicts an existing one, what wins? Probably: never overwrite a `confirmed=1` fact from inference; queue the conflict for the user.

## Refined V2 architecture (post-research)

After parallel research across Glean's published architecture, the GraphRAG family (Microsoft GraphRAG → LightRAG → HippoRAG 2 → FastGraphRAG → Graphiti), 22 recent arxiv papers on LLM-driven KG construction, and production memory systems (Mem0, Letta, Zep/Graphiti, Cognee, LangMem) — eight architectural patterns converged across all four research streams. See the research-synthesis HTML for the full case studies, hype-check, and citation trail; this section summarises the corrections and the layered architecture that supersedes the V1 sketch above.

### Eight convergent patterns (confirmed in 4/4 research streams unless noted)

1. **Hybrid storage substrate** — lexical + vector + graph edges, layered over relational. Nobody ships a pure graph DB at this scale.
2. **Bi-temporal facts** — four timestamps per fact: `t_created`, `t_expired`, `t_valid`, `t_invalid`. System-time and real-world-time tracked independently. *The single most important idea from the research.*
3. **Hybrid LLM + deterministic extraction** — dependency parsing alone achieves 94% of LLM-extraction performance; ODKE+ reaches 98.8% precision via rules-first, LLM-as-fallback. LLM is the *adjudicator*, not the extractor when structure is known.
4. **Schema-guided extraction** — PARSE documents 12% invalid responses from GPT-4 on schemaless extraction. Pre-declare ~10–20 entity types; constrain the LLM.
5. **LLMs at write-time and synthesis-time, never in the retrieval hot path** — Mem0 v3 explicitly walked back LLM-driven update/delete because it was too expensive and brittle.
6. **Skip community detection for streaming data** — Leiden clustering is global; one insertion can rearrange the hierarchy. Every GraphRAG variant since Microsoft's original drops or defers it.
7. **Episode-as-provenance** — every fact traces back to one source ingestion (episode). Re-ingesting an episode cleanly supersedes facts derived from it.
8. **Three-tier refresh cadence** — webhook (<5min) / incremental crawl (1–3h) / full reconciliation (weekly). Different connectors get different cadences based on cost-vs-latency tradeoff. Glean documents this verbatim.

### What V2 corrects from V1

| V1 said | V2 corrects to |
|---|---|
| Single-axis temporal validity (`valid_from`, `valid_to`) | Bi-temporal: four timestamps, system-time + real-world-time tracked separately |
| Schemaless `(entity, attribute, value)` triples | Pre-declared entity types per connector + conversation-derived types; Pydantic-typed |
| Conversation harvester and connector watchers feed the same fact table by the same path | Two distinct ingestion paths: deterministic for structured connectors, schema-constrained LLM (+ Grounder + Corroborator) for conversations |
| Contradictions queue for user confirmation | LLM-judges-deterministic-writes against top-K nearest only. Connector facts resolved by recency. Conversation contradictions land with conflict marker, surfaced in digest. |
| Retrieval implicit (assumed SQL over facts) | Explicit hybrid: vector ANN + SQLite FTS5 + graph BFS / PPR + reranker. No LLM in hot path. |
| Synthesis runs at SessionStart | Sleep-time compute via `Stop` hook; SessionStart only reads precomputed anomaly facts |
| Backfill = "summarise last N days with an LLM call" | Two-pass: deterministic aggregation first (no LLM), then one LLM call per connector with structured summary as input |

### V2 architecture in eight layers

Full diagram and per-layer description in the research-synthesis HTML. Summary:

- **L1 Storage** — SQLite (relational + FTS5) + LanceDB-class vector store + (optional) Kuzu graph. All embeddable, no servers.
- **L2 Schema** — pre-declared entity/edge types. Bi-temporal facts.
- **L3 Ingestion** — two paths (deterministic per-connector / LLM-with-validators per-conversation), shared episode-as-provenance layer.
- **L4 Bi-temporal** — four-timestamp tuple. Invalidate, never delete.
- **L5 Update strategy** — three-tier per connector + freshness threshold gate.
- **L6 Contradiction handling** — LLM judges against top-K similar; deterministic write; surface real conflicts.
- **L7 Retrieval** — hybrid vector + FTS5 + graph traversal + reranker. No LLM.
- **L8 Synthesis** — sleep-time compute via `Stop` hook; cheap deterministic checks inline.

### Five open questions before V2 lands as code

(From §06 of the research-synthesis HTML — to be answered with small prototypes, not by more reading.)

1. Is bi-temporal worth the implementation complexity at single-developer scale, or does the second time dimension go unused in practice?
2. Does Personalised PageRank earn its complexity over naive graph BFS at our scale (hundreds to low thousands of entities)?
3. What's the right deterministic / LLM split inside connector backfill — probably 80/20 but worth measuring?
4. Does the contradiction-resolution LLM call ever actually fire often enough to justify the top-K-then-LLM step, or do most "contradictions" turn out to be plain temporal supersession?
5. Sleep-time compute via `Stop` hook — how heavy is too heavy, and what's the right throttle?

## Open questions per feeder

**A (conversation harvest):**

*Decided so far (2026-05-12):*

- **Trigger.** `Stop` hook on every assistant turn → cheap GPT classifier (`gpt-4o-mini`) decides if anything durable was produced → on yes, spawn detached harvester (also `gpt-4o-mini`) that reads the transcript slice `[last_harvested .. current]` and writes facts to SQLite. `SessionEnd` hook acts as a backstop for trailing slices. Crash recovery (SessionStart sweep of un-harvested tails) is v2.
- **Why GPT over Claude here.** High-frequency classifier wants the cheapest competent model. Both stages on GPT for now; swap harvester back to Claude if quality is lacking.
- **Async / non-blocking.** Hook spawns detached worker and exits in <50ms — never delays the user's next prompt. Worker takes file-lock at `.company-brain/.harvest.lock` to avoid concurrent writes; if held, exit and let the next turn's worker catch up.
- **Cadence ceiling.** Force a harvest at most every 20 turns if the classifier hasn't fired one, as a guardrail against a classifier biased toward "no."
- **Extraction taxonomy.** Six types, each tagged with a *use case* sentence — extraction is gated on whether the fact answers a concrete future question:
  - `user` — Rahul's role, preferences, workflows.
  - `feedback` — validated approaches + corrections, with *why* and *how to apply*.
  - `project` — non-roadmap, non-operational decisions and direction, with *why*.
  - `reference` — pointers to external systems (Sentry org, GitHub repo, dashboards).
  - `roadmap` — time-anchored work state (shipped / in-flight / planned / blocked).
  - `operational` — steady-state runtime invariants (daemon cadences, schedules, expected outputs).
- **Positive + negative extraction rules.** Lift the keep-list and the NOT-list verbatim from Claude Code's auto-memory section — they're battle-tested for this exact job. The negative list is load-bearing: a noisy harvester is worse than no harvester.
- **Schema fit.** No migration in v1 — type is prefixed onto `attribute` (`user:primary_use_cases`, `project:design_status`, etc.). Promote to a dedicated `type` column if querying gets unwieldy.
- **Auto-confirm policy at insert time.** `reference` and `operational` facts auto-set `confirmed=1` — they're mechanical and self-correcting (wrong values fail visibly when used, and get overwritten by the next correct extraction). `user`, `feedback`, `project`, `roadmap` stay `confirmed=0` until the user reviews — high cost when wrong. Evidence is still recorded for every fact regardless of confirmation status, so auto-confirmed facts remain traceable.
- **Classifier + harvester prompt drafts.** See Appendix. Negative list calls out *save-the-conclusion-not-the-exploration*, cross-project scope, and tool output verbatim. Use-case gate is the *literal* "Next session, when [scenario], this fact helps by [outcome]" sentence — failing closed if either slot is vague.
- **Confirmation UX — file-based review.** `/company-brain:review-facts` generates `.company-brain/pending-facts.md` from all `confirmed=0` rows, with one block per fact (value / why / how-to-apply / use case / evidence / confidence) and a `[ ] accept  [ ] reject  [ ] edit-then-accept` marker line. User edits the file, then `/company-brain:review-facts --apply` parses decisions back into the DB. Matches the existing `sentry-watcher` proposal pattern.
- **Digest surfacing — quiet baseline + threshold burst.** Always show a one-line `Facts (N total, M pending) — /review-facts to triage`. When `M > 10`, also show the top 3 pending facts inline. Quiet under the threshold, intrusive only when backlog is real.
- **Evidence format.** Truncated full quote (~200 chars + `...` for trailing). Line-pointers break if transcripts are deleted; hashes are useless for human review; full untruncated quotes inflate storage.
- **Per-harvest cap.** Max 10 facts per harvester run. Hitting the cap is a signal to investigate the prompt — single slices shouldn't produce more.
- **Confidence floor.** Emit `EXTRACTED` + `INFERRED`; drop `AMBIGUOUS` by default to keep the review queue clean. Revisit if useful info is being missed.
- **Digest truncation.** First sentence or 120 chars (whichever is shorter) with `...` if truncated. Storage uncapped; display constrained at render time.

*Still open:*

- Rejected-fact handling — soft delete (could be re-extracted next time) vs tombstone (harvester sees rejections and avoids re-emitting). v1: soft delete; tombstone if repeat-rejection becomes annoying.
- Implementation plan — wire the Stop/SessionEnd hooks, the detached worker, the OpenAI calls, the `/review-facts` command, the digest changes. Belongs in a separate `docs/superpowers/plans/2026-05-12-proactive-knowledge-track-a.md` once the spec graduates.

**B (connector harvest):**
- Which connectors first — match user's actual usage (Sentry, PostHog primarily today)?
- Schedule granularity — daily, hourly, per-connector?
- Architecture: extend the existing `agents/*.yaml` + `launchd` daemon pattern with one watcher YAML per connector, or one omnibus watcher with per-connector adapters?
- Schema: measurement facts in the same `facts` table, or a separate `measurements` table? (Same table is simpler if `valid_from/valid_to` semantics carry the trend.)
- Retention: how long to keep closed (`valid_to NOT NULL`) measurement rows? Important for trend questions.
- Surfacing: how do trends appear in the digest without overwhelming it? Probably stay in the existing dashboard slot, just auto-refreshed.

## Appendix: Track A v1 prompts (draft)

These are the working drafts of the classifier and harvester system prompts. Both will be cached on the OpenAI side; per-call input is just the transcript slice.

### Classifier (`scripts/harvest/classifier.md`)

```
You are a gate. Your only job: decide whether a slice of a Claude Code
conversation contains anything *durable* worth extracting to a per-project
knowledge store ("company brain").

A slice is worth extracting if it contains at least one fact you could
complete this sentence for:

  "Next session, when [scenario], this fact helps by [outcome]."

If you cannot complete that sentence, the answer is no.

DO NOT flag slices whose only content is:
- Code edits, file paths, function names, architecture details
  (a future session can derive these from `git log` / `ls` / reading code)
- "We just changed X to Y" descriptions (lives in the diff)
- Debugging commands or fix recipes (the fix is in the code; only the
  *decision behind it*, if non-obvious, is worth saving)
- Standard PR / commit descriptions
- Information already stated earlier in the same session (not novel)
- Anything already in CLAUDE.md
- Ephemeral task state ("currently editing foo.ts", "next I'll run npm test")
- Secrets, credentials, PII

Output ONLY this JSON object, nothing else:

{
  "should_harvest": true | false,
  "reasoning": "one sentence"
}

Examples:

Input:  User: "Always run npm test before commit per CLAUDE.md."
Output: {"should_harvest": false, "reasoning": "already in CLAUDE.md"}

Input:  User: "I primarily use company-brain for Sentry triage and
        PostHog user-data queries."
Output: {"should_harvest": true, "reasoning": "user fact about primary
         use cases — shapes feature priorities"}

Input:  Assistant ran `git status`, reported clean working tree.
Output: {"should_harvest": false, "reasoning": "derivable from git"}

Input:  User and assistant decided to use GPT for both classifier and
        harvester to save cost.
Output: {"should_harvest": true, "reasoning": "project decision with rationale"}
```

### Harvester (`scripts/harvest/harvester.md`)

```
You extract durable facts from a slice of a Claude Code conversation.
The facts are saved to a per-project knowledge store ("company brain")
for future sessions to read.

## Fact types

- user        — the user's role, preferences, workflows, knowledge
- feedback    — validated approaches + corrections. MUST include
                `why` (the reason) and `how_to_apply` (when/where it applies)
- project     — non-roadmap, non-operational decisions/direction.
                MUST include `why` if rationale was discussed
- roadmap     — time-anchored work state (shipped / in-flight / planned / blocked)
- operational — steady-state runtime invariants (cadences, schedules,
                expected outputs)
- reference   — pointers to external systems (URLs, slugs, IDs)

## The use-case gate (applies to every fact)

You must be able to complete this sentence for every fact you emit:
  "Next session, when [scenario], this fact helps by [outcome]."

If you cannot complete *both* slots concretely, drop the fact.
"Might be useful someday" is not a valid completion.
"When the user asks about the project" is not concrete enough —
require a specific scenario.

## DO NOT extract

- Code, file paths, function names, architecture details (derivable)
- "We changed X to Y" (use the diff)
- Debugging commands or recipes (fix lives in the code; save the
  *decision*, not the patch)
- Anything in CLAUDE.md
- Ephemeral state ("currently on line 47", "next I'll run X")
- Secrets, credentials, PII
- Tool output verbatim — bash stdout, file contents, test counts.
  (The signal these carry is ephemeral; if there's a *durable* pattern
  worth saving, save the pattern, not the output.)
- Hypothetical, abandoned, or rejected ideas considered along the way
  to a decision. Save the *conclusion*, not the exploration. If the
  conclusion was "we considered X and rejected it for Y reason", that's
  a project fact; the considered-X by itself is not.
- Facts about projects other than the current one. The brain is
  per-project. The current project name will be injected at call time
  as `<current-project>` — anything outside that scope is dropped.

## Output schema

Return ONLY this JSON, nothing else:

{
  "facts": [
    {
      "type":         "user|feedback|project|roadmap|operational|reference",
      "entity":       "kebab-case subject (e.g. 'rahul', 'company-brain',
                       'company-brain.sentry-watcher')",
      "attribute":    "snake_case (e.g. 'primary_use_cases', 'response_pacing')",
      "value":        "The fact itself. Tight enough to scan, full enough
                       to stand alone without the evidence quote. One *atomic*
                       fact per row — if you're tempted to write three things,
                       emit three facts. No hard length cap; let `why` and
                       `how_to_apply` carry the depth.",
      "use_case":     "one sentence completing the gate above",
      "why":          "string OR null — required for feedback + project when
                       rationale was given",
      "how_to_apply": "string OR null — required for feedback",
      "evidence":     "short quote or paraphrase from the transcript",
      "confidence":   "EXTRACTED|INFERRED|AMBIGUOUS"
    }
  ]
}

EXTRACTED = directly stated, no inference needed
INFERRED  = implied but reasonable
AMBIGUOUS = uncertain — user should confirm

If the slice contains no durable facts, return {"facts": []}.

## Examples

Slice: User says "im primarily using this for Sentry triage and asking
about new users in the last 24 hours."

Output:
{"facts": [{
  "type": "user",
  "entity": "rahul",
  "attribute": "primary_use_cases",
  "value": "Sentry triage and user-data queries (signups, WAU)",
  "use_case": "Next session, when prioritizing connectors or features,
               this fact helps by anchoring decisions to actual usage.",
  "why": null,
  "how_to_apply": null,
  "evidence": "im primarily using this for Sentry triage and asking about
               new users in the last 24 hours",
  "confidence": "EXTRACTED"
}]}

Slice: User says "yeah the single bundled PR was the right call here,
splitting this one would've been churn."

Output:
{"facts": [{
  "type": "feedback",
  "entity": "rahul",
  "attribute": "pr_bundling_for_refactors",
  "value": "For refactors in this area, prefers one bundled PR over
            many small ones.",
  "use_case": "Next session, when refactoring in this area, this fact
               helps by defaulting to a single PR instead of splitting.",
  "why": "Splitting would've been churn — validated after the fact",
  "how_to_apply": "When grouping commits for refactor work in this codebase.",
  "evidence": "yeah the single bundled PR was the right call here",
  "confidence": "EXTRACTED"
}]}
```

## Non-goals (for this round)

- (2) Proactive agency / event-driven PR drafting — out of scope until A + B are working.
- C — structural code graph — deferred follow-on.
- Sharing the fact store across collaborators. Single-developer setup.
- Replacing live MCP queries — the fact store complements MCPs (for historical/trend data), it does not replace them (for live state).
