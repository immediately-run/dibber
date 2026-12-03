---
id: DIB-40
title: DIB-40 — dibber new writes a store's own keys after Dibber's
status: done
description: dibber new --field writes a key the store's item.schema.json declares above id; it should come after Dibber's own keys.
depends_on: []
tags: [tooling]
assignee: Claude
updated: 2026-12-03
---

**Brief:** found 2026-12-03 while writing docs/current-state-field.md; split out of DIB-36 when it was withdrawn.
**Spec:** none.
**Depends on:** none.

### Why

`dibber new --field next=…` writes a key the store's `item.schema.json` declares above `id`:
`orderFields` in `src/tickets.mjs` puts the schema's keys first. The ticket is valid, but its
frontmatter opens with a store's own key instead of `id`, `title` and `status`, unlike every
other ticket, and docs/current-state-field.md has to tell people to move the line by hand.

### What to build

`dibber new` writes Dibber's keys first (`id`, `title`, `status`, `description`, the relations)
and a store's declared keys after them, in the schema's order. Then drop the by-hand note from
docs/current-state-field.md.

### Exit criteria

- [x] a CLI test: `dibber new --field KEY=VALUE`, with KEY declared in the store's `item.schema.json`, writes `id`, `title`, `status` as the first three frontmatter keys and KEY after them
- [x] `npm test` passes

## Status

_filed 2026-12-03._

_2026-12-03: claimed by Claude._

_2026-12-03: orderFields writes Dibber's keys first, then the store schema's declared keys, unless the store schema lists id itself, in which case its order rules the whole frontmatter as DIB-33 said. The DIB-33 CLI test now expects id, title, status first; a new test covers a schema that lists id. docs/current-state-field.md drops its by-hand note._
