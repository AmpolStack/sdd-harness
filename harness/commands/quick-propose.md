---
name: quick-propose
description: Write a small ADDED/MODIFIED/REMOVED spec delta for brownfield work.
agent: sdd-specifier
skill: sdd-specify
usage: <change>
---

Propose a brownfield delta for: $ARGUMENTS

Load the `sdd-specify` skill. Write `specs/<change>/delta.md` with ADDED, MODIFIED, REMOVED, and Acceptance sections. Keep it to one small observable change. Do not implement.
