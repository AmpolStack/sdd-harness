# Using sdd-harness from navori-x

Short answer: **import it as an external source.** This repository is not a
navori plugin, and it should not pretend to be one.

Navori's plugin layer wraps an **external tool** — a binary or an MCP server.
Its manifest is built around `externalTool`, installation, permissions and
hooks for that tool. `sdd-harness` is a policy, a deterministic runtime and a
set of provider assets; there is no external binary to install. Navori's own
`docs/EXTENDING.md` says it directly: *"If what you want to add has no tool to
install, that is good news: it is probably a skill or a managed block."* That
is this repository's layer.

## Self-hosted provider roots

The repository commits the assets navori discovers, generated from the
canonical source:

```text
harness/{agents,skills,commands}   canonical source
        |
        +-- .claude/{agents,skills,commands}
        +-- .opencode/{agents,skills,commands}
```

Regenerate and verify them with:

```bash
npm run render:self     # write changed files
npm run check:self      # fail on drift (also part of doctor, RQ12)
```

`.claude/settings.json`, `.claude/hooks/` and the OpenCode plugin are **not**
part of the mirror. Navori does not register imported hooks, and deterministic
enforcement comes from `sdd-harness init`, not from the asset import.

## Import into a navori-managed repository

```bash
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

For a local checkout, use a `file://` URL. Navori clones the source at a pinned
commit, so commit the generated roots before importing:

```bash
navx add source file:///absolute/path/to/sdd-harness --yes --engine claude
```

Verified on 2026-12-06 with navori 0.13.2 against a committed snapshot of this
repository:

```text
Source: 9 skills, 7 agents, 10 commands, 0 hooks, 0 MCP
Imported: 26 files
```

The imported agents, commands and skills pass:

```bash
claude plugin validate .claude/agents
claude plugin validate .claude/commands
claude plugin validate .claude/skills
# Validation passed
```

Navori wraps each skill in its managed block and preserves the portable
frontmatter (`name`, `description`, `metadata`). The pinned `ref` makes the
import reproducible.

### What the import gives you

- The 9 SDD skills in `.claude/skills/`.
- The 7 agents in `.claude/agents/`.
- The 10 commands in `.claude/commands/`.
- Navori's managed-block lifecycle and pinned source ref.

### What it does not give you

- **No hooks.** `navx add source` can copy hook scripts only from
  `.claude/hooks`, `.codex/hooks` or `.pi/navori/hooks`, and it does not
  register them. Our hook imports `.sdd/runtime`, so a bare copy would not run.
- **No OpenCode plugin.** Navori's OpenCode renderer emits agents, skills and
  commands; it has no hook/plugin output.
- **No policy engine.** The prompts alone are advisory. Without the `guard-*`
  hooks, write scope, the bash allowlist, delegation, memory confidence and
  spec immutability are not enforced.
- **No Gatekeeper or HALT.** Navori has no equivalent phase runtime.

For the full harness, install it in the target repository:

```bash
node bin/sdd-harness.mjs init --target /path/to/repo --engine claude
# or opencode, or both
```

The two methods coexist: navori imports and manages the assets; the installer
adds `.sdd/`, the hook layer and (for OpenCode) the plugin. If
`navori render --apply` rewrites `.claude/settings.json`, re-run
`sdd-harness init --engine claude` and `doctor`. The harness never edits
navori's managed blocks.

## Why not a first-class navori plugin?

The manifest gaps are real — `PluginManifestSchema` has `skills[]`, `hooks[]`,
`scripts[]` and `settingsFragment`, but no `agents[]` or `commands[]`, and the
OpenCode renderer has no hook/plugin output. Adding those fields would make the
import smoother, but it would not make this repository a plugin by navori's
criterion. A plugin wraps an external tool; a doctrine-only SDD flow does not
qualify.

The correct layers are:

| Need | Layer |
|---|---|
| The SDD assets and commands | External source (today) |
| Team-specific adaptations | Project-local skill, user section or local preset |
| A rule that is true for every repository | Navori core, through a spec |
| First-class hook registration and policy rendering | A navori feature, if it is ever justified |

If the runtime needs first-class support, the change belongs in navori: hook
registration for imported sources and a neutral policy renderer. It does not
belong in a plugin manifest that exists only to smuggle agents and commands
through the tool path.

## Recommendation

- **Today:** import the assets with `navx add source`; install the harness with
  `sdd-harness init` when you need deterministic enforcement.
- **Next:** if a rule proves universal, contribute it to navori core through a
  spec. If it is stack- or team-specific, keep it in a local skill or preset.
- **Do not** add a `plugin.json` to this repository. There is no external tool
  to wrap, and the plugin layer would misrepresent what the harness is.
