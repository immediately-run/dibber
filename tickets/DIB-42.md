---
id: DIB-42
title: DIB-42 — dibber claim works in a store whose schema forbids assignee, and a propertyNames error names the key
status: done
description: dibber claim always writes assignee, so it fails in a store whose item.schema.json does not allow that key (Baton's); and the schema error for an unknown key prints `null` instead of the key's name.
depends_on: []
tags: [tooling]
updated: 2026-12-06
assignee: Claude
prs: [https://github.com/immediately-run/dibber/pull/51]
---

**Brief:** found 2026-12-05 while claiming Baton's B-512 with Dibber 0.6.0; the owner, 2026-12-06, in a Claude Code session, asked for the tickets ("Yes please"). This line was written by that session's agent.
**Spec:** R-DIB-3 (the store's own schema), R-DIB-5 (`assignee`).
**Depends on:** none.

### Why

`dibber claim <id>` sets `status: in-progress` and writes `assignee` (`src/tickets.mjs`, `claim`). Baton's `tickets/item.schema.json` lists its keys in `propertyNames.enum`, without `assignee`, so in Baton's store every claim is refused:

```
dibber: the change would break the ticket:
  R-DIB-3: the store's item.schema.json: `null` must be one of: title, id, project, status, …
  R-DIB-3: the store's item.schema.json: property name must be valid
```

`assignee` is advisory (R-DIB-5), so a store that does not want it should still be able to claim. `dibber set <id> in-progress --note "claimed by …"` works today, but every skill and CLAUDE.md says `dibber claim`.

The message is wrong as well. A `propertyNames` error has an empty `instancePath`, so `describeSchemaError` in `src/check.mjs` prints `null` where the offending key belongs. Ajv gives that key in the error's `propertyName`.

### What to build

1. **Claim.** When the store's `item.schema.json` does not allow `assignee` (a `propertyNames` that rejects it, or `additionalProperties: false` without it in `properties`), `claim` writes the status and the `claimed by …` note and leaves `assignee` out. It says so in one line. Otherwise nothing changes.
2. **The message.** `describeSchemaError` names the key of a `propertyNames` error: "the key `assignee` is not one this store's item.schema.json allows (it allows: …)". A failing `propertyNames` produces two errors; print one line for the key, not two.

### Exit criteria

- [x] a CLI test: in a store whose `item.schema.json` has a `propertyNames.enum` without `assignee`, `dibber claim` sets `in-progress`, writes the note and no `assignee`, and `dibber check` passes
- [x] a CLI test: a ticket with a key the store schema's `propertyNames` rejects fails `dibber check` with one R-DIB-3 line that names the key
- [x] `npm test` passes

## Status

_filed 2026-12-06._

_2026-12-06: claimed by Claude._

_2026-12-06: `claim` leaves `assignee` out where the store schema's `propertyNames` or `additionalProperties: false` does not allow it, and says so (`schemaAllowsKey` in `src/check.mjs`). A key the schema rejects is named on one line, for `additionalProperties` as well as `propertyNames`. The work-ticket skill says so. Tried in a copy of Baton's store: `dibber claim` sets `in-progress` with the note, and `dibber check` passes. `npm test`: all pass except "the Claude Code plugin and marketplace manifests validate", which runs `claude plugin validate` and fails on `main` in this environment too. The package goes to 0.7.1._

_2026-12-06: in-review, https://github.com/immediately-run/dibber/pull/51._

_2026-12-06: done: released in 0.7.1._
