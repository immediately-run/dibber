---
title: "Keep where a ticket stands at the top"
description: "Add a one-line field of your own so an agent reading a ticket's first lines sees where the work stands."
order: 40
tags: [use]
---

# Keep where a ticket stands at the top

A Dibber ticket records its history in `## Status`, at the bottom of the file, newest entry
last. That is the right place for a record you only add to. But an agent that reads only the
first lines of a file, to decide whether to read on, never reaches the latest entry: it learns
what the ticket is, not where the work stands.

You can fix that in your own repository with one field: a single line near the top that says
where the work stands and what comes next. It is rewritten each time, while `## Status` keeps
the history. Dibber does not define this field. The format lets a repository add its own keys
(R-DIB-5) and declare them in its own schema (R-DIB-3), so this page shows how to add one.

```yaml
---
id: APP-4
title: "APP-4 — Keep the theme on reload"
status: in-progress
description: Users pick a theme, reload, and lose it. Store the choice and restore it on load.
next: "Toggle works and is stored; the reload test fails in Safari (Status, 2026-12-03)."
depends_on: []
---
```

This page calls the field `next`. Choose any name Dibber does not use already, such as `now`
or `left`.

## 1. Declare the field

Add it to your store's own schema, `tickets/item.schema.json` (create the file if your store
has none):

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "next": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "^[^\\n]*$",
      "description": "One line: where the work stands and what comes next. Rewritten, not appended."
    }
  }
}
```

`dibber check` applies this schema to every ticket, along with Dibber's own. The `pattern` and
`maxLength` keep the field to one short line. Declaring the key is also what lets
`dibber new --field`, `dibber set --field` and `dibber edit --field` write it, and
`dibber edit <id> --unset next` removes it.

## 2. Write it

When you file a ticket:

```
dibber new --title "Keep the theme on reload" --field 'next="Not started."'
```

As the work moves:

```
dibber set APP-4 --field 'next="Toggle works and is stored; the reload test fails in Safari."'
```

`--field` reads its value as YAML, so quote any value with `: ` or `#` in it. Without the
quotes, `next=Started: reading the code` is read as a map, and the schema refuses it.

`dibber new` writes the field after Dibber's own keys, so `id`, `title` and `status` still lead
the frontmatter. `set` keeps the field where it is, and adds a new one after the existing keys;
`edit` keeps it where it is too, and puts a new one where the store schema's key order puts it.

## 3. Keep it honest

- **Overwrite it, never append to it.** It is one line about now. What happened goes in
  `## Status` as a dated entry, as before. If the field and the latest entry disagree, the log
  is the record.
- **Say what is left, not who holds the ticket.** "Reload test fails in Safari" helps the next
  reader. "Claimed by the night runner, attempt 3" is coordination state, which Dibber keeps out
  of tickets: a coordinator such as Baton keeps it in its own record.
- **Clear it, or leave a last word, when the ticket closes**: `next: "Done; shipped in #41."`
  A closed ticket is rarely read, but a stale "fixing the Safari test" reads as live work.

## 4. Tell your agents

The skills `dibber init` installs do not know your field, and an update rewrites them, so
don't edit them. Put the rule in your repository's `AGENTS.md` (or `CLAUDE.md`), which they read
anyway:

```markdown
## Tickets: the `next` field

Every ticket may carry `next:`, one line under `description` saying where the work stands and
what comes next.

- Before opening a ticket's whole file, read its frontmatter. `status`, `description` and
  `next` say whether you need the rest.
- When you stop working on a ticket, rewrite `next` with
  `dibber set <id> --field 'next="…"'`, and add the dated entry to `## Status` as usual.
```

## 5. Require it, if you want

To make the field required while work is under way, add a condition to the same schema:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "next": { "type": "string", "minLength": 1, "maxLength": 200, "pattern": "^[^\\n]*$" }
  },
  "if": { "properties": { "status": { "enum": ["in-progress", "in-review"] } } },
  "then": { "required": ["next"] }
}
```

`dibber claim` cannot write the field, so with this rule a claim is refused until the ticket
has one. Set it first, then claim:

```
dibber set APP-4 --field 'next="Starting: reading the theme code."'
dibber claim APP-4
```

Only require it on live statuses. Your closed tickets won't have the field, and requiring it
on every ticket would make them fail `dibber check`.
