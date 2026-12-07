---
description: "Apply a small spec delta inside the source scope."
argument-hint: "<change>"
disable-model-invocation: true
context: fork
agent: sdd-implementer
background: false
---

Apply the quick delta for: $ARGUMENTS

Load the `sdd-implement` skill. Read `specs/<change>/delta.md`, implement only the delta inside the source scope, and run its acceptance command. Do not touch an approved spec.
