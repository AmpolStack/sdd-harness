import fs from "node:fs";
import path from "node:path";
import { agentContract, skillContract } from "./assets.mjs";
import { checkMirror } from "./mirror.mjs";
import { renderClaudeAgent } from "./render.mjs";

function pass(id, title, detail = "") {
  return { id, title, status: "PASS", detail };
}

function fail(id, title, detail) {
  return { id, title, status: "FAIL", detail };
}

function read(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

export function runDoctor({ root, policy, target = root }) {
  const checks = [];
  const sourceMode = fs.existsSync(path.join(root, "harness", "agents"));

  checks.push(pass("D1", "policy", `${policy.name} ${policy.version}`));

  const commandProblems = [];
  for (const [name, command] of Object.entries(policy.commands)) {
    if (!policy.agents[command.agent]) commandProblems.push(`${name}: unknown agent ${command.agent}`);
    const skillFile = path.join(root, "harness", "skills", command.skill, "SKILL.md");
    if (sourceMode && !fs.existsSync(skillFile)) commandProblems.push(`${name}: missing skill ${command.skill}`);
    if (!sourceMode) {
      const engineRoot = path.join(target, ".claude", "commands", `${name}.md`);
      if (!fs.existsSync(engineRoot) && !fs.existsSync(path.join(target, ".opencode", "commands", `${name}.md`))) {
        commandProblems.push(`${name}: no installed command file`);
      }
    }
  }
  checks.push(commandProblems.length === 0
    ? pass("D2", "commands", `${Object.keys(policy.commands).length} commands`)
    : fail("D2", "commands", commandProblems.join("; ")));

  if (sourceMode) {
    const withoutCommand = [];
    for (const id of skillIds(root)) {
      const hasCommand = Object.values(policy.commands).some((command) => command.skill === id);
      if (!hasCommand) withoutCommand.push(id);
    }
    checks.push(withoutCommand.length === 0
      ? pass("D3", "skill coverage", "every skill has a command")
      : fail("D3", "skill coverage", `no command for: ${withoutCommand.join(", ")}`));
  } else {
    const missing = Object.keys(policy.commands).filter((name) => {
      return !fs.existsSync(path.join(target, ".claude", "commands", `${name}.md`))
        && !fs.existsSync(path.join(target, ".opencode", "commands", `${name}.md`));
    });
    checks.push(missing.length === 0
      ? pass("D3", "skill coverage", "commands installed")
      : fail("D3", "skill coverage", `missing installed commands: ${missing.join(", ")}`));
  }

  const agent = policy.agents["design-specifier"];
  const scopeProblems = [];
  const writes = agent.write ?? [];
  if (!writes.includes(policy.paths?.design ?? "DESIGN.md")) scopeProblems.push("DESIGN.md is not writable");
  if (!writes.some((scope) => scope === `${policy.paths?.artifacts ?? "design"}/**`)) {
    scopeProblems.push("design/** is not writable");
  }
  checks.push(scopeProblems.length === 0
    ? pass("D4", "write scope", writes.join(", "))
    : fail("D4", "write scope", scopeProblems.join("; ")));

  const delegation = agent.delegate ?? [];
  checks.push(delegation.length === 0
    ? pass("D5", "no delegation", "design-specifier is a leaf")
    : fail("D5", "no delegation", `delegates to ${delegation.join(", ")}`));

  const bash = agent.bash ?? [];
  const bashProblems = [];
  if (!bash.some((pattern) => pattern.includes("brandmd"))) bashProblems.push("brandmd is not allowlisted");
  if (!bash.some((pattern) => pattern.includes("designmd"))) bashProblems.push("designmd is not allowlisted");
  checks.push(bashProblems.length === 0
    ? pass("D6", "bash allowlist", `${bash.length} patterns`)
    : fail("D6", "bash allowlist", bashProblems.join("; ")));

  if (sourceMode) {
    const assetProblems = [];
    for (const id of skillIds(root)) {
      const text = read(path.join(root, "harness", "skills", id, "SKILL.md"));
      for (const problem of skillContract({ id, text })) assetProblems.push(`${id}: ${problem}`);
    }
    for (const id of Object.keys(policy.agents)) {
      const body = read(path.join(root, "harness", "agents", `${id}.md`));
      const rendered = renderClaudeAgent(policy, id, body);
      for (const problem of agentContract({ id, text: rendered, policy })) {
        assetProblems.push(`${id}: ${problem}`);
      }
    }
    checks.push(assetProblems.length === 0
      ? pass("D7", "asset contract", "skills and agents satisfy the portable contract")
      : fail("D7", "asset contract", assetProblems.join("; ")));

    const mirror = checkMirror({ root, source: root, policy });
    checks.push(mirror.ok
      ? pass("D8", "provider roots", `${mirror.checked} generated files`)
      : fail("D8", "provider roots", mirror.problems.join("; ")));
  } else {
    checks.push(pass("D7", "asset contract", "installed target: checked at install time"));
    checks.push(pass("D8", "provider roots", "installed target"));
  }

  const hookProblems = [];
  for (const [name, guardrail] of Object.entries(policy.guardrails)) {
    if (!guardrail.hook) hookProblems.push(`${name}: no hook`);
    else if (!policy.hooks[guardrail.hook]) hookProblems.push(`${name}: unknown hook ${guardrail.hook}`);
  }
  if (sourceMode) {
    if (!fs.existsSync(path.join(root, "adapters", "claude", "hooks", "design-hook.mjs"))) {
      hookProblems.push("adapters/claude/hooks/design-hook.mjs is missing");
    }
    if (!fs.existsSync(path.join(root, "adapters", "opencode", "plugins", "design-harness.js"))) {
      hookProblems.push("adapters/opencode/plugins/design-harness.js is missing");
    }
  } else {
    if (!fs.existsSync(path.join(target, ".claude", "hooks", "design-hook.mjs"))) {
      hookProblems.push(".claude/hooks/design-hook.mjs is missing");
    }
    if (!fs.existsSync(path.join(target, ".opencode", "plugins", "design-harness.js"))) {
      hookProblems.push(".opencode/plugins/design-harness.js is missing");
    }
  }
  checks.push(hookProblems.length === 0
    ? pass("D9", "hooks", `${Object.keys(policy.hooks).length} hooks`)
    : fail("D9", "hooks", hookProblems.join("; ")));

  if (target !== root || !sourceMode) {
    checks.push(installedChecks(target));
  } else {
    checks.push(pass("D10", "installed artifacts", "source tree; run init to install in a target"));
  }

  return checks;
}

function installedChecks(target) {
  const manifestFile = path.join(target, ".design-harness", "manifest.json");
  if (!fs.existsSync(manifestFile)) {
    return fail("D10", "installed artifacts", "no .design-harness/manifest.json");
  }
  const manifest = JSON.parse(read(manifestFile));
  const engines = Array.isArray(manifest.engines) ? manifest.engines : ["claude", "opencode"];
  const problems = [];
  for (const engine of engines) {
    const root = path.join(target, engine === "claude" ? ".claude" : ".opencode");
    for (const file of [
      "agents/design-specifier.md",
      "commands/design-extract.md",
      "commands/design-generate.md",
      "commands/design-lint.md",
      "skills/design-extract/SKILL.md",
      "skills/design-generate/SKILL.md",
      "skills/design-lint/SKILL.md",
    ]) {
      if (!fs.existsSync(path.join(root, file))) problems.push(`${engine}: missing ${file}`);
    }
  }
  if (!fs.existsSync(path.join(target, ".design-harness", "runtime", "guard.mjs"))) {
    problems.push("missing .design-harness/runtime/guard.mjs");
  }
  return problems.length === 0
    ? pass("D10", "installed artifacts", `${engines.join(", ")}: assets present`)
    : fail("D10", "installed artifacts", problems.join("; "));
}

function skillIds(root) {
  const dir = path.join(root, "harness", "skills");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((id) => fs.existsSync(path.join(dir, id, "SKILL.md"))).sort();
}

export function formatDoctor(checks, { json = false } = {}) {
  if (json) return JSON.stringify({ checks }, null, 2);
  return checks
    .map((check) => `${check.status === "PASS" ? "PASS" : "FAIL"} ${check.id} ${check.title}${check.detail ? `: ${check.detail}` : ""}`)
    .join("\n");
}

export function doctorExitCode(checks) {
  return checks.some((check) => check.status === "FAIL") ? 1 : 0;
}
