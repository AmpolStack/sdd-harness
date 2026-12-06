---
name: sdd-verify
description: Review the change against the spec and emit PASS or FAIL.
agent: sdd-reviewer
skill: sdd-review
usage: <feature>
---

Review the change for: $ARGUMENTS

Load the `sdd-review` skill. Read the spec, plan, diff, and test evidence. Emit `VERDICT: PASS` or `VERDICT: FAIL` as the first line, with findings and file:line references. Do not edit or run commands.
