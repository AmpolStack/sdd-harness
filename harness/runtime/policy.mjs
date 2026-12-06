import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolve the harness root. In an installed repository the runtime lives at
 * <root>/.sdd/runtime; in the source repository it lives at <root>/harness/runtime.
 */
export function findProjectRoot(start = process.cwd()) {
  if (process.env.SDD_PROJECT_ROOT) return path.resolve(process.env.SDD_PROJECT_ROOT);
  if (process.env.CLAUDE_PROJECT_DIR) return path.resolve(process.env.CLAUDE_PROJECT_DIR);
  let current = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(current, ".sdd", "policy.json"))) return current;
    if (fs.existsSync(path.join(current, "harness", "policy.json"))) return current;
    if (fs.existsSync(path.join(current, ".git"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(start);
    current = parent;
  }
}

export function policyPath(root) {
  const installed = path.join(root, ".sdd", "policy.json");
  if (fs.existsSync(installed)) return installed;
  return path.join(root, "harness", "policy.json");
}

export function loadPolicy(root) {
  const file = policyPath(root);
  const text = fs.readFileSync(file, "utf8");
  const policy = JSON.parse(text);
  validatePolicy(policy);
  return policy;
}

export function validatePolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== "object") errors.push("policy must be an object");
  if (!policy.agents || typeof policy.agents !== "object") errors.push("policy.agents is required");
  if (!policy.commands || typeof policy.commands !== "object") errors.push("policy.commands is required");
  if (!policy.guardrails || typeof policy.guardrails !== "object") errors.push("policy.guardrails is required");
  if (!policy.hooks || typeof policy.hooks !== "object") errors.push("policy.hooks is required");

  for (const [id, agent] of Object.entries(policy.agents ?? {})) {
    if (!Array.isArray(agent.write)) errors.push(`agents.${id}.write must be an array`);
    if (!Array.isArray(agent.bash)) errors.push(`agents.${id}.bash must be an array`);
    if (!Array.isArray(agent.delegate)) errors.push(`agents.${id}.delegate must be an array`);
    if (agent.delegate?.includes("*")) errors.push(`agents.${id}.delegate contains a wildcard`);
    for (const target of agent.delegate ?? []) {
      if (!policy.agents[target]) errors.push(`agents.${id}.delegate references unknown agent ${target}`);
    }
  }

  for (const [name, guardrail] of Object.entries(policy.guardrails ?? {})) {
    if (!guardrail.hook) errors.push(`guardrails.${name}.hook is required`);
    if (!policy.hooks?.[guardrail.hook]) errors.push(`guardrails.${name} has no hook ${guardrail.hook}`);
  }

  for (const [name, hook] of Object.entries(policy.hooks ?? {})) {
    if (!hook.event) errors.push(`hooks.${name}.event is required`);
    if (hook.mode === "advisory") errors.push(`hooks.${name} is advisory; guardrails must be deterministic`);
  }

  if (errors.length > 0) {
    const error = new Error(`Invalid harness policy:\n- ${errors.join("\n- ")}`);
    error.code = "INVALID_POLICY";
    throw error;
  }
  return policy;
}

export function agentIds(policy) {
  return Object.keys(policy.agents);
}

export function resolveAgent(policy, agentId) {
  if (!agentId) return null;
  const agent = policy.agents[agentId];
  if (!agent) return null;
  return { id: agentId, ...agent };
}

export function isHarnessAgent(agentId) {
  return typeof agentId === "string" && (agentId === "orchestrator-dev" || agentId.startsWith("sdd-"));
}

export function maxMemoryConfidence(policy, agentId) {
  return policy.memory?.write?.[agentId] ?? "none";
}

export function sourceRoots(policy) {
  return policy.paths?.sourceRoots ?? ["src/**"];
}

export function runtimeDir(root) {
  const installed = path.join(root, ".sdd", "runtime");
  if (fs.existsSync(installed)) return installed;
  return path.join(root, "harness", "runtime");
}

export function assetDir(root, kind) {
  const installed = path.join(root, ".sdd", "assets", kind);
  if (fs.existsSync(installed)) return installed;
  return path.join(root, "harness", kind);
}

export { HERE };
