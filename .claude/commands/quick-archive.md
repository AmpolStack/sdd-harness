---
description: "Integrate a quick-change delta into the canonical archive and memory."
argument-hint: "<change>"
disable-model-invocation: true
context: fork
agent: sdd-archiver
background: false
---

Archive the quick delta for: $ARGUMENTS

Load the `sdd-archive` skill. Write the archive entry under `specs/<change>/archive/`, mark the delta approved, and write one authoritative memory entry. Do not modify an approved `spec.md`.
