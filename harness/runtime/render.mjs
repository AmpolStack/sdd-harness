import fs from "node:fs";
import path from "node:path";
import { assetDir, agentIds, sourceRoots } from "./policy.mjs";

export function splitFrontmatter(text) {
  const source = String(text ?? "");
  if (!source.startsWith("---\n") && !source.startsWith("---\r\n")) {
    return { data: {}, body: source.trim() };
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {}, body: source.trim() };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!field) continue;
    data[field[1]] = field[2].replace(/^["']|["']$/g, "").trim();
  }
  return { data, body: source.slice(match[0].length).trim() };
}

export function readAsset(root, kind, id, file = null) {
  const base = assetDir(root, kind);
  const target = file ? path.join(base, id, file) : path.join(base, id);
  return fs.readFileSync(target, "utf8");
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ""));
}

export function toolsFor(agent) {
  const tools = ["Read", "Glob", "Grep"];
  if (agent.write?.length) tools.push("Write", "Edit");
  if (agent.bash?.length) tools.push("Bash");
  // Navori's agent contract only allows a scoped delegation list, never a bare
  // `Agent` grant. The hook remains the deterministic layer; this is the
  // declarative one.
  if (agent.delegate?.length) tools.push(`Agent(${agent.delegate.join(", ")})`);
  return tools;
}

export function renderClaudeAgent(policy, id, body) {
  const agent = policy.agents[id];
  const lines = [
    "---",
    `name: ${yamlString(id)}`,
    `description: ${yamlString(agent.description)}`,
    `tools: ${toolsFor(agent).join(", ")}`,
  ];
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

export function permissionRules(policy, agent, id = agent.id) {
  const rules = [];
  const push = (action, resource, effect) => rules.push({ action, resource, effect });
  const memoryRoot = policy.paths?.memory ?? ".sdd/memory/entries";
  const specs = policy.paths?.specs ?? "specs";

  push("edit", "*", "deny");
  for (const scope of agent.write ?? []) push("edit", scope, "allow");

  const memoryMaximum = policy.memory?.write?.[id] ?? "none";
  if (memoryMaximum === "provisional" || memoryMaximum === "authoritative") {
    push("edit", `${memoryRoot}/**`, "allow");
  }

  if (id !== "sdd-archiver") {
    push("edit", `${specs}/**/.approved`, "deny");
    push("edit", `${specs}/**/archive/**`, "deny");
  } else {
    push("edit", `${specs}/**/.approved`, "allow");
  }
  if (id !== "sdd-specifier") {
    push("edit", `${specs}/**/spec.md`, "deny");
  }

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
  const agent = policy.agents[id];
  // OpenCode only offers primary and `all` agents in the session picker.
  // Every harness agent has a direct command, so a phase agent must be
  // selectable directly and still be usable through the subagent tool.
  const mode = agent.mode === "primary" ? "primary" : "all";
  const lines = [
    "---",
    `description: ${yamlString(agent.description)}`,
    `mode: ${mode}`,
  ];
  if (mode !== "primary") lines.push("steps: 80");
  lines.push("permissions:");
  for (const rule of permissionRules(policy, agent, id)) {
    lines.push(`  - action: ${rule.action}`);
    lines.push(`    resource: ${yamlString(rule.resource)}`);
    lines.push(`    effect: ${rule.effect}`);
  }
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

export function renderClaudeCommand(policy, id, command, body) {
  const agent = policy.agents[command.agent];
  const lines = [
    "---",
    `description: ${yamlString(command.description)}`,
    `argument-hint: ${yamlString(command.usage ?? "")}`,
    "disable-model-invocation: true",
  ];
  if (agent?.mode !== "primary") {
    lines.push("context: fork");
    lines.push(`agent: ${command.agent}`);
    lines.push("background: false");
  }
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

export function renderOpencodeCommand(policy, id, command, body) {
  const agent = policy.agents[command.agent];
  const subagent = agent?.mode === "primary" ? "false" : "true";
  return [
    "---",
    `description: ${yamlString(command.description)}`,
    `agent: ${command.agent}`,
    `subagent: ${subagent}`,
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
    args: ["${CLAUDE_PROJECT_DIR}/.claude/hooks/sdd-hook.mjs", event],
    timeout: 10,
    statusMessage: `sdd-harness: ${event}`,
  };
}

export function renderClaudeSettings(policy) {
  const denied = [];
  for (const pattern of policy.deniedCommands ?? []) {
    const trimmed = pattern.trim();
    if (!trimmed) continue;
    denied.push(`Bash(${trimmed} *)`);
  }
  return {
    hooks: {
      PreToolUse: [
        { matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [hookHandler("pre-write")] },
        { matcher: "Bash|PowerShell", hooks: [hookHandler("pre-bash")] },
        { matcher: "Agent|Task", hooks: [hookHandler("pre-delegation")] },
      ],
      SubagentStart: [{ hooks: [hookHandler("subagent-start")] }],
      SubagentStop: [{ hooks: [hookHandler("subagent-stop")] }],
      UserPromptSubmit: [{ hooks: [hookHandler("prompt")] }],
      SessionStart: [{ hooks: [hookHandler("session-start")] }],
      SessionEnd: [{ hooks: [hookHandler("session-end")] }],
      PostToolUse: [
        { matcher: "Write|Edit|MultiEdit|NotebookEdit", hooks: [hookHandler("post-write")] },
        { matcher: "Bash|PowerShell", hooks: [hookHandler("post-bash")] },
      ],
      PostToolUseFailure: [
        { matcher: "Bash|PowerShell", hooks: [hookHandler("post-bash-fail")] },
      ],
    },
    permissions: { deny: [...new Set(denied)] },
  };
}

export function renderOpencodeConfig(policy) {
  const permissions = [];
  for (const pattern of policy.deniedCommands ?? []) {
    const trimmed = pattern.trim();
    if (!trimmed) continue;
    permissions.push({ action: "shell", resource: `${trimmed} *`, effect: "deny" });
  }
  permissions.push({ action: "edit", resource: ".sdd/state/**", effect: "deny" });
  permissions.push({ action: "edit", resource: ".sdd/runtime/**", effect: "deny" });
  return {
    $schema: "https://opencode.ai/config.json",
    permissions,
  };
}

export function sourceScopeSummary(policy) {
  return sourceRoots(policy).join(", ");
}

export function listAgents(policy) {
  return agentIds(policy);
}
