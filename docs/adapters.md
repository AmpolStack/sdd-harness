# Adapters

## Self-hosted provider roots

Both adapters share one renderer: `harness/runtime/mirror.mjs` turns `harness/`
into `.claude/{agents,commands,skills}` and `.opencode/{agents,commands,skills}`.
Those roots are committed, so the repository is its own importable source and
navori can read it without a build step. Hooks, settings and the OpenCode
plugin are install-time only and are never part of the mirror.

```bash
node scripts/render-self.mjs           # write changed files
node scripts/render-self.mjs --check   # drift check (doctor RQ12)
```

## Claude Code

### Files

| Canonical | Installed |
|---|---|
| `harness/agents/<id>.md` | `.claude/agents/<id>.md` |
| `harness/skills/<id>/SKILL.md` | `.claude/skills/<id>/SKILL.md` |
| `harness/commands/<name>.md` | `.claude/commands/<name>.md` |
| `adapters/claude/hooks/sdd-hook.mjs` | `.claude/hooks/sdd-hook.mjs` |
| `renderClaudeSettings()` | merged into `.claude/settings.json` |

### Agent frontmatter

```yaml
---
name: "orchestrator-dev"
description: "Use when ... Not for ..."
tools: Read, Glob, Grep, Bash, Agent(sdd-specifier, sdd-planner, sdd-implementer, sdd-test-runner, sdd-reviewer, sdd-archiver)
model: "opus"
effort: "xhigh"
maxWords: 500
skills:
  - sdd-orchestrate
  - sdd-gatekeeper
  - sdd-memory
---
```

`tools` omits `Write`, `Edit` and `Bash` for read-only roles, and delegation is
always scoped (`Agent(target, ...)`), never a bare `Agent`. This is the first
layer; `guard-no-write`, `guard-write-scope` and `guard-task-delegation` are the
deterministic layer. `effort` and `maxWords` follow navori-x's agent contract;
`doctor` RQ11 checks both the frontmatter and the policy's admission test.

### Command frontmatter

```yaml
---
description: "..."
argument-hint: "<feature> [task-id]"
disable-model-invocation: true
context: fork
agent: sdd-implementer
background: false
---
```

`context: fork` runs a phase command in a child context and `agent` selects the subagent type. Orchestrator commands (`/sdd-new`, `/sdd-continue`) deliberately omit the fork: they run in the main session so they can ask the interactive question, while the prompt hook activates `orchestrator-dev` in `.sdd/state/session.json` and the write guard denies main-session writes. A fork can inherit a broader tool pool; the hook layer still blocks a write outside the agent's scope.

### Hook events

| Event | Handler | Purpose |
|---|---|---|
| `PreToolUse` `Write|Edit|MultiEdit|NotebookEdit` | `pre-write` | scope, no-write, immutability, memory |
| `PreToolUse` `Bash|PowerShell` | `pre-bash` | denylist and allowlist |
| `PreToolUse` `Agent|Task` | `pre-delegation` | allowlist and HALT |
| `PostToolUse` `Write|Edit|...` | `post-write` | provenance audit |
| `PostToolUse` `Bash|PowerShell` | `post-bash` | test evidence |
| `PostToolUseFailure` `Bash|PowerShell` | `post-bash-fail` | red test evidence |
| `SubagentStart` | `subagent-start` | issue scoped grant |
| `SubagentStop` | `subagent-stop` | Gatekeeper for the finished phase |
| `UserPromptSubmit` | `prompt` | parse command, feature and `--mode` |
| `SessionStart` | `session-start` | ensure state, print banner |
| `SessionEnd` | `session-end` | deactivate the harness |

The hook receives `agent_id` and `agent_type` for subagent tool calls, which is how the runtime resolves the scoped policy.

### Fail behavior

- A deny prints `hookSpecificOutput.permissionDecision: "deny"` and exits 0.
- A hook crash exits 2, which blocks the tool call.
- The settings file is merged, not replaced: existing hooks and deny rules are preserved.

## OpenCode

### Files

| Canonical | Installed |
|---|---|
| `harness/agents/<id>.md` | `.opencode/agents/<id>.md` |
| `harness/skills/<id>/SKILL.md` | `.opencode/skills/<id>/SKILL.md` |
| `harness/commands/<name>.md` | `.opencode/commands/<name>.md` |
| `adapters/opencode/plugins/sdd-harness.js` | `.opencode/plugins/sdd-harness.js` |
| `renderOpencodeConfig()` | merged into `.opencode/opencode.json` |

### Agent permissions

```yaml
---
description: "..."
mode: all
steps: 80
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: edit
    resource: "src/**"
    effect: allow
  - action: edit
    resource: "specs/**/.approved"
    effect: deny
  - action: edit
    resource: "specs/**/archive/**"
    effect: deny
  - action: read
    resource: "*"
    effect: allow
  - action: skill
    resource: "*"
    effect: allow
  - action: shell
    resource: "*"
    effect: deny
  - action: shell
    resource: "npm test *"
    effect: allow
  - action: subagent
    resource: "*"
    effect: deny
---
```

OpenCode evaluates rules in order and the last match wins. Broad denies come first; scoped allows come after; ownership denies (`.approved`, `archive/`) come last for non-archivers.

Phase agents render with `mode: all`, not `mode: subagent`: every harness agent has a direct command, and OpenCode only exposes `primary` and `all` agents in the session picker. `all` keeps the agent usable through the subagent tool *and* selectable directly. Only `orchestrator-dev` renders as `mode: primary`, because it is the main SDD session.

Agent files live in `.opencode/agents/<id>.md`. OpenCode 2.4.5 accepts both `.opencode/agent/` and `.opencode/agents/`; the plural form is also what navori discovers, so it is the canonical location. Verify discovery with:

```bash
opencode debug agents
```

OpenCode resolves `.opencode` from the directory where the session runs **upward**. It does not look into nested repositories: if OpenCode is open at `navori-x/`, it will not read `navori-x/sdd-harness/.opencode`. Open `sdd-harness/` itself, or run `sdd-harness init --target` in the repository where OpenCode actually runs.

### Commands

```yaml
---
description: "..."
agent: sdd-implementer
subagent: true
---
```

`subagent: false` is used for `orchestrator-dev` commands so the primary agent runs in the current session. Subagent agents use `subagent: true`.

### Plugin hooks

The V2 plugin registers:

- `ctx.tool.hook("execute.before")` — write, shell and delegation guards; throws on deny.
- `ctx.tool.hook("execute.after")` — memory provenance and test evidence.
- `ctx.session.hook("prompt")` — parse `/sdd-*`, feature and `--mode`.
- `ctx.event.subscribe` on `session.idle` — record reviewer verdict and run the Gatekeeper for the finished agent.

`setup()` returns immediately; the event subscription runs in a background
task and is aborted by the cleanup function. Awaiting the event loop inside
`setup()` stalls OpenCode before the first model call — a bug caught by the
live suite and covered by a regression test.

OpenCode wraps a thrown plugin error as `error.type: "unknown"`. The plugin sets
`error.name = "SddHarness:<CODE>"`, `error.code = "<CODE>"` and keeps the
bracketed prefix in the message (`[WRITE_SCOPE]`, `[BASH_DENIED]`). Consumers
should key on `error.code` or that prefix, not on `error.type`.

The V1 `server()` object is also exported as a compatibility path.

### Known differences

| Concern | Claude Code | OpenCode |
|---|---|---|
| Agent identity in hooks | `agent_type` / `agent_id` | session agent via `ctx.session.get` |
| Delegation tool | `Agent` / `Task` | `task` / `subagent` |
| Write tool names | `Write`, `Edit`, `MultiEdit` | `write`, `edit`, `patch` |
| Static permission schema | `tools`, `permissions.deny` | `permissions` ordered rules |
| Hook failure | exit 2 or JSON deny | throw before execution |
| Command binding | `context: fork` + `agent` | `agent` + `subagent` |

Both adapters call the same `guard.evaluateToolCall`.

## Git (engine-independent)

`.githooks/pre-commit` runs `node .sdd/runtime/precommit.mjs`. It blocks:

- a staged approved `specs/<feature>/spec.md`;
- a staged `.sdd/state/**` file.

The installer enables it with `git config core.hooksPath .githooks` when the current value is empty or already `.githooks`. If another hooks path is configured, it warns instead of overwriting.

## Adding another engine

1. Add a renderer that emits the engine's agent/command/config format.
2. Add an adapter that translates the engine's pre-tool event into `evaluateToolCall`.
3. Add an installer branch.
4. Extend `doctor` with engine-specific artifact checks.

Do not fork the policy or the guard. If an engine cannot enforce a rule deterministically, the adapter must report it as a configuration error, not degrade the guardrail to advice.
