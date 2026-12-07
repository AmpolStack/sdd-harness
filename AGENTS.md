# AGENTS.md — sdd-harness

## What this repository is

A canonical SDD policy (`harness/`) plus two engine adapters (`adapters/claude`, `adapters/opencode`) and one deterministic runtime (`harness/runtime`). It is not a fork of navori and does not modify it.

## Invariants

1. Permissions live in `harness/policy.json` and in deterministic code, never only in a prompt.
2. Every guardrail declares a hook. A guardrail without a hook is a configuration error.
3. Delegation is an explicit allowlist. `*` is a validation error.
4. `sdd-reviewer` and `sdd-test-runner` never write.
5. Only `sdd-archiver` writes `confidence: authoritative`.
6. Approved `specs/<feature>/spec.md` is immutable for every agent, including the archiver.
7. Agents never write `.sdd/state/**` or `.sdd/runtime/**`.
8. The execution mode is a convenience layer, not a security bypass.
9. The Gatekeeper is autonomous but writes a HALT diagnostic on failure.
10. `doctor` must pass on the source tree and on a fresh installed target.
11. `.claude/` and `.opencode/` are generated from `harness/` and committed. Never hand-edit them; run `npm run render:self` and keep `doctor`/`npm run check:self` green.
12. Skill and agent assets follow the portable navori contract (trigger, "Not for", `metadata.type`, caps, scoped `Agent(...)`, admission test).

## Development

```bash
node --test tests/*.test.mjs
node bin/sdd-harness.mjs doctor
```

The provider roots are generated; regenerate or verify them before committing:

```bash
node scripts/render-self.mjs
node scripts/render-self.mjs --check
```

Live CLIs (requires OpenCode and/or Claude Code):

```bash
node scripts/live/verify-opencode.mjs
CLAUDE_BIN=/path/to/claude node scripts/live/verify-claude.mjs
```

Test the installer in a throwaway repository:

```bash
node bin/sdd-harness.mjs init --target /tmp/throwaway --engine both
node bin/sdd-harness.mjs doctor --target /tmp/throwaway
```

Navori import (no export step):

```bash
# The committed .claude/ and .opencode/ roots are the source navori reads.
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

Navori imports skills, agents and commands. It does not register the hook layer
or the OpenCode plugin; use `sdd-harness init` for deterministic enforcement.

## Adapter rules learned from the live run

OpenCode waits for a plugin's `setup()` to resolve before the first model call.
Never `await` the event stream inside `setup()`; start the subscription in the
background and return the cleanup function. A regression test covers this.

OpenCode's agent picker filters out `mode: subagent`. Phase agents render as
`mode: all` so they stay subagent-capable and selectable; only the orchestrator
renders as `mode: primary`. The live suite asserts discovery through
`opencode debug agents`.

## Style

- Runtime is zero-dependency Node ESM.
- Code and identifiers in English.
- No model call in a guard decision.
- A denial must include a stable `code`, a reason and an actionable route.
- Keep the policy and the docs in sync; `doctor` is the executable contract.

## Pull requests

- One concern per PR.
- Add or update a test for every guard behavior.
- Do not weaken a guard to make a test pass; fix the scope or the policy.
