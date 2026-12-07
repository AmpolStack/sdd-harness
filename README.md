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
        +-- .claude            committed self-hosted assets (navori imports these)
        +-- .opencode          committed self-hosted assets
        +-- adapters/claude    -> hooks + settings.json at install time
        +-- adapters/opencode  -> plugin + opencode.json at install time
        +-- .sdd/runtime       -> shared deterministic engine (Node)
```

`init --engine claude|opencode|both` selects the adapter. Adding Codex, Grok or Antigravity later means adding an adapter; the policy and its invariants stay the same.

The asset roots under `.claude/` and `.opencode/` are generated from `harness/` and committed, so any repository (or navori) can consume them without a build step. `doctor` fails on drift:

```bash
npm run render:self   # regenerate
npm run check:self    # verify, also covered by doctor (RQ12)
```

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
| `post-planner` | plan exists, at least `gatekeeper.minPlanTasks` tasks (default 1), every task references a file |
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
node bin/sdd-harness.mjs doctor --assets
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
| RQ10 | Skills follow the portable asset contract |
| RQ11 | Agents declare frontmatter and an admission test |
| RQ12 | Self-hosted provider roots match the canonical source |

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
├─ .claude/                      generated, committed provider assets
├─ .opencode/                    generated, committed provider assets
├─ adapters/
│  ├─ claude/hooks/sdd-hook.mjs  Claude Code hook entry point
│  ├─ opencode/plugins/          OpenCode V2 plugin (V1 server compatibility)
│  └─ git/pre-commit             engine-independent immutability guard
├─ scripts/
│  ├─ live/                      real CLI verification (OpenCode, Claude Code)
│  └─ render-self.mjs            render/check the committed provider roots
├─ tests/                        node:test suites
└─ docs/                         architecture, permissions, flows, adapters, live tests
```

The asset contracts follow navori-x's authoring rules: every skill has an
activation trigger, a "Not for" boundary and `metadata.type` with a body cap;
every agent declares `model`, `effort`, `maxWords`, a scoped `Agent(...)`
delegation and an admission justification. `doctor` enforces both contracts.

## Relationship to navori-x

The permission model and the artifact taxonomy are informed by [navori-x](https://github.com/AmpolStack/navori-x), but this repository is independent: it does not modify navori-x or require it at runtime.

Navori's plugin layer wraps an external tool, so a doctrine-only SDD flow does not qualify as a plugin. The integration is an **external source**: navori reads the committed `.claude/` and `.opencode/` roots and imports skills, agents and commands.

```bash
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

Navori does not register imported hooks and renders no OpenCode plugin. Deterministic enforcement therefore comes from `sdd-harness init`, which adds `.sdd/`, the hook layer and the OpenCode plugin. The two methods coexist: navori manages the assets; the installer manages enforcement.

See [`docs/navori-integration.md`](./docs/navori-integration.md) for the verified import, the exact gaps, and why this is not a plugin.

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
| OpenCode 2.4.5 | 7/7 agents discovered and selectable; plugin loaded; allowed write, `WRITE_SCOPE` denial, `BASH_DENIED` denial, audit trail written |
| Claude Code 2.1.337 | doctor + agent/command/skill validation; `SessionStart` and `UserPromptSubmit` hooks dispatched; model turn skipped without login |
| Navori 0.13.2 | `navx add source` imported 26 assets (9 skills, 7 agents, 10 commands); imported assets pass `claude plugin validate` |

See [`docs/live-testing.md`](./docs/live-testing.md) for prerequisites and the
findings, including the OpenCode `setup()` bug the live run caught and fixed.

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
