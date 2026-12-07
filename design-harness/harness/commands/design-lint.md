---
name: design-lint
description: Lint DESIGN.md and publish it only when it has no errors.
agent: design-specifier
skill: design-lint
usage: "[DESIGN.md]"
---

Validate and, if clean, publish: $ARGUMENTS

Load the `design-lint` skill. Run the official linter, classify the findings,
and leave `DESIGN.md` unchanged when `errors > 0`. Return the counts and the
exact command with its exit code.
