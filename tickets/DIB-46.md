---
id: DIB-46
title: DIB-46 — In a coordinated store, the writer refuses to allocate a ticket id itself
status: available
description: "In a store a coordinator allocates ids for, dibber new --offline still numbers a ticket by a local scan, which cannot see ids the coordinator issued to unpushed branches; it collided in Baton on 2026-12-15. A coordinated store (a configured coordinator, or a coordinator's own marker such as .baton/baton.json) should refuse local allocation and take an id only from the coordinator or --id."
depends_on: []
tags: [tooling]
updated: 2026-12-15
---

**Brief:** the owner, 2026-12-15, in a Claude Code session supervising Baton: "Dibber should refuse to assign tickets if it detects the repository is the ticket source for a baton arena". This line was written by that session's agent.
**Spec:** [R-DIB-4](../SPEC.md#2-ids) (Allocation, Coordinator: "An explicit offline mode uses local allocation").
**Depends on:** none.

### Why

In a store a coordinator allocates for, only the coordinator knows every id it has handed out; ids issued to branches not yet pushed are invisible to a local scan. On 2026-12-15 in `immediately-run/baton` (whose `.dibber/config.json` names Baton's `tickets next ticket-<prefix> --coordinator`), an agent without a coordinator key ran `dibber new --offline` and got B-614. The coordinator had already issued B-614 to B-616 to another session's unpushed branch (baton#918); the clash was caught by hand and the ticket renamed to the coordinator's B-617. The same session's local migration scan picked a number the coordinator had just issued, twice. `dibber new` without a reachable coordinator also tells the writer to "pass --offline to use local allocation", which steers an agent straight into this.

### What to build

1. **The spec.** R-DIB-4: in a coordinated store the writer never allocates an id itself. A store is coordinated when `.dibber/config.json` names `coordinator.next`, or when the repository is a coordinator's ticket source by that coordinator's own marker (for Baton: `.baton/baton.json`). There, `dibber new --offline` without `--id` is refused, naming the two ways forward: run with the coordinator reachable, or pass `--id` with an id the coordinator issued. `--id` stays accepted (it is still checked against the store and known branches, as today). Offline *reading* (`dibber list --offline`) is unchanged. Bump the spec version and add the `SPEC_HISTORY.md` entry (R-DIB-15).
2. **The writer.** `allocateTicketId` / `newTicket` (`src/tickets.mjs`) refuse local allocation in a coordinated store, and the coordinator-failure message stops suggesting `--offline` there. `dibber import` follows the same rule.
3. **The skills.** `dibber-new-ticket` says that in a coordinated store an id comes from the coordinator or is passed with `--id`, never from a local scan.

### Exit criteria

- [ ] SPEC.md R-DIB-4 states the rule, with the version bump and a `SPEC_HISTORY.md` entry
- [ ] a CLI test: in a store whose config names `coordinator.next`, `dibber new --offline --title t` exits non-zero with the message, writes no file, and `dibber new --offline --id X-9 --title t` still files
- [ ] a CLI test: a store with no coordinator in its config but a `.baton/baton.json` at the repository root refuses the same way
- [ ] a store with neither still allocates locally, unchanged
- [ ] the coordinator-failure message no longer suggests `--offline` in a coordinated store
- [ ] `npm test` passes

## Status

_filed 2026-12-15._
