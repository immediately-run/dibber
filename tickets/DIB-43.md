---
id: DIB-43
title: DIB-43 — dibber new fills a store's required keys from its schema's defaults
status: done
description: A store whose item.schema.json requires keys of its own (Baton's owns, prs, tags, topics) makes every dibber new spell them out with --field; new should take a declared default instead.
depends_on: []
tags: [tooling]
updated: 2026-12-06
assignee: Claude
prs: [https://github.com/immediately-run/dibber/pull/50]
---

**Brief:** found 2026-12-05 while checking Baton's B-512 with Dibber 0.6.0; the owner, 2026-12-06, in a Claude Code session, asked for the tickets ("Yes please"). This line was written by that session's agent.
**Spec:** R-DIB-3 (the store's own schema).
**Depends on:** none.

### Why

Baton's `tickets/item.schema.json` requires `tags`, `topics`, `owns` and `prs`. Filing there takes:

```
dibber new --title … --status available --field 'owns={}' --field 'prs=[]' --field 'tags=[…]' --field 'topics=[…]'
```

Leaving any of these out is refused, one required key at a time. An agent learns them by trial. A store can say what an empty value is with JSON Schema's `default`, but `dibber new` ignores it.

### What to build

`dibber new` (and `import`, which shares the allocation and writing path) fills each key the store schema requires and the ticket lacks with that key's `default`, when the schema gives one. Keys given with `--field` win. A required key with no default is still refused, as today. Document it in README.md beside `--field`, and in `docs/current-state-field.md` if it fits.

Baton's store gives the defaults in its own ticket (Baton files it; it depends on this one). `status`, which a coordinated `new` writes as `orchestrator`, is B-406's in Baton, not this ticket's.

### Exit criteria

- [x] a CLI test: a store schema that requires `owns` with `"default": {}` and `prs` with `"default": []` — `dibber new --title X` writes both, and `dibber check` passes
- [x] a CLI test: `--field prs=[a]` overrides the default; a required key with no default is still refused
- [x] README.md says how a store's required keys are filled
- [x] `npm test` passes

## Status

_filed 2026-12-06._

_2026-12-06: claimed by Claude._

_2026-12-06: `schemaDefaults` in `src/tickets.mjs` fills each key the store schema requires, lacks in the ticket and gives a `default` for; `new` and `import` use it. A value given (`--field`, `--tags`) wins; `id`, `title`, `status` and `page` are never filled; a required key with no default is still refused. A CLI test covers all of it; README.md says so beside `--field`. The package goes to 0.7.0 for the release Baton's B-516 waits on._

_2026-12-06: done, https://github.com/immediately-run/dibber/pull/50._
