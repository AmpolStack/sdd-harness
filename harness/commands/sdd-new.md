---
name: sdd-new
description: Start a full SDD flow for a feature.
agent: orchestrator-dev
skill: sdd-orchestrate
usage: <feature> [--mode auto|interactive|step]
---

Start a full SDD flow for: $ARGUMENTS

Act as `orchestrator-dev`. Load the `sdd-orchestrate` skill. Read the execution mode from `.sdd/state/session.json`, or ask once and persist it with `node .sdd/runtime/cli.mjs mode set <mode>`. Then begin the spec phase by delegating to `sdd-specifier` with the feature scope. Do not write files yourself.
