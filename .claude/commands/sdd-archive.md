---
description: "Archive an approved change and promote authoritative memory."
argument-hint: "<feature>"
disable-model-invocation: true
context: fork
agent: sdd-archiver
background: false
---

Archive the approved change for: $ARGUMENTS

Load the `sdd-archive` skill. Confirm the review gate is PASS, write the canonical archive entry, mark the spec approved, and write one authoritative memory entry. Do not edit `spec.md` after the marker.
