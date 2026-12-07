# sdd-harness

**Español** · [English](./README.en.md)

Harness determinista de **Spec-Driven Development (SDD)** para Claude Code y OpenCode.

La regla central: **los permisos viven en el harness, no en el prompt**. Cada escritura, comando de shell y delegación pasa por hooks o por el plugin antes de ejecutarse. Si el modelo intenta salirse del alcance, la herramienta no se ejecuta.

```text
/sdd-new payments --mode auto
  -> orchestrator-dev -> sdd-specifier -> sdd-planner -> sdd-implementer
  -> sdd-test-runner -> sdd-reviewer -> sdd-archiver
```

## Qué contiene

| Componente | Incluye |
|---|---|
| **7 agentes** | `orchestrator-dev`, `sdd-specifier`, `sdd-planner`, `sdd-implementer`, `sdd-test-runner`, `sdd-reviewer`, `sdd-archiver` |
| **9 skills** | `sdd-orchestrate`, `sdd-specify`, `sdd-plan`, `sdd-implement`, `sdd-test`, `sdd-review`, `sdd-archive`, `sdd-memory`, `sdd-gatekeeper` |
| **10 comandos** | `/sdd-new`, `/sdd-continue`, `/sdd-plan`, `/sdd-apply`, `/sdd-test`, `/sdd-verify`, `/sdd-archive`, `/quick-propose`, `/quick-apply`, `/quick-archive` |
| **6 guardrails** | `write-scope`, `bash-allowlist`, `delegation-allowlist`, `no-write`, `memory-confidence`, `spec-immutability` |
| **Gatekeeper** | Valida el artefacto de cada fase y escribe `.sdd/state/HALT` si falla |
| **Memoria** | `provisional` para el implementador; `authoritative` solo para el archiver |
| **Instalador** | `init`, `doctor`, `mode`, `gate`, `uninstall` |
| **Assets por motor** | `.claude/` y `.opencode/` generados y versionados |
| **Verificación real** | Tests de protocolo + scripts live contra los CLIs |

## Requisitos

- Node.js 20 o superior.
- Claude Code y/o OpenCode.

## Instalación

El paquete aún no está publicado en npm. Clona el repositorio e instala en el proyecto donde vas a usar el harness:

```bash
git clone https://github.com/AmpolStack/sdd-harness.git
cd sdd-harness

# Claude Code
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine claude

# OpenCode
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine opencode

# Ambos
node bin/sdd-harness.mjs init --target /ruta/a/tu/repo --engine both

# Validar la instalación
node bin/sdd-harness.mjs doctor --target /ruta/a/tu/repo
```

El instalador escribe:

- `.sdd/`: política instalada, runtime, estado y memoria.
- `.claude/` o `.opencode/`: agentes, skills y comandos.
- Hooks o plugin, según el motor.
- `.githooks/pre-commit` y un bloque administrado en `.gitignore`.

Después:

- **OpenCode**: reinicia la app o el servidor.
- **Claude Code**: ejecuta `claude` una vez y acepta los hooks del proyecto.

## Uso

### Flujo completo

```text
/sdd-new payments --mode interactive
/sdd-continue payments
/sdd-plan payments
/sdd-apply payments
/sdd-test payments
/sdd-verify payments
/sdd-archive payments
```

### Flujo rápido (brownfield)

```text
/quick-propose fix-invoice-total
/quick-apply fix-invoice-total
/quick-archive fix-invoice-total
```

### Comandos

| Comando | Agente | Flujo |
|---|---|---|
| `/sdd-new <feature>` | `orchestrator-dev` | Completo |
| `/sdd-continue <feature>` | `orchestrator-dev` | Completo |
| `/sdd-plan <feature>` | `sdd-planner` | Entrada directa |
| `/sdd-apply <feature>` | `sdd-implementer` | Completo |
| `/sdd-test <feature>` | `sdd-test-runner` | Entrada directa |
| `/sdd-verify <feature>` | `sdd-reviewer` | Completo |
| `/sdd-archive <feature>` | `sdd-archiver` | Completo |
| `/quick-propose <change>` | `sdd-specifier` | Rápido |
| `/quick-apply <change>` | `sdd-implementer` | Rápido |
| `/quick-archive <change>` | `sdd-archiver` | Rápido |

### Modos

| Modo | Comportamiento |
|---|---|
| `auto` | Todas las fases; el Gatekeeper valida cada una y detiene ante fallo. |
| `interactive` (default) | Resume cada fase y espera confirmación. |
| `step` | Ejecuta solo la fase del comando invocado. |

```bash
node .sdd/runtime/cli.mjs mode set auto
node .sdd/runtime/cli.mjs mode get
node .sdd/runtime/cli.mjs mode off
```

El modo es una comodidad, **no** un bypass: los hooks se aplican igual.

## Agentes y permisos

| Agente | Escritura | Shell | Memoria |
|---|---|---|---|
| `orchestrator-dev` | ninguna | probes git de lectura | lectura |
| `sdd-specifier` | `specs/**` | ninguna | lectura |
| `sdd-planner` | `plans/**` | ninguna | lectura |
| `sdd-implementer` | `src/**` configurable | tests/build/lint permitidos | provisional |
| `sdd-test-runner` | ninguna | tests/cobertura permitidos | ninguna |
| `sdd-reviewer` | ninguna | ninguna | ninguna |
| `sdd-archiver` | `specs/**` | ninguna | autoritativa |

Reglas que aplica el código:

- La delegación es una allowlist explícita; `*` es un error.
- `sdd-reviewer` y `sdd-test-runner` no pueden escribir.
- Solo `sdd-archiver` escribe `confidence: authoritative`.
- Un `spec.md` aprobado es inmutable para todos.
- Los agentes nunca escriben `.sdd/state/**` ni `.sdd/runtime/**`.
- El shell destructivo se deniega incluso sin sesión activa.

## OpenCode: dónde van los agentes

La ubicación canónica es:

```text
.opencode/agents/<id>.md
```

OpenCode 2.4.5 también acepta `.opencode/agent/<id>.md`, pero usamos el plural porque es lo que descubre navori.

Los agentes de fase se generan con `mode: all` y `orchestrator-dev` con `mode: primary`. Es importante: **el selector de OpenCode oculta los agentes con `mode: subagent`**. `all` los deja seleccionables y también utilizables como subagentes.

Verifica que OpenCode los ve:

```bash
opencode debug agents
```

Deben aparecer los 7 agentes. OpenCode busca `.opencode` **desde el directorio de la sesión hacia arriba**, no dentro de repositorios anidados:

```text
Si abres OpenCode en navori-x/            -> no ve sdd-harness/.opencode
Abre OpenCode en sdd-harness/             -> ve los 7 agentes
O ejecuta init --target en el repo real   -> quedan en su .opencode
```

## Aplicación determinista

| Guardrail | Hook | Efecto |
|---|---|---|
| `write-scope` | `guard-write-scope` | La ruta debe estar en el scope del agente |
| `bash-allowlist` | `guard-bash-allowlist` | Denylist global + allowlist por agente |
| `delegation-allowlist` | `guard-task-delegation` | El target debe estar en la lista |
| `no-write` | `guard-no-write` | Roles de revisión no escriben |
| `memory-confidence` | `post-save-provenance` | Valida agente, confianza y timestamp |
| `spec-immutability` | `guard-spec-immutability` | Spec aprobada inmutable, también en pre-commit |

El Gatekeeper valida después de cada fase:

| Fase | Pasa cuando |
|---|---|
| `post-specifier` | Spec/delta completo, sin placeholders, <= 8 tareas |
| `post-planner` | Plan con tareas atómicas y referencias a archivo |
| `post-implementer` | Diff no vacío y dentro del scope |
| `post-test-runner` | Evidencia fresca con todas las corridas en 0 |
| `post-reviewer` | `PASS` con evidencia |
| `post-archiver` | Archivo, `.approved` y memoria autoritativa |

Si falla, escribe `.sdd/state/HALT` y la siguiente delegación se deniega.

## Doctor y pruebas

```bash
node bin/sdd-harness.mjs doctor
node bin/sdd-harness.mjs doctor --assets
node bin/sdd-harness.mjs doctor --json

node --test tests/*.test.mjs
node scripts/live/run-all.mjs
```

`doctor` comprueba: comandos, permisos, delegación, guardrails con hook, Gatekeeper/HALT, modo por sesión, inmutabilidad, contratos de skills y agentes, raíces self-hosted y artefactos instalados.

## Relación con navori-x

Este repositorio **no es un plugin de navori**. Un plugin envuelve una herramienta externa; aquí no hay binario que instalar.

La integración correcta es una **fuente externa**. Navori lee los assets versionados:

```bash
navx add source github:AmpolStack/sdd-harness --yes --engine claude
```

Navori importa **9 skills, 7 agentes y 10 comandos**. No registra hooks ni renderiza el plugin de OpenCode. Para la aplicación determinista, usa `sdd-harness init` en el repositorio destino.

Ver [`docs/navori-integration.md`](./docs/navori-integration.md).

## design-harness (subpaquete)

[`design-harness/`](./design-harness) es un harness autocontenido para el agente
`design-specifier`: extrae, normaliza, genera y valida un `DESIGN.md`, y
materializa el mismo agente en Claude Code y OpenCode. No sustituye al harness
SDD ni registra sus hooks; es un paquete independiente dentro de este
repositorio.

```bash
cd design-harness
node bin/design-harness.mjs init --target /ruta/a/tu/repo --engine both
node bin/design-harness.mjs doctor --target /ruta/a/tu/repo
```

Solo escribe `DESIGN.md` y `design/**`, solo ejecuta la allowlist de
`npx brandmd`, `npx designlang` y `npx --package @google/design.md designmd`, y
no publica `DESIGN.md` si el lint tiene errores.

## Estructura

```text
sdd-harness/
├─ bin/sdd-harness.mjs           CLI
├─ harness/
│  ├─ policy.json                permisos, comandos, guardrails, hooks
│  ├─ agents/                    prompts canónicos
│  ├─ skills/                    procedimientos
│  ├─ commands/                  comandos canónicos
│  └─ runtime/                   motor determinista, sin dependencias
├─ .claude/                      assets generados y versionados
├─ .opencode/                    assets generados y versionados
├─ adapters/                     hooks de Claude Code, plugin de OpenCode, pre-commit
├─ scripts/                      render-self, verificación live
├─ tests/                        suites node:test
└─ docs/                         arquitectura, permisos, adaptadores, pruebas
```

Los assets se generan desde `harness/`:

```bash
node scripts/render-self.mjs           # regenerar
node scripts/render-self.mjs --check   # detectar drift; también en doctor
```

Actualmente, **9 skills y 7 agentes** cumplen el contrato portable de navori-x: triggers, “Not for”, `metadata.type`, topes de palabras, `Agent(...)` acotado, `effort`, `maxWords` y justificación de admisión.

## Limitaciones

- **No es un sandbox**: protege las tool calls del agente y el pre-commit; no el código que corre fuera del agente.
- El scope de código por defecto es `src/**`. Cámbialo en `.sdd/policy.json` (`paths.sourceRoots`) y declara cambios legítimos fuera de código en `gatekeeper.allowedChangePaths`.
- La integración de OpenCode usa la API V2 de plugins (`ctx.tool.hook`).
- Si otro comando regenera `.claude/settings.json`, vuelve a ejecutar `init --engine claude` y `doctor`.

## Desarrollo

```bash
npm run test
npm run doctor
npm run check
npm run render:self
npm run test:live
```

## Licencia

MIT.
