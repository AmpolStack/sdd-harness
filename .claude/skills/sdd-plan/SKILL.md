---
name: sdd-plan
description: Use after a spec is approved to turn its outcome into atomic, file-referenced tasks ordered for independent verification. Not for writing the spec, code, tests, review, or archive (see the phase skills).
metadata:
  type: reference
---

# Planning

## Plan template

```md
# Plan: <feature>

## Goal
<One paragraph tied to the spec outcome.>

## Assumptions
- <only assumptions that change implementation>

## Tasks
- [ ] T1 — <outcome> — files: `src/<path>`
- [ ] T2 — <outcome> — files: `src/<path>`, `test/<path>`

## Verification
- T1: `<command>` -> <expected>
- T2: `<command>` -> <expected>

## Risks
- <risk> — <mitigation>
```

## Format accepted by the Gatekeeper

Inside `## Tasks`, any of these forms is a task:

```md
- [ ] T1 — outcome — files: `src/path.ts`
- [ ] 1. outcome — files: `src/path.ts`
- T1 — outcome — files: `src/path.ts`
1. outcome — files: `src/path.ts`
```

Every task must name a file (a backtick path, a path with `/`, or a file with
an extension). The minimum is `gatekeeper.minPlanTasks` (default: 1).

## Rules

1. Every task has one outcome and at least one file reference.
2. Every task maps to at least one acceptance step.
3. Order tasks so the repository is verifiable after each one.
4. Split a task if it mixes behavior, migration, and UI.
5. More than 12 tasks means the spec is too broad; stop and report.

## Design restraint

Choose the simplest implementation that satisfies the spec. Do not add a layer, flag, or dependency with a single speculative caller. If a shortcut is deliberate, record its ceiling and upgrade trigger in the task.

## Do not

- Do not edit the spec.
- Do not write source code.
- Do not add tasks that are only "refactor" or "clean up" without an observable outcome.
- Do not hide an architectural decision in a task; record it as an assumption or risk.

## Before declaring done

- [ ] Every task has one outcome and at least one file reference.
- [ ] Every task maps to an acceptance step.
- [ ] The order leaves the repository verifiable after each task.
- [ ] The plan has at most 12 tasks; otherwise the spec was split.
- [ ] Assumptions and risks capture every decision that changes implementation.
- [ ] The spec was not edited.

If any item fails, fix it and re-run the whole list.
