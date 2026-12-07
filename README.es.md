# sdd-harness

Harness determinista de Spec-Driven Development para **Claude Code** y **OpenCode**.

Incluye commands, skills, agents, guardrails y hooks. La regla central es que **los permisos viven en el harness, no en el prompt**: cada escritura, comando de shell y delegación se valida con código determinista antes de que la tool se ejecute.

```text
/sdd-new payments --mode auto
  -> orchestrator-dev -> sdd-specifier -> sdd-planner -> sdd-implementer
  -> sdd-test-runner -> sdd-reviewer -> sdd-archiver
```

## Por qué existe

Un agente puede ignorar una instrucción. No puede ignorar un hook `PreToolUse` ni una regla de permisos del motor.

| Artefacto | Qué es | Quién lo invoca | Permisos |
|---|---|---|---|
| Skill | Procedimiento cargable (`SKILL.md`) | El agente | Hereda los del agente |
| Command | Punto de entrada `/nombre` | El humano o CI | Selecciona agente y argumentos |
| Guardrail | Restricción declarativa | El harness | Bloquea o permite |
| Hook | Script determinista | El harness | Bloquea o permite |
| Agent | Rol con prompt y tools propias | Usuario u orquestador | Lista explícita |
| Subagent | Instancia aislada | Orquestador | Subconjunto del orquestador, nunca más |

## Adaptadores de motor (la pregunta del proveedor)

**Sí: los artefactos se renderizan por proveedor.** Claude Code y OpenCode no comparten contrato de hooks ni esquema de configuración. Por eso hay una política canónica y dos adaptadores:

```text
harness/policy.json          única fuente de verdad de permisos
harness/agents|skills|commands
        |
        +-- .claude            assets self-hosted commiteados (navori los importa)
        +-- .opencode          assets self-hosted commiteados
        +-- adapters/claude    -> hooks + settings.json al instalar
        +-- adapters/opencode  -> plugin + opencode.json al instalar
        +-- .sdd/runtime       -> motor determinista compartido (Node)
```

`init --engine claude|opencode|both` elige el adaptador. Agregar Codex, Grok o Antigravity después significa escribir un adaptador; la política y sus invariantes no cambian.

Las raíces de assets bajo `.claude/` y `.opencode/` se generan desde `harness/` y se commitean, así cualquier repositorio (o navori) las consume sin build. `doctor` falla si hay drift:

```bash
npm run render:self   # regenerar
npm run check:self    # verificar; también cubierto por doctor (RQ12)
```

## Inicio rápido

El paquete todavía no está publicado en npm. Clona el repositorio e instala en cualquier repositorio:

```bash
git clone https://github.com/AmpolStack/sdd-harness.git
cd sdd-harness

# Solo Claude Code
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine claude

# Solo OpenCode
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine opencode

# Ambos
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine both

# Validar
node bin/sdd-harness.mjs doctor --target /ruta/a/tu/repo
```

El instalador escribe `.sdd/`, los artefactos del motor elegido, un guard de pre-commit y un bloque administrado en `.gitignore`. Fusiona con `.claude/settings.json` y `.opencode/opencode.json(c)` existentes; no los reemplaza.

Después, en Claude Code u OpenCode:

```text
/sdd-new payments --mode interactive
/sdd-continue payments
/sdd-apply payments
/sdd-test payments
/sdd-verify payments
/sdd-archive payments
```

Flujo brownfield:

```text
/quick-propose fix-invoice-total
/quick-apply fix-invoice-total
/quick-archive fix-invoice-total
```

## Commands

Cada agente tiene al menos un command directo (RQ1).

| Command | Agente | Flujo |
|---|---|---|
| `/sdd-new <feature>` | `orchestrator-dev` | SDD completo |
| `/sdd-continue <feature>` | `orchestrator-dev` | SDD completo |
| `/sdd-plan <feature>` | `sdd-planner` | SDD completo, entrada directa |
| `/sdd-apply <feature>` | `sdd-implementer` | SDD completo |
| `/sdd-test <feature>` | `sdd-test-runner` | SDD completo, entrada directa |
| `/sdd-verify <feature>` | `sdd-reviewer` | SDD completo |
| `/sdd-archive <feature>` | `sdd-archiver` | SDD completo |
| `/quick-propose <change>` | `sdd-specifier` | SDD ligero |
| `/quick-apply <change>` | `sdd-implementer` | SDD ligero |
| `/quick-archive <change>` | `sdd-archiver` | SDD ligero |

## Matriz de permisos

| Agente | Read | Escritura | Shell | Delegación | Memoria |
|---|---|---|---|---|---|
| `orchestrator-dev` | sí | ninguna | `git status`, `git diff --stat`, `git log --oneline` | allowlist explícita | lectura |
| `sdd-specifier` | sí | `specs/**` | ninguna | ninguna | lectura |
| `sdd-planner` | sí | `plans/**` | ninguna | ninguna | lectura |
| `sdd-implementer` | sí | `src/**` (configurable) | allowlist test/build/lint | ninguna | provisional |
| `sdd-test-runner` | sí | ninguna | allowlist test/coverage | ninguna | ninguna |
| `sdd-reviewer` | sí | ninguna | ninguna | ninguna | ninguna |
| `sdd-archiver` | sí | `specs/**` | ninguna | ninguna | autoritativa |

Reglas aplicadas por código:

- Ningún agente delega fuera de su allowlist. `*` es error de validación.
- `sdd-reviewer` y `sdd-test-runner` tienen `write: false` por diseño.
- Solo `sdd-archiver` escribe `confidence: authoritative`.
- `specs/<feature>/spec.md` aprobado es inmutable para todos.
- `.sdd/state/**`, `.sdd/runtime/**` y `.git/**` no son escribibles por agentes.

## Guardrails y hooks

| Guardrail | Hook | Efecto |
|---|---|---|
| `write-scope` | `guard-write-scope` | La ruta debe estar dentro del scope |
| `bash-allowlist` | `guard-bash-allowlist` | Comandos destructivos siempre denegados; compuestos denegados |
| `delegation-allowlist` | `guard-task-delegation` | El target debe estar en la lista; `*` rechazado |
| `no-write` | `guard-no-write` | Roles de revisión no escriben |
| `memory-confidence` | `post-save-provenance` | `source_agent`, `confidence` y timestamp deben coincidir |
| `spec-immutability` | `guard-spec-immutability` | Spec aprobada, validada por hook y pre-commit |

Todo guardrail declara un hook. Un guardrail sin hook hace fallar `doctor`.

## Modos de ejecución

| Modo | Comportamiento |
|---|---|
| `auto` | Todas las fases; el Gatekeeper valida y detiene ante fallo. |
| `interactive` (default) | Resumen por fase; acepta `YES`, `NO` o feedback. |
| `step` | Solo la fase del command invocado. |

El modo se cachea en `.sdd/state/session.json`. Es una capa de conveniencia, **no** un bypass de seguridad: los hooks se aplican igual en los tres modos.

```bash
node .sdd/runtime/cli.mjs mode set auto
node .sdd/runtime/cli.mjs mode get
node .sdd/runtime/cli.mjs mode off   # sale del harness y restaura los permisos normales del repositorio
```

## Gatekeeper y HALT

| Fase | Pasa cuando |
|---|---|
| `post-specifier` | spec/delta existe, secciones no vacías, sin `<...>`, <= 8 tareas |
| `post-planner` | plan existe, al menos `gatekeeper.minPlanTasks` tareas (default 1), cada una referencia un archivo |
| `post-implementer` | diff no vacío; cada archivo existe y está en el scope de código |
| `post-test-runner` | evidencia de tests con todas las corridas en 0 |
| `post-reviewer` | veredicto `PASS` |
| `post-archiver` | archivo, marcador `.approved` y memoria autoritativa existen |

Si falla, escribe `.sdd/state/HALT`. La siguiente delegación se deniega de forma determinista con el diagnóstico. Una nueva corrida de la misma fase que pase lo limpia.

```bash
node .sdd/runtime/cli.mjs gate post-implementer payments
```

## Gobernanza de memoria

- `sdd-implementer`: solo `provisional`.
- `sdd-archiver`: solo `authoritative`.
- `orchestrator-dev`, `sdd-specifier`, `sdd-planner`: lectura.
- `sdd-reviewer`, `sdd-test-runner`: ninguna.

Las entradas viven en `.sdd/memory/entries/*.json`. El hook pre-write valida esquema y techo de confianza antes de escribir; el post-write registra procedencia en `.sdd/state/memory-audit.jsonl`. Lo supersedido se marca, no se borra.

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

| ID | Verificación |
|---|---|
| RQ1 | Cada agente tiene al menos un command |
| RQ2 | Roles de revisión con `write: false` |
| RQ3 | Delegación sin wildcard |
| RQ4 | Todo writer cubierto por `guard-write-scope` |
| RQ5 | Todo guardrail tiene hook |
| RQ6 | Solo `sdd-archiver` escribe memoria autoritativa |
| RQ7 | Gatekeeper cubre todas las fases y escribe HALT |
| RQ8 | Modo cacheado por sesión |
| RQ9 | Specs aprobadas inmutables |
| RQ10 | Skills cumplen el contrato portable de assets |
| RQ11 | Agents declaran frontmatter y admission test |
| RQ12 | Las raíces self-hosted coinciden con la fuente canónica |

## Estructura

```text
sdd-harness/
├─ bin/sdd-harness.mjs           CLI: init, doctor, mode, gate, uninstall
├─ harness/
│  ├─ policy.json                permisos, commands, guardrails, hooks
│  ├─ agents/                    prompts canónicos
│  ├─ skills/                    procedimientos
│  ├─ commands/                  commands canónicos
│  └─ runtime/                   motor determinista compartido (sin dependencias)
├─ .claude/                      assets de proveedor generados y commiteados
├─ .opencode/                    assets de proveedor generados y commiteados
├─ adapters/
│  ├─ claude/hooks/sdd-hook.mjs  entry point de hooks de Claude Code
│  ├─ opencode/plugins/          plugin OpenCode V2 (compatibilidad V1)
│  └─ git/pre-commit             guard de inmutabilidad independiente del motor
├─ scripts/
│  ├─ live/                      verificación con CLIs reales (OpenCode, Claude Code)
│  └─ render-self.mjs            render/check de las raíces de proveedor
├─ tests/                        suites node:test
└─ docs/                         arquitectura, permisos, flujos, adaptadores, pruebas live
```

Los contratos de assets siguen las reglas de autoría de navori-x: cada skill
tiene trigger de activación, límite "Not for" y `metadata.type` con tope de
cuerpo; cada agent declara `model`, `effort`, `maxWords`, delegación acotada
`Agent(...)` y una justificación de admisión. `doctor` aplica ambos contratos.

## Relación con navori-x

El modelo de permisos y la taxonomía de artefactos se inspiran en [navori-x](https://github.com/AmpolStack/navori-x), pero este repositorio es independiente: no modifica navori-x ni lo necesita en runtime.

La capa de plugins de navori envuelve una herramienta externa, así que un flujo SDD doctrinal no califica como plugin. La integración es una **fuente externa**: navori lee las raíces commiteadas `.claude/` y `.opencode/` e importa skills, agents y commands.

```bash
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

Navori no registra hooks importados y no renderiza el plugin de OpenCode. Por eso la aplicación determinista viene de `sdd-harness init`, que agrega `.sdd/`, la capa de hooks y el plugin de OpenCode. Ambos métodos conviven: navori administra los assets; el instalador administra la aplicación.

Ver [`docs/navori-integration.md`](./docs/navori-integration.md) para la importación verificada, los huecos exactos y por qué no es un plugin.

## Verificación en vivo

Los tests de protocolo corren en cualquier máquina. Los scripts live ejercitan los CLIs reales, porque un adaptador puede ser válido en papel y fallar en el dispatch real del motor.

```bash
npm run test:live            # OpenCode + Claude Code
npm run test:live:opencode   # tool calls reales y audit trail
npm run test:live:claude     # validación del CLI y dispatch de hooks
```

Verificado el 2026-12-07 (Windows 11, Node 24.14.1):

| Check | Resultado |
|---|---|
| OpenCode 2.4.5 | 7/7 agentes detectados y seleccionables; plugin cargado; write permitido, denegación `WRITE_SCOPE`, denegación `BASH_DENIED`, audit trail escrito |
| Claude Code 2.1.337 | doctor + validación de agent/command/skill; hooks `SessionStart` y `UserPromptSubmit` despachados; turno de modelo omitido sin login |
| Navori 0.13.2 | `navx add source` importó 26 assets (9 skills, 7 agents, 10 commands); los assets importados pasan `claude plugin validate` |

Ver [`docs/live-testing.md`](./docs/live-testing.md) para prerequisitos y hallazgos, incluido el bug de `setup()` en OpenCode que encontró y corrigió la corrida live.

## Alcance y límites

- **No es un sandbox.** Protege tool calls del agente y el límite de pre-commit. Lo que corre fuera del agente (terminal del usuario, CI, dependencia maliciosa) queda fuera.
- Los commands de fase de Claude Code usan `context: fork`; los commands del orquestador corren en la sesión principal para poder hacer la pregunta interactiva. En ambos casos la capa de hooks sigue siendo la autoridad aunque el fork herede un pool de tools más amplio.
- La integración con OpenCode apunta a la API de plugins V2 (`ctx.tool.hook`). La forma V1 `server()` se incluye como compatibilidad best-effort.
- Si `navori render --apply` regenera `.claude/settings.json` en un repositorio que también usa [navori](https://github.com/AmpolStack/navori-x), vuelve a ejecutar `sdd-harness init --engine claude` y valida con `doctor`. El harness no modifica navori.
- El scope de código por defecto es `src/**`. Cambia `paths.sourceRoots` en `.sdd/policy.json` para `apps/`, `packages/`, monorepos o un servicio concreto. Los cambios legítimos fuera del código (manifiestos de dependencias, lockfiles, migraciones, CI, docs) se declaran en `gatekeeper.allowedChangePaths`.
- El Gatekeeper del plan acepta tareas con checkbox, bullet o lista numerada; el mínimo es `gatekeeper.minPlanTasks` (default 1).

## Desarrollo

```bash
npm test          # node:test, sin dependencias
npm run doctor    # valida la política canónica y el layout fuente
npm run check     # tests + doctor
```

## Licencia

MIT.
