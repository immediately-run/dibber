---
id: DIB-36
title: "DIB-36 — Head rule: a ticket's first 20 lines say what it is and where it stands"
status: withdrawn
description: An agent that reads only the first 20 lines of a ticket should learn what it is, where it stands and what it waits on. A SPEC rule says what the head holds, dibber check warns when a ticket breaks it, and the writers keep the order.
depends_on: []
tags: [spec, agents]
updated: 2026-12-03
---

**Brief:** the owner, 2026-12-03, from a Reddit question: a spec's bar is whether a ticket survives an agent that reads only the first 20 lines of a file.
**Spec:** R-DIB-5, R-DIB-11 (amends).
**Depends on:** none.

### Why

Agents often read only a file's head (`head -20`, a truncated read) to decide whether to read on.
In this store frontmatter ends between lines 8 and 14, and long lists such as `prs:` and `repos:`
sit among the keys that matter. Nothing says what a reader can count on finding in a ticket's
first lines, and nothing checks it.

### What to build

- **A rule in SPEC.md** (a new R-DIB id, in §3 or §6): a ticket's head, its first 20 lines, holds
  `id`, `title`, `status` and, when present, `description`, then the relations (`depends_on`,
  `parent`), and long lists (`prs`, `repos`, `tags`) after them. The header lines
  (`**Brief:**`, `**Spec:**`, `**Depends on:**`) follow the frontmatter. It is a convention for
  writers, not a condition of being a ticket: an existing store stays valid.
- **`dibber check` warns** (a `!`, failing only with `--strict`) when `id`, `title`, `status` or
  `description` falls outside the first 20 lines, or when one of them comes after a list-valued key.
- **Writers keep the order:** `dibber new` writes keys in that order, and `set` (`--pr`,
  `--field`) never moves a key above them. Today `dibber new --field` writes a store's declared
  keys before `id` (`orderFields` in `src/tickets.mjs` puts the `item.schema.json` keys first):
  they go after the head keys instead.
- **README or docs/checking.md** says what the warning means and how to fix it.
- This repository's own tickets pass `dibber check --strict` after the change.

### Exit criteria

- [ ] `npm test` passes, including a CLI test: a ticket with `description` after `prs:` gets the warning, and one in head order gets none
- [ ] a CLI test: a ticket whose `description` starts after line 20 gets the warning, and `check --strict` exits 1 on it
- [ ] a CLI test: `dibber new --field KEY=VALUE` (a key the store's `item.schema.json` declares) then `dibber set --pr URL` leaves `id`, `title`, `status`, `description` as the first frontmatter keys
- [ ] `node bin/dibber.mjs check --strict` passes on this repository's `tickets/`

## Status

_filed 2026-12-03._

_2026-12-03: Withdrawn: an agent that greps for a key finds it at any position, so key order matters little. What grep does need, id and status each on one line, is now one sentence in R-DIB-5. Discussion: Baton and Fieldhouse showed the real hazards are a status line quoted in a body and block-style lists, which the skills' recipe handles (DIB-39)._
