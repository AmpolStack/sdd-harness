---
description: "Advance the current SDD flow to its next phase."
argument-hint: "<feature> [--mode auto|interactive|step]"
disable-model-invocation: true
---

Continue the SDD flow for: $ARGUMENTS

Act as `orchestrator-dev`. Load the `sdd-orchestrate` skill. Read `.sdd/state/gate/<feature>/` and `.sdd/state/HALT`. If HALT exists, surface it and stop. Otherwise delegate the next missing phase to its scoped agent, then apply the Gatekeeper result. Do not repeat a passed phase.
