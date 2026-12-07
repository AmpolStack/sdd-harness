---
description: "Write a small ADDED/MODIFIED/REMOVED spec delta for brownfield work."
argument-hint: "<change>"
disable-model-invocation: true
context: fork
agent: sdd-specifier
background: false
---

Propose a brownfield delta for: $ARGUMENTS

Load the `sdd-specify` skill. Write `specs/<change>/delta.md` with ADDED, MODIFIED, REMOVED, and Acceptance sections. Keep it to one small observable change. Do not implement.
