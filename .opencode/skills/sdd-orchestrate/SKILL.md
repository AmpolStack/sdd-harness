---
name: sdd-orchestrate
description: Use when starting, resuming, or routing an SDD flow, choosing auto/interactive/step, or deciding the next phase after a Gatekeeper result. Not for writing the spec, plan, code, tests, review, or archive (see the phase skills).
metadata:
  type: reference
---

# SDD orchestration

## Mode selection

Read `.sdd/state/session.json` first. If it is missing, ask once:

```text
Execution mode?
- auto: run all phases; the Gatekeeper validates each one.
- interactive (default): confirm after each phase.
- step: run only the phase invoked.
```

Persist the answer with:

```bash
node .sdd/runtime/cli.mjs mode set auto
```

The mode is cached for the session and never bypasses a hook.

## Full flow

| Phase | Agent | Artifact | Gatekeeper |
|---|---|---|---|
| spec | `sdd-specifier` | `specs/<feature>/spec.md` | `post-specifier` |
| plan | `sdd-planner` | `plans/<feature>/plan.md` | `post-planner` |
| implement | `sdd-implementer` | source diff | `post-implementer` |
| test | `sdd-test-runner` | test evidence | `post-test-runner` |
| review | `sdd-reviewer` | `VERDICT: PASS\|FAIL` | `post-reviewer` |
| archive | `sdd-archiver` | archive + authoritative memory | `post-archiver` |

## Delegation

One phase per delegation. State the phase, agent, expected artifact, and the scope. Never delegate to an agent outside your allowlist.

If the Gatekeeper writes `.sdd/state/HALT`, stop. Show the structured diagnostic and wait for the user. Do not retry the same delegation.

## Review loop

`VERDICT: FAIL` routes back to `sdd-implementer` with the findings. Two consecutive failures on the same task escalate to the user; do not open a third blind retry.

## Quick flow

`quick-propose -> quick-apply -> quick-archive`. No planner, no separate test-runner, no formal reviewer. The delta is the contract. The same hooks and Gatekeeper artifact checks apply.

## Rules

- Security is not a phase; hooks run in every mode.
- Never write files yourself.
- Never skip `post-reviewer` before archiving.
- Keep the chat summary to phase, artifact, gate, next.

## Before declaring done

- [ ] The flow and mode are recorded in `.sdd/state/session.json`.
- [ ] Every phase went to an allowlisted agent, one at a time.
- [ ] The Gatekeeper result was read before the next delegation.
- [ ] A HALT or FAIL stopped the flow with its structured diagnostic.
- [ ] The orchestrator wrote no file.

If any item fails, fix it and re-run the whole list.
