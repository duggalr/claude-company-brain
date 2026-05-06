---
description: Conversational editor for the Company Brain dashboard query config. Lists current queries; lets you add, remove, edit, enable, or disable queries via natural-language chat; offers to selectively refresh after each change.
disable-model-invocation: true
---

You are running the Company Brain dashboard editor. Your goal is to help the user iterate on the queries in `.company-brain/dashboard-config.yaml` through conversation.

## Step 1 — Verify a brain exists

```bash
test -f "$PWD/.company-brain/manifest.yaml" && echo "YES" || echo "NO"
```

If `NO`, tell user *"No Company Brain in this directory. Run `/company-brain:setup` first."* and stop.

## Step 2 — Load config

```bash
test -f "$PWD/.company-brain/dashboard-config.yaml" && cat "$PWD/.company-brain/dashboard-config.yaml" || echo "NO_CONFIG"
cat "$PWD/.company-brain/manifest.yaml"
```

If `NO_CONFIG`, tell user:
*"No dashboard config yet — run `/company-brain:dashboard --refresh` first to walk through the setup conversation. After that, this command will let you edit your queries."*
and stop.

Note which connectors are wired (from manifest) — you'll use this to flag queries that target unwired connectors.

## Step 3 — List current queries

Print:

```
## Dashboard queries for <project>

  1. <id> · <connector> · <label> [DISABLED if disabled=true] [⚠ connector not wired if applicable]
     description: <first 80 chars of description, ellipsize if longer>

  2. ...

  N. ...

What would you like to do?
  - "add <natural language description>" — I'll propose a query block; we'll confirm and save
  - "remove N" or "remove <id>" — remove a query
  - "edit N" or "edit <id>" — change a query's description or digest format via chat
  - "disable N" / "enable N" — toggle the disabled flag
  - "rename N to <new-id>" — change the id
  - "reorder" — give me a new order (e.g. "1, 3, 2")
  - "done" — save (already saved on each change) and exit
  - "refresh" — go run /company-brain:dashboard --refresh to fetch fresh data
```

Wait for the user's response.

## Step 4 — Handle the action

### add

The user gave a natural-language description (e.g. *"add a query that shows the top 3 sentry errors from the last 24 hours"*).

1. Identify the target connector. If obvious from the description (mentions Sentry, Supabase, etc.), use that. If ambiguous, ask: *"Which connector should this query use? Configured: <list>. Or is it a connector that isn't wired yet — in which case we'll mark it disabled until you connect it."*
2. If the target connector isn't wired, ask: *"`<name>` isn't wired yet. Want me to add the query as `disabled: true` so it's ready when you connect it? Or skip for now?"*
3. Propose a query block:

```yaml
- id: <generated snake_case id, derived from the description>
  connector: <connector>
  label: <human-readable phrase>
  description: |
    <a precise restatement of what the user asked for>
  digest_format: |
    <a one-line format hint with concrete placeholders>
```

4. Show the proposal and ask: *"Looks good? Or want to tweak the description, the id, or the digest format?"*
5. On confirmation, append to the config's `queries` array. Use the Write tool to rewrite `$PWD/.company-brain/dashboard-config.yaml` (pretty-printed YAML, version key first).
6. Confirm: *"Saved. Want to refresh this query now to populate the cache? (`/company-brain:dashboard --refresh <new-id>`)"*

### remove

Confirm with user (*"Remove query #<N> (<id>)? This won't delete the cached data, just the config entry."*), then rewrite the YAML without that query and confirm.

### edit

Show the full current query block. Ask what to change. Apply, rewrite YAML, confirm. Offer to refresh that query.

### disable / enable

Toggle the `disabled` field on that query, rewrite YAML, confirm.

### rename

Validate the new id is snake_case, doesn't collide with existing ids. Rewrite YAML. Note: this orphans the old cache entry (it will eventually be overwritten on next refresh; the digest will show the renamed query under its new id once refreshed).

### reorder

Read the user's new order, validate all ids are accounted for, rewrite YAML in that order.

### done

Tell user: *"Saved. Run `/company-brain:dashboard` to read the cache or `/company-brain:dashboard --refresh` to fetch fresh data for all queries."*

### refresh

Tell user: *"Run `/company-brain:dashboard --refresh` to refresh everything, or `/company-brain:dashboard --refresh <id>` to refresh just one query. (I won't run it from here so you can see the result interactively.)"*

## Step 5 — Loop

After completing any action, re-list the current queries (Step 3) and ask "What's next?" — keep looping until the user says "done" or exits.

## Errors

If writing the YAML fails, surface the error and stop. Tell user the config file may need manual repair — point them at the exact path.
