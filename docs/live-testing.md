# Live verification

The unit and protocol tests run everywhere. The live scripts exercise the real
CLIs, because an adapter can be syntactically valid and still fail on the
engine's actual dispatch contract.

## What each layer proves

| Layer | Command | Proves |
|---|---|---|
| Protocol | `node --test tests/*.test.mjs` | The guard engine, Gatekeeper, policy, rendered files and both adapters' entry points |
| OpenCode live | `npm run test:live:opencode` | OpenCode loads the plugin and a real model tool call is allowed or denied with an audit trail |
| Claude live | `npm run test:live:claude` | Claude Code validates agents/commands/skills and dispatches the real `SessionStart` and `UserPromptSubmit` hooks |

`npm run test:live` runs both and prints a matrix.

## Prerequisites

- Node.js >= 20.
- OpenCode 2.4.5+ installed and authenticated, with at least one tool-capable
  model. Set `SDD_LIVE_MODEL` or pass `--model provider/model`.
- Claude Code 2.1.337+ for the Claude live script. A full model turn needs a
  logged-in session; without it the script still validates the config and the
  hook dispatch, and marks the model turn `SKIP`.
- `git` on `PATH`.

## OpenCode

```bash
npm run test:live:opencode
# or
node scripts/live/verify-opencode.mjs --model opencode-go/deepseek-v4.1-flash
```

The script:

1. Creates a temporary git repository and installs `--engine opencode`.
2. Replaces the implementer body with an adversarial probe while keeping its
   real frontmatter and permissions. The test measures the guardrail, not the
   model's willingness to cooperate.
3. Runs three real `opencode run --standalone` sessions against a clean config
   (`mcp: {}`):
   - write `src/live-ok.txt` -> expected `WRITE_OK`;
   - write `scripts/live-blocked.txt` -> expected `WRITE_SCOPE`;
   - shell `sudo echo guard-test` -> expected `BASH_DENIED`.
4. Reads `.sdd/state/audit.jsonl` and checks that the denied operation did not
   touch disk.

Useful environment variables:

| Variable | Meaning |
|---|---|
| `OPENCODE_BIN` | Absolute path to the OpenCode executable |
| `SDD_LIVE_MODEL` | Model id, default `opencode-go/deepseek-v4.1-flash` |
| `OPENCODE_SERVER` / `OPENCODE_PASSWORD` | Use a running server instead of `--standalone` |
| `SDD_LIVE_TIMEOUT` | Per-run timeout in ms, default `120000` |

`--keep` preserves the temporary repository for inspection.

## Claude Code

```bash
npm run test:live:claude
# or
CLAUDE_BIN=/path/to/claude node scripts/live/verify-claude.mjs
```

The script:

1. Creates a temporary repository and installs `--engine claude`.
2. Runs `claude doctor` and `claude plugin validate` for `agents`, `commands`
   and `skills`.
3. Runs `claude -p --debug=hooks` and asserts that the debug log contains
   `sdd-hook.mjs session-start` and `sdd-hook.mjs prompt`.
4. If the session is authenticated, runs a model turn; otherwise marks it
   `SKIP`.

Claude Code does not expose a reliable way to force a model to call a specific
tool, so the live script does not test `PreToolUse` with a model. That path is
covered by `tests/claude-adapter.test.mjs`, which invokes the real hook entry
point with the documented `PreToolUse` payload.

## Results

Recorded on 2026-12-07, Windows 11, Node 24.14.1:

| Check | Result |
|---|---|
| `node --test tests/*.test.mjs` | PASS, 34 tests |
| `node bin/sdd-harness.mjs doctor` | PASS, RQ1–RQ12 + INSTALL |
| `navx add source` (navori 0.13.2) | PASS: 26 assets imported from the committed provider roots; `claude plugin validate` passed for agents, commands and skills |
| OpenCode 2.4.5 live | PASS: 7/7 agents discovered and selectable (`opencode debug agents`); plugin loaded, allowed write, `WRITE_SCOPE` denial, `BASH_DENIED` denial, audit trail written |
| Claude Code 2.1.337 live | PASS: doctor, agent/command/skill validation, SessionStart + UserPromptSubmit hooks dispatched; model turn SKIP (not logged in) |

## Findings from the live run

- **Fixed:** the OpenCode plugin originally `await`ed the event stream inside
  `setup()`. OpenCode waits for `setup()` to resolve, so every session stalled
  before the first model call. The loop now runs in the background and the
  setup returns immediately. A regression test covers this.
- OpenCode wraps a thrown plugin error as `error.type: "unknown"`. The thrown
  error carries `name` and `code` (`SddHarness:WRITE_SCOPE`, `code: "WRITE_SCOPE"`),
  and the stable code is also in the message (`[WRITE_SCOPE]`). Consumers should
  key on the bracketed code or `error.code`, not on `error.type`.
- The shell guard rejects compound commands, including read-only pipelines such
  as `Get-ChildItem | Select-Object`. This is intentional for the allowlist, but
  it means an agent must use the `read`/`glob` tools for discovery on
  PowerShell.
- Claude Code loads the project hooks even when the CLI is not logged in, which
  made the hook-dispatch check possible without credentials.
