import { resolveAgent } from "./policy.mjs";

export function splitFrontmatter(text) {
  const source = String(text ?? "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {}, body: source.trim(), raw: "" };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!field) continue;
    data[field[1]] = field[2].replace(/^["']|["']$/g, "").trim();
  }
  return { data, body: source.slice(match[0].length).trim(), raw: match[1] };
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ""));
}

export function toolsFor(agent) {
  const tools = ["Read", "Glob", "Grep"];
  if (agent.write?.length) tools.push("Write", "Edit");
  if (agent.bash?.length) tools.push("Bash");
  if (agent.delegate?.length) tools.push(`Agent(${agent.delegate.join(", ")})`);
  return tools;
}

export function renderClaudeAgent(policy, id, body) {
  const agent = resolveAgent(policy, id);
  if (!agent) throw new Error(`Unknown agent: ${id}`);
  const lines = [
    "---",
    `name: ${yamlString(id)}`,
    `description: ${yamlString(agent.description)}`,
    `tools: ${toolsFor(agent).join(", ")}`,
  ];
  if ((agent.delegate ?? []).length === 0) lines.push("disallowedTools: Agent, Task");
  if (agent.model) lines.push(`model: ${yamlString(agent.model)}`);
  if (agent.effort) lines.push(`effort: ${yamlString(agent.effort)}`);
  if (Number.isInteger(agent.maxWords)) lines.push(`maxWords: ${agent.maxWords}`);
  if (agent.skills?.length) {
    lines.push("skills:");
    for (const skill of agent.skills) lines.push(`  - ${skill}`);
  }
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

/**
 * OpenCode evaluates rules in order and the last match wins. Broad denies come
 * first; the design scope is allowed after the broad edit deny; the shell
 * allowlist comes after the broad shell deny; delegation is denied last.
 */
export function permissionRules(policy, agent) {
  const rules = [];
  const push = (action, resource, effect) => rules.push({ action, resource, effect });

  push("edit", "*", "deny");
  for (const scope of agent.write ?? []) push("edit", scope, "allow");

  push("read", "*", "allow");
  push("skill", "*", "allow");

  push("shell", "*", "deny");
  for (const pattern of agent.bash ?? []) {
    push("shell", pattern.includes("*") ? pattern : `${pattern} *`, "allow");
  }

  push("subagent", "*", "deny");
  for (const target of agent.delegate ?? []) push("subagent", target, "allow");
  return rules;
}

export function renderOpencodeAgent(policy, id, body) {
  const agent = resolveAgent(policy, id);
  if (!agent) throw new Error(`Unknown agent: ${id}`);
  // OpenCode hides `mode: subagent` from the picker. `all` keeps the agent
  // selectable directly and usable through the task tool.
  const mode = agent.mode === "primary" ? "primary" : "all";
  const lines = [
    "---",
    `description: ${yamlString(agent.description)}`,
    `mode: ${mode}`,
  ];
  if (mode !== "primary") lines.push("steps: 80");
  lines.push("permissions:");
  for (const rule of permissionRules(policy, agent)) {
    lines.push(`  - action: ${rule.action}`);
    lines.push(`    resource: ${yamlString(rule.resource)}`);
    lines.push(`    effect: ${rule.effect}`);
  }
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

export function renderClaudeCommand(policy, id, command, body) {
  const lines = [
    "---",
    `description: ${yamlString(command.description)}`,
    `argument-hint: ${yamlString(command.usage ?? "")}`,
    "disable-model-invocation: true",
    "context: fork",
    `agent: ${command.agent}`,
    "background: false",
    "---",
    "",
    body.trim(),
    "",
  ];
  return lines.join("\n");
}

export function renderOpencodeCommand(policy, id, command, body) {
  return [
    "---",
    `description: ${yamlString(command.description)}`,
    `agent: ${command.agent}`,
    "subagent: true",
    "---",
    "",
    body.trim(),
    "",
  ].join("\n");
}

function hookHandler(event) {
  return {
    type: "command",
    command: "node",
    args: ["${CLAUDE_PROJECT_DIR}/.claude/hooks/design-hook.mjs", event],
    timeout: 10,
    statusMessage: `design-harness: ${event}`,
  };
}

export function renderClaudeSettings(policy) {
  const denied = [];
  for (const pattern of policy.deniedCommands ?? []) {
    const trimmed = pattern.trim();
    if (trimmed) denied.push(`Bash(${trimmed} *)`);
  }
  return {
    hooks: {
      PreToolUse: [
        { matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [hookHandler("pre-write")] },
        { matcher: "Bash|PowerShell", hooks: [hookHandler("pre-bash")] },
        { matcher: "Agent|Task", hooks: [hookHandler("pre-delegation")] },
      ],
      PostToolUse: [
        { matcher: "Bash|PowerShell", hooks: [hookHandler("post-bash")] },
      ],
    },
    permissions: { deny: [...new Set(denied)] },
  };
}

export function renderOpencodeConfig(policy) {
  return {
    $schema: "https://opencode.ai/config.json",
    permissions: [
      { action: "edit", resource: ".design-harness/state/**", effect: "deny" },
      { action: "edit", resource: ".design-harness/runtime/**", effect: "deny" },
      { action: "edit", resource: ".design-harness/policy.json", effect: "deny" },
    ],
  };
}
