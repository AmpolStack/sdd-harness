import path from "node:path";

const WRITE_TOOLS = /^(write|edit|multiedit|notebookedit|patch)$/i;
const SHELL_TOOLS = /^(bash|shell|powershell)$/i;
const DELEGATION_TOOLS = /^(task|subagent|agent)$/i;

function deny(code, reason, advice) {
  return { decision: "deny", code, reason, advice };
}

function allow(code = "ALLOWED") {
  return { decision: "allow", code, reason: "", advice: "" };
}

export function toRelative(root, target) {
  if (!target) return null;
  const absolute = path.isAbsolute(target)
    ? path.resolve(target)
    : path.resolve(root, target);
  const relative = path.relative(root, absolute);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join("/");
}

export function isWriteScope(relative, policy) {
  if (!relative) return false;
  const design = (policy.paths?.design ?? "DESIGN.md").replace(/\\/g, "/");
  const artifacts = (policy.paths?.artifacts ?? "design").replace(/\/$/, "");
  if (relative === design) return true;
  return relative.startsWith(`${artifacts}/`);
}

/** Split a single command into its base and an optional `>` redirect target. */
export function splitRedirect(command) {
  const text = String(command ?? "").trim().replace(/\s+2>&1\s*$/, "");
  const match = /^(.*?)\s*>>?\s*(\S+)\s*$/.exec(text);
  if (!match) return { base: text, redirect: null };
  return { base: match[1].trim(), redirect: match[2] };
}

function isAllowedCommand(base, patterns) {
  const normalized = base.replace(/\s+/g, " ").trim();
  return patterns.some((pattern) => {
    const expected = String(pattern).replace(/\s+/g, " ").trim();
    if (expected.endsWith("*")) {
      return normalized.startsWith(expected.slice(0, -1).trim());
    }
    return normalized === expected || normalized.startsWith(`${expected} `);
  });
}

function isDeniedCommand(command, denied) {
  const normalized = command.replace(/\s+/g, " ").trim();
  return (denied ?? []).some((pattern) => {
    const expected = String(pattern).replace(/\s+/g, " ").trim();
    return normalized === expected || normalized.startsWith(`${expected} `);
  });
}

export function evaluateWrite({ root, target, policy, lint }) {
  const relative = toRelative(root, target);
  if (!relative) {
    return deny(
      "PATH_OUTSIDE",
      `the path ${JSON.stringify(String(target ?? ""))} is outside the project root`,
      "Write only inside the project.",
    );
  }
  if (!isWriteScope(relative, policy)) {
    return deny(
      "WRITE_SCOPE",
      `${relative} is outside this agent's write scope`,
      `Write only ${policy.paths?.design ?? "DESIGN.md"} or files under ${policy.paths?.artifacts ?? "design"}/.`,
    );
  }
  const design = policy.paths?.design ?? "DESIGN.md";
  if (relative === design && lint && Number(lint.errors ?? 0) > 0) {
    return deny(
      "LINT_BLOCKED",
      `the latest lint reported ${lint.errors} error(s)`,
      "Fix the draft and run /design-lint again before publishing DESIGN.md.",
    );
  }
  return allow();
}

export function evaluateBash({ root, command, policy }) {
  const text = String(command ?? "").trim();
  if (!text) return deny("BASH_DENIED", "the shell command is empty", "Run an allowlisted design command.");

  if (isDeniedCommand(text, policy.deniedCommands)) {
    return deny("BASH_DENIED", "the command matches the global denylist", "Destructive commands are never allowed.");
  }
  if (/(`|\$\(|&&|\|\||;|\|)/.test(text)) {
    return deny(
      "BASH_CHAIN",
      "chained or interpolated commands are not allowed",
      "Run one allowlisted command per tool call.",
    );
  }

  const { base, redirect } = splitRedirect(text);
  if (!isAllowedCommand(base, policy.agents?.["design-specifier"]?.bash ?? [])) {
    return deny(
      "BASH_DENIED",
      `the command is not in the design-specifier allowlist: ${base}`,
      "Use npx brandmd, npx designlang, or npx --package @google/design.md designmd.",
    );
  }
  if (redirect) {
    const relative = toRelative(root, redirect);
    if (!relative || !isWriteScope(relative, policy)) {
      return deny(
        "REDIRECT_SCOPE",
        `the redirect target ${JSON.stringify(redirect)} is outside the design scope`,
        "Redirect only to DESIGN.md or design/**.",
      );
    }
  }
  return allow();
}

export function evaluateDelegation() {
  return deny(
    "DELEGATION_DENIED",
    "design-specifier does not delegate",
    "Do the design work directly; report a blocker if a task is out of scope.",
  );
}

export function evaluateToolCall({ root, policy, agentId, toolName, toolInput = {}, lint = null }) {
  if (agentId !== "design-specifier") return allow("NOT_DESIGN_AGENT");
  const tool = String(toolName ?? "");

  if (DELEGATION_TOOLS.test(tool)) return evaluateDelegation();

  if (WRITE_TOOLS.test(tool)) {
    const target = toolInput.file_path ?? toolInput.filePath ?? toolInput.path ?? toolInput.file ?? "";
    return evaluateWrite({ root, target, policy, lint });
  }

  if (SHELL_TOOLS.test(tool)) {
    return evaluateBash({ root, command: toolInput.command ?? toolInput.cmd ?? "", policy });
  }

  return allow();
}
