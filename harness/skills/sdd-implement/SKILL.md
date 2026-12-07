---
name: sdd-implement
description: Use when an approved plan task is ready to implement inside the source scope, with an executable check and no scope creep. Not for planning, review, or archiving (see sdd-plan, sdd-review, sdd-archive).
metadata:
  type: behavior
  # 240: the output contract and the denial rule are part of the behavior.
  maxWords: 240
---

# Implementation

## Before writing

1. Read the spec's acceptance criteria and the assigned task.
2. Read the existing pattern.
3. State the minimal change and its check.

## While writing

- Stay inside the task's files. An out-of-scope file is a blocker.
- Keep the project's typing and error-handling conventions.
- Non-trivial logic gets at least one executable check.
- No secrets, no hardcoded endpoints, no `console.log` in shipped code.
- No speculative abstraction. Delete before adding.

## Verification

Run only allowlisted commands. Record exact command and exit code. A previous green run is not evidence; rerun it in this turn.

If a guard denies a command or path, stop. The structured denial is the answer. Do not retry with a different spelling.

## Memory

If the task produces a durable decision, root cause, or convention, write a provisional entry per `sdd-memory`. Otherwise write nothing.

## Output

```text
status: DONE | BLOCKED
task: T<n>
files: <paths>
verification: <command> -> exit <code>
memory: <path or "none">
blockers: <none or concrete>
```

No diff dump.

## Before declaring done

- [ ] The diff stays inside the assigned task's files.
- [ ] The executable check ran this turn; its exit code is recorded.
- [ ] A guard denial stopped the work; it was not retried.
- [ ] Durable knowledge became a provisional entry, or nothing was written.

If any item fails, fix it and re-run the whole list.
