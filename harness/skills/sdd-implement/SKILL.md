---
name: sdd-implement
description: Implement one planned task inside the source scope with tests, evidence and no scope creep.
---

# Implementation

## Before writing

1. Read the spec's acceptance criteria and the assigned task.
2. Read the existing pattern in the touched area.
3. State the minimal change and the check that will prove it.

## While writing

- Stay inside the task's files. An out-of-scope file is a blocker.
- Keep the project's typing and error-handling conventions.
- Non-trivial logic gets at least one executable check.
- No secrets, no hardcoded endpoints, no `console.log` in shipped code.
- No speculative abstraction. Delete before adding.

## Verification

Run only allowlisted commands. Record exact command and exit code. A green command from a previous turn is not evidence; run it in this turn.

If a guard denies a command or path, stop. The structured denial is the answer. Do not retry with a different spelling or shell trick.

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

No diff dump. No Markdown edits.
