---
name: sdd-plan
description: Create or refresh the atomic plan for an approved spec.
agent: sdd-planner
skill: sdd-plan
usage: <feature>
---

Plan the approved spec for: $ARGUMENTS

Load the `sdd-plan` skill. Read `specs/<feature>/spec.md`, then write `plans/<feature>/plan.md` with atomic, file-referenced tasks and verification steps. Do not implement anything.
