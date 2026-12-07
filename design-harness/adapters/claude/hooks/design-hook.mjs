#!/usr/bin/env node
/**
 * Claude Code adapter. One entry point for every hook event:
 *   node .claude/hooks/design-hook.mjs pre-write
 * The event JSON arrives on stdin. The hook returns the Claude Code deny JSON
 * and never relies on the model obeying a prompt.
 */
import fs from "node:fs";
import path from "node:path";
import { evaluateDelegation, evaluateToolCall } from "../../.design-harness/runtime/guard.mjs";
import { loadPolicy } from "../../.design-harness/runtime/policy.mjs";
import { readLintState, writeLintState } from "../../.design-harness/runtime/state.mjs";

const EVENT = process.argv[2] ?? "pre-write";
const ROOT = path.resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

function readInput() {
  try {
    const raw = fs.readFileSync(0, "utf8");
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function agentOf(input) {
  const raw = input.agent_type || input.agentType || input.agent || null;
  if (raw) return String(raw).replace(/^.*:/, "");
  return null;
}

function deny(code, reason, advice = "") {
  const detail = advice ? `${reason}. ${advice}` : reason;
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `[${code}] ${detail}`,
    },
  })}\n`);
}

function allowSilently() {
  process.exit(0);
}

function lintCommand(command) {
  return /designmd\s+lint|@google\/design\.md.*\blint\b/.test(String(command ?? ""));
}

function handle() {
  const input = readInput();
  const policy = loadPolicy(ROOT);
  const agentId = agentOf(input);

  if (EVENT === "pre-delegation") {
    if (agentId !== "design-specifier") return allowSilently();
    const decision = evaluateDelegation();
    deny(decision.code, decision.reason, decision.advice);
    return;
  }

  if (EVENT === "pre-write") {
    const toolInput = input.tool_input ?? {};
    const decision = evaluateToolCall({
      root: ROOT,
      policy,
      agentId,
      toolName: input.tool_name ?? "Write",
      toolInput,
      lint: readLintState(ROOT, policy),
    });
    if (decision.decision === "deny") deny(decision.code, decision.reason, decision.advice);
    return allowSilently();
  }

  if (EVENT === "pre-bash") {
    const toolInput = input.tool_input ?? {};
    const decision = evaluateToolCall({
      root: ROOT,
      policy,
      agentId,
      toolName: input.tool_name ?? "Bash",
      toolInput,
    });
    if (decision.decision === "deny") deny(decision.code, decision.reason, decision.advice);
    return allowSilently();
  }

  if (EVENT === "post-bash") {
    const command = String(input.tool_input?.command ?? "");
    if (!lintCommand(command)) return allowSilently();
    const response = input.tool_response ?? {};
    const exitCode = Number(response.exit_code ?? response.exitCode ?? response.code ?? 0);
    const output = String(response.stdout ?? response.output ?? response.stderr ?? "");
    writeLintState(ROOT, policy, { command, exitCode, output });
    return allowSilently();
  }

  if (EVENT === "session-start") {
    process.stdout.write(`design-harness ${policy.version}: design-specifier ready (DESIGN.md owner)\n`);
    return allowSilently();
  }

  return allowSilently();
}

try {
  handle();
} catch (error) {
  // Fail closed: a broken guardrail must never silently allow a write.
  process.stderr.write(`design-harness hook failure: ${error.message}\n`);
  process.exit(2);
}
