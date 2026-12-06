---
name: sdd-apply
description: Implement the next batch of planned tasks.
agent: sdd-implementer
skill: sdd-implement
usage: <feature> [task-id]
---

Implement the next planned task for: $ARGUMENTS

Load the `sdd-implement` skill. Read `plans/<feature>/plan.md`, pick the assigned or next unchecked task, implement it inside the source scope, and run the verification command. Do not edit specs, plans, or memory above `provisional`.
