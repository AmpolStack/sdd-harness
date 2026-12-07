# design-harness

Agente **`design-specifier`** para Claude Code y OpenCode. Extrae, normaliza,
genera y valida un `DESIGN.md` con el formato de [Google Labs design.md](https://www.npmjs.com/package/@google/design.md),
y materializa el mismo agente en las superficies nativas de cada motor.

La regla es la misma que en `sdd-harness`: **una sola definición canónica en
`harness/` y artefactos generados para cada motor**. Los permisos no viven en el
prompt: viven en el frontmatter y en hooks/plugin deterministas.

```text
/design-extract https://mi-producto.com
  -> design-specifier -> design-extract -> design/DESIGN.draft.md

/design-lint
  -> design-specifier -> design-lint -> DESIGN.md (solo con 0 errores)

/design-generate
  -> design-specifier -> design-generate -> design/tokens.json
                                          -> design/tailwind.theme.json
                                          -> design/variables.css
```

## Qué incluye

| Componente | Incluye |
|---|---|
| **1 agente** | `design-specifier` |
| **3 skills** | `design-extract`, `design-generate`, `design-lint` |
| **3 comandos** | `/design-extract`, `/design-generate`, `/design-lint` |
| **4 guardrails** | `write-scope`, `bash-allowlist`, `no-delegation`, `lint-before-publish` |
| **2 adaptadores** | Hook de Claude Code y plugin de OpenCode |
| **Materializador** | `init`, `doctor`, `render`, `uninstall` |
| **Assets por motor** | `.claude/` y `.opencode/` generados y versionados |
| **Plantilla** | `templates/DESIGN.md` con el esquema de tokens |

No hay Gatekeeper ni fases SDD: el alcance de este agente es el documento de
diseño y sus artefactos derivados. La única puerta es la de publicación
(`lint-before-publish`), que bloquea escribir `DESIGN.md` mientras el último
lint tenga errores.

## Requisitos

- Node.js 20 o superior.
- Claude Code y/o OpenCode.
- Acceso a `npx` para `@google/design.md`, `brandmd` y `designlang`.

## Instalación en un proyecto

```bash
# Claude Code
node bin/design-harness.mjs init --target /ruta/a/tu/repo --engine claude

# OpenCode
node bin/design-harness.mjs init --target /ruta/a/tu/repo --engine opencode

# Ambos motores
node bin/design-harness.mjs init --target /ruta/a/tu/repo --engine both

# Validar
node bin/design-harness.mjs doctor --target /ruta/a/tu/repo
```

El instalador escribe:

- `.design-harness/`: política, runtime, estado y manifiesto.
- `.claude/agents/design-specifier.md`, `.claude/skills/design-*/SKILL.md`,
  `.claude/commands/design-*.md`, `.claude/hooks/design-hook.mjs` y el bloque
  de hooks en `.claude/settings.json`.
- `.opencode/agents/design-specifier.md`, `.opencode/skills/design-*/SKILL.md`,
  `.opencode/commands/design-*.md`, `.opencode/plugins/design-harness.js` y las
  reglas en `.opencode/opencode.json`.
- `design/` y un bloque administrado en `.gitignore`.

Después:

- **Claude Code**: ejecuta `claude` una vez y acepta los hooks del proyecto.
- **OpenCode**: reinicia el servidor para que descubra el plugin y el agente.

## Uso

```text
/design-extract https://mi-producto.com
/design-extract figma-export.json
/design-lint
/design-generate
```

### Flujo recomendado

1. `/design-extract <fuente>` escribe `design/DESIGN.draft.md` y lista los gaps.
2. Revisa el borrador; corrige valores dudosos a mano.
3. `/design-lint` valida el borrador y, solo si hay 0 errores, lo publica como
   `DESIGN.md`.
4. `/design-generate` exporta los tokens y el tema desde el `DESIGN.md`
   publicado.

### Comandos

| Comando | Skill | Salida |
|---|---|---|
| `/design-extract <url\|figma\|DESIGN.md>` | `design-extract` | `design/DESIGN.draft.md` |
| `/design-lint [DESIGN.md]` | `design-lint` | `DESIGN.md` publicado o diagnóstico |
| `/design-generate [DESIGN.md]` | `design-generate` | `design/tokens.json`, `design/tailwind.theme.json`, `design/variables.css` |

## Superficies nativas

| Artefacto | Claude Code | OpenCode |
|---|---|---|
| Agente | `.claude/agents/design-specifier.md` | `.opencode/agents/design-specifier.md` |
| Skill | `.claude/skills/<id>/SKILL.md` | `.opencode/skills/<id>/SKILL.md` |
| Comando | `.claude/commands/<id>.md` | `.opencode/commands/<id>.md` |
| Hook | `.claude/settings.json` + `.claude/hooks/design-hook.mjs` | `.opencode/plugins/design-harness.js` |
| Config | `.claude/settings.json` | `.opencode/opencode.json` |

El **cuerpo** del agente y las skills son idénticos en ambos motores. Solo cambia
el frontmatter: `tools`/`disallowedTools` en Claude Code y `permissions`
ordenadas en OpenCode. El renderizador está en `harness/runtime/render.mjs`.

## Permisos que aplica el código

| Guardrail | Claude Code | OpenCode |
|---|---|---|
| `write-scope` | `PreToolUse` Write/Edit | `execute.before` + frontmatter |
| `bash-allowlist` | `PreToolUse` Bash/PowerShell | `execute.before` + frontmatter |
| `no-delegation` | `PreToolUse` Agent/Task | `execute.before` |
| `lint-before-publish` | `PreToolUse` Write + `PostToolUse` Bash | `execute.before` + `execute.after` |

El agente solo puede escribir `DESIGN.md` y `design/**`. Solo puede ejecutar:

```text
npx --package @google/design.md designmd ...
npx @google/design.md ...
npx brandmd ...
npx designlang ...
```

Una redirección (`>`) solo se acepta si el destino está dentro de `design/**` o
es `DESIGN.md`. No se permiten comandos encadenados (`&&`, `||`, `;`), pipes ni
interpolación.

## Doctor

```bash
node bin/design-harness.mjs doctor
node bin/design-harness.mjs doctor --target /ruta/a/tu/repo
node bin/design-harness.mjs doctor --json
```

Comprueba:

- `D1` política válida;
- `D2` comandos con agente y skill existentes;
- `D3` cada skill tiene al menos un comando;
- `D4` el scope de escritura es `DESIGN.md` + `design/**`;
- `D5` el agente no delega;
- `D6` la allowlist de shell cubre `brandmd` y `designmd`;
- `D7` skills y agentes cumplen el contrato portable;
- `D8` `.claude/` y `.opencode/` no tienen drift;
- `D9` los hooks declarados existen;
- `D10` los artefactos instalados están completos.

## Desarrollo

```bash
npm test
npm run render:self          # regenerar .claude/ y .opencode/
npm run check:self           # detectar drift
npm run doctor
```

Los roots `.claude/` y `.opencode/` se generan desde `harness/`. No los edites a
mano: ejecuta `npm run render:self`.

## Estructura

```text
design-harness/
├─ bin/design-harness.mjs
├─ harness/
│  ├─ policy.json              agente, comandos, guardrails y hooks
│  ├─ agents/                  prompt canónico
│  ├─ skills/                  procedimientos
│  ├─ commands/                comandos canónicos
│  └─ runtime/                 render, mirror, guard, install, doctor
├─ adapters/
│  ├─ claude/hooks/            hook determinista
│  └─ opencode/plugins/        plugin determinista
├─ .claude/                    assets generados y versionados
├─ .opencode/                  assets generados y versionados
├─ templates/DESIGN.md         plantilla del formato
├─ docs/                       arquitectura y compatibilidad
├─ scripts/render-self.mjs
└─ tests/
```

## Relación con `sdd-harness`

Este subpaquete reutiliza el patrón del harness SDD pero no lo modifica ni lo
importa en runtime. Si el proyecto ya usa `sdd-harness`, `DESIGN.md` queda en la
raíz del repositorio y el `sdd-implementer` puede leerlo como cualquier otro
Markdown. No requiere registrar hooks del harness SDD para funcionar.

## Limitaciones

- No es un sandbox: protege las tool calls del agente, no el código que corre
  fuera de él.
- No reemplaza un sistema de diseño real: extrae y normaliza lo que la fuente
  contiene. Si un valor no está, lo reporta como gap.
- La ruta `npx @google/design.md` existe por compatibilidad con la guía; la
  invocación recomendada y verificada es
  `npx --package @google/design.md designmd`.

## Licencia

MIT.
