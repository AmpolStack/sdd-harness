---
description: "Implement the next batch of planned tasks inside the source scope."
argument-hint: "<feature> [task-id]"
disable-model-invocation: true
context: fork
agent: sdd-implementer
background: false
---

Implement the next planned task for: $ARGUMENTS

Load the `sdd-implement` skill. Read `plans/<feature>/plan.md`, pick the assigned or next unchecked task, implement it inside the source scope, and run the verification command. Do not edit specs, plans, or memory above `provisional`.
