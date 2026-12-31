# Dibber

**Git as your issue tracker. An open format built on Markdown.**

[Docs](https://immediately.run/present/github/immediately-run/dibber/main/bundle/docs) · [Spec](SPEC.md) · [Board](https://immediately.run/present/github/immediately-run/dibber/main/bundle/tickets/) · [Website](https://immediately-run.github.io/dibber/)

Dibber is a format for keeping a project's tickets in its own
repository: one Markdown file per ticket, YAML frontmatter for its fields, the body for the
record of the work, and a status that says when it's closed. No server, no database, no tool
required — a ticket is a file you can read, diff, review and merge like any other.

It is a format, not a product. Coordinators, boards and wikis can read and write it; none of
them owns it. A dibber is the electronic punch an orienteer carries from control to control:
the ticket travels with the work and records what was done along the way. It is also how you
call dibs on a piece of work — though making the dibs stick, one holder at a time, takes a
coordinator such as [Baton](https://github.com/immediately-run/baton): a file in git can say who
is on it, but cannot stop two people writing their names at once.

## Light on your agent's context

A coding agent pays for every line it reads. Dibber keeps that to what the agent needs:

- **One ticket, one file.** Working on a ticket means opening that ticket, not a long shared
  list or other tickets' history.
- **Finished work stays out of the way.** A closed ticket keeps its file, so links to it never
  break. But `dibber list` and the agent skills skip closed tickets, so an agent asking "what's
  next?" sees only open work. In a project that has been running for a while, that is a small
  part of the folder.
- **Works without the tool.** Each ticket states its status on one line at the top, so a plain
  `grep` finds the open tickets even where `dibber` isn't installed.

If you're coming from Backlog.md or a similar tool because past tickets keep filling your
agent's context, this is the difference you'll notice.

## Status

Dibber is in active development, and its work is tracked in Dibber itself. The
[board](https://immediately.run/present/github/immediately-run/dibber/main/bundle/tickets/)
shows every ticket by status — what is ready, in progress and in review, and what is done —
read straight from `tickets/`. The
[docs wiki](https://immediately.run/present/github/immediately-run/dibber/main/bundle/docs)
shows the guides in [`docs/`](docs/) the same way.

## This repository is an example

Dibber tracks its own work here. Compare an [open ticket](tickets/DIB-15.md)
with a [closed ticket](tickets/DIB-10.md). The closed ticket keeps its path
and links to the pull request that shipped it. The [project page](tickets/projects/wide-audience.md)
groups the work, and [repository settings](.dibber/config.json) name the
store and its ID prefix.

## A ticket

`tickets/B-7.md`:

```markdown
---
id: B-7
title: "B-7 — Hide terminated runners on the Runners screen by default"
status: available
depends_on: []
tags: [dashboard]
---

**Brief:** reported 2026-11-22: terminated runners clutter the Runners screen.
**Depends on:** none.

### What to build

Show live runners only by default; a toggle shows the terminated ones.

### Exit criteria

- [ ] a test: a terminated runner is absent from the default list and present with the toggle

## Status

_filed 2026-11-22._
```

When it is done, its `status` becomes `done` and the file stays where it is, so every link to it
keeps working.

## The files

- [`SPEC.md`](SPEC.md) — the format, rule by rule (`R-DIB-n`).
- [`config.schema.json`](config.schema.json) — the schema of a repository's optional
  `.dibber/config.json` (the store's folder, id prefix and spec version).
- [`ticket.schema.json`](ticket.schema.json) — the JSON Schema every ticket's frontmatter
  satisfies. A repository can add a stricter schema of its own.
- [`skills/`](skills/), [`bin/`](bin/), [`src/`](src/) — optional tooling: the `dibber`
  command (`check`, `list`, `new`, `claim`, `set`, `edit`, `done`, `init`) and the agent skills `dibber init`
  installs for Claude Code, Codex, opencode and Antigravity. The format needs none of it.
- [`tickets/`](https://immediately.run/present/github/immediately-run/dibber/main/bundle/tickets/) — Dibber's own work, kept as a Dibber store: an example of what a
  Dibber-tracked project looks like.

## CLI

Use `dibber new --title "…"` to file a ticket. Point `--body-file PATH` at a complete
Markdown body. Dibber adds a filing entry if the body has no `## Status` section.
Repeat `--field KEY=VALUE` to supply declared fields, with YAML values for lists
and maps. A store's `item.schema.json` declares a key by naming it in `properties`, matching it
in `patternProperties`, or listing it in a `propertyNames` `enum` (read through `allOf` and local
`$ref`s); `--field` refuses any other key, so a typo cannot slip in. Where the schema says a key
holds text, a value YAML would read as a number or a boolean is written as text
(`--field course=2026` writes `"2026"`). A key the store's `item.schema.json` requires is filled from its `default`,
when the schema gives one and the command does not; a value you give wins. `dibber set ID --field KEY=VALUE` updates fields declared by the store's
`item.schema.json`. You can also give `set` a status.

`dibber edit ID` changes the keys a ticket was filed with: `--title`, `--description`,
`--depends-on` (the whole list) or `--add-dependency` and `--remove-dependency`, `--parent`,
`--order`, `--type`, `--tags` or `--add-tag` and `--remove-tag`, `--project`, `--repos` and
`--not-before`, each with a `--no-…` form that removes the key where it has one, plus
`--field KEY=VALUE` and `--unset KEY` for the store's own keys. A new key goes where the store
schema's key order puts it, and a list or map keeps the style the file wrote it in. It refuses a dependency or parent that names no
ticket in the store, a dependency cycle, and any value the store schema rejects. It rewrites the body's `**Depends on:**` line to
match, keeping each remaining id's link or annotation, moves `updated` to today where the store
schema allows it, and adds a dated line under `## Status` that names each change (`--note`
gives the reason). It never writes `id` or `status`, so with a coordinator such as Baton it
changes a coordinated ticket's keys and leaves its progress to the coordinator. Like every
`dibber` command it writes the working tree and commits nothing.

For a worked example, see
[Keep where a ticket stands at the top](docs/current-state-field.md): a one-line field of your
own that tells an agent reading a ticket's first lines where the work stands.

If another tool reserved the ID, pass `dibber new --id ID`. A trusted repository can
configure its allocator in `.dibber/config.json`:

```json
{
  "coordinator": {
    "next": ["npx", "@immediately-run/baton", "tickets", "next", "ticket-<prefix>", "--coordinator"],
    "status": ["npx", "@immediately-run/baton", "tickets", "status", "<ids>", "--coordinator"]
  }
}
```

`new` runs that command directly and reads its last line: a whole id (`B-483`), taken as it
is, or a decimal number, which gets the store's prefix. The coordinator allocates ids, so a
coordinated store takes them whatever their prefix, and `dibber check` does not compare them
with `prefix`.
Use `--offline` for local allocation when the coordinator is unavailable. With a coordinator,
new tickets say `status: orchestrator`: their progress and closure are its record.
`list` runs `coordinator.status`, if it is set, to show where they stand (`--offline` does
not), and `claim`, `done` and the live statuses are refused. Both commands run code the
repository names, so use them in repositories you trust. Commit
ticket changes through your usual Git workflow.

For work outside the factory, use `dibber new --external --title "Fix the outage"`.
Check that `dibber --help` lists `--external` first: older clients may ignore the flag.
The coordinator must confirm the reservation before Dibber writes a file. There is
no offline fallback. With Baton, wait for the filing to sync and use `baton ticket
factory REPO:ID` once outside work has stopped and the factory should take over.

## Install the skills in your agent

For Claude Code, run `/plugin marketplace add immediately-run/dibber` and then
`/plugin install dibber@dibber`. Recent versions also support
`/plugin install dibber --marketplace immediately-run/dibber`.

For Codex, add the repository as a plugin marketplace and install Dibber:

```sh
codex plugin marketplace add immediately-run/dibber
codex plugin add dibber@dibber
```

For opencode or Antigravity, use the cross-harness installer:

```sh
npx skills add immediately-run/dibber --global --agent opencode antigravity
```

Run `dibber init` inside a repository to set up its ticket store.

## Readers

[Baton's Markdown source](https://github.com/immediately-run/baton/blob/main/spec/BATON_SPEC/04-tickets-syncs-board.md#sec-4-2)
reads tickets to coordinate work. [Dibber Board](https://github.com/immediately-run/dibber-board/blob/main/src/components/roadmapLib.ts)
renders ticket stores as a wiki with a read-only board. See the [format's Readers section](SPEC.md#readers).

## Changing the format

By pull request against `SPEC.md`. The spec has its own version, `MAJOR.MINOR`, separate from
the `dibber` command's. A store can say which version it follows, with `spec` in
`.dibber/config.json`, and `dibber check` holds it to that version. A change that breaks
existing stores is a new major version and ships with a `dibber migrate` step. See
[Versions](SPEC.md#versions) and [the history](SPEC_HISTORY.md).

## Licence

Apache License 2.0 — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
