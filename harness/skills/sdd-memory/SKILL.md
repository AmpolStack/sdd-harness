---
name: sdd-memory
description: Apply the memory write-gates: provisional versus authoritative confidence, provenance fields and supersession instead of deletion.
---

# Memory governance

## What is worth saving

- A decision with its rationale.
- A non-obvious root cause.
- A new convention or invariant.
- A constraint discovered from the code or the environment.

Session notes, routine progress, and restated spec text are not memory.

## Confidence levels

| Agent | Maximum |
|---|---|
| `sdd-archiver` | `authoritative` |
| `sdd-implementer` | `provisional` |
| `orchestrator-dev` | read only |
| `sdd-specifier` | read only |
| `sdd-planner` | read only |
| `sdd-reviewer` | none |
| `sdd-test-runner` | none |

The `post-save-provenance` hook rejects a write above the agent's maximum.

## Entry schema

```json
{
  "title": "<short title>",
  "topic": "<stable topic key>",
  "feature": "<feature or null>",
  "source_agent": "<agent id>",
  "confidence": "provisional | authoritative",
  "status": "active | superseded | rejected",
  "timestamp": "<ISO timestamp>",
  "body": "<decision, rationale, evidence>"
}
```

`feature` is required. Use `null` only for a decision that is genuinely global;
an archive entry must reference the exact feature it closes.

## Rules

- `sdd-implementer` writes `provisional` only.
- `sdd-archiver` writes `authoritative` only.
- Never delete an entry. Mark it `status: superseded`.
- A provisional entry can be promoted only by `sdd-archiver` writing a new authoritative entry that references it.
- A contradiction with code is resolved in favor of the code; report it instead of saving the contradiction.
- Every save is audited at `.sdd/state/memory-audit.jsonl` by the post-tool hook.
- The journal at `.sdd/journal.md` is ephemeral; promote what matters and let the rest go.
- `post-archiver` only accepts an authoritative entry whose `feature` matches the archived feature.
