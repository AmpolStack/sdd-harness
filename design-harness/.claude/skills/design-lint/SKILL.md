---
name: design-lint
description: Use when a DESIGN.md draft or update is ready to validate and publish, or when a design change must prove it has no lint errors. Not for extraction, token generation, or UI implementation (see design-extract, design-generate).
metadata:
  type: behavior
  maxWords: 200
---

# Lint and publish

## Process

1. Lint the candidate with JSON output:

   ```text
   npx --package @google/design.md designmd lint DESIGN.md --format json
   ```

2. Classify findings into `errors`, `warnings` and `info`. Counts are the
   evidence; do not summarize a failure as a warning.
3. If `errors > 0`:
   - keep the published `DESIGN.md` unchanged;
   - report the failing rule and the file or token it names;
   - fix the draft, then lint again from step 1.
4. If `errors == 0`, publish: copy or write the validated draft to `DESIGN.md`
   in one Write or Edit. Do not mix a publish with unrelated changes.

## Output

```text
lint: errors=<n> warnings=<n> info=<n>
published: DESIGN.md | not published
evidence: <command> -> exit <code>
```

## Before declaring done

- [ ] Lint ran in this turn and its exact exit code is recorded.
- [ ] `DESIGN.md` changed only when `errors == 0`.
- [ ] Every error has a concrete next action or a stated blocker.

If any item fails, fix it and re-run the whole list.
