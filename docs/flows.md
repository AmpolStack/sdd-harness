# Flows

## Full SDD

```mermaid
flowchart TD
    START[/"/sdd-new <feature>"/] --> MODE{Mode}
    MODE -->|auto| AUTO[Run every phase]
    MODE -->|interactive| INTER[Confirm each phase]
    MODE -->|step| STEP[One phase per command]

    AUTO --> SPEC
    INTER --> SPEC
    STEP --> SPEC

    SPEC[orchestrator-dev delegates to sdd-specifier] --> SPECGATE{Gatekeeper post-specifier}
    SPECGATE -->|PASS| PLAN[orchestrator-dev delegates to sdd-planner]
    SPECGATE -->|FAIL| HALT[HALT + diagnostic]

    PLAN --> PLANGATE{Gatekeeper post-planner}
    PLANGATE -->|PASS| IMPL[orchestrator-dev delegates to sdd-implementer]
    PLANGATE -->|FAIL| HALT

    IMPL --> IMPLGATE{Gatekeeper post-implementer}
    IMPLGATE -->|PASS| TEST[orchestrator-dev delegates to sdd-test-runner]
    IMPLGATE -->|FAIL| HALT

    TEST --> TESTGATE{Gatekeeper post-test-runner}
    TESTGATE -->|PASS| REVIEW[orchestrator-dev delegates to sdd-reviewer]
    TESTGATE -->|FAIL| HALT

    REVIEW --> VERDICT{VERDICT}
    VERDICT -->|FAIL| IMPL
    VERDICT -->|PASS| ARCHIVE[orchestrator-dev delegates to sdd-archiver]
    ARCHIVE --> ARCHIVEGATE{Gatekeeper post-archiver}
    ARCHIVEGATE -->|PASS| END([Done])
    ARCHIVEGATE -->|FAIL| HALT

    HALT --> END
```

## Quick SDD (brownfield)

```mermaid
flowchart LR
    A[/"/quick-propose <change>"/] --> B[sdd-specifier writes delta.md]
    B --> C[/"/quick-apply <change>"/]
    C --> D[sdd-implementer applies delta]
    D --> E[/"/quick-archive <change>"/]
    E --> F[sdd-archiver writes archive + authoritative memory]
```

No planner, no separate test-runner and no formal reviewer. The delta is the contract; the same hooks and Gatekeeper artifact checks apply.

## A tool call through the guards

```mermaid
sequenceDiagram
    participant A as Agent
    participant E as Engine
    participant H as Harness hook
    participant T as Tool

    A->>E: write(src/payments/charge.ts)
    E->>H: PreToolUse event + agent_type
    H->>H: resolve agent scope
    H->>H: protected paths? memory? no-write?
    H->>H: spec immutability? write scope?
    alt denied
        H-->>E: deny + code + reason
        E-->>A: structured error
    else allowed
        H-->>E: allow
        E->>T: execute
        T-->>E: result
        E->>H: PostToolUse
        H->>H: audit / provenance / test evidence
        E-->>A: result
    end
```

## Delegation with a scoped grant

```mermaid
sequenceDiagram
    participant O as orchestrator-dev
    participant H as Harness
    participant C as sdd-implementer child

    O->>H: Agent(subagent_type=sdd-implementer)
    H->>H: delegation allowlist
    H-->>O: allow
    H->>H: SubagentStart issues grant(scope=src/**)
    C->>H: Write(src/payments/charge.ts)
    H->>H: agent scope + grant intersection
    H-->>C: allow
    C->>H: Bash(rm -rf /)
    H-->>C: deny [BASH_DENIED]
```

The child never receives the orchestrator's authority. Its writes are checked against its own static scope and its grant.

## Gatekeeper failure

```text
post-implementer FAIL
  code: GATE_IMPL_SCOPE
  feature: payments
  reason: changed file outside the implementation scope: scripts/deploy.sh
  advice: revert the out-of-scope file or add it to gatekeeper.allowedChangePaths

.sdd/state/HALT written
  -> next Agent delegation denied with [GATE_IMPL_SCOPE]
  -> user fixes or reverts
  -> re-run the phase:
       node .sdd/runtime/cli.mjs gate post-implementer payments
  -> PASS clears HALT
```

The Gatekeeper is autonomous but not silent. In `auto` it does not ask between successful phases; on failure it halts and surfaces the diagnostic.

## Mode cache

```json
{
  "active": true,
  "mode": "auto",
  "feature": "payments",
  "flow": "full",
  "agent": "orchestrator-dev",
  "command": "sdd-new",
  "updatedAt": "..."
}
```

`/sdd-new payments --mode auto` writes it in the prompt hook. `/sdd-continue payments` reuses it. `/sdd-archive` clears `active` only when `post-archiver` passes. Starting a normal session sets `active: false`, so ordinary repository coding is not restricted by the harness.
