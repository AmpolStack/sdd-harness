# sdd-harness

[Español](./README.md) · **English**

A deterministic **Spec-Driven Development (SDD)** harness for Claude Code and OpenCode.

The central rule: **permissions live in the harness, not in the prompt**. Every write, shell command, and delegation is checked by hooks or by the plugin before it runs. If the model tries to leave the scope, the tool does not execute.

```text
/sdd-new payments --mode auto
  -> orchestrator-dev -> sdd-specifier -> sdd-planner -> sdd-implementer
  -> sdd-test-runner -> sdd-reviewer -> sdd-archiver
```

## What it includes

| Component | Contents |
|---|---|
| **7 agents** | `orchestrator-dev`, `sdd-specifier`, `sdd-planner`, `sdd-implementer`, `sdd-test-runner`, `sdd-reviewer`, `sdd-archiver` |
| **9 skills** | `sdd-orchestrate`, `sdd-specify`, `sdd-plan`, `sdd-implement`, `sdd-test`, `sdd-review`, `sdd-archive`, `sdd-memory`, `sdd-gatekeeper` |
| **10 commands** | `/sdd-new`, `/sdd-continue`, `/sdd-plan`, `/sdd-apply`, `/sdd-test`, `/sdd-verify`, `/sdd-archive`, `/quick-propose`, `/quick-apply`, `/quick-archive` |
| **6 guardrails** | `write-scope`, `bash-allowlist`, `delegation-allowlist`, `no-write`, `memory-confidence`, `spec-immutability` |
| **Gatekeeper** | Validates each phase artifact and writes `.sdd/state/HALT` on failure |
| **Memory** | `provisional` for the implementer; `authoritative` only for the archiver |
| **Installer** | `init`, `doctor`, `mode`, `gate`, `uninstall` |
| **Per-engine assets** | Generated and committed `.claude/` and `.opencode/` roots |
| **Real verification** | Protocol tests + live scripts against the real CLIs |

## Requirements

- Node.js 20 or newer.
- Claude Code and/or OpenCode.

## Installation

The package is not published on npm yet. Clone the repository and install into the project where you will use the harness:

```bash
git clone https://github.com/AmpolStack/sdd-harness.git
cd sdd-harness

# Claude Code
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine claude

# OpenCode
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine opencode

# Both
node bin/sdd-harness.mjs init --target /path/to/your/repo --engine both

# Validate the installation
node bin/sdd-harness.mjs doctor --target /path/to/your/repo
```

The installer writes:

- `.sdd/`: installed policy, runtime, state, and memory.
- `.claude/` or `.opencode/`: agents, skills, and commands.
- Hooks or the plugin, depending on the engine.
- `.githooks/pre-commit` and a managed block in `.gitignore`.

Afterwards:

- **OpenCode**: restart the app or server.
- **Claude Code**: run `claude` once and accept the project hooks.

## Usage

### Full flow

```text
/sdd-new payments --mode interactive
/sdd-continue payments
/sdd-plan payments
/sdd-apply payments
/sdd-test payments
/sdd-verify payments
/sdd-archive payments
```

### Quick flow (brownfield)

```text
/quick-propose fix-invoice-total
/quick-apply fix-invoice-total
/quick-archive fix-invoice-total
```

### Commands

| Command | Agent | Flow |
|---|---|---|
| `/sdd-new <feature>` | `orchestrator-dev` | Full |
| `/sdd-continue <feature>` | `orchestrator-dev` | Full |
| `/sdd-plan <feature>` | `sdd-planner` | Direct entry |
| `/sdd-apply <feature>` | `sdd-implementer` | Full |
| `/sdd-test <feature>` | `sdd-test-runner` | Direct entry |
| `/sdd-verify <feature>` | `sdd-reviewer` | Full |
| `/sdd-archive <feature>` | `sdd-archiver` | Full |
| `/quick-propose <change>` | `sdd-specifier` | Quick |
| `/quick-apply <change>` | `sdd-implementer` | Quick |
| `/quick-archive <change>` | `sdd-archiver` | Quick |

### Modes

| Mode | Behavior |
|---|---|
| `auto` | All phases; the Gatekeeper validates each one and stops on failure. |
| `interactive` (default) | Summarizes each phase and waits for confirmation. |
| `step` | Runs only the phase of the invoked command. |

```bash
node .sdd/runtime/cli.mjs mode set auto
node .sdd/runtime/cli.mjs mode get
node .sdd/runtime/cli.mjs mode off
```

The mode is a convenience, **not** a bypass: hooks run identically.

## Agents and permissions

| Agent | Write | Shell | Memory |
|---|---|---|---|
| `orchestrator-dev` | none | read-only git probes | read |
| `sdd-specifier` | `specs/**` | none | read |
| `sdd-planner` | `plans/**` | none | read |
| `sdd-implementer` | configurable `src/**` | allowed test/build/lint | provisional |
| `sdd-test-runner` | none | allowed tests/coverage | none |
| `sdd-reviewer` | none | none | none |
| `sdd-archiver` | `specs/**` | none | authoritative |

Rules enforced by code:

- Delegation is an explicit allowlist; `*` is an error.
- `sdd-reviewer` and `sdd-test-runner` cannot write.
- Only `sdd-archiver` writes `confidence: authoritative`.
- An approved `spec.md` is immutable for everyone.
- Agents never write `.sdd/state/**` or `.sdd/runtime/**`.
- Destructive shell is denied even when no session is active.

## OpenCode: where agents live

The canonical location is:

```text
.opencode/agents/<id>.md
```

OpenCode 2.4.5 also accepts `.opencode/agent/<id>.md`, but we use the plural because that is what navori discovers.

Phase agents are generated with `mode: all`, and `orchestrator-dev` with `mode: primary`. This matters: **OpenCode's picker hides agents with `mode: subagent`**. `all` makes them selectable and still usable as subagents.

Verify that OpenCode sees them:

```bash
opencode debug agents
```

All 7 agents should appear. OpenCode resolves `.opencode` **from the session directory upward**, not inside nested repositories:

```text
Open OpenCode in navori-x/            -> it does not see sdd-harness/.opencode
Open OpenCode in sdd-harness/         -> it sees all 7 agents
Or run init --target in the real repo -> agents land in its .opencode
```

## Deterministic enforcement

| Guardrail | Hook | Effect |
|---|---|---|
| `write-scope` | `guard-write-scope` | Path must be inside the agent's scope |
| `bash-allowlist` | `guard-bash-allowlist` | Global denylist + per-agent allowlist |
| `delegation-allowlist` | `guard-task-delegation` | Target must be in the list |
| `no-write` | `guard-no-write` | Review roles cannot write |
| `memory-confidence` | `post-save-provenance` | Validates agent, confidence, and timestamp |
| `spec-immutability` | `guard-spec-immutability` | Approved spec is immutable, including pre-commit |

The Gatekeeper validates after each phase:

| Phase | Passes when |
|---|---|
| `post-specifier` | Complete spec/delta, no placeholders, <= 8 tasks |
| `post-planner` | Plan with atomic tasks and file references |
| `post-implementer` | Non-empty diff inside the scope |
| `post-test-runner` | Fresh evidence with every run at 0 |
| `post-reviewer` | `PASS` with evidence |
| `post-archiver` | Archive, `.approved`, and authoritative memory |

On failure it writes `.sdd/state/HALT`, and the next delegation is denied.

## Doctor and tests

```bash
node bin/sdd-harness.mjs doctor
node bin/sdd-harness.mjs doctor --assets
node bin/sdd-harness.mjs doctor --json

node --test tests/*.test.mjs
node scripts/live/run-all.mjs
```

`doctor` checks commands, permissions, delegation, guardrails with hooks, Gatekeeper/HALT, per-session mode, spec immutability, skill and agent contracts, self-hosted roots, and installed artifacts.

## Relationship to navori-x

This repository **is not a navori plugin**. A plugin wraps an external tool; there is no binary to install here.

The correct integration is an **external source**. Navori reads the committed assets:

```bash
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

Navori imports **9 skills, 7 agents, and 10 commands**. It does not register hooks or render the OpenCode plugin. For deterministic enforcement, run `sdd-harness init` in the target repository.

See [`docs/navori-integration.md`](./docs/navori-integration.md).

## design-harness (subpackage)

[`design-harness/`](./design-harness) is a self-contained harness for the
`design-specifier` agent: it extracts, normalizes, generates and lints a
`DESIGN.md`, and materializes the same agent for Claude Code and OpenCode. It
does not replace the SDD harness or register its hooks; it is an independent
package inside this repository.

```bash
cd design-harness
node bin/design-harness.mjs init --target /path/to/your/repo --engine both
node bin/design-harness.mjs doctor --target /path/to/your/repo
```

It only writes `DESIGN.md` and `design/**`, only runs the allowlisted
`npx brandmd`, `npx designlang` and `npx --package @google/design.md designmd`
commands, and refuses to publish `DESIGN.md` when lint reports errors.

## Layout

```text
sdd-harness/
├─ bin/sdd-harness.mjs           CLI
├─ harness/
│  ├─ policy.json                permissions, commands, guardrails, hooks
│  ├─ agents/                    canonical prompts
│  ├─ skills/                    procedures
│  ├─ commands/                  canonical commands
│  └─ runtime/                   zero-dependency deterministic engine
├─ .claude/                      generated and committed assets
├─ .opencode/                    generated and committed assets
├─ adapters/                     Claude hooks, OpenCode plugin, pre-commit
├─ scripts/                      render-self, live verification
├─ tests/                        node:test suites
└─ docs/                         architecture, permissions, adapters, testing
```

Assets are generated from `harness/`:

```bash
node scripts/render-self.mjs           # regenerate
node scripts/render-self.mjs --check   # detect drift; also covered by doctor
```

Today, **9 skills and 7 agents** follow navori-x's portable contract: triggers, “Not for”, `metadata.type`, word caps, scoped `Agent(...)`, `effort`, `maxWords`, and an admission justification.

## Limitations

- **Not a sandbox**: it guards agent tool calls and the pre-commit boundary, not code running outside the agent.
- The default source scope is `src/**`. Change it in `.sdd/policy.json` (`paths.sourceRoots`) and declare legitimate non-source changes in `gatekeeper.allowedChangePaths`.
- OpenCode integration targets the V2 plugin API (`ctx.tool.hook`).
- If another command regenerates `.claude/settings.json`, re-run `init --engine claude` and `doctor`.

## Development

```bash
npm run test
npm run doctor
npm run check
npm run render:self
npm run test:live
```

## License

MIT.
