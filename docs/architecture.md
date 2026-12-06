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

The policy is the only place where an agent's read/write/shell/delegation/memory limits are declared. The runtime is the only place where a decision is made. The adapters translate an engine event into a runtime call and translate the decision back into the engine's format.

Adding an engine means writing a new adapter, not a new permission matrix.

## Canonical assets

`harness/agents/<id>.md` contains only the system prompt body. The renderer adds engine-specific frontmatter from the policy:

- Claude Code: `name`, `description`, `tools`, `model`, `skills`.
- OpenCode: `description`, `mode`, `steps`, `permissions`.

`harness/commands/<name>.md` declares `agent`, `skill`, `usage` and the prompt template. The renderer binds the command to the engine's command mechanism:

- Claude Code: `context: fork`, `agent: <id>`, `disable-model-invocation: true`, `background: false`.
- OpenCode: `agent: <id>`, `subagent: true|false`.

`harness/skills/<id>/SKILL.md` is copied unchanged; it already follows the portable `SKILL.md` contract.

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

For OpenCode, the orchestrator is a `primary` agent and commands run in the current session (`subagent: false`); the phase agents run as child sessions (`subagent: true`).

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
