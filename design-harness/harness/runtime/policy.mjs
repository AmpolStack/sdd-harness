import fs from "node:fs";
import path from "node:path";

/**
 * Resolve the design-harness root.
 *
 * The source repository keeps the canonical policy at `harness/policy.json`.
 * An installed project keeps it at `.design-harness/policy.json`. The walk-up
 * only accepts a policy whose `name` is `design-harness`, so running from the
 * parent SDD harness cannot bind to the wrong policy.
 */
export function findProjectRoot(start = process.cwd()) {
  if (process.env.DESIGN_HARNESS_ROOT) {
    return path.resolve(process.env.DESIGN_HARNESS_ROOT);
  }
  if (process.env.CLAUDE_PROJECT_DIR) {
    return path.resolve(process.env.CLAUDE_PROJECT_DIR);
  }
  let current = path.resolve(start);
  for (;;) {
    if (isDesignPolicy(path.join(current, ".design-harness", "policy.json"))) {
      return current;
    }
    if (isDesignPolicy(path.join(current, "harness", "policy.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(start);
    current = parent;
  }
}

function isDesignPolicy(file) {
  if (!fs.existsSync(file)) return false;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")).name === "design-harness";
  } catch {
    return false;
  }
}

export function policyPath(root) {
  const installed = path.join(root, ".design-harness", "policy.json");
  if (isDesignPolicy(installed)) return installed;
  return path.join(root, "harness", "policy.json");
}

export function loadPolicy(root) {
  const file = policyPath(root);
  const policy = JSON.parse(fs.readFileSync(file, "utf8"));
  validatePolicy(policy);
  return policy;
}

export function validatePolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== "object") errors.push("policy must be an object");
  if (policy.name !== "design-harness") errors.push('name must be "design-harness"');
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

  for (const [name, command] of Object.entries(policy.commands ?? {})) {
    if (!policy.agents?.[command.agent]) {
      errors.push(`commands.${name}.agent references unknown agent ${command.agent}`);
    }
    if (!command.skill) errors.push(`commands.${name}.skill is required`);
  }

  for (const [name, guardrail] of Object.entries(policy.guardrails ?? {})) {
    if (!guardrail.hook) errors.push(`guardrails.${name}.hook is required`);
    if (!policy.hooks?.[guardrail.hook]) errors.push(`guardrails.${name} has no hook ${guardrail.hook}`);
  }

  for (const [name, hook] of Object.entries(policy.hooks ?? {})) {
    if (!hook.event) errors.push(`hooks.${name}.event is required`);
    if (hook.mode === "advisory") {
      errors.push(`hooks.${name} is advisory; design guards must be deterministic`);
    }
  }

  if (errors.length > 0) {
    const error = new Error(`Invalid design-harness policy:\n- ${errors.join("\n- ")}`);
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
  return agent ? { id: agentId, ...agent } : null;
}

export function isDesignAgent(agentId) {
  return typeof agentId === "string" && agentId === "design-specifier";
}

export function assetDir(root, kind) {
  const installed = path.join(root, ".design-harness", "assets", kind);
  if (fs.existsSync(installed)) return installed;
  return path.join(root, "harness", kind);
}

export function runtimeDir(root) {
  const installed = path.join(root, ".design-harness", "runtime");
  if (fs.existsSync(installed)) return installed;
  return path.join(root, "harness", "runtime");
}
