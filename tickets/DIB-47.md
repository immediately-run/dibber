---
id: DIB-47
title: DIB-47 — Run a repository's coordinator commands only when they are Baton's built-in form or trusted on this machine
status: available
depends_on: []
tags: [cli, coordinator, security]
description: A branch can change the commands .dibber/config.json names, and dibber new, list and claim run them with the user environment. Add a built-in Baton coordinator (an exact version of a fixed package, no trust step), run any other coordinator command only when its hash is trusted on this machine (dibber trust, or DIBBER_TRUST_COORDINATOR), and leave a store with no coordinator untouched.
order: 163
---

**Brief:** the owner, 2026-12-15, in a Claude Code session, asked what would sufficiently mitigate the risk that `.dibber/config.json` names commands Dibber runs, which a branch can change, "which does not prevent standalone Dibber use with minimal friction for users who are not using Dibber with an orchestrator"; the session proposed this design and the owner answered "Yes" to filing it. This line was written by that session's agent.
**Depends on:** none.
**Related:** DIB-45 (the Dibber pin and `DIBBER_CLIENT`, in the same file and the same coordinator calls). Baton's side is its own ticket in immediately-run/baton: `baton repo init` writes the built-in form, `baton tickets check` reads its version, and the runner sets `DIBBER_TRUST_COORDINATOR`. Baton's adversarial review of immediately-run/baton#930 raised the risk.

### Why

`coordinator.next` and `coordinator.status` in `.dibber/config.json` are an executable and its arguments, read from the working tree. SPEC.md says "a trusted repository may configure" them (R-DIB-4), but Dibber never checks that trust:

- `dibber new` runs `coordinator.next`, and `dibber list` and `dibber claim` run `coordinator.status`. `dibber check` runs neither.
- Someone who checks out a branch they did not write (to review a pull request, say) and types `dibber list`, which reads as a read-only command, runs whatever that branch wrote, with their own environment: a coordinator key, an SSH agent, a forge token.
- Inside a coordinator's own agent sandbox this gains nothing, since the agent already runs any command there; the exposure is people and CI.

Standalone Dibber, with no coordinator, runs nothing and must stay as it is.

### What to build

1. **A built-in Baton coordinator.** `"coordinator": {"baton": "<exact version>"}`, an alternative to `next` and `status`. Dibber builds the commands itself: `npx --yes @immediately-run/baton@<version> tickets next ticket-<prefix> --coordinator` and `… tickets status --coordinator <ids>`. The version must be an exact release version (no range, tag or URL), so the branch chooses only which published release of a fixed package runs. It needs no trust step.
2. **Custom commands run only once trusted.** For `next` and `status` given as commands, Dibber hashes them (SHA-256 of the canonical JSON of both arrays) and runs them only when that hash is trusted for this repository in the user's own trust file (`$XDG_CONFIG_HOME/dibber/trusted.json`, else `~/.config/dibber/trusted.json`, keyed by the repository's root path), or when `DIBBER_TRUST_COORDINATOR` names it. Otherwise nothing runs:
   - `new` refuses, naming the commands, the hash, `dibber trust` and `--offline`;
   - `list` and `claim` read as `--offline` does, with one line saying why.
3. **`dibber trust`.** It prints both commands, and what changed since the last trusted hash where there is one. It asks for confirmation, or takes `--yes`, and records the hash. `dibber trust --show` prints the current hash for CI and runner settings. Trust is per hash: an edited command needs a new `dibber trust`.
4. **Migration.** `dibber migrate` rewrites a `next`/`status` pair that matches Baton's known forms (`npx --yes @immediately-run/baton@<v> …`) into `{"baton": "<v>"}`. It leaves any other pair as it is, which then needs `dibber trust`.
5. **The spec.** This is a minor version: R-DIB-4 gains the built-in coordinator and the trust rule, the config schema gains `coordinator.baton`, and `SPEC_HISTORY.md` gets an entry. Coordinate the version number with DIB-45 (1.2 if they land together).
6. **Docs.** The README, the install guide and the skills cover `dibber trust`, `DIBBER_TRUST_COORDINATOR` and the built-in form.

### Exit criteria

- [ ] Tests: a store with no coordinator runs no command and never reads the trust file.
- [ ] Tests: with `{"baton": "0.1.15"}`, a fake `npx` on `PATH` sees exactly the built commands; `{"baton": "^0.1"}`, `{"baton": "latest"}` or a value with a space is refused.
- [ ] Tests: an untrusted custom command does not run for `new`, `list` or `claim` (the fake executable leaves no marker). After `dibber trust --yes` it runs. After the command is edited it is untrusted again. `DIBBER_TRUST_COORDINATOR=<hash>` runs it without the trust file.
- [ ] Tests: `dibber migrate` rewrites Baton's 0.1.8 form to `{"baton": "0.1.8"}` and leaves a custom pair alone.
- [ ] `npm test` and `dibber check` green; the spec, both schemas' `$id` and `SPEC_HISTORY.md` at the new version.

### Trust

New inputs:

- `coordinator.baton`, written by anyone who can push to the branch. It is accepted only as an exact version of a fixed package.
- The trust file, written only by the user on their own machine; Dibber reads it and never writes it except through `dibber trust`.
- `DIBBER_TRUST_COORDINATOR`, set by whoever controls the environment (a protected CI workflow, a runner host). Anyone who can set it can already run commands there.

What it does not cover: a user who runs `dibber trust --yes` without reading the command, and repository code a user runs some other way (`npm test`).

## Status

_filed 2026-12-15._

_(2026-12-15: renumbered from DIB-46, which main took for the coordinated-store ticket in #56.)_
