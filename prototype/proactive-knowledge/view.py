"""Read facts back from facts.sqlite in a human-readable format.

Usage:
    python inspect.py                          # show latest facts per connector
    python inspect.py --list-versions          # list all init runs
    python inspect.py --version <id>           # show facts from one specific version
    python inspect.py --diff <id1> <id2>       # compare two versions
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
import textwrap
from pathlib import Path

ROOT = Path(__file__).parent
DB_PATH = ROOT / "facts.sqlite"

CATEGORY_ORDER = ["state", "baseline", "pattern", "notable", "reference"]


def fetch_versions(conn: sqlite3.Connection) -> list[tuple]:
    return conn.execute(
        "SELECT version_id, connector, ran_at, fact_count FROM init_runs ORDER BY ran_at DESC"
    ).fetchall()


def fetch_facts(conn: sqlite3.Connection, version: str | None = None) -> list[tuple]:
    if version:
        return conn.execute(
            """SELECT category, entity, attribute, value, evidence, confidence
               FROM facts WHERE init_version = ?
               ORDER BY category, entity""",
            (version,),
        ).fetchall()
    # Latest version per connector
    return conn.execute(
        """SELECT f.category, f.entity, f.attribute, f.value, f.evidence, f.confidence
           FROM facts f
           INNER JOIN (
             SELECT connector, MAX(ran_at) AS latest_ran
             FROM init_runs
             GROUP BY connector
           ) latest
             ON f.init_version IN (
               SELECT version_id FROM init_runs
               WHERE connector = latest.connector AND ran_at = latest.latest_ran
             )
           ORDER BY f.category, f.entity"""
    ).fetchall()


def fetch_fact_keys(conn: sqlite3.Connection, version: str) -> set[tuple]:
    return {
        (row[0], row[1], row[2])
        for row in conn.execute(
            "SELECT category, entity, attribute FROM facts WHERE init_version = ?",
            (version,),
        )
    }


def fetch_fact_by_key(conn: sqlite3.Connection, version: str, key: tuple) -> tuple | None:
    return conn.execute(
        """SELECT category, entity, attribute, value, evidence, confidence
           FROM facts
           WHERE init_version = ? AND category = ? AND entity = ? AND attribute = ?""",
        (version, *key),
    ).fetchone()


def sort_key(row: tuple) -> tuple:
    cat = row[0]
    cat_idx = CATEGORY_ORDER.index(cat) if cat in CATEGORY_ORDER else len(CATEGORY_ORDER)
    return (cat_idx, row[1], row[2])


def print_facts(rows: list[tuple], header: str) -> None:
    if not rows:
        print(f"\n{header}\n  (none)\n")
        return
    print(f"\n{header}\n")
    rows = sorted(rows, key=sort_key)
    current_cat = None
    for cat, entity, attr, value, evidence, conf in rows:
        if cat != current_cat:
            print(f"\n── {cat.upper()} ──")
            current_cat = cat
        conf_tag = f"[{conf}]" if conf else "[—]"
        print(f"\n  {conf_tag}  {entity}.{attr}")
        wrapped = textwrap.fill(value, width=80, initial_indent="    → ", subsequent_indent="      ")
        print(wrapped)
        if evidence:
            ev_wrapped = textwrap.fill(evidence, width=80, initial_indent="    ev: ", subsequent_indent="        ")
            print(ev_wrapped)
    print()


def list_versions(conn: sqlite3.Connection) -> None:
    versions = fetch_versions(conn)
    if not versions:
        print("\n  No init runs found.\n")
        return
    print("\nInit runs (most recent first):\n")
    for vid, connector, ran_at, fact_count in versions:
        print(f"  {vid:42s}  connector={connector:10s}  ran_at={ran_at[:19]}  facts={fact_count}")
    print()


def diff_versions(conn: sqlite3.Connection, v1: str, v2: str) -> None:
    k1, k2 = fetch_fact_keys(conn, v1), fetch_fact_keys(conn, v2)
    only_v1, only_v2, common = k1 - k2, k2 - k1, k1 & k2

    print(f"\nDiff: {v1} → {v2}")
    print(f"  removed: {len(only_v1)} · added: {len(only_v2)} · shared keys: {len(common)}\n")

    if only_v1:
        print("── REMOVED (only in v1) ──")
        for key in sorted(only_v1):
            row = fetch_fact_by_key(conn, v1, key)
            if row:
                print(f"  − {row[0]}/{row[1]}.{row[2]}: {row[3]}")
        print()

    if only_v2:
        print("── ADDED (only in v2) ──")
        for key in sorted(only_v2):
            row = fetch_fact_by_key(conn, v2, key)
            if row:
                print(f"  + {row[0]}/{row[1]}.{row[2]}: {row[3]}")
        print()

    if common:
        changed = []
        for key in common:
            r1, r2 = fetch_fact_by_key(conn, v1, key), fetch_fact_by_key(conn, v2, key)
            if r1 and r2 and r1[3] != r2[3]:
                changed.append((key, r1[3], r2[3]))
        if changed:
            print("── CHANGED (same key, different value) ──")
            for key, v1_val, v2_val in changed:
                print(f"  ~ {key[0]}/{key[1]}.{key[2]}")
                print(f"      v1: {v1_val}")
                print(f"      v2: {v2_val}")
            print()


def main() -> int:
    ap = argparse.ArgumentParser(description="Inspect facts written by init runs.")
    ap.add_argument("--version", help="specific init_version to inspect; default = latest per connector")
    ap.add_argument("--list-versions", action="store_true", help="list all init runs and exit")
    ap.add_argument("--diff", nargs=2, metavar=("V1", "V2"), help="diff two versions (V1 → V2)")
    args = ap.parse_args()

    if not DB_PATH.exists():
        print("No facts.sqlite found. Run `python init.py --connector sentry` first.", file=sys.stderr)
        return 1

    conn = sqlite3.connect(DB_PATH)

    if args.list_versions:
        list_versions(conn)
        return 0

    if args.diff:
        diff_versions(conn, args.diff[0], args.diff[1])
        return 0

    rows = fetch_facts(conn, args.version)
    header = (f"Facts (version={args.version}, {len(rows)} total)" if args.version
              else f"Facts (latest per connector, {len(rows)} total)")
    print_facts(rows, header)
    return 0


if __name__ == "__main__":
    sys.exit(main())
