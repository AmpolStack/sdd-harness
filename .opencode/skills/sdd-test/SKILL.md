---
name: sdd-test
description: Use when a change needs the narrowest sufficient tests and coverage evidence from allowlisted commands. Not for fixing failures or reviewing the diff (see sdd-implement, sdd-review).
metadata:
  type: behavior
---

# Test execution

## Command selection

1. The plan's verification command for the changed task.
2. The package or module test command.
3. The repository's full test command, only if bounded and allowlisted.

## Evidence

The harness records each allowlisted command in `.sdd/state/gate/<feature>/tests.json`:

```json
{ "runs": [{ "command": "npm test -- --run", "exitCode": 0, "summary": "42 passed", "at": "..." }] }
```

The hook owns this file.

## On failure

- Report the failing test names and the first actionable error.
- Do not edit the test or the source.
- Do not rerun unless the first run was interrupted.
- A timeout is `BLOCKED`, never `PASS`.

## Do not

- No write, edit, or patch.
- No shell command outside the allowlist.
- No background run or polling.
- No "it passed locally" without a fresh exit code.

## Before declaring done

- [ ] The narrowest sufficient command ran in the foreground.
- [ ] The hook recorded its command, exit code, and summary.
- [ ] A failure was reported without editing code or tests.
- [ ] A timeout was reported as `BLOCKED`, not `PASS`.

If any item fails, fix it and re-run the whole list.
