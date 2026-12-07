---
name: design-generate
description: Use when an approved DESIGN.md must produce DTCG tokens, a Tailwind theme or CSS custom properties. Not for extraction, linting, or application code (see design-extract, design-lint).
metadata:
  type: behavior
  maxWords: 200
---

# Generate derived artifacts

## Preconditions

`DESIGN.md` exists and the latest `design-lint` run reported zero errors. If
the lint evidence is missing or stale, run `design-lint` first.

## Process

1. Export DTCG tokens:

   ```text
   npx --package @google/design.md designmd export --format dtcg DESIGN.md > design/tokens.json
   ```

2. Export the Tailwind v3 theme:

   ```text
   npx --package @google/design.md designmd export --format json-tailwind DESIGN.md > design/tailwind.theme.json
   ```

3. Export CSS custom properties:

   ```text
   npx --package @google/design.md designmd export --format css-vars DESIGN.md > design/variables.css
   ```

4. Parse each JSON output once. If a file is empty or invalid, stop and report
   the command and exit code. Do not hand-edit generated files.

## Output

`design/tokens.json`, `design/tailwind.theme.json`, `design/variables.css`.

## Before declaring done

- [ ] `DESIGN.md` passed lint before generation.
- [ ] Every generated file is non-empty and parses (JSON) or starts with `:root`.
- [ ] No application source file was touched.

If any item fails, fix it and re-run the whole list.
