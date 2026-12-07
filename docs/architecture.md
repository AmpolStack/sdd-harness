# Architecture

## One policy, two adapters, one runtime

```text
                     harness/policy.json
                             |
          +------------------+------------------+
          |                                     |
    harness/assets                     harness/runtime
 (agents, skills, commands)       (guard, gatekeeper, state,
          |                         render, doctor, install)
          |                                     |
   +------+------+                       +------+------+
   |             |                       |             |
Claude        OpenCode                Claude        OpenCode
adapter        adapter                 hooks         plugin
   |             |                       |             |
.claude/      .opencode/              .sdd/         .sdd/
```

`.claude/` and `.opencode/` are rendered here and committed, so the same asset roots are both self-hosting and the source navori imports. Hooks, settings and the plugin are install-time only.

The policy is the only place where an agent's read/write/shell/delegation/memory limits are declared. The runtime is the only place where a decision is made. The adapters translate an engine event into a runtime call and translate the decision back into the engine's format.

Adding an engine means writing a new adapter, not a new permission matrix.

## Canonical assets

`harness/agents/<id>.md` contains only the system prompt body. The renderer adds engine-specific frontmatter from the policy:

- Claude Code: `name`, `description`, `tools` (including a scoped `Agent(...)`), `model`, `effort`, `maxWords`, `skills`.
- OpenCode: `description`, `mode`, `steps`, `permissions`.

`harness/commands/<name>.md` declares `agent`, `skill`, `usage` and the prompt template. The renderer binds the command to the engine's command mechanism:

- Claude Code: `context: fork`, `agent: <id>`, `disable-model-invocation: true`, `background: false`.
- OpenCode: `agent: <id>`, `subagent: true|false`.

`harness/skills/<id>/SKILL.md` is copied to both provider roots unchanged; it already follows the portable `SKILL.md` contract.

## Portable asset contracts

The asset rules follow navori-x's authoring contracts and are enforced twice: by `doctor` (RQ10, RQ11) and by the test suite.

| Asset | Contract |
|---|---|
| Skill | `name` equals the directory; `description` <= 500 chars with an activation trigger and a "Not for" boundary; `metadata.type` is `behavior` (<= 200 words), `reference` (<= 500) or `tool` (<= 300); a higher `maxWords` needs a comment reason; the body ends with a checklist and a re-run loop. |
| Agent | `name`, `description` (<= 340 chars, trigger + "Not for"), least-privilege `tools`, scoped `Agent(target, ...)` only, `model`, `effort`, `maxWords`; the policy declares an admission `guarantee`, `signal` and `retireWhen`. |

`harness/runtime/assets.mjs` holds the checks; `harness/runtime/mirror.mjs` renders `harness/` into `.claude/` and `.opencode/`. `doctor` RQ12 fails when the committed roots drift.

### Agent admission

Every agent states why it exists and when it should be retired. `doctor` rejects an agent that omits any field.

| Agent | Guarantee | Signal | Retire when |
|---|---|---|---|
| `orchestrator-dev` | quality | Every phase leaves a Gatekeeper artifact and no orchestrator write reaches the diff. | A single main-thread flow keeps the same gate pass rate with fewer tokens over 30 days. |
| `sdd-specifier` | quality | Every spec passes post-specifier without placeholders and a human can run its acceptance script. | The orchestrator drafts specs that pass the same gate without a cold start over 30 days. |
| `sdd-planner` | quality | Every plan passes post-planner and maps each task to an acceptance step. | The orchestrator produces plans that pass the same gate without a cold start over 30 days. |
| `sdd-implementer` | quality | Every change stays inside the task scope and ships a fresh executable check. | Inline implementation keeps the same scope-violation and test-pass rates over 30 days. |
| `sdd-test-runner` | quality | Every test run is recorded with its command and exit code; no writer touches the test. | Implementer-run evidence keeps the same false-pass rate over 30 days. |
| `sdd-reviewer` | quality | Every verdict cites `file:line` evidence and the post-reviewer gate rejects a bare PASS. | The orchestrator's self-review keeps the same escaped-defect rate over 30 days. |
| `sdd-archiver` | quality | Every archive has a PASS gate, an `.approved` marker and one matching authoritative entry. | The orchestrator archives with the same provenance pass rate over 30 days. |

## Deterministic decision path

```text
engine event
  -> adapter normalizes { agentId, toolName, toolInput, session }
  -> guard.evaluateToolCall
       -> write: protected paths -> memory -> no-write -> spec immutability
                 -> approval/archive ownership -> write scope
       -> shell: denylist -> metacharacters -> segment allowlist
       -> delegation: wildcard -> target allowlist
  -> allow: engine continues
  -> deny: structured code + reason + advice
```

The guard is a pure function over the policy plus repository state. It has no model calls and no network access.

## State

All runtime state is under `.sdd/`:

| Path | Owner | Purpose |
|---|---|---|
| `.sdd/policy.json` | installer | Installed copy of the canonical policy |
| `.sdd/runtime/` | installer | Shared engine, copied into the target |
| `.sdd/state/session.json` | hooks | Mode, active feature and active agent |
| `.sdd/state/session.*` | hooks | Execution mode cache |
| `.sdd/state/grants.json` | hooks | Delegation grants (audit and scope) |
| `.sdd/state/gate/<feature>/<phase>.json` | Gatekeeper | Phase result |
| `.sdd/state/HALT` | Gatekeeper | Blocking diagnostic |
| `.sdd/state/immutable.json` | archiver/CLI | Optional immutable registry |
| `.sdd/state/audit.jsonl` | hooks | Every guard decision |
| `.sdd/memory/entries/*.json` | implementer/archiver | Durable memory |
| `.sdd/handoffs/` | agents | Ephemeral handoffs (gitignored) |

State is never writable by an agent. The `guard` rejects `.sdd/state/**` and `.sdd/runtime/**` before evaluating any scope.

## Why the orchestrator is a fork

Claude Code subagents can spawn nested subagents up to three layers, so `orchestrator-dev` can delegate from a forked command context. A fork may inherit a broader tool pool than its agent definition; that is acceptable because the hook layer, not the tool list, is authoritative.

For OpenCode, the orchestrator renders as `mode: primary` and phase agents as `mode: all` so they are both picker-selectable and subagent-capable. Phase commands use `subagent: true`, so `/sdd-*` still runs the phase in a child session; `orchestrator-dev` commands run in the current session.

## Fail-closed boundaries

- A hook that throws in Claude Code exits 2, which blocks the tool call.
- The OpenCode plugin throws before execution; the engine permission rules remain the second layer.
- The git pre-commit guard is independent of both engines and blocks an approved spec from being committed.
- `doctor` fails if a guardrail has no hook, a writer has no scope hook, or a wildcard delegation appears.

## Non-goals

- A sandbox for arbitrary code.
- A transport or provider integration layer.
- A replacement for the engine's own permission system.
- A memory database; memory is a file policy with provenance.
