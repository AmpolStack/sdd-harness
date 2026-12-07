---
description: "Create or refresh the atomic plan for an approved spec."
argument-hint: "<feature>"
disable-model-invocation: true
context: fork
agent: sdd-planner
background: false
---

Plan the approved spec for: $ARGUMENTS

Load the `sdd-plan` skill. Read `specs/<feature>/spec.md`, then write `plans/<feature>/plan.md` with atomic, file-referenced tasks and verification steps. Do not implement anything.
