---
name: sdd-test
description: Run the narrowest sufficient tests and coverage, producing evidence without modifying code.
---

# Test execution

## Command selection

1. The plan's verification command for the changed task.
2. The package or module test command.
3. The repository's full test command, only if bounded and allowlisted.

## Evidence

The harness records each allowlisted test command in `.sdd/state/gate/<feature>/tests.json`:

```json
{
  "runs": [
    { "command": "npm test -- --run", "exitCode": 0, "summary": "42 passed", "at": "..." }
  ]
}
```

Do not write this file yourself. The PostToolUse hook owns it.

## On failure

- Report the failing test names and the first actionable error.
- Do not edit the test or the source.
- Do not rerun the same command more than once unless the first run was interrupted.
- A timeout is `BLOCKED`, never `PASS`.

## Do not

- No write, edit, or patch.
- No shell command outside the allowlist.
- No background run, no `&`, no polling.
- No "it passed locally" without a fresh exit code.
