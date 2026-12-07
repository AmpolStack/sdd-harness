---
name: design-extract
description: Extract or refresh a DESIGN.md draft from a source.
agent: design-specifier
skill: design-extract
usage: <url|figma-export|DESIGN.md>
---

Extract the design system from: $ARGUMENTS

Load the `design-extract` skill. Classify the source, write the normalized draft
to `design/DESIGN.draft.md`, and list every source you could not read. Do not
create or overwrite `DESIGN.md`; publishing belongs to `/design-lint`.
