"""Entrypoint for connector initialization.

Usage:
    python init.py --connector sentry
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).parent
DB_PATH = ROOT / "facts.sqlite"
SCHEMA_PATH = ROOT / "schema.sql"
ENV_PATH = ROOT / ".env"

# Load .env from the prototype directory if present. Existing env wins.
load_dotenv(ENV_PATH, override=False)


def get_db() -> sqlite3.Connection:
    is_new = not DB_PATH.exists()
    conn = sqlite3.connect(DB_PATH)
    if is_new:
        conn.executescript(SCHEMA_PATH.read_text())
        print(f"  Initialized new facts.sqlite at {DB_PATH}")
    return conn


def make_version_id(connector: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return f"init-{connector}-{stamp}"


def main() -> int:
    ap = argparse.ArgumentParser(description="Initialize the company-brain KG from a connector's historical data.")
    ap.add_argument("--connector", required=True, choices=["sentry"],
                    help="Which connector to initialize. Only 'sentry' is supported in the prototype.")
    args = ap.parse_args()

    if not os.environ.get("OPENAI_API_KEY"):
        print(
            "ERROR: OPENAI_API_KEY is not set. Either export it in your shell, "
            f"or create {ENV_PATH} with a line like `OPENAI_API_KEY=sk-...`.",
            file=sys.stderr,
        )
        return 1

    conn = get_db()
    version = make_version_id(args.connector)
    print(f"\nRunning init: connector={args.connector}, version={version}")

    if args.connector == "sentry":
        from connectors import sentry_init
        facts = sentry_init.run(conn, version)
    else:
        print(f"Unknown connector: {args.connector}", file=sys.stderr)
        return 1

    print(f"\nDone. {len(facts)} facts written under version '{version}'.")
    print("  Run `python view.py` to view, or `python view.py --list-versions` to see all init runs.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
