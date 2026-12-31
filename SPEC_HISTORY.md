# Dibber specification history

Every version of [the Dibber specification](SPEC.md), newest first. Each version's text is
pinned by its git tag, `spec-v<version>`. How versions are numbered is
[R-DIB-15](SPEC.md#versions).

## 1.2 — 2026-12-31

R-DIB-4 adds opt-in external allocation. A coordinator acknowledges the exclusion
with the id before the writer creates the ticket. Existing stores and ordinary
allocation keep their previous meaning.

- **Planned tag:** `spec-v1.2`.

## 1.1 — 2026-12-05

A store with a coordinator takes ids as the coordinator gives them
([DIB-41](tickets/DIB-41.md)). Every store valid at 1.0 stays valid and reads the same.

- **Rules:** R-DIB-4 (the id shape, Allocation and Coordinator bullets) and R-DIB-14 amended.
- **Added at 1.1:** in a store whose `.dibber/config.json` names a coordinator, ids need not
  use `prefix`; `coordinator.next` may print a whole id on its final line, taken as it is; a
  writer refuses an id that differs from a taken one only in case. A coordinated store that
  names `"spec": "1.0"` is still held to its prefix.
- **Tag:** `spec-v1.1`.

## 1.0 — 2026-12-03

The first numbered version: the specification as it stood when versions began. Before it, the
text changed in place, and the tickets that changed it are its record: DIB-1 to DIB-36 in
[`tickets/`](tickets/).

- **Rules:** R-DIB-1 to R-DIB-15.
- **Added at 1.0:** R-DIB-15 (versions), the `spec` key in `.dibber/config.json` (R-DIB-14),
  and the rule that `id` and `status` are each written on one line (R-DIB-5).
- **Tag:** `spec-v1.0`.
