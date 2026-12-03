---
id: DIB-39
title: DIB-39 — Skills filter on status before reading tickets
status: done
description: The agent skills read the store starting from the live tickets, through dibber list or one grep on the status line, so closed tickets never reach an agent's context unless the user asks about finished work.
depends_on: []
tags: [skills, agents]
assignee: Claude
updated: 2026-12-03
---

**Brief:** the owner, 2026-12-03: skills using standard grep or the published CLI should start by filtering on ticket status, so an agent never lifts completed tickets into its context.
**Spec:** R-DIB-1, R-DIB-2, R-DIB-6.
**Depends on:** none.

### Why

Closed tickets stay in the store (R-DIB-2): this store holds 38 tickets and 8 live ones. The
CLI path already leaves closed tickets out (`dibber list --json` is about 3 KB here, `--all`
about 14.5 KB). But the skills' paths without the CLI do not filter. `dibber-overview` says to
read the frontmatter of every file, `dibber-work-ticket` has no way to choose a ticket without
the CLI, and `dibber-new-ticket` does not say that the next id needs file names only.

### What to build

- Each skill that reads the store starts from the live tickets: `dibber list` (the default
  leaves closed tickets out) or, without the CLI, one `grep` on the `status:` line that lists
  the live files. Only those files are opened.
- A dependency's state is read from its `status:` line alone, never from the whole file.
- `dibber-new-ticket` finds the next id from file names alone, and looks for duplicates among
  live tickets' titles.
- Closed tickets are opened only when the user asks about finished work (`dibber list --all`),
  or when a ticket the user names is closed.

### Exit criteria

- [x] a skills test: every skill that reads the store names `dibber list` or the status grep before reading ticket files, and none says to read every file
- [x] a test: the skills' grep recipe, run on this repository's `tickets/`, lists exactly the tickets `dibber list --json` lists
- [x] `npm test` passes

## Status

_filed 2026-12-03._

_2026-12-03: claimed by Claude._

_2026-12-03: Overview, work and new-ticket skills start from dibber list or one grep on the status: line; dependencies are read from their status: line; next id from file names. template/ skill copies synced. Tests: skills name the recipe, and the recipe lists exactly what dibber list lists on this store._

_2026-12-03: the recipe now reads each file's first `status:` line (`grep -rm1`), the frontmatter's, and prints live tickets' frontmatter with `awk`. The first recipe (`grep -l`) listed baton's B-143, superseded but quoting `status: available` in its body, as live, and lost block-style `depends_on` lists. On baton's store the two now differ by B-143 alone._
