---
name: sdd-specify
description: Use when a feature needs a one-page spec, or brownfield work needs an ADDED/MODIFIED/REMOVED delta with observable acceptance criteria. Not for planning, implementation, testing, review, or archiving (see sdd-plan and the phase skills).
metadata:
  type: reference
---

# Writing the contract

## Full spec template

```md
# <Feature>

## Outcome
<Actor -> observable result, one paragraph.>

## Acceptance script
<Environment and surface.>

1. <Action>. **Expected:** <what the human sees>.
(<= 10 steps, at least one error or empty state)

## Applicable rules
- <rule ID> — <one line>

## States
| State | What the user sees |
|---|---|
| Empty | ... |
| Error | ... |
| Offline | ... |
| No permission | ... |
(n/a — <why> when one cannot happen)

## Environment and data
- <env vars, accounts, seed data>

## Out of scope
- <item> — <where it goes>

## Tasks
1. <Outcome, not a file>. (<= 8)
```

## Delta template (brownfield)

```md
# Delta: <change>

## ADDED
- <new observable behavior>

## MODIFIED
- <previous behavior> -> <new behavior>

## REMOVED
- <behavior that must stop>

## Acceptance
1. <Action>. **Expected:** <observation>.
```

## Quality bar

- One vertical slice, one delivery.
- Behavior, not implementation.
- Every state either appears or is explicitly `n/a` with a reason.
- Acceptance can be run by a human without reading code.
- No unresolved placeholders.

## Immutability

If `specs/<feature>/.approved` exists, `spec.md` is frozen. Write `specs/<feature>/changes/<change>.md` instead.

## Do not

- Do not add a separate task board.
- Do not name libraries or function signatures unless the spec is about a public contract.
- Do not write implementation tasks that cannot be observed.

## Before declaring done

- [ ] One vertical slice, one delivery, no unresolved `<...>`.
- [ ] Every acceptance step is observable without reading code.
- [ ] Every state is present or explicitly `n/a` with a reason.
- [ ] Every task is outcome-shaped and there are at most 8.
- [ ] No implementation detail leaked into behavior.
- [ ] An approved spec was not edited; the change lives in `changes/`.

If any item fails, fix it and re-run the whole list.
