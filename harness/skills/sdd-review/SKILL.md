---
name: sdd-review
description: Review a change against its spec and emit an independent PASS or FAIL verdict with file and line evidence.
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

The message must include a `findings:` or `evidence:` section. A bare
`VERDICT: PASS` is rejected by `post-reviewer` with `GATE_REVIEW_EVIDENCE`.

Otherwise `FAIL` with the minimal fix direction. Do not write code.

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

The first line is read by the harness. No prose before it.
