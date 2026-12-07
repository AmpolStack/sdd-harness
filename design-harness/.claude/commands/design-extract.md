---
description: "Extract or refresh a DESIGN.md draft from a URL, a Figma export or an existing design document."
argument-hint: "<url|figma-export|DESIGN.md>"
disable-model-invocation: true
context: fork
agent: design-specifier
background: false
---

Extract the design system from: $ARGUMENTS

Load the `design-extract` skill. Classify the source, write the normalized draft
to `design/DESIGN.draft.md`, and list every source you could not read. Do not
create or overwrite `DESIGN.md`; publishing belongs to `/design-lint`.
