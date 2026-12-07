# Arquitectura

## Una fuente, dos materializaciones

`design-harness` define el agente una sola vez:

```text
harness/
├─ policy.json
├─ agents/design-specifier.md      cuerpo Markdown, sin frontmatter
├─ skills/<id>/SKILL.md            estándar SKILL.md
└─ commands/<id>.md                frontmatter canónico
```

`harness/runtime/render.mjs` traduce esa definición a cada motor:

```text
Claude Code                         OpenCode
─────────────────────────────       ─────────────────────────────
tools: Read, Write, Edit, Bash      permissions:
disallowedTools: Agent, Task          - action: edit
model / effort / maxWords             - action: shell
skills: [...]                         - action: subagent
```

Las skills son idénticas en ambos motores porque ambos leen `SKILL.md`. Los
comandos comparten cuerpo y solo cambian el frontmatter de binding.

## Flujo de materialización

```text
harness/policy.json
        │
        ▼
scripts/render-self.mjs ──► .claude/{agents,skills,commands}
        │                └─► .opencode/{agents,skills,commands}
        │
        └─ design-harness init ──► target/
                                   ├─ .design-harness/{policy,runtime,state}
                                   ├─ .claude/{agents,skills,commands,hooks,settings.json}
                                   └─ .opencode/{agents,skills,commands,plugins,opencode.json}
```

Los roots self-hosted se versionan para que el repositorio sea una fuente
importable sin build. Hooks, settings y plugin se instalan solo con `init`,
porque dependen de rutas del proyecto destino.

## Capas de aplicación

| Capa | Claude Code | OpenCode |
|---|---|---|
| Declarativa | frontmatter `tools` / `disallowedTools` | frontmatter `permissions` |
| Dinámica | `design-hook.mjs` | `design-harness.js` |
| Código compartido | `guard.mjs` | `guard.mjs` |

Ambos adaptadores llaman a `evaluateToolCall` y `evaluateDelegation`. Un denial
incluye `code`, `reason` y `advice`; nunca depende de que el modelo obedezca.

## Publicación

El flujo separa borrador y publicado:

```text
design/DESIGN.draft.md   (design-extract)
        │
        ▼
designmd lint ...        (design-lint)
        │ errors == 0
        ▼
DESIGN.md                (publicado)
        │
        ▼
design/tokens.json       (design-generate)
design/tailwind.theme.json
design/variables.css
```

`design-lint` escribe `.design-harness/state/lint.json` con el comando, el exit
code y los conteos. Antes de un `Write` o `Edit` sobre `DESIGN.md`, el guard lee
ese archivo. Si `errors > 0`, devuelve `LINT_BLOCKED`. No hay un Gatekeeper de
fases: esta es la única condición de publicación.

## Diferencias entre motores

| Preocupación | Claude Code | OpenCode |
|---|---|---|
| Herramienta de delegación | `Agent` / `Task` | `task` / `subagent` |
| Nombres de escritura | `Write`, `Edit`, `MultiEdit` | `write`, `edit`, `patch` |
| Restricción de rutas | hook | frontmatter + plugin |
| Config | `.claude/settings.json` | `.opencode/opencode.json` |
| Descubrimiento | `.claude/agents` | `.opencode/agents` |
| Selector | agentes con frontmatter | oculta `mode: subagent`; se usa `all` |

## Reglas de diseño

1. Los permisos viven en la política y en código determinista, no solo en el
   prompt.
2. Cada guardrail declara un hook.
3. El agente no delega: es una hoja del árbol.
4. Solo escribe `DESIGN.md` y `design/**`.
5. Solo ejecuta la allowlist de shell.
6. `DESIGN.md` no se publica con errores de lint.
7. Las skills y los agentes siguen el contrato portable que verifica `doctor`.
