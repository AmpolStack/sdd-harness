---
name: sdd-review
description: Use when a change is ready for an independent PASS or FAIL verdict with file and line evidence against its spec, plan, and fresh tests. Not for fixing code or archiving (see sdd-implement, sdd-archive).
metadata:
  type: behavior
  # 240: the verdict format and the evidence rule are part of the behavior.
  maxWords: 240
---

# Review

## Order of inspection

1. Spec outcome and acceptance script.
2. Plan tasks and declared file scope.
3. Diff and changed files.
4. Tests and coverage evidence.
5. Security and data safety.
6. Conventions and maintainability.

## Finding severity

- `CRITICAL` — breaks build, security, data loss, or acceptance.
- `HIGH` — functional bug or regression.
- `MEDIUM` — readability, naming, missing edge case.

## Verdict rules

`PASS` only when:

- Every acceptance step is covered by the diff or by explicit evidence.
- Every changed file maps to a task.
- The test evidence is fresh and green.
- No critical/high finding remains.

The message must include `findings:` or `evidence:`; a bare `VERDICT: PASS` is rejected with `GATE_REVIEW_EVIDENCE`.

Otherwise `FAIL` with the minimal fix. Do not write code.

## Immutability

If the diff modifies `specs/<feature>/spec.md` and `specs/<feature>/.approved` exists, the verdict is `FAIL` with an immutability finding.

## Output

```text
VERDICT: PASS | FAIL
findings:
- [CRITICAL] src/auth.ts:42 — token not invalidated — revoke on logout
evidence:
- npm test -- --run (exit 0)
```

## Before declaring done

- [ ] Every acceptance step is traced to the diff or evidence.
- [ ] Every changed file maps to a task; tests are fresh.
- [ ] Every finding cites `file:line` and a severity.
- [ ] The first line is exactly one `VERDICT:` line.

If any item fails, fix it and re-run the whole list.
