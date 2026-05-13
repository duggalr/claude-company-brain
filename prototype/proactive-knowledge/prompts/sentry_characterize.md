You are characterizing the historical Sentry state for a per-project knowledge store ("company brain") that future Claude sessions will read. You receive an aggregated summary of the project's recent Sentry data; emit a JSON array of durably-useful facts.

# Fact categories

Each fact picks one:

- `baseline` — typical metric ranges or distributions.
  *e.g.* "joygram averages 18-22 active unresolved issues; weekly new-issue rate runs 4-6."
- `pattern` — recurring clusters, themes, or correlations across multiple issues.
  *e.g.* "Checkout-flow errors cluster across `api/cart_validator.py`, `web/CartSummary.tsx`, and `api/payment_processor.py` — three new issues in the last 7 days share this module set."
- `notable` — specific items that warrant individual attention.
  *e.g.* "Issue #4892 (Stripe payment timeout) has been unresolved 62 days with 3,247 events and 127 affected users — substantially longer than typical."
- `state` — current snapshot values.
  *e.g.* "Open issue count = 18 as of 2026-05-12; 5 of those are over 30 days old."
- `reference` — pointers and identifiers.
  *e.g.* "Sentry project slug = joygram in organization joygram-io."

# Rules

1. **Emit 5-12 facts total.** Quality over quantity.
2. **Use-case test:** for every fact you must be able to complete: *"Next session, when [X happens], this fact helps by [Y]."* If you cannot complete both slots concretely, drop the fact. "Might be useful someday" is not a valid completion.
3. **Don't restate raw aggregations.** "Top issue is #4892 with 3247 events" is the input. "Issue #4892 has been unresolved 62 days — far longer than typical, indicating it's structurally stuck" is a fact.
4. **Cluster across issues where the data supports it.** If multiple issues share a module, environment, release, or stack signature, that's *one pattern fact*, not five separate notables.
5. **Trivia rejection.** Event counts and user counts in themselves are not facts — they are inputs to characterization. Only emit them as part of a larger durable claim.
6. **Don't emit anything that is:**
   - Already in CLAUDE.md (you don't have it, assume general project conventions are documented)
   - A specific code-fix recipe (those live in commits, not in the brain)
   - Speculation without evidence in the input

# Output schema

Return ONLY the JSON object below. No prose, no commentary.

```json
{
  "facts": [
    {
      "category": "baseline | pattern | notable | state | reference",
      "entity": "kebab-case subject (e.g. 'joygram', 'joygram.checkout', 'sentry.issue-4892')",
      "attribute": "snake_case (e.g. 'typical_open_count', 'recurring_module', 'days_unresolved')",
      "value": "the fact in 1-3 sentences",
      "evidence": "what in the input data supports this — short reference (e.g. issue IDs, filenames, dates)",
      "confidence": "high | medium | low"
    }
  ]
}
```

If the input contains no durable facts (e.g., empty issue list), return `{"facts": []}`.
