---
name: sdd-gatekeeper
description: Validate each SDD phase artifact autonomously and halt the flow with a structured diagnostic when a phase failed.
---

# Gatekeeper

The Gatekeeper is deterministic code in `.sdd/runtime/gatekeeper.mjs`. It runs after each phase and writes:

- `.sdd/state/gate/<feature>/<phase>.json` — `{ phase, feature, status, checks, at }`.
- `.sdd/state/HALT` — only on failure.

## Checks

| Phase | Passes when |
|---|---|
| `post-specifier` | `spec.md` exists; required headings are present and non-empty; no `<...>` placeholders; task count <= 8 |
| `post-planner` | `plan.md` exists; at least two atomic tasks; every task references a path |
| `post-implementer` | the diff is non-empty; every changed file exists and is inside `sourceRoots` or a declared `gatekeeper.allowedChangePaths` entry |
| `post-test-runner` | `.sdd/state/gate/<feature>/tests.json` exists; at least one run; all exit codes are 0 |
| `post-reviewer` | `.sdd/state/gate/<feature>/review.json` has `verdict: PASS` and the message includes `findings:` or `evidence:` |
| `post-archiver` | archive file exists; `.approved` marker exists; an authoritative memory entry has `feature` equal to the archived feature |

## Run manually

```bash
node .sdd/runtime/cli.mjs gate post-implementer <feature>
```

Output is a compact JSON verdict on stdout. Exit code 0 means PASS; 1 means FAIL.

## HALT contract

```json
{
  "code": "GATE_POST_IMPLEMENTER",
  "phase": "post-implementer",
  "feature": "payments",
  "reason": "changed file outside the implementation scope: scripts/deploy.sh",
  "advice": "revert the out-of-scope file or add it to gatekeeper.allowedChangePaths",
  "at": "2026-12-06T00:00:00.000Z"
}
```

The orchestrator must stop on HALT. A passing re-run of the same phase clears it.

## Rules

- The Gatekeeper never edits the artifact it validates.
- A missing artifact is a failure, not a warning.
- A red test run is a failure even if the implementer claims otherwise.
- In `auto` mode the Gatekeeper is autonomous but not silent: failure writes HALT and surfaces the diagnostic.
