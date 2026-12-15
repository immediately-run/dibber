---
id: DIB-34
title: "DIB-34 — Change a filed ticket's keys after filing: dibber edit (dependencies, parent, order, title, description, type, tags, project, repos, not_before)"
status: done
description: "dibber edit <id> changes the keys a ticket was filed with, which set --field refuses: dependencies (kept equal to the Depends on line), parent, order, title, description, type, tags, project, repos and not_before; never id or status, so it works on a coordinated ticket under Baton."
depends_on: []
order: 161
tags: [cli, coordinator]
assignee: Claude (for Peter Neumark)
updated: 2026-12-15
prs: [https://github.com/immediately-run/dibber/pull/55]
---

**Brief:** from the owner, 2026-11-28, asked whether Dibber should be able to change an existing ticket's dependencies: "Yes. Should Dibber be able to change dependencies of an existing ticket? This issue has come up before." Baton's home repository only lets Dibber write ticket files (`baton:B-326`), so a key Dibber writes only when filing can afterwards be changed only by hand.

**Depends on:** none.

### Why

`dibber set --field` refuses every key Dibber defines, not only `id` and `status` as DIB-33's item 3 said (`extensionFields` in `src/tickets.mjs`, its `readerOnly` branch). No other command writes them. So `depends_on`, `parent`, `order`, `title` and `description` can be set at `dibber new` and never again through Dibber. What that costs, in Baton's store on 2026-11-27 and 2026-11-28:

- **Re-ranking took a hand edit.** Baton's 0.1 plan needed the `order` of 25 existing tickets changed. Dibber answered "`--field` cannot write Dibber-owned key `order`", so the owner had to approve a one-off hand edit, twice (`baton:docs/plans/baton-0-1.mdx`, decisions D7 and D9).
- **Dependencies, the same.** Moving `baton:B-120` off a dependency, and making `baton:B-366` wait on five new tickets, were hand edits of `depends_on`.
- **A rewritten ticket kept its old title.** `baton:B-374`'s scope changed before it landed; its title and description could not be changed through Dibber, and re-filing it under its own id was refused as taken.
- **The two copies drift.** R-DIB-11 requires the body's `**Depends on:**` line to equal `depends_on`. Edited by hand, one changes without the other: `dibber check` reports dozens of R-DIB-11 mismatches in Baton's store.

A coordinator does not want to write these keys itself. They are the store's: Baton's ticket-ownership design lists the title, the description and the relations among the fields a store owns, which Baton changes only by writing through the store. So the store's own tool must be able to write them.

### What to build

1. **`dibber edit <id>`** with any of:
   - `--depends-on <ids>` (the whole list), `--add-dependency <id>`, `--remove-dependency <id>`;
   - `--parent <id>`, `--no-parent`;
   - `--order <n>`;
   - `--title "…"` (the `<id> — ` prefix kept), `--description "…"`;
   - and, widened on 2026-12-15 after an agent under Baton had to hand-edit `project` ("Dibber only sets project when a ticket is filed and has no command to change it afterwards"): `--type`, `--tags` / `--add-tag` / `--remove-tag`, `--project`, `--repos`, `--not-before`, a `--no-…` form for each optional single value, and `--field KEY=VALUE` for the store's own keys, as `set` takes it. `set --field` still refuses a key Dibber defines, and now names the `edit` option that writes it.
2. **It validates what it writes.** A dependency or parent must name a ticket (qualified ids are not checked locally), no cycle may form (R-DIB-8), and the result must pass `ticket.schema.json` and the store's `item.schema.json` (R-DIB-3). A refusal changes nothing.
3. **It keeps R-DIB-11's courtesy lines true.** Changing `depends_on` rewrites the body's `**Depends on:**` line in the same write, and `**Used by:**` stays derived, never written to another file (R-DIB-7).
4. **It records the change.** `updated` moves to today, and a dated line is appended to the ticket's `## Status`: which keys changed, from what to what (`--note` adds a reason).
5. **No commits, as today** (DIB-33, item 4). The caller commits.
6. **The spec, the README's CLI section and the work and new-ticket skills** say that these keys change through `dibber edit`.

### Exit criteria

- [x] Tests: `dibber edit` sets, adds and removes dependencies and keeps the `**Depends on:**` line equal; refuses an unknown id and a cycle; sets `order`, `parent`, `title` and `description`; appends a dated status line; leaves the file untouched on a refusal.
- [x] `dibber check` passes on the conformance stores and this store after an edit of each kind.
- [ ] `npm test` green; published in the next release.

## Status

_filed 2026-11-28._

_2026-12-15: claimed by Claude (for Peter Neumark)._

_2026-12-15: edited `title` `DIB-34 — Change a filed ticket's dependencies, parent, order, title and description: dibber edit` → `DIB-34 — Change a filed ticket's keys after filing: dibber edit (dependencies, parent, order, title, description, type, tags, project, repos, not_before)`; `description` added: scope widened to every key Dibber defines that a ticket is filed with, project included, after an agent under Baton had to hand-edit project._

_2026-12-15: built, `test/edit.test.mjs`; `npm test` green (119 tests). Tried on copies of Baton's store (658 tickets, coordinated) and Fieldhouse's (`.mdx`, annotated `**Depends on:**` lines): an annotation stays with its id, a line written as prose is left as it was with a note naming what it should say, and no coordinator command runs. Item 6: the README and both skills say it; SPEC.md is unchanged, since no format rule changes (R-DIB-11 already holds the line to `depends_on`). Left: the release, then Baton's `DIBBER_VERSION` pin and its retired `set` hint naming `dibber edit` (`baton:src/defaults/dibber.ts`, `tickets.ts`)._

_2026-12-15: custom fields, at the owner's request ("ensure that this works with custom fields defined in the repositories in ticket schema"). `--field` (on `new`, `set` and `edit`) now takes a key a store schema lists in a `propertyNames` enum, as Baton's and Fieldhouse's do for `tier`, `cost` and `waits_for` (before, `dibber new --field tier=routine` was refused in Fieldhouse though its AGENTS.md says to pass it), and reads declarations through `allOf` and local `$ref`s. A value YAML reads as a number or boolean is written as text where the schema types the key as text. `edit --unset KEY` removes a store key; a list or map keeps its style; a new key goes where the schema's key order (a `propertyNames` enum's, else `properties`') puts it, and `new` follows that order too. Maps show as YAML in the status line. Tested with schemas declaring keys each of those ways and a Baton-style coordinated store; tried on copies of Baton's and Fieldhouse's stores. `npm test`: 125 pass._

_2026-12-15: in-review, https://github.com/immediately-run/dibber/pull/55._

_2026-12-15: merged in #55 (ea807b2); publishing in a release is left to the release, https://github.com/immediately-run/dibber/pull/55._
