# Navori integration

Short answer: **yes, at two levels.**

1. **As an external source, without changing navori-x.** Verified: `navx add
   source` imports the agents, skills and commands. It does **not** import the
   hook layer or the OpenCode plugin, so deterministic enforcement still
   requires `sdd-harness init`.
2. **As a first-class navori-x plugin/preset.** Possible, but it needs changes
   in navori-x: the plugin manifest has no `agents[]`/`commands[]` and the
   OpenCode renderer has no hook/plugin output.

## Option 1 — external source (works today)

Generate the import layout:

```bash
npm run export:navori
# -> dist/navori
```

The export contains:

```text
dist/navori/
├─ agents/<id>.md              # 7 agents
├─ .claude/commands/<id>.md    # 10 commands
└─ skills/<id>/SKILL.md        # 9 skills
```

Then, in a Navori-managed repository:

```bash
navx add source file:///absolute/path/to/sdd-harness/dist/navori --yes --engine claude
```

Verified on 2026-12-07 with the local `navori` build:

```text
Catalog: 9 skill(s), 7 agent(s), 10 command(s), 0 hook(s), 0 MCP
Source registered and imported: 26 file(s)
```

The imported agents, commands and skills also pass `claude plugin validate`.

### What this gives you

- The 7 SDD agents in `.claude/agents/`.
- The 10 commands in `.claude/commands/`.
- The 9 skills in `.claude/skills/`.
- Navori's managed-block wrapping and pinned `ref`.

### What it does not give you

- **No hooks.** `navx add source` detects hooks only under `.claude/hooks`,
  `.codex/hooks` or `.pi/navori/hooks`, and even then it copies them without
  registering them (`docs/navx-guide.md:325-337`). Our hook imports
  `.sdd/runtime`, so a bare copy would not run.
- **No OpenCode plugin.** Navori's OpenCode renderer emits agents, skills and
  commands only; it has no hook or plugin output (`crates/navori-core/src/render/opencode.rs:1-17`).
- **No policy engine.** The agent prompts alone are advisory. Without
  `guard-*` hooks, the write scope, bash allowlist, delegation allowlist,
  memory confidence and immutability are not enforced.

For the full harness, use the installer in the target repository:

```bash
node bin/sdd-harness.mjs init --target /path/to/repo --engine claude
# or opencode, or both
```

The two installation methods can coexist: Navori imports the assets; the
installer adds `.sdd/`, the hook layer and (for OpenCode) the plugin.

## Option 2 — first-class plugin/preset in navori-x

This is the clean long-term path, but it is a navori-x feature, not a
configuration change.

### Gaps in the current navori-x contracts

| Need | Current state | Change required |
|---|---|---|
| Plugin declares new agents | `PluginManifestSchema` has `skills[]`, `hooks[]`, `scripts[]`, `settingsFragment`, but no `agents[]` (`packages/cli/src/lib/config/plugins.ts:311-335`) | Add `agents[]` and render them per engine |
| Plugin declares commands | No `commands[]` in the manifest | Add `commands[]` and a command renderer |
| OpenCode hooks | `opencode.rs` plans only agents, skills and commands (`crates/navori-core/src/render/opencode.rs:1-17`) | Add `.opencode/plugins/*` and an OpenCode hook/permission renderer |
| OpenCode permissions | Agent frontmatter has `permissions` (navori already emits some) | Extend to path-scoped write/shell/subagent rules from a declarative policy |
| Cross-engine guardrail policy | Permissions are Claude-centric (`tools`, `settingsFragment`) | A neutral policy file plus per-engine renderers |
| Gatekeeper/HALT | No equivalent | A harness state directory and phase checks, or keep it in the plugin's own runtime |
| Doctor checks | Plugin invariants only | Add permission/allowlist/wildcard checks |

### Recommended shape

A new navori-x plugin `sdd-harness` with:

```json
{
  "id": "sdd-harness",
  "name": "SDD harness",
  "version": "0.1.0",
  "agents": [
    { "id": "sdd-implementer", "file": "agents/sdd-implementer.md", "write": ["src/**"], "bash": ["test", "build", "lint"] }
  ],
  "commands": [
    { "id": "sdd-apply", "file": "commands/sdd-apply.md", "agent": "sdd-implementer" }
  ],
  "skills": [
    { "id": "sdd-implement", "file": "skills/sdd-implement/SKILL.md" }
  ],
  "hooks": [
    { "event": "PreToolUse", "matcher": "Write|Edit", "command": "node .sdd/runtime/hook.mjs pre-write" }
  ],
  "settingsFragment": {
    "permissions": { "deny": ["Bash(rm -rf *)"] }
  }
}
```

This requires extending the manifest schema and both renderers, plus golden
tests for Claude and OpenCode. It also needs a spec under `specs/` because it
changes what navori writes into a user's repository and how permissions are
rendered.

### Why not just add assets to navori-x core?

Core is for doctrine that is true for every repository and engine. This harness
has a runtime, a state directory, hooks and engine-specific policy. It belongs
in a plugin (a wrapper for a capability with its own lifecycle), not in core.
The navori-x `docs/EXTENDING.md` decision table points the same way: a plugin
is the right layer for something with its own scripts and hooks.

## Recommendation

- **Today:** use Option 1 for the assets and the installer for enforcement.
- **Next:** if you want first-class support, open a navori-x spec for a plugin
  manifest with `agents[]`, `commands[]` and OpenCode hook/plugin output. The
  `sdd-harness` repo can then become the plugin package, with the canonical
  policy as its source of truth.
