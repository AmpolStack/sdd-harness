---
description: "Validate DESIGN.md with the official design.md linter and publish it only when it has no errors."
argument-hint: "[DESIGN.md]"
disable-model-invocation: true
context: fork
agent: design-specifier
background: false
---

Validate and, if clean, publish: $ARGUMENTS

Load the `design-lint` skill. Run the official linter, classify the findings,
and leave `DESIGN.md` unchanged when `errors > 0`. Return the counts and the
exact command with its exit code.
