---
name: sdd-archive
description: Use after a review PASS to archive the change, freeze the spec, and write authoritative memory with traceable provenance. Not for review, implementation, or provisional memory (see sdd-review, sdd-implement).
metadata:
  type: behavior
  # 230: the archive and memory schemas are part of the behavior.
  maxWords: 230
---

# Archiving

## Preconditions

- `.sdd/state/gate/<feature>/review.json` has `verdict: PASS`.
- `specs/<feature>/spec.md` and `plans/<feature>/plan.md` exist.
- No `.sdd/state/HALT`.

Otherwise stop and report `BLOCKED`.

## Archive entry

Write `specs/<feature>/archive/<change>.md`:

```md
# Archive: <change>

## Change
<What shipped, one paragraph.>

## Acceptance evidence
- tests: <path/command>
- review: <path>

## Decisions
- <decision> — <rationale>

## Superseded
- <prior entry path> — status: superseded
```

## Freeze the spec

Write `specs/<feature>/.approved`:

```text
approved_at: <ISO timestamp>
review: .sdd/state/gate/<feature>/review.json
```

After this marker exists, `guard-spec-immutability` rejects any write to `spec.md`.

## Authoritative memory

Write `.sdd/memory/entries/<feature>-<slug>.json` with:

```json
{
  "title": "<short title>",
  "topic": "<stable topic key>",
  "feature": "<feature>",
  "source_agent": "sdd-archiver",
  "confidence": "authoritative",
  "status": "active",
  "timestamp": "<ISO timestamp>",
  "body": "<decision, rationale, evidence>"
}
```

The provenance hook validates `source_agent`, `confidence`, and the timestamp. Only `sdd-archiver` may use `authoritative`.

## Do not

- Do not edit `spec.md` after approval.
- Do not write source code or plans.
- Do not archive on a FAIL.
- Do not delete old memory; mark it `superseded`.

## Before declaring done

- [ ] The review gate is `PASS` and no HALT exists.
- [ ] The archive entry records the change and its acceptance evidence.
- [ ] The `.approved` marker exists and `spec.md` was not edited.
- [ ] Exactly one authoritative entry matches the archived feature.

If any item fails, fix it and re-run the whole list.
