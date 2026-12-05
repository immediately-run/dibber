---
id: DIB-41
title: DIB-41 — A coordinated store takes ids as its coordinator gives them
status: done
description: With a coordinator, dibber check stops comparing ids with prefix, and coordinator.next may print a whole id, which the writer takes as it is.
depends_on: []
tags: [spec, tooling]
assignee: Claude
updated: 2026-12-05
prs: [https://github.com/immediately-run/dibber/pull/48]
---

**Brief:** the owner, 2026-12-05 (relayed in a session; a claim until the owner approves this PR): "When used with Baton, Dibber gets ticket IDs from baton (including prefix), and takes [them] as they are, accepting anything the baton server provides (regardless of prefix)."
**Spec:** R-DIB-4 (amends the Coordinator bullet), R-DIB-14 (amends), spec version 1.1 (R-DIB-15).
**Depends on:** none.

### Why

Baton's store holds 66 tickets with ids like `R3-51a` and `R3-274` from before its prefix became
`B`. Baton accepts them (`legacy_ids` in `.baton/baton.json`); `dibber check` reports each as an
R-DIB-14 error, because their prefix is not the `B` that `.dibber/config.json` names. Ids are
never renamed (R-DIB-4), so the store cannot be fixed, and the errors drown out real ones.

In a coordinated store the coordinator is the allocator: it decides which ids exist. A second
check of its ids against `prefix` disagrees with it and fixes nothing. `coordinator.next` also
prints only a number today, and the writer adds `prefix`, so the coordinator cannot hand out an
id under any other prefix.

### What to build

1. **Check.** When `.dibber/config.json` names a coordinator, `dibber check` does not compare ids
   with `prefix`. Ids still have R-DIB-4's shape, files are still named after them, and no id is
   reused. Without a coordinator, nothing changes.
2. **Allocation.** The final line of `coordinator.next` may be a whole id (`B-483`), which the
   writer takes as it is, if it has R-DIB-4's shape and is free. A bare decimal number still
   gets the configured prefix, so Dibber works with a coordinator that prints either.
   `dibber new --id` in a coordinated store accepts any well-formed free id.
3. **Spec.** R-DIB-4 and R-DIB-14 say so; the spec goes to 1.1 (a minor version: every valid
   store stays valid and reads the same), with a SPEC_HISTORY.md entry.

### Exit criteria

- [x] a valid conformance fixture: a coordinated store whose ids use several prefixes passes `dibber check`
- [x] the `prefix-mismatch` invalid fixture (no coordinator) still fails on R-DIB-14
- [x] a CLI test: `coordinator.next` printing `OTHER-7` makes `dibber new` write `OTHER-7`; printing `40` still writes `<prefix>-40`; printing a malformed id is refused
- [x] a CLI test: `dibber new --id OTHER-9` is accepted in a coordinated store and refused in an uncoordinated one
- [x] the spec version is 1.1 in every place `test/spec-version.test.mjs` checks
- [x] `npm test` passes (except `claude plugin validate --strict`, which fails on main too with this environment's `claude` CLI)

## Status

_filed 2026-12-05._

_2026-12-05: claimed by Claude._

_2026-12-05: check skips the prefix comparison when .dibber/config.json names a coordinator; `coordinatorId` takes a whole id from the last line as it is and still prefixes a bare number; `reservedId` (also `new --id`) needs the prefix only in an uncoordinated store. R-DIB-4 and R-DIB-14 amended, spec 1.1 with a SPEC_HISTORY.md entry, a `valid/coordinated-prefixes` fixture and a CLI test. Baton's store, checked with this dibber: no errors (its 66 R3 ids were R-DIB-14 errors). The `spec-v1.1` tag and the npm release are the owner's._

_2026-12-05: in-review, https://github.com/immediately-run/dibber/pull/48._

_2026-12-05: review fixes. A coordinated store that names `"spec": "1.0"` is held to its prefix (R-DIB-15); a writer refuses an id that differs from a taken one only in case; the prefix is computed only when the coordinator's line or argv needs it; R-DIB-4 and R-DIB-14 say how a store leaves its coordinator and that a coordinator's split id is taken as it is. The package goes to 0.6.0 for the release that carries this._

_2026-12-05: done, https://github.com/immediately-run/dibber/pull/48._
