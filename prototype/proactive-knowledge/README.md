# Proactive KG — Sentry initialization prototype

A minimal standalone prototype to validate KG initialization for one connector. The point is to see — with real-looking data — whether the deterministic-aggregation-then-LLM-characterization approach produces facts that feel *useful*, before committing to the full V2 architecture or touching the company-brain plugin code.

## What it does

```
synthetic Sentry response (20 issues)
            │
            ▼
   deterministic aggregation        ← pure Python, no LLM
   (longest-open, top-by-events,
    module clusters, recent-new,
    recently-resolved, release dist)
            │
            ▼
    one LLM call (gpt-4o-mini)      ← prompt at prompts/sentry_characterize.md
   "characterize this summary"
            │
            ▼
       facts.sqlite                  ← tagged with an init_version
```

Re-running creates a *new version*. Old versions are preserved. You can diff versions to see how the characterization changes when the data changes.

## Setup

```sh
cd prototype/proactive-knowledge

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Then provide your OpenAI API key one of two ways:

```sh
# Option A — environment variable (this shell only)
export OPENAI_API_KEY=sk-...

# Option B — .env file in the prototype directory (preferred; gitignored)
echo "OPENAI_API_KEY=sk-..." > .env
```

## Run

```sh
python init.py --connector sentry              # run init (creates a new version)
python view.py                              # show latest facts per connector
python view.py --list-versions              # list all init runs
python view.py --version <version-id>       # show facts from one specific version
python view.py --diff <v1> <v2>             # diff two versions
```

A typical first run looks like this:

```
$ python init.py --connector sentry
Running init: connector=sentry, version=init-sentry-20260512-143052
  Initialized new facts.sqlite at ./facts.sqlite
  Loaded synthetic Sentry data: 20 issues (joygram @ 2026-05-12T14:30:00Z)
  Aggregated: 20 issues (18 open, 6 longest-open, 7 new in last 7d, 4 module clusters)
  Calling gpt-4o-mini for characterization...
  LLM emitted 9 facts

Done. 9 facts written under version 'init-sentry-20260512-143052'.
  Run `python view.py` to view, or `python view.py --list-versions` to see all init runs.
```

## File layout

```
prototype/proactive-knowledge/
├── README.md                       # this file
├── schema.sql                      # SQLite tables: init_runs + facts
├── requirements.txt                # just `openai`
├── init.py                         # entrypoint
├── view.py                      # read facts back
├── prompts/
│   └── sentry_characterize.md      # LLM prompt for Sentry characterization
├── synthetic/
│   └── sentry_response.json        # 20 realistic-looking Sentry issues for joygram
└── connectors/
    ├── __init__.py
    └── sentry_init.py              # fetch + aggregate + LLM extract + write
```

## Reading the synthetic data

`synthetic/sentry_response.json` was hand-crafted to contain several patterns the characterization step should pick up:

- **Long-unresolved cluster** — issues #4521, #4892, #5102 have been open 45-90 days
- **Checkout module cluster** — issues #5398, #5421, #5450 are all new (last 7 days) and all touch checkout-flow files
- **Payment cluster** — issues #4892 and #5380 both live in `api/payments/stripe_webhook.py`
- **Recent spike** — issues #5398 and #5470 ramped quickly in the last week
- **Recently resolved** — issues #5325 and #5400 closed in the last 14 days
- **High-impact** — issues #5102, #5300, #5470 each affect 100+ users

The LLM characterization should produce facts that name these patterns rather than re-listing individual issues. If it doesn't, the prompt at `prompts/sentry_characterize.md` is the lever to tune.

## Cost per run

One `gpt-4o-mini` call per init, with ~2-3K tokens of input (aggregated summary) and ~500-1000 tokens of output. Approximately $0.001-0.002 per run.

## Swapping in real Sentry data

`connectors/sentry_init.py` has `load_synthetic()` and a `use_synthetic` flag on `run()`. To wire to a real Sentry MCP / API:

1. Replace `load_synthetic()` with a function that calls the Sentry API and returns a dict in the same shape (see `synthetic/sentry_response.json` for the schema).
2. Set `use_synthetic=False` when calling `run()`.
3. The aggregation logic in `aggregate()` does not need to change — it operates on the dict shape, not the source.

## What this prototype is and isn't

**Is:** a self-contained validation of the deterministic-aggregation → LLM-characterization → versioned-facts pipeline for one connector, run from synthetic data, costing ~$0.002 per run.

**Isn't:** integrated with the company-brain plugin yet. No daemons. No conversation harvester. No real connector wiring. No retrieval layer. No synthesis layer. No bi-temporal model. Those are all things to add (or explicitly decide not to add) only after we see if this pipeline produces useful facts in the first place.
