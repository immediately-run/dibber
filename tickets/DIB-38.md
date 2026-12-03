---
id: DIB-38
title: DIB-38 — Version the Dibber spec
status: done
description: SPEC.md gets a version number of its own, a store can say which version it follows, dibber check holds the store to it, and each version has a history entry and a pinned tag.
depends_on: []
tags: [spec]
assignee: Claude
updated: 2026-12-03
---

**Brief:** the owner, 2026-12-03: we need a way to version the Dibber spec.
**Spec:** the Versions section (replaces it), R-DIB-14 (amends).
**Depends on:** none.
**Waits on:** the owner's decisions below.

### Why

SPEC.md changes in place (DIB-27's ruling, 2026-11-23). As more readers build on the format
(Baton, dibber-board, other tools' stores) and changes like DIB-36 land, neither a reader nor a
store can say which rules it follows. "Dibber 1" in the header never changes, and the npm
version (0.5.0) versions the CLI, not the format.

### Proposal (the owner decides; the implementing session records the decision here)

1. **Its own number.** The spec carries `MAJOR.MINOR`, independent of the CLI's npm version.
   *Major*: a store that was valid becomes invalid or reads differently, and it ships with a
   `dibber migrate` step. *Minor*: additions that leave every valid store valid, such as an
   optional key, a convention or a warning. Wording fixes bump nothing. Today's text is `1.0`.
2. **The store says what it follows.** `.dibber/config.json` gets an optional `spec: "1.0"`, and
   `dibber init` writes it. `dibber check` reads it. A major version behind is an error that
   names `dibber migrate`. A version newer than this CLI knows is a warning to update. When the
   key is absent, the store is read against the current version, as today.
3. **History.** SPEC.md keeps stating only the current version. A new `SPEC_HISTORY.md` lists
   each version with its date and the rule ids it added, changed or retired.
4. **Pinned text.** Each version is a git tag, `spec-v1.0`, so `SPEC.md` and the schemas at a
   version have a fixed URL. `ticket.schema.json`'s `$id` names the version.

Alternatives for the owner: date versions (`2026-12-03`, as the MCP spec uses) instead of
`MAJOR.MINOR`; or no per-store declaration, with only the spec and the CLI versioned.

### Exit criteria

- [x] SPEC.md's header states `1.0` (or the decided scheme) and its Versions section states the rules for bumping
- [x] `SPEC_HISTORY.md` exists with the `1.0` entry
- [x] `config.schema.json` accepts `spec`, and `dibber init` writes it
- [x] CLI tests: `dibber check` errors on a store a major version behind and names `dibber migrate`; warns on a newer version; passes on the current one and on a store without the key
- [x] `npm test` passes

## Status

_filed 2026-12-03._

_2026-12-03: claimed by Claude._

_2026-12-03: Owner accepted the proposal as written, 2026-12-03: MAJOR.MINOR independent of the CLI, an optional spec key in .dibber/config.json, SPEC_HISTORY.md, and a spec-v tag per version. Built: R-DIB-15 and the spec key in R-DIB-14; SPEC.md at 1.0; SPEC_HISTORY.md; schemas' $id pinned to spec-v1.0; SPEC_VERSION in src/store.mjs; check errors a major version behind (naming dibber migrate) and warns on a newer one; migrate brings an older spec up; init and the template write spec 1.0; docs/releasing.md says how to release a version. Left: tag spec-v1.0 on the merge commit once this merges._
