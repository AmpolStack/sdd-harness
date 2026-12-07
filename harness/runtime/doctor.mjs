import fs from "node:fs";
import path from "node:path";
import { agentIds } from "./policy.mjs";
import { agentContract, descriptionContract, skillContract } from "./assets.mjs";
import { checkMirror, MIRROR_ENGINES } from "./mirror.mjs";

function check(id, name, run) {
  try {
    const result = run();
    if (result === true || result === undefined) return { id, name, status: "PASS", details: "" };
    if (typeof result === "string") return { id, name, status: "FAIL", details: result };
    return { id, name, status: result.status ?? "FAIL", details: result.details ?? "" };
  } catch (error) {
    return { id, name, status: "FAIL", details: error.message };
  }
}

function commandsFor(policy, agentId) {
  return Object.entries(policy.commands).filter(([, command]) => command.agent === agentId);
}

function writeAgents(policy) {
  return agentIds(policy).filter((id) => (policy.agents[id].write ?? []).length > 0);
}

function memoryWriters(policy) {
  return agentIds(policy).filter((id) =>
    ["provisional", "authoritative"].includes(policy.memory?.write?.[id]),
  );
}

function installedTarget(target) {
  return fs.existsSync(path.join(target, ".sdd", "manifest.json"));
}

function firstDir(candidates) {
  return candidates.find((dir) => fs.existsSync(dir)) ?? null;
}

function skillDirectory({ root, target }) {
  if (installedTarget(target)) {
    return firstDir([
      path.join(target, ".claude", "skills"),
      path.join(target, ".opencode", "skills"),
    ]);
  }
  return path.join(root, "harness", "skills");
}

function agentDirectory({ root, target }) {
  if (installedTarget(target)) {
    return firstDir([
      path.join(target, ".claude", "agents"),
      path.join(target, ".opencode", "agents"),
    ]);
  }
  return path.join(root, ".claude", "agents");
}

export function runDoctor({ root, policy, target = root }) {
  const checks = [];

  checks.push(
    check("RQ1", "Every agent has at least one direct command", () => {
      const missing = agentIds(policy).filter((id) => commandsFor(policy, id).length === 0);
      return missing.length === 0 ? true : `agents without a command: ${missing.join(", ")}`;
    }),
  );

  checks.push(
    check("RQ2", "Review roles have write disabled", () => {
      const failures = [];
      for (const id of ["sdd-reviewer", "sdd-test-runner"]) {
        const agent = policy.agents[id];
        if (!agent) failures.push(`${id} is missing`);
        else if ((agent.write ?? []).length > 0) failures.push(`${id} has write scope ${agent.write.join(", ")}`);
        if (!policy.guardrails?.["no-write"]?.appliesTo?.includes(id)) {
          failures.push(`no-write guardrail does not cover ${id}`);
        }
      }
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ3", "Delegation uses explicit allowlists (no wildcard)", () => {
      const failures = [];
      for (const id of agentIds(policy)) {
        const delegate = policy.agents[id].delegate ?? [];
        if (delegate.includes("*")) failures.push(`${id} has a wildcard delegate`);
        for (const targetId of delegate) {
          if (!policy.agents[targetId]) failures.push(`${id} delegates to unknown ${targetId}`);
        }
      }
      const orchestrator = policy.agents["orchestrator-dev"];
      if (!orchestrator || orchestrator.delegate.length === 0) {
        failures.push("orchestrator-dev has no delegation allowlist");
      }
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ4", "Every writer is covered by guard-write-scope", () => {
      const hook = policy.hooks?.["guard-write-scope"];
      if (!hook) return "guard-write-scope hook is missing";
      if (hook.event !== "pre-write") return "guard-write-scope is not a pre-write hook";
      const covered = policy.guardrails?.["write-scope"]?.appliesTo ?? [];
      const missing = writeAgents(policy).filter((id) => !covered.includes(id));
      if (missing.length > 0) return `writers outside guard-write-scope: ${missing.join(", ")}`;
      const memory = policy.guardrails?.["memory-confidence"]?.appliesTo ?? [];
      const memoryMissing = memoryWriters(policy).filter((id) => !memory.includes(id));
      if (memoryMissing.length > 0) return `memory writers outside memory-confidence: ${memoryMissing.join(", ")}`;
      return true;
    }),
  );

  checks.push(
    check("RQ5", "Every guardrail has a deterministic hook", () => {
      const failures = [];
      for (const [name, guardrail] of Object.entries(policy.guardrails ?? {})) {
        const hook = policy.hooks?.[guardrail.hook];
        if (!hook) failures.push(`${name} has no hook ${guardrail.hook}`);
        else if (hook.mode === "advisory") failures.push(`${name} is advisory`);
        else if (!hook.event) failures.push(`${name} hook has no event`);
      }
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ6", "Only sdd-archiver writes authoritative memory", () => {
      const failures = [];
      for (const id of agentIds(policy)) {
        const level = policy.memory?.write?.[id] ?? "none";
        if (level === "authoritative" && id !== "sdd-archiver") {
          failures.push(`${id} may write authoritative`);
        }
      }
      if (policy.memory?.write?.["sdd-archiver"] !== "authoritative") {
        failures.push("sdd-archiver is not authoritative");
      }
      if (policy.memory?.write?.["sdd-implementer"] !== "provisional") {
        failures.push("sdd-implementer is not provisional");
      }
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ7", "Gatekeeper covers every phase and halts on failure", () => {
      const expected = [
        "post-specifier",
        "post-planner",
        "post-implementer",
        "post-test-runner",
        "post-reviewer",
        "post-archiver",
      ];
      const phases = policy.gatekeeper?.phases ?? [];
      const missing = expected.filter((phase) => !phases.includes(phase));
      if (missing.length > 0) return `missing phases: ${missing.join(", ")}`;
      if (!policy.gatekeeper?.haltFile) return "gatekeeper.haltFile is missing";
      if (!policy.gatekeeper?.stateDir) return "gatekeeper.stateDir is missing";
      if (!Number.isInteger(policy.gatekeeper?.minPlanTasks) || policy.gatekeeper.minPlanTasks < 1) {
        return "gatekeeper.minPlanTasks must be a positive integer";
      }
      for (const key of ["allowedChangePaths", "ignoredChangePaths"]) {
        if (!Array.isArray(policy.gatekeeper?.[key])) return `gatekeeper.${key} must be an array`;
        if (policy.gatekeeper[key].includes("*")) return `gatekeeper.${key} cannot contain a bare *`;
      }
      return true;
    }),
  );

  checks.push(
    check("RQ8", "Execution mode is cached per session", () => {
      const modes = policy.modes?.allowed ?? [];
      for (const mode of ["auto", "interactive", "step"]) {
        if (!modes.includes(mode)) return `mode ${mode} is not allowed`;
      }
      if (policy.modes?.default !== "interactive") return "default mode must be interactive";
      if (!policy.modes?.stateFile) return "modes.stateFile is missing";
      return true;
    }),
  );

  checks.push(
    check("RQ9", "Approved specs are immutable", () => {
      const guardrail = policy.guardrails?.["spec-immutability"];
      if (!guardrail) return "spec-immutability guardrail is missing";
      const hook = policy.hooks?.[guardrail.hook];
      if (!hook) return `missing hook ${guardrail.hook}`;
      if (hook.event !== "pre-write") return "spec immutability is not a pre-write hook";
      if (!policy.immutability?.approvedMarker) return "approved marker is missing";
      const candidates = [
        path.join(root, "adapters", "git", "pre-commit"),
        path.join(target, ".githooks", "pre-commit"),
      ];
      if (!candidates.some((file) => fs.existsSync(file))) {
        return "git pre-commit guard is missing";
      }
      return true;
    }),
  );

  checks.push(
    check("RQ10", "Skills follow the portable asset contract", () => {
      const base = skillDirectory({ root, target });
      if (!base || !fs.existsSync(base)) return "no skills directory found";
      const failures = [];
      let checked = 0;
      for (const id of fs.readdirSync(base)) {
        const file = path.join(base, id, "SKILL.md");
        if (!fs.existsSync(file)) continue;
        checked += 1;
        const errors = skillContract({ id, text: fs.readFileSync(file, "utf8") });
        if (errors.length > 0) failures.push(`${id}: ${errors.join(", ")}`);
      }
      if (checked === 0) return "no SKILL.md files found";
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ11", "Agents declare frontmatter and an admission test", () => {
      const failures = [];
      const claudeAgents = path.join(target, ".claude", "agents");
      const opencodeAgents = path.join(target, ".opencode", "agents");
      const sourceAgents = path.join(root, ".claude", "agents");
      const dir = installedTarget(target)
        ? firstDir([claudeAgents, opencodeAgents])
        : sourceAgents;
      if (!dir || !fs.existsSync(dir)) return "no agent assets found";

      for (const id of agentIds(policy)) {
        const agent = policy.agents[id];
        const description = String(agent.description ?? "");
        for (const error of descriptionContract(description, 340)) {
          failures.push(`${id}: ${error}`);
        }
        const admission = agent.admission ?? {};
        if (!admission.guarantee || !admission.signal || !admission.retireWhen) {
          failures.push(`${id}: admission is incomplete`);
        }
        if (!fs.existsSync(dir)) continue;
        const file = path.join(dir, `${id}.md`);
        if (!fs.existsSync(file)) {
          failures.push(`${id}: missing ${path.relative(target, file).split("\\").join("/")}`);
          continue;
        }
        if (dir === sourceAgents || dir === claudeAgents) {
          const errors = agentContract({ id, text: fs.readFileSync(file, "utf8"), policy });
          if (errors.length > 0) failures.push(`${id}: ${errors.join(", ")}`);
        }
      }
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  checks.push(
    check("RQ12", "Self-hosted provider roots match the canonical source", () => {
      if (installedTarget(target)) return true;
      const result = checkMirror({
        root,
        source: root,
        policy,
        engines: MIRROR_ENGINES,
      });
      if (result.ok) return true;
      const shown = result.problems.slice(0, 6).join("; ");
      const more = result.problems.length > 6 ? ` (+${result.problems.length - 6} more)` : "";
      return `${shown}${more}; run node scripts/render-self.mjs`;
    }),
  );

  checks.push(
    check("INSTALL", "Installed engine artifacts are present and scoped", () => {
      const manifest = path.join(target, ".sdd", "manifest.json");
      if (!fs.existsSync(manifest)) {
        const failures = [];
        for (const id of agentIds(policy)) {
          if (!fs.existsSync(path.join(target, "harness", "agents", `${id}.md`))) {
            failures.push(`missing source agent ${id}`);
          }
          const commands = commandsFor(policy, id);
          if (commands.length === 0) failures.push(`agent ${id} has no command`);
          for (const [name] of commands) {
            if (!fs.existsSync(path.join(target, "harness", "commands", `${name}.md`))) {
              failures.push(`missing command file ${name}.md`);
            }
          }
        }
        if (!fs.existsSync(path.join(target, "adapters", "claude", "hooks", "sdd-hook.mjs"))) {
          failures.push("missing Claude adapter");
        }
        if (!fs.existsSync(path.join(target, "adapters", "opencode", "plugins", "sdd-harness.js"))) {
          failures.push("missing OpenCode adapter");
        }
        return failures.length === 0 ? true : failures.join("; ");
      }

      const required = [
        ".sdd/policy.json",
        ".sdd/runtime/guard.mjs",
        ".sdd/runtime/gatekeeper.mjs",
      ];
      const failures = [];
      for (const rel of required) {
        if (!fs.existsSync(path.join(target, rel))) failures.push(`missing ${rel}`);
      }

      const claudeAgents = path.join(target, ".claude", "agents");
      if (fs.existsSync(claudeAgents)) {
        for (const id of agentIds(policy)) {
          if (!fs.existsSync(path.join(claudeAgents, `${id}.md`))) failures.push(`missing claude agent ${id}`);
        }
        const settings = path.join(target, ".claude", "settings.json");
        if (!fs.existsSync(settings)) failures.push("missing .claude/settings.json");
        else if (!fs.readFileSync(settings, "utf8").includes("sdd-hook.mjs")) {
          failures.push("claude settings do not register sdd-hook.mjs");
        }
      }

      const opencodeAgents = path.join(target, ".opencode", "agents");
      if (fs.existsSync(opencodeAgents)) {
        for (const id of agentIds(policy)) {
          const file = path.join(opencodeAgents, `${id}.md`);
          if (!fs.existsSync(file)) {
            failures.push(`missing opencode agent ${id}`);
            continue;
          }
          const text = fs.readFileSync(file, "utf8");
          if (id === "sdd-reviewer" && !/action: edit[\s\S]*?effect: deny/.test(text)) {
            failures.push("opencode reviewer does not deny edit");
          }
          if (/- action: subagent\n\s+resource: "\*"\n\s+effect: allow/.test(text)) {
            failures.push(`opencode ${id} contains a wildcard subagent allow`);
          }
        }
        if (!fs.existsSync(path.join(target, ".opencode", "plugins", "sdd-harness.js"))) {
          failures.push("missing opencode sdd-harness plugin");
        }
      }

      const installedEngines = [
        fs.existsSync(claudeAgents) ? "claude" : null,
        fs.existsSync(opencodeAgents) ? "opencode" : null,
      ].filter(Boolean);
      if (installedEngines.length === 0) return "no engine artifacts found (run sdd-harness init)";
      return failures.length === 0 ? true : failures.join("; ");
    }),
  );

  return checks;
}

export function formatDoctor(checks, { json = false } = {}) {
  if (json) return JSON.stringify({ checks }, null, 2);
  const lines = [];
  for (const item of checks) {
    lines.push(`${item.id.padEnd(8)} ${item.status.padEnd(4)}  ${item.name}${item.details ? ` — ${item.details}` : ""}`);
  }
  const failed = checks.filter((item) => item.status !== "PASS").length;
  lines.push("");
  lines.push(failed === 0 ? "doctor: PASS" : `doctor: FAIL (${failed} check(s))`);
  return lines.join("\n");
}

export function doctorExitCode(checks) {
  return checks.every((item) => item.status === "PASS") ? 0 : 1;
}
