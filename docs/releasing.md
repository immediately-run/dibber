---
title: "Releasing the dibber command"
description: "How a GitHub Release publishes the dibber package to npm, for maintainers."
order: 90
tags: [maintainers]
---

# Releasing the dibber command

Publishing a GitHub Release publishes `@immediately-run/dibber` to npm. The `publish` job in
[`.github/workflows/ci.yml`](https://github.com/immediately-run/dibber/blob/main/.github/workflows/ci.yml) runs the tests, checks that the
release tag matches the version, and runs `npm publish`. It uses npm
[trusted publishing](https://docs.npmjs.com/trusted-publishers): GitHub proves to npm which
repository and workflow are asking, so no npm token is stored in this repository or its
secrets. npm adds a provenance statement linking each version to the commit and workflow run
that built it.

## One-time setup (the owner)

The package has to exist on npm before a trusted publisher can be added to it. 0.1.0 was
published by hand, so that's done.

1. **On npmjs.com:** open `@immediately-run/dibber` → *Settings* → *Trusted publishing*, choose
   *GitHub Actions*, and enter:
   - Organization or user: `immediately-run`
   - Repository: `Dibber`
   - Workflow filename: `ci.yml`
   - Environment name: `npm`

   Or from a terminal logged in to npm, with npm 11.5.1 or later:
   `npm trust github @immediately-run/dibber --repo immediately-run/Dibber --file ci.yml --env npm`.
   Check `npm trust --help` first; the flags may differ in your npm version.
2. **On GitHub:** *Settings* → *Environments* → *New environment* `npm`. Optionally, add yourself
   as a required reviewer, so every publish waits for your click, and limit it to tags
   matching `v*`.
3. **Make sure the package is public.** A scoped package published with plain `npm publish` is
   private. `npm access get status @immediately-run/dibber` shows which it is, and
   `npm access set status=public @immediately-run/dibber` changes it. `package.json` now sets
   `publishConfig.access` to `public`, so later versions publish publicly.
4. **Once a release from the workflow has worked:** on the package's npm settings, turn on
   *Require two-factor authentication and disallow tokens*, so only the workflow can publish.

## Each release

```
npm version 0.2.0        # sets package.json and the plugin manifests to 0.2.0, commits, tags v0.2.0
git push --follow-tags   # on a branch, through a PR; tag the merge commit on main if you prefer
```

Then, on GitHub, *Releases* → *Draft a new release*: pick the tag `v0.2.0`, write the notes, and
*Publish release*. The workflow publishes 0.2.0. A release marked *pre-release* publishes under
the `next` dist-tag instead of `latest`.

If the tag doesn't match the version, the job fails before publishing and says which is which.
`node scripts/check-release.mjs` runs the same check locally.

## Releasing a spec version

The specification has its own version, `MAJOR.MINOR` (R-DIB-15), separate from the npm
package's. A pull request that changes a rule also:

1. Bumps the version: the major for a change that breaks existing stores, and the minor for an
   addition that leaves every valid store valid. A wording fix that changes no rule bumps
   nothing.
2. Updates, in the same pull request: `SPEC_VERSION` in `src/store.mjs`, the `**Version:**` line
   at the top of `SPEC.md`, the `$id` and `title` of `ticket.schema.json` and
   `config.schema.json`, this repository's `.dibber/config.json`, and the starter
   `template/.dibber/config.json`. `test/spec-version.test.mjs` fails until they agree.
3. Adds an entry at the top of `SPEC_HISTORY.md`: the version, the date, and the rules it added,
   changed or retired.
4. For a major version, ships the `dibber migrate` step that moves a store to it.

Once the pull request is merged, tag the merge commit and push the tag, so the version's text
and schemas have a fixed URL:

```sh
git tag spec-v1.1 <merge commit>
git push origin spec-v1.1
```

A release of the npm package can carry several spec versions or none. A release whose
`SPEC_VERSION` changed says so in its notes.
