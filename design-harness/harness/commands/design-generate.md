---
name: design-generate
description: Generate tokens, Tailwind theme and CSS variables from DESIGN.md.
agent: design-specifier
skill: design-generate
usage: "[DESIGN.md]"
---

Generate the derived artifacts from: $ARGUMENTS

Load the `design-generate` skill. Confirm the latest lint passed, then export
`design/tokens.json`, `design/tailwind.theme.json` and `design/variables.css`
from `DESIGN.md`. Report each path and any failed export.
