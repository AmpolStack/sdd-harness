import {
  isUnder,
  matchCommand,
  matchesAny,
  normalizePath,
  toRelative,
} from "./glob.mjs";
import { isHarnessAgent, maxMemoryConfidence, resolveAgent } from "./policy.mjs";
import { findGrant, isApprovedSpec } from "./state.mjs";

const WRITE_TOOLS = new Set([
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "write",
  "edit",
  "patch",
]);
const BASH_TOOLS = new Set(["Bash", "PowerShell", "bash", "shell"]);
const DELEGATION_TOOLS = new Set(["Agent", "Task", "task", "subagent", "agent"]);

const PROTECTED_PREFIXES = [
  ".sdd/state",
  ".sdd/runtime",
  ".sdd/policy.json",
  ".sdd/manifest.json",
  ".git",
];

function allow(code = "ALLOW", reason = "allowed") {
  return { decision: "allow", code, reason };
}

function deny(code, reason, advice = "") {
  return { decision: "deny", code, reason, advice };
}

function effectiveAgent(policy, agentId, session) {
  const id = agentId || (session?.active ? session.agent : null);
  if (!id) return { id: null, agent: null, unknown: false };
  const agent = resolveAgent(policy, id);
  return { id, agent, unknown: !agent };
}

function blockedUnknown(agentId, session) {
  return isHarnessAgent(agentId) || Boolean(session?.active);
}

export function isProtectedPath(relPath) {
  return PROTECTED_PREFIXES.some((prefix) => isUnder(relPath, prefix));
}

function entryError(entry) {
  if (!entry || typeof entry !== "object") return "memory entry must be a JSON object";
  for (const field of ["title", "topic", "source_agent", "confidence", "status", "timestamp", "body"]) {
    if (typeof entry[field] !== "string" || entry[field].trim() === "") {
      return `memory entry is missing a non-empty ${field}`;
    }
  }
  if (!Object.prototype.hasOwnProperty.call(entry, "feature")) {
    return "memory entry is missing feature (use null only for a global decision)";
  }
  if (entry.feature !== null && typeof entry.feature !== "string") {
    return "memory entry feature must be a string or null";
  }
  if (!["provisional", "authoritative"].includes(entry.confidence)) {
    return `invalid confidence: ${entry.confidence}`;
  }
  if (Number.isNaN(Date.parse(entry.timestamp))) return "timestamp must be an ISO date";
  return null;
}

export function evaluateMemoryWrite({ policy, agentId, content }) {
  const maximum = maxMemoryConfidence(policy, agentId);
  if (maximum === "none" || maximum === "read") {
    return deny(
      "MEMORY_CONFIDENCE",
      `${agentId} cannot write memory (maximum: ${maximum})`,
      "Only sdd-implementer (provisional) and sdd-archiver (authoritative) may write memory entries.",
    );
  }

  let entry;
  try {
    entry = typeof content === "string" ? JSON.parse(content) : content;
  } catch {
    return deny(
      "MEMORY_SCHEMA",
      "memory entry is not valid JSON",
      "Write a complete JSON entry with title, topic, source_agent, confidence, status, timestamp and body.",
    );
  }

  const schemaError = entryError(entry);
  if (schemaError) {
    return deny("MEMORY_SCHEMA", schemaError, "See the sdd-memory skill for the entry schema.");
  }
  if (entry.source_agent !== agentId) {
    return deny(
      "MEMORY_PROVENANCE",
      `source_agent is ${entry.source_agent}, expected ${agentId}`,
      "The source_agent must name the agent performing the write.",
    );
  }
  if (entry.confidence === "authoritative" && maximum !== "authoritative") {
    return deny(
      "MEMORY_CONFIDENCE",
      `${agentId} cannot write confidence: authoritative`,
      "Only sdd-archiver can promote authoritative memory.",
    );
  }
  if (agentId === "sdd-archiver" && entry.confidence !== "authoritative") {
    return deny(
      "MEMORY_CONFIDENCE",
      "sdd-archiver writes authoritative memory only",
      "Promote the decision as authoritative; provisional entries belong to sdd-implementer.",
    );
  }
  if (entry.confidence === "provisional" && !["provisional", "authoritative"].includes(maximum)) {
    return deny("MEMORY_CONFIDENCE", `${agentId} cannot write provisional memory`);
  }
  if (!(policy.memory?.statuses ?? ["active", "superseded", "rejected"]).includes(entry.status)) {
    return deny("MEMORY_STATUS", `invalid memory status: ${entry.status}`);
  }
  return allow("MEMORY_OK", `memory write accepted at confidence ${entry.confidence}`);
}

export function evaluateWrite({ policy, root, agentId, filePath, cwd, content, tool, session }) {
  const relative = toRelative(root, filePath || cwd || "");
  if (relative === null) {
    return deny(
      "PATH_OUTSIDE_ROOT",
      `path escapes the project root: ${filePath}`,
      "Write only inside the repository.",
    );
  }

  if (isProtectedPath(relative)) {
    return deny(
      "PROTECTED_PATH",
      `${relative} is harness state and is not writable by an agent`,
      "The harness runtime owns this path. Do not edit it.",
    );
  }

  const { id, agent, unknown } = effectiveAgent(policy, agentId, session);
  if (!id) return allow("INACTIVE", "no active SDD session; normal repository permissions apply");
  if (unknown) {
    if (blockedUnknown(id, session)) {
      return deny(
        "UNKNOWN_AGENT",
        `unknown agent ${id} has no scoped policy`,
        "Use one of the sdd-* agents or the orchestrator-dev agent.",
      );
    }
    return allow("UNKNOWN_INACTIVE", "unknown non-harness agent outside an SDD session");
  }

  const memoryRoot = policy.paths?.memory ?? ".sdd/memory/entries";
  if (isUnder(relative, memoryRoot)) {
    if (!relative.endsWith(".json")) {
      return deny("MEMORY_SCHEMA", "memory entries must be .json files");
    }
    if (tool !== "Write" && tool !== "write") {
      return deny(
        "MEMORY_WRITE_REQUIRED",
        "memory entries must be written whole with the Write tool",
        "Edit cannot prove the resulting confidence and provenance fields.",
      );
    }
    return evaluateMemoryWrite({ policy, agentId: id, content });
  }

  if (!Array.isArray(agent.write) || agent.write.length === 0) {
    return deny(
      "NO_WRITE",
      `${id} is read-only by design`,
      "Route the change to sdd-specifier, sdd-planner, sdd-implementer or sdd-archiver.",
    );
  }

  const grant = findGrant(root, policy, id);
  if (grant && Array.isArray(grant.scope) && grant.scope.length > 0 && !matchesAny(grant.scope, relative)) {
    return deny(
      "GRANT_SCOPE",
      `${relative} is outside the scoped grant issued for ${id}`,
      "The grant cannot exceed the agent's static scope and may be narrower.",
    );
  }

  if (relative.endsWith("/spec.md") && isApprovedSpec(root, policy, relative)) {
    return deny(
      "SPEC_IMMUTABLE",
      `${relative} is approved and immutable`,
      "Write a delta under specs/<feature>/changes/ or an archive entry instead.",
    );
  }

  if (relative.endsWith("/spec.md") && id !== "sdd-specifier") {
    return deny(
      "SPEC_OWNER",
      `only sdd-specifier may author ${relative}`,
      "The archiver promotes deltas; it does not rewrite the spec.",
    );
  }

  const specsRoot = policy.paths?.specs ?? "specs";
  if (relative.endsWith(`/${policy.immutability?.approvedMarker ?? ".approved"}`)) {
    if (id !== "sdd-archiver" || !relative.startsWith(`${specsRoot}/`)) {
      return deny(
        "APPROVAL_REQUIRED",
        `only sdd-archiver may approve a spec under ${specsRoot}/`,
        "Run /sdd-archive to approve an accepted change.",
      );
    }
    return allow("APPROVAL_OK", "archiver may mark the spec approved");
  }

  if (relative.includes("/archive/") && id !== "sdd-archiver") {
    return deny("ARCHIVE_ONLY", "only sdd-archiver may write archive entries");
  }

  if (!matchesAny(agent.write, relative)) {
    return deny(
      "WRITE_SCOPE",
      `${relative} is outside ${id}'s write scope (${agent.write.join(", ")})`,
      "Stay inside the scope named by the command, or report a blocker.",
    );
  }

  return allow("WRITE_OK", `${relative} is inside ${id}'s write scope`);
}

function hasShellMetacharacters(command) {
  return /[;&|<>`]|\$\(/.test(command);
}

function splitSegments(command) {
  return command
    .split(/\s*(?:&&|\|\||;|\r?\n)\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function stripAssignments(segment) {
  return segment.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s+)+/, "").trim();
}

export function evaluateBash({ policy, agentId, command, session }) {
  const raw = String(command ?? "").trim();
  if (!raw) return deny("BASH_EMPTY", "empty command");

  const lowered = raw.toLowerCase();
  for (const denied of policy.deniedCommands ?? []) {
    if (lowered.includes(String(denied).toLowerCase())) {
      return deny(
        "BASH_DENIED",
        `command contains denied pattern: ${denied}`,
        "Destructive commands are never allowed. Ask the user to run it outside the harness.",
      );
    }
  }

  const { id, agent, unknown } = effectiveAgent(policy, agentId, session);
  if (!id) return allow("INACTIVE", "no active SDD session; destructive denylist only");
  if (unknown) {
    if (blockedUnknown(id, session)) {
      return deny("UNKNOWN_AGENT", `unknown agent ${id} has no shell policy`);
    }
    return allow("UNKNOWN_INACTIVE", "unknown non-harness agent outside an SDD session");
  }

  if (!Array.isArray(agent.bash) || agent.bash.length === 0) {
    return deny("BASH_NO_SHELL", `${id} has no shell permission`);
  }

  if (hasShellMetacharacters(raw)) {
    return deny(
      "BASH_COMPOUND",
      "compound commands, pipes and redirects are not allowed",
      "Run one allowlisted command per tool call.",
    );
  }

  const segments = splitSegments(raw).map(stripAssignments).filter(Boolean);
  if (segments.length === 0) return deny("BASH_EMPTY", "empty command");

  for (const segment of segments) {
    const allowed = agent.bash.some((pattern) => matchCommand(pattern, segment));
    if (!allowed) {
      return deny(
        "BASH_ALLOWLIST",
        `${segment} is not in ${id}'s shell allowlist`,
        `Allowed prefixes: ${agent.bash.join(" | ")}`,
      );
    }
  }
  return allow("BASH_OK", `${id} may run the command`);
}

export function evaluateDelegation({ policy, agentId, target, session }) {
  const { id, agent } = effectiveAgent(policy, agentId, session);
  if (!id) return allow("INACTIVE", "no active SDD session; normal delegation applies");
  if (!agent) {
    return deny("UNKNOWN_AGENT", `unknown agent ${id} cannot delegate`);
  }

  const requested = String(target ?? "").trim();
  if (!requested) {
    return deny("DELEGATION_TARGET", "delegation is missing subagent_type/agent");
  }
  if (requested === "*") {
    return deny("DELEGATION_WILDCARD", "wildcard delegation is forbidden");
  }
  if (id === "orchestrator-dev") {
    if (!agent.delegate.includes(requested)) {
      return deny(
        "DELEGATION_ALLOWLIST",
        `${requested} is not in orchestrator-dev's delegation allowlist`,
        `Allowed: ${agent.delegate.join(", ")}`,
      );
    }
    return allow("DELEGATION_OK", `${requested} is allowlisted`);
  }
  if (requested.startsWith("sdd-")) {
    return deny(
      "DELEGATION_NOT_ALLOWED",
      `${id} may not delegate to ${requested}`,
      "Only orchestrator-dev delegates SDD phases.",
    );
  }
  return allow("DELEGATION_OK", "non-harness delegation");
}

export function evaluateToolCall({ policy, root, agentId, session, toolName, toolInput = {} }) {
  const tool = String(toolName ?? "");
  if (WRITE_TOOLS.has(tool)) {
    const filePath =
      toolInput.file_path ||
      toolInput.filePath ||
      toolInput.path ||
      toolInput.notebook_path ||
      toolInput.notebookPath ||
      "";
    if (!filePath) return deny("WRITE_PATH", "write tool has no file_path");
    const content = toolInput.content ?? toolInput.new_string ?? toolInput.newString ?? "";
    return evaluateWrite({
      policy,
      root,
      agentId,
      filePath,
      cwd: toolInput.cwd,
      content,
      tool,
      session,
    });
  }
  if (BASH_TOOLS.has(tool)) {
    return evaluateBash({ policy, agentId, command: toolInput.command, session });
  }
  if (DELEGATION_TOOLS.has(tool)) {
    const target =
      toolInput.subagent_type ||
      toolInput.subagentType ||
      toolInput.agent ||
      toolInput.agentId ||
      toolInput.subagent ||
      "";
    return evaluateDelegation({ policy, agentId, target, session });
  }
  return allow("TOOL_UNGUARDED", `${tool} has no guardrail`);
}

export function normalizeAgentId(value) {
  const id = String(value ?? "").trim();
  if (!id) return null;
  return normalizePath(id).replace(/^\/+/, "") || null;
}
