---
name: quick-archive
description: Integrate a quick-change delta into the canonical archive and memory.
agent: sdd-archiver
skill: sdd-archive
usage: <change>
---

Archive the quick delta for: $ARGUMENTS

Load the `sdd-archive` skill. Write the archive entry under `specs/<change>/archive/`, mark the delta approved, and write one authoritative memory entry. Do not modify an approved `spec.md`.
