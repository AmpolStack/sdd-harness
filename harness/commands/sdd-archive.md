---
name: sdd-archive
description: Archive an approved change and promote authoritative memory.
agent: sdd-archiver
skill: sdd-archive
usage: <feature>
---

Archive the approved change for: $ARGUMENTS

Load the `sdd-archive` skill. Confirm the review gate is PASS, write the canonical archive entry, mark the spec approved, and write one authoritative memory entry. Do not edit `spec.md` after the marker.
