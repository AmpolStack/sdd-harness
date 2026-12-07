# sdd-harness

A deterministic Spec-Driven Development harness for **Claude Code** and **OpenCode**.

It ships commands, skills, agents, guardrails and hooks. The central rule is that **permissions live in the harness, not in the prompt**: every write, shell command and delegation is checked by deterministic code before the tool runs.

```text
/sdd-new payments --mode auto
  -> orchestrator-dev -> sdd-specifier -> sdd-planner -> sdd-implementer
  -> sdd-test-runner -> sdd-reviewer -> sdd-archiver
```

## Why this exists

An agent can ignore an instruction. It cannot ignore a `PreToolUse` hook or an engine permission rule.

| Artifact | What it is | Who invokes it | Permissions |
|---|---|---|---|
| Skill | Loadable procedure (`SKILL.md`) | The agent | Inherits the agent's |
| Command | `/name` entry point | The human or CI | Selects an agent and arguments |
| Guardrail | Declarative restriction | The harness | Blocks or allows |
| Hook | Deterministic script | The harness | Blocks or allows |
| Agent | Role with its own prompt and tools | User or orchestrator | Explicit tool/scope list |
| Subagent | Isolated instance | Orchestrator | Subset of the orchestrator's, never more |

## Engine adapters (the provider question)

**Yes, the artifacts are rendered per provider.** Claude Code and OpenCode do not share a hook contract or a configuration schema, so the repository keeps one canonical policy and two adapters:

```text
harness/policy.json          single source of truth for permissions
harness/agents|skills|commands
        |
        +-- adapters/claude    -> .claude/{agents,skills,commands,hooks,settings.json}
        +-- adapters/opencode  -> .opencode/{agents,skills,commands,plugins,opencode.json}
        +-- .sdd/runtime       -> shared deterministic engine (Node)
```

`init --engine claude|opencode|both` selects the adapter. Adding Codex, Grok or Antigravity later means adding an adapter; the policy and its invariants stay the same.

## Quick start

The package is not published on npm yet. Clone the repository and install into any repository:

```bash
git clone https://github.com/AmpolStack/sdd-harness.git
cd sdd-harness

# Claude Code only
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine claude

# OpenCode only
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine opencode

# Both engines
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine both

# Validate the installed harness
node bin/sdd-harness.mjs doctor --target /path/to/your/repo
```

The installer writes `.sdd/`, the selected engine artifacts, a git pre-commit guard and a managed `.gitignore` block. It merges into an existing `.claude/settings.json` and `.opencode/opencode.json(c)` instead of replacing them.

Then, in Claude Code or OpenCode:

```text
/sdd-new payments --mode interactive
/sdd-continue payments
/sdd-apply payments
/sdd-test payments
/sdd-verify payments
/sdd-archive payments
```

Brownfield flow:

```text
/quick-propose fix-invoice-total
/quick-apply fix-invoice-total
/quick-archive fix-invoice-total
```

## Commands

Each agent has at least one direct command (requirement RQ1).

| Command | Agent | Flow |
|---|---|---|
| `/sdd-new <feature>` | `orchestrator-dev` | Full SDD |
| `/sdd-continue <feature>` | `orchestrator-dev` | Full SDD |
| `/sdd-plan <feature>` | `sdd-planner` | Full SDD, direct entry |
| `/sdd-apply <feature>` | `sdd-implementer` | Full SDD |
| `/sdd-test <feature>` | `sdd-test-runner` | Full SDD, direct entry |
| `/sdd-verify <feature>` | `sdd-reviewer` | Full SDD |
| `/sdd-archive <feature>` | `sdd-archiver` | Full SDD |
| `/quick-propose <change>` | `sdd-specifier` | Quick SDD |
| `/quick-apply <change>` | `sdd-implementer` | Quick SDD |
| `/quick-archive <change>` | `sdd-archiver` | Quick SDD |

## Permission matrix

| Agent | Read | Write scope | Shell | Delegate | Memory |
|---|---|---|---|---|---|
| `orchestrator-dev` | yes | none | `git status`, `git diff --stat`, `git log --oneline` | explicit allowlist | read |
| `sdd-specifier` | yes | `specs/**` | none | none | read |
| `sdd-planner` | yes | `plans/**` | none | none | read |
| `sdd-implementer` | yes | `src/**` (configurable) | test/build/lint allowlist | none | provisional |
| `sdd-test-runner` | yes | none | test/coverage allowlist | none | none |
| `sdd-reviewer` | yes | none | none | none | none |
| `sdd-archiver` | yes | `specs/**` | none | none | authoritative |

Rules enforced by code:

- No agent may delegate outside its allowlist. `*` is a validation error.
- `sdd-reviewer` and `sdd-test-runner` have `write: false` by design.
- Only `sdd-archiver` writes `confidence: authoritative`.
- Approved `specs/<feature>/spec.md` files are immutable for every agent.
- `.sdd/state/**`, `.sdd/runtime/**` and `.git/**` are never writable by an agent.

## Guardrails and hooks

| Guardrail | Hook | Effect |
|---|---|---|
| `write-scope` | `guard-write-scope` | Path must be inside the agent's scope |
| `bash-allowlist` | `guard-bash-allowlist` | Destructive commands always denied; compound commands denied |
| `delegation-allowlist` | `guard-task-delegation` | Target must be in the orchestrator's list; `*` rejected |
| `no-write` | `guard-no-write` | Read-only roles cannot write |
| `memory-confidence` | `post-save-provenance` | `source_agent`, `confidence` and timestamp must match the agent |
| `spec-immutability` | `guard-spec-immutability` | Approved specs, checked by hook and git pre-commit |

Every guardrail declares a hook. A guardrail without a hook fails `doctor`.

## Execution modes

| Mode | Behavior |
|---|---|
| `auto` | All phases run; the Gatekeeper validates each one and halts on failure. |
| `interactive` (default) | A compact summary after each phase; accepts `YES`, `NO` or feedback. |
| `step` | Runs only the phase of the invoked command. |

The mode is cached in `.sdd/state/session.json`. It is a convenience layer, **not** a security bypass: hooks run identically in all three modes.

```bash
node .sdd/runtime/cli.mjs mode set auto
node .sdd/runtime/cli.mjs mode get
node .sdd/runtime/cli.mjs mode off   # leave the harness and restore normal repository permissions
```

## Gatekeeper and HALT

The Gatekeeper checks the artifact produced by each phase:

| Phase | Passes when |
|---|---|
| `post-specifier` | spec/delta exists, required sections are non-empty, no `<...>`, <= 8 tasks |
| `post-planner` | plan exists, >= 2 atomic tasks, every task references a file |
| `post-implementer` | non-empty diff; every changed file exists and is inside the source scope |
| `post-test-runner` | test evidence exists and every run exited 0 |
| `post-reviewer` | verdict is `PASS` |
| `post-archiver` | archive entry, `.approved` marker and authoritative memory exist |

On failure it writes `.sdd/state/HALT`. The next delegation is deterministically denied with the HALT diagnostic. A passing re-run of the same phase clears it.

```bash
node .sdd/runtime/cli.mjs gate post-implementer payments
```

## Memory governance

- `sdd-implementer`: `provisional` only.
- `sdd-archiver`: `authoritative` only.
- `orchestrator-dev`, `sdd-specifier`, `sdd-planner`: read only.
- `sdd-reviewer`, `sdd-test-runner`: none.

Entries live at `.sdd/memory/entries/*.json`. The pre-write hook validates the JSON schema and the confidence ceiling before the write; the post-write hook appends provenance to `.sdd/state/memory-audit.jsonl`. Superseded entries are marked, never deleted.

## Doctor

```bash
node bin/sdd-harness.mjs doctor
node bin/sdd-harness.mjs doctor --permissions
node bin/sdd-harness.mjs doctor --commands
node bin/sdd-harness.mjs doctor --hooks
node bin/sdd-harness.mjs doctor --guardrails
node bin/sdd-harness.mjs doctor --json
```

Checks map to the acceptance criteria:

| ID | Check |
|---|---|
| RQ1 | Every agent has at least one command |
| RQ2 | Review roles have `write: false` |
| RQ3 | Delegation has no wildcard |
| RQ4 | Every writer is covered by `guard-write-scope` |
| RQ5 | Every guardrail has a hook |
| RQ6 | Only `sdd-archiver` writes authoritative memory |
| RQ7 | Gatekeeper covers every phase and writes HALT |
| RQ8 | Mode is cached per session |
| RQ9 | Approved specs are immutable |

## Repository layout

```text
sdd-harness/
├─ bin/sdd-harness.mjs           CLI: init, doctor, mode, gate, uninstall
├─ harness/
│  ├─ policy.json                permissions, commands, guardrails, hooks
│  ├─ agents/                    canonical agent prompts
│  ├─ skills/                    procedures
│  ├─ commands/                  canonical commands
│  └─ runtime/                   shared deterministic engine (zero dependencies)
├─ adapters/
│  ├─ claude/hooks/sdd-hook.mjs  Claude Code hook entry point
│  ├─ opencode/plugins/          OpenCode V2 plugin (V1 server compatibility)
│  └─ git/pre-commit             engine-independent immutability guard
├─ scripts/
│  ├─ live/                      real CLI verification (OpenCode, Claude Code)
│  └─ export-navori.mjs          Navori-importable source tree
├─ tests/                        node:test suites
└─ docs/                         architecture, permissions, flows, adapters, live tests
```

## Live verification

The protocol tests run on every machine. The live scripts exercise the real
CLIs because an adapter can be valid on paper and still fail on the engine's
actual dispatch contract.

```bash
npm run test:live            # OpenCode + Claude Code
npm run test:live:opencode   # real model tool calls and audit trail
npm run test:live:claude     # real CLI validation and hook dispatch
```

Verified on 2026-12-07 (Windows 11, Node 24.14.1):

| Check | Result |
|---|---|
| OpenCode 2.4.5 | plugin loaded; allowed write, `WRITE_SCOPE` denial, `BASH_DENIED` denial, audit trail written |
| Claude Code 2.1.337 | doctor + agent/command/skill validation; `SessionStart` and `UserPromptSubmit` hooks dispatched; model turn skipped without login |

See [`docs/live-testing.md`](./docs/live-testing.md) for prerequisites and the
findings, including the OpenCode `setup()` bug the live run caught and fixed.

## Relationship to navori-x

The permission model and the artifact taxonomy are informed by [navori-x](https://github.com/AmpolStack/navori-x), but this repository is independent: it does not modify navori-x, import it, or require it at runtime.

navori-x renders engine-specific files from `engines` in `navori.config.json`. This harness does the same from `--engine`:

- `claude` -> `.claude/agents`, `.claude/skills`, `.claude/commands`, `.claude/hooks`, `.claude/settings.json`.
- `opencode` -> `.opencode/agents`, `.opencode/skills`, `.opencode/commands`, `.opencode/plugins`, `.opencode/opencode.json`.

One difference matters: navori-x's OpenCode renderer emits agents, skills and commands, but not hooks. Deterministic OpenCode enforcement therefore needs the plugin that ships here (`.opencode/plugins/sdd-harness.js`). That is why the provider choice changes the installed hook layer, not only the file paths.

If a target repository uses both tools, `navori render --apply` can regenerate `.claude/settings.json`. Re-run `sdd-harness init --engine claude` and `doctor` afterwards; the harness detects missing hooks. It never edits navori or its managed blocks.

For the verified `navx add source` path and the gaps for a first-class plugin, see [`docs/navori-integration.md`](./docs/navori-integration.md).

## Scope and limitations

- This is **not a sandbox**. It guards agent tool calls and the git pre-commit boundary. Code that runs outside the agent (a user's terminal, CI, a malicious dependency) is outside its reach.
- Claude Code phase commands run with `context: fork`; orchestrator commands run in the main session so they can ask the interactive question. In both cases the hook layer remains authoritative even when a fork inherits a broader tool pool.
- OpenCode integration targets the V2 plugin API (`ctx.tool.hook`). The V1 `server()` shape is included as a best-effort compatibility path.
- If `navori render --apply` regenerates `.claude/settings.json` in a repository that also uses [navori](https://github.com/AmpolStack/navori-x), re-run `sdd-harness init --engine claude` and verify with `doctor`. The harness does not modify navori.
- Default source scope is `src/**`. Change `paths.sourceRoots` in `.sdd/policy.json` for `apps/`, `packages/`, monorepos or a service-specific scope. Legitimate non-source changes (dependency manifests, lockfiles, migrations, CI, docs) are declared in `gatekeeper.allowedChangePaths`.
- The plan Gatekeeper accepts checkbox, bullet and numbered task formats; the minimum is `gatekeeper.minPlanTasks` (default 1).

## Development

```bash
npm test          # node:test, zero dependencies
npm run doctor    # validate the canonical policy and source layout
npm run check     # tests + doctor
```

## License

MIT.
