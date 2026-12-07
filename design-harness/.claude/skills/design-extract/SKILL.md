---
name: design-extract
description: Use when a project needs a DESIGN.md extracted or refreshed from a live URL, a Figma export or an existing design document. Not for generating tokens, linting, or implementing UI (see design-generate, design-lint).
metadata:
  type: behavior
  maxWords: 200
---

# Extract a DESIGN.md draft

## Sources

- **URL**: run `npx brandmd <url> -o design/DESIGN.draft.md`. If the page is
  blocked, retry with `npx designlang <url>` and normalize its output.
- **Figma export**: read the exported JSON or the Figma MCP dump. Map variables
  and text styles; never guess a value that the export does not contain.
- **Existing DESIGN.md**: read it, preserve valid tokens and update only the
  sections the request names.

## Process

1. Identify the source and write the draft to `design/DESIGN.draft.md`.
2. Normalize to the DESIGN.md schema: `version`, `name`, `colors`,
   `typography`, `spacing`, `rounded`, `components`.
3. Keep color and dimension formats valid CSS values.
4. Record every source you could not read under a `Gaps` heading.
5. Never promote the draft to `DESIGN.md`; that is `design-lint`'s decision.

## Output

`design/DESIGN.draft.md` plus a short list of sources and gaps.

## Before declaring done

- [ ] The draft exists at `design/DESIGN.draft.md`.
- [ ] Every token came from the source or is explicitly marked as a gap.
- [ ] `DESIGN.md` was not created or overwritten in this step.

If any item fails, fix it and re-run the whole list.
