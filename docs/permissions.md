# Permissions

## Matrix

| Agent | Mode | Read | Write | Shell | Delegate | Memory |
|---|---|---|---|---|---|---|
| `orchestrator-dev` | primary | yes | none | git probes | explicit list | read |
| `sdd-specifier` | subagent | yes | `specs/**` | none | none | read |
| `sdd-planner` | subagent | yes | `plans/**` | none | none | read |
| `sdd-implementer` | subagent | yes | `src/**` + provisional memory | test/build/lint | none | provisional |
| `sdd-test-runner` | subagent | yes | none | test/coverage | none | none |
| `sdd-reviewer` | subagent | yes | none | none | none | none |
| `sdd-archiver` | subagent | yes | `specs/**` + authoritative memory | none | none | authoritative |

## Effective agent

An agent's permission set is resolved from three inputs, in order:

1. The engine's `agent_type` / session agent.
2. The cached session agent at `.sdd/state/session.json`, only when the session is active.
3. No agent: normal repository permissions apply, except the global destructive-command denylist.

A harness agent with no policy entry is denied (fail closed). A non-harness agent in an inactive session is not restricted by this harness.

## Write evaluation order

1. Path escapes the repository -> deny.
2. Path is `.sdd/state`, `.sdd/runtime`, `.sdd/policy.json`, `.sdd/manifest.json` or `.git` -> deny.
3. Memory path -> validate JSON schema, `source_agent`, confidence ceiling, status.
4. Agent has `write: []` -> deny `NO_WRITE`.
5. Approved `specs/<feature>/spec.md` -> deny `SPEC_IMMUTABLE`.
6. `.approved` marker by anyone except `sdd-archiver` -> deny.
7. `archive/` entry by anyone except `sdd-archiver` -> deny.
8. Path outside the declared write scope -> deny `WRITE_SCOPE`.

Approved specs are immutable for **every** agent, including the archiver. The archiver writes a new archive entry and freezes the spec; it never edits the approved spec.

## Shell evaluation order

1. Global denylist: `rm -rf`, `sudo`, `mkfs`, `dd if=`, `chmod -R`, force-push, hard reset, `git clean -f`, shutdown, and similar.
2. Compound commands (`&&`, `||`, `;`, pipes, redirects, backticks, `$()`) -> deny.
3. Each segment must match an allowlist prefix for that agent.
4. No allowlist -> deny `BASH_NO_SHELL`.

The denylist is checked even when no SDD session is active. This makes `rm -rf` fail in a hook-installed repository regardless of mode.

## Delegation

- Only `orchestrator-dev` delegates SDD phases.
- The target must be in `agents["orchestrator-dev"].delegate`.
- `*` is rejected as a policy error and as a runtime target.
- A phase agent that tries to delegate to another phase is denied.

The runtime also issues a grant at `SubagentStart` with the child's static scope. The guard intersects the grant with the agent's static write scope, so a grant can be narrower but never wider. The static policy remains the hard ceiling.

## Memory ceilings

| Agent | Maximum confidence |
|---|---|
| `sdd-archiver` | `authoritative` |
| `sdd-implementer` | `provisional` |
| `orchestrator-dev` | read |
| `sdd-specifier` | read |
| `sdd-planner` | read |
| `sdd-reviewer` | none |
| `sdd-test-runner` | none |

The pre-write hook validates the complete JSON entry. The post-write hook records `source_agent`, `confidence`, `status` and path in the audit log.

## Gatekeeper implementation scope

`post-implementer` validates the actual git diff. It accepts:

1. `paths.sourceRoots` (default `src/**`);
2. `gatekeeper.allowedChangePaths` for legitimate non-source changes such as
   dependency manifests, lockfiles, migrations, CI and docs;
3. provisional memory entries under `.sdd/memory/entries/**`.

Everything else fails with `GATE_IMPL_SCOPE`. Paths under `gatekeeper.ignoredChangePaths`
(`specs/**`, `plans/**`, `.sdd/**`, engine folders, `.gitignore`) are not part of
the implementation diff. Add a path to `allowedChangePaths` only when the plan
explicitly includes it.

`allowedChangePaths` is review tolerance, **not** a write grant. If the
implementer must create the file, also add the path to that agent's `write`
scope in the policy. The Gatekeeper and the write guard stay separate on
purpose.

## Configuration changes

The default source scope is `paths.sourceRoots: ["src/**"]`. For a monorepo:

```json
{
  "paths": {
    "sourceRoots": ["apps/web/**", "packages/ui/**", "src/**"]
  }
}
```

Keep scopes narrow. A broad `**` scope defeats the write-scope guardrail and fails the spirit of RQ4 even if `doctor` passes.

## What doctor checks

- `RQ2`: reviewer and test-runner have empty write arrays and are covered by `no-write`.
- `RQ3`: no `delegate: ["*"]`, no unknown targets.
- `RQ4`: every writer appears in `write-scope.appliesTo`; every memory writer appears in `memory-confidence.appliesTo`.
- `RQ5`: every guardrail has a hook with an event.
- `RQ6`: only the archiver is authoritative.
- `RQ9`: `spec-immutability` is a pre-write hook and the pre-commit guard exists.
