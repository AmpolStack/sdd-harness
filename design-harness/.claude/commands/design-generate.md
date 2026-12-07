---
description: "Generate DTCG tokens, Tailwind theme and CSS variables from an approved DESIGN.md."
argument-hint: "[DESIGN.md]"
disable-model-invocation: true
context: fork
agent: design-specifier
background: false
---

Generate the derived artifacts from: $ARGUMENTS

Load the `design-generate` skill. Confirm the latest lint passed, then export
`design/tokens.json`, `design/tailwind.theme.json` and `design/variables.css`
from `DESIGN.md`. Report each path and any failed export.
