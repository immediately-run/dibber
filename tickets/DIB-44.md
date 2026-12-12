---
id: DIB-44
title: DIB-44 — The filing skill asks for a declared need when the work names an owner-only act
status: available
description: A ticket whose plan or criteria need an act only a person can do (on production, "the owner rules") is filed without saying so, and an agent finds out halfway; the dibber-new-ticket skill should ask for the store's needs field at filing.
depends_on: []
tags: [tooling]
updated: 2026-12-12
---

**Brief:** split from [Baton's B-589](https://github.com/immediately-run/baton/blob/main/tickets/B-589.mdx), whose review asked whether Baton's own filing guidance was enough. The owner, 2026-12-12, in a Claude Code session, chose to track the packaged skill as a separate ticket here ("yes"). This line was written by that session's agent.
**Depends on:** none.

### Why

Several Baton tickets said in their own text that they needed the owner ("the owner rules", "on the production database", "live acceptance"), but declared no need. Agents claimed them and stopped partway, and each needed a correction by hand. Baton's B-589 adds a warning and local guidance in Baton's repository; Dibber's packaged `dibber-new-ticket` skill still doesn't ask.

### What to build

`skills/dibber-new-ticket/SKILL.md` tells the filer: when the store has a field for outside needs (Baton's `needs`, for example `person:<what they must do>`) and the plan or the criteria name an act only a person can do, declare it in that field. If it is unclear who must act, ask the user. A store with no such field gets one line in the body instead. The wording stays general: the skill does not assume a Baton-coordinated store.

### Exit criteria

- [ ] the skill's filing steps say when to declare a need and how, with one example
- [ ] the skill says what to do in a store without such a field
- [ ] `npm test` passes

## Status

_filed 2026-12-12._
