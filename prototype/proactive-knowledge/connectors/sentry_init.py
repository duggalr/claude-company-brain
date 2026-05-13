"""Sentry connector initialization.

Pipeline: load raw issues → deterministic aggregation → LLM characterization → write facts.
"""

from __future__ import annotations

import json
import os
import sqlite3
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from openai import OpenAI

ROOT = Path(__file__).parent.parent
PROMPT_PATH = ROOT / "prompts" / "sentry_characterize.md"
SYNTHETIC_PATH = ROOT / "synthetic" / "sentry_response.json"


def _parse_ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def load_synthetic() -> dict:
    return json.loads(SYNTHETIC_PATH.read_text())


def aggregate(data: dict) -> dict:
    """Compute deterministic aggregations over raw Sentry issues.

    No LLM here — pure summary statistics + clustering + ranking, designed
    to be the *minimum sufficient input* for downstream characterization.
    """
    issues = data["issues"]
    as_of = _parse_ts(data["as_of"])

    summary: dict = {
        "project": data["project"],
        "organization": data.get("organization"),
        "as_of": data["as_of"],
        "lookback_days": data.get("lookback_days"),
        "total_issues": len(issues),
        "by_status": dict(Counter(i["status"] for i in issues)),
        "by_level": dict(Counter(i["level"] for i in issues)),
        "by_platform": dict(Counter(i["platform"] for i in issues)),
    }

    open_issues = [i for i in issues if i["status"] == "unresolved"]
    summary["open_count"] = len(open_issues)

    # Longest-open: days since first_seen for currently-unresolved issues.
    if open_issues:
        with_age = []
        for i in open_issues:
            age_days = (as_of - _parse_ts(i["first_seen"])).days
            with_age.append({
                "id": i["id"],
                "title": i["title"],
                "days_unresolved": age_days,
                "event_count": i["event_count"],
                "user_count": i["user_count"],
                "filename": i.get("metadata", {}).get("filename"),
            })
        with_age.sort(key=lambda x: x["days_unresolved"], reverse=True)
        summary["longest_unresolved"] = with_age[:6]

    # Top by event count and user count.
    summary["top_by_events"] = sorted(
        [{"id": i["id"], "title": i["title"], "events": i["event_count"], "users": i["user_count"]} for i in issues],
        key=lambda x: x["events"], reverse=True,
    )[:6]
    summary["top_by_users"] = sorted(
        [{"id": i["id"], "title": i["title"], "events": i["event_count"], "users": i["user_count"]} for i in issues],
        key=lambda x: x["users"], reverse=True,
    )[:6]

    # Module clustering: filename → list of issues
    by_file: dict[str, list] = defaultdict(list)
    for i in issues:
        fn = i.get("metadata", {}).get("filename")
        if fn:
            by_file[fn].append({
                "id": i["id"],
                "title": i["title"],
                "status": i["status"],
                "events": i["event_count"],
            })

    # Module-prefix clustering — group by top two path components
    # (api/payments/*.py and api/checkout/*.py become natural clusters)
    by_prefix: dict[str, list] = defaultdict(list)
    for i in issues:
        fn = i.get("metadata", {}).get("filename")
        if fn:
            parts = fn.split("/")
            if len(parts) >= 2:
                prefix = "/".join(parts[:2])
                by_prefix[prefix].append({
                    "id": i["id"],
                    "title": i["title"],
                    "filename": fn,
                    "status": i["status"],
                    "events": i["event_count"],
                })

    summary["clusters_by_module_prefix"] = {
        prefix: items for prefix, items in by_prefix.items() if len(items) >= 2
    }

    # Recently new: first_seen within the last 7 days
    recently_new = []
    for i in issues:
        age_days = (as_of - _parse_ts(i["first_seen"])).days
        if age_days <= 7:
            recently_new.append({
                "id": i["id"],
                "title": i["title"],
                "days_old": age_days,
                "events": i["event_count"],
                "users": i["user_count"],
                "status": i["status"],
                "filename": i.get("metadata", {}).get("filename"),
            })
    summary["recently_new"] = sorted(recently_new, key=lambda x: x["events"], reverse=True)

    # Recently resolved: status=resolved AND last_seen within last 7 days
    recently_resolved = []
    for i in issues:
        if i["status"] == "resolved":
            days_since = (as_of - _parse_ts(i["last_seen"])).days
            if days_since <= 14:
                recently_resolved.append({
                    "id": i["id"],
                    "title": i["title"],
                    "days_since_resolution": days_since,
                })
    summary["recently_resolved"] = recently_resolved

    # Release distribution among unresolved
    releases = Counter()
    for i in open_issues:
        rel = i.get("tags", {}).get("release")
        if rel:
            releases[rel] += 1
    summary["unresolved_by_release"] = dict(releases.most_common(5))

    return summary


def characterize(summary: dict) -> list[dict]:
    """Send aggregated summary to gpt-4o-mini for characterization. Returns facts list."""
    prompt = PROMPT_PATH.read_text()
    client = OpenAI()
    response = client.chat.completions.create(
        model="gpt-4o-mini",
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": prompt},
            {"role": "user", "content": json.dumps(summary, indent=2, default=str)},
        ],
        temperature=0.3,
    )
    raw = response.choices[0].message.content
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as e:
        raise RuntimeError(f"LLM returned non-JSON response: {raw[:200]}...") from e
    return parsed.get("facts", [])


def write_facts(conn: sqlite3.Connection, init_version: str, connector: str,
                summary: dict, facts: list[dict]) -> None:
    """Insert run metadata + each fact."""
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO init_runs (version_id, connector, ran_at, input_summary, fact_count) VALUES (?, ?, ?, ?, ?)",
        (init_version, connector, datetime.now(timezone.utc).isoformat(),
         json.dumps(summary, default=str), len(facts)),
    )
    for f in facts:
        cur.execute(
            """INSERT INTO facts
               (init_version, connector, category, entity, attribute, value, evidence, confidence)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                init_version,
                connector,
                f.get("category", "unknown"),
                f.get("entity", ""),
                f.get("attribute", ""),
                f.get("value", ""),
                f.get("evidence", ""),
                f.get("confidence", "medium"),
            ),
        )
    conn.commit()


def run(conn: sqlite3.Connection, init_version: str, use_synthetic: bool = True) -> list[dict]:
    """Run the Sentry init pipeline end-to-end. Returns the list of facts written."""
    if use_synthetic:
        data = load_synthetic()
        print(f"  Loaded synthetic Sentry data: {len(data['issues'])} issues "
              f"({data['project']} @ {data['as_of']})")
    else:
        raise NotImplementedError(
            "Real Sentry MCP integration is not implemented in this prototype. "
            "Replace load_synthetic() with a call to the Sentry API once shape is validated."
        )

    summary = aggregate(data)
    print(f"  Aggregated: {summary['total_issues']} issues "
          f"({summary['open_count']} open, "
          f"{len(summary.get('longest_unresolved', []))} longest-open, "
          f"{len(summary['recently_new'])} new in last 7d, "
          f"{len(summary['clusters_by_module_prefix'])} module clusters)")

    print("  Calling gpt-4o-mini for characterization...")
    facts = characterize(summary)
    print(f"  LLM emitted {len(facts)} facts")

    write_facts(conn, init_version, "sentry", summary, facts)
    return facts
