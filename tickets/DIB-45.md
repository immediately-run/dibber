---
id: DIB-45
title: DIB-45 — Pin an arena's Dibber in .dibber/config.json, and tell the coordinator which Dibber and protocol is asking
status: available
description: One exact Dibber version per repository in .dibber/config.json, refused when the running dibber is older; the version and a coordinator protocol number passed to coordinator.next and status, so a central coordinator such as Baton can set a floor and say what it recommends. Dibber's half of Baton's dibber-versions proposal.
depends_on: []
order: 162
tags: [cli, coordinator]
---

**Brief:** the owner, 2026-12-15, in a Claude Code session: "Dibber versions are per arena, but they work with baton which is centralized... how could we prevent version mismatch?", then "yes" to filing this and the Baton proposal. This line was written by that session's agent.
**Depends on:** none.
**Waits on:** the owner's decisions D1 to D4 in Baton's proposal, `spec/proposals/dibber-versions.md` ([on its branch](https://github.com/immediately-run/baton/blob/claude/hopeful-knuth-xko43z/spec/proposals/dibber-versions.md)), which this ticket is Dibber's half of.

### Why

Each repository that uses Dibber runs its own Dibber, but every coordinated one talks to the same Baton. Nothing keeps those versions in step:
- An arena names its Dibber in up to four places (Baton's `.baton/baton.json`, its own scripts, the Baton CLI pinned in `coordinator.next`, and whatever a person runs), and none is checked against another.
- A person's `npx dibber` can write files differently from the one CI and Baton's legs run.
- The coordinator exchange changed once without notice: DIB-41's whole ids, which every Dibber before 0.6.0 refused.

### What to build

1. **The pin.** `.dibber/config.json` gains an optional `dibber`, an exact release version (`config.schema.json`, R-DIB-14).
   - A `dibber` older than the pin refuses `new`, `claim`, `set`, `done`, `edit`, `migrate`, `import` and `intake`, naming the pin and the command that runs it (`npx -y @immediately-run/dibber@<pin>`).
   - A newer one, and `check` and `list` at any version, warns once.
   - `dibber init` writes the running version into a new config.
2. **The version and the protocol, given to the coordinator.** When Dibber runs `coordinator.next` or `coordinator.status`, it sets two environment variables:
   - `DIBBER_CLIENT=dibber/<version>`;
   - `DIBBER_COORDINATOR_PROTOCOL=1`, protocol 1 being today's exchange, now numbered in R-DIB-4.
3. **What the coordinator says back.**
   - A `status` answer may carry `"protocol"` and `"dibber": {"min": "…", "recommended": "…"}`.
   - `dibber list` prints one line when the running version is below `recommended`.
   - An answer in a protocol Dibber does not speak is refused, naming both.
   - A coordinator that says nothing about either works as today.
4. **The spec.** These are additions: a minor version (1.2) under R-DIB-15, with a `SPEC_HISTORY.md` entry, R-DIB-14 (the `dibber` key) and R-DIB-4 (the protocol number, the two variables and the status answer's new keys).
5. **Docs.** The README and the install guide say how to pin, and the skills run the pinned version.

### Exit criteria

- [ ] Tests: a pin newer than the running Dibber refuses each writing command and changes nothing; an older pin warns; no pin changes nothing.
- [ ] Tests: a fake coordinator sees `DIBBER_CLIENT` and `DIBBER_COORDINATOR_PROTOCOL` on `next` and `status`; `list` prints the recommendation when the status answer carries one and the running version is below it; an answer in an unknown protocol is refused.
- [ ] `npm test` and `dibber check` green; the spec, both schemas' `$id` and `SPEC_HISTORY.md` at 1.2 (the spec-version test).

## Status

_filed 2026-12-15._
