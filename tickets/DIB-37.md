---
id: DIB-37
title: DIB-37 — Publish docs/ as a Grove wiki on immediately.run
status: done
description: docs/ opens on immediately.run as a Grove wiki, with a home page and every guide in reading order, while each page stays plain Markdown at its current path for GitHub and raw fetches.
depends_on: []
tags: [docs, immediately-run]
assignee: Claude
prs: [https://github.com/immediately-run/dibber/pull/44]
updated: 2026-12-03
---

**Brief:** the owner, 2026-12-03: the Dibber docs as a Grove wiki, a new bundle in this repository, including the current-state field page.
**Spec:** none.
**Depends on:** none.

### Why

`docs/` is a folder of Markdown pages that are read on GitHub or fetched raw by agents. Nothing
ties them together: no home page, no order, and no way to browse them the way the board browses
`tickets/`. Baton keeps its `docs/` as an immediately.run wiki bundle, and Dibber can do the same.

### What to build

- `docs/` opens on immediately.run as a Grove wiki: `docs/immediately.run.json` (`open-wiki`),
  a `docs/home.mdx` that introduces Dibber and links every page in reading order, and
  frontmatter (`title`, `description`, `order`, `tags`) on each page.
- The pages keep their `.md` names and paths. `site/`, `llms.txt` and agents fetch
  `docs/install.md` by its raw URL, so the files stay readable as plain Markdown on GitHub and raw.
- Links that leave `docs/` (SPEC.md, tickets, CI files) are absolute GitHub URLs, because a link
  outside the bundle does not resolve inside the wiki.
- README and llms.txt link the wiki.

### Exit criteria

- [x] `npm test` passes, including a docs test: every page under `docs/` has a `title` and a `description`, `home.mdx` links every page, and no relative link leaves `docs/`
- [x] `docs/immediately.run.json` names `open-wiki`, as Baton's `docs/immediately.run.json` does
- [x] the wiki opens at https://immediately.run/present/github/immediately-run/dibber/main/bundle/docs/ once merged (needs a browser)

## Status

_filed 2026-12-03._

_2026-12-03: claimed by Claude._

_2026-12-03: Built: docs/immediately.run.json (open-wiki), docs/home.mdx, frontmatter on every page, out-of-bundle links as GitHub URLs, and a docs test for all three. The README links the wiki; llms.txt stays raw-files-only (site.test). Left: opening the wiki on immediately.run once merged (needs a browser)._

_2026-12-03: Opened in Chrome on immediately.run at main 7f474a4: the home page, every page and the links between them render, and frontmatter titles and tags show on each page. Found, all in Grove or the platform and not in this bundle: the sidebar labels a .md page by file name until that page has been opened (baton's spec wiki shows the same), sorts by file name and ignores order, and fenced code blocks have no box and overflow the column, https://github.com/immediately-run/dibber/pull/44._
