#!/usr/bin/env node
/**
 * Claude Code adapter. One entry point for every hook event:
 *   node .claude/hooks/sdd-hook.mjs pre-write
 * The hook reads the event JSON from stdin and returns the Claude Code JSON
 * decision format. It never relies on the model obeying a prompt.
 */
import fs from "node:fs";
import path from "node:path";
import {
  evaluateDelegation,
  evaluateToolCall,
} from "../../.sdd/runtime/guard.mjs";
import { isHarnessAgent, loadPolicy, resolveAgent } from "../../.sdd/runtime/policy.mjs";
import {
  audit,
  ensureDir,
  issueGrant,
  readHalt,
  readJson,
  readSession,
  writeJson,
  writeSession,
} from "../../.sdd/runtime/state.mjs";
import { parseVerdict, recordReview, recordTestEvidence, runGate } from "../../.sdd/runtime/gatekeeper.mjs";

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

function policy() {
  return loadPolicy(ROOT);
}

function agentOf(input, session) {
  const raw = input.agent_type || input.agentType || input.agent || null;
  if (raw) return String(raw).replace(/^.*:/, "");
  return session?.active ? session.agent : null;
}

function deny(code, reason, advice = "") {
  const detail = advice ? `${reason}. ${advice}` : reason;
  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `[${code}] ${detail}`,
      },
    })}\n`,
  );
}

function allowSilently() {
  process.exit(0);
}

function writeSessionFromPrompt(input, policyValue) {
  const text = String(input.prompt ?? "");
  const command = /^\/(sdd-[a-z-]+|quick-[a-z-]+)\s+([^\s]+)/.exec(text.trim());
  if (!command) return readSession(ROOT, policyValue);
  const name = command[1];
  const feature = command[2].replace(/^["']|["']$/g, "");
  const definition = policyValue.commands[name];
  if (!definition) return readSession(ROOT, policyValue);
  const modeMatch = /--mode\s+(auto|interactive|step)\b/.exec(text);
  const current = readSession(ROOT, policyValue);
  const mode = modeMatch?.[1] ?? current.mode ?? policyValue.modes.default;
  const flow = name.startsWith("quick-") ? "quick" : "full";
  return writeSession(ROOT, policyValue, {
    active: true,
    mode,
    feature,
    flow,
    agent: definition.agent,
    command: name,
  });
}

function gatePhaseFor(agentId) {
  return {
    "sdd-specifier": "post-specifier",
    "sdd-planner": "post-planner",
    "sdd-implementer": "post-implementer",
    "sdd-test-runner": "post-test-runner",
    "sdd-reviewer": "post-reviewer",
    "sdd-archiver": "post-archiver",
  }[agentId] ?? null;
}

function handle() {
  const input = readInput();
  const policyValue = policy();
  const session = readSession(ROOT, policyValue);
  const agentId = agentOf(input, session);

  if (EVENT === "session-start") {
    ensureDir(path.join(ROOT, ".sdd", "state"));
    ensureDir(path.join(ROOT, ".sdd", "memory", "entries"));
    ensureDir(path.join(ROOT, ".sdd", "handoffs"));
    if (!fs.existsSync(path.join(ROOT, policyValue.modes.stateFile))) {
      writeSession(ROOT, policyValue, { active: false, mode: policyValue.modes.default });
    }
    const active = readSession(ROOT, policyValue);
    process.stdout.write(
      `sdd-harness ${policyValue.version}: mode=${active.mode} active=${active.active} feature=${active.feature ?? "none"}\n`,
    );
    return allowSilently();
  }

  if (EVENT === "session-end") {
    writeSession(ROOT, policyValue, { active: false });
    return allowSilently();
  }

  if (EVENT === "prompt") {
    writeSessionFromPrompt(input, policyValue);
    return allowSilently();
  }

  if (EVENT === "subagent-start") {
    const target = agentOf(input, session);
    if (target && isHarnessAgent(target) && resolveAgent(policyValue, target)) {
      const agent = resolveAgent(policyValue, target);
      issueGrant(ROOT, policyValue, {
        agentId: target,
        parentAgent: session.agent,
        scope: [...(agent.write ?? []), ...(agent.memory !== "none" && agent.memory !== "read" ? [policyValue.paths.memory] : [])],
      });
      audit(ROOT, policyValue, { type: "grant.issued", agentId: target, agentIdRaw: input.agent_id ?? null });
    }
    return allowSilently();
  }

  if (EVENT === "subagent-stop") {
    const target = agentOf(input, session);
    const phase = gatePhaseFor(target);
    if (!phase) return allowSilently();
    const feature = session.feature;
    if (!feature) return allowSilently();
    const result = runGate({
      root: ROOT,
      policy: policyValue,
      phase,
      feature,
      message: input.last_assistant_message ?? input.lastAssistantMessage ?? "",
    });
    audit(ROOT, policyValue, {
      type: "gate",
      phase,
      feature,
      status: result.status,
      code: result.code ?? null,
      agentId: target,
    });
    if (result.status === "PASS" && target === "sdd-archiver") {
      writeSession(ROOT, policyValue, { active: false, completedFeature: feature });
    }
    return allowSilently();
  }

  if (EVENT === "post-write") {
    const toolInput = input.tool_input ?? {};
    const filePath = toolInput.file_path || toolInput.filePath || toolInput.path || "";
    const memoryRoot = policyValue.paths?.memory ?? ".sdd/memory/entries";
    if (String(filePath).replace(/\\/g, "/").includes(memoryRoot)) {
      const entry = readJson(path.resolve(ROOT, filePath), null);
      audit(ROOT, policyValue, {
        type: "memory.saved",
        source_agent: entry?.source_agent ?? agentId,
        confidence: entry?.confidence ?? "unknown",
        status: entry?.status ?? "unknown",
        path: filePath,
      });
    }
    return allowSilently();
  }

  if (EVENT === "post-bash" || EVENT === "post-bash-fail") {
    if (agentId !== "sdd-test-runner") return allowSilently();
    const command = String(input.tool_input?.command ?? "");
    if (!/\b(test|coverage|pytest|vitest|jest|cargo test|go test)\b/i.test(command)) return allowSilently();
    const response = input.tool_response ?? {};
    const exitCode = EVENT === "post-bash-fail" ? 1 : Number(response.exit_code ?? response.exitCode ?? response.code ?? 0);
    const summary = String(response.stdout ?? response.output ?? response.stderr ?? response ?? "").trim().split(/\r?\n/).slice(-1)[0] ?? "";
    const feature = session.feature;
    if (feature) {
      recordTestEvidence({ root: ROOT, policy: policyValue, feature, command, exitCode, summary: summary.slice(0, 300) });
    }
    return allowSilently();
  }

  if (EVENT === "pre-delegation") {
    const halt = readHalt(ROOT, policyValue);
    if (halt) {
      deny(
        halt.code ?? "HALT",
        `the Gatekeeper halted ${halt.phase} for ${halt.feature}: ${halt.reason}`,
        halt.advice ?? "Resolve the diagnostic before delegating again.",
      );
      return;
    }
    const target = input.tool_input?.subagent_type || input.tool_input?.agent || input.tool_input?.agentId;
    const decision = evaluateDelegation({
      policy: policyValue,
      agentId,
      target,
      session,
    });
    audit(ROOT, policyValue, { type: "delegation", agentId, target, decision: decision.decision, code: decision.code });
    if (decision.decision === "deny") return deny(decision.code, decision.reason, decision.advice);
    return allowSilently();
  }

  if (EVENT === "pre-write" || EVENT === "pre-bash") {
    const toolName = input.tool_name ?? "";
    const toolInput = input.tool_input ?? {};
    const decision = evaluateToolCall({
      policy: policyValue,
      root: ROOT,
      agentId,
      session,
      toolName,
      toolInput,
    });
    audit(ROOT, policyValue, {
      type: "tool",
      event: EVENT,
      agentId,
      tool: toolName,
      decision: decision.decision,
      code: decision.code,
      target: toolInput.file_path ?? toolInput.command ?? toolInput.subagent_type ?? null,
    });
    if (decision.decision === "deny") return deny(decision.code, decision.reason, decision.advice);
    return allowSilently();
  }

  return allowSilently();
}

try {
  handle();
} catch (error) {
  // Fail closed: a broken guardrail must never silently allow a write.
  process.stderr.write(`sdd-harness hook failure: ${error.message}\n`);
  process.exit(2);
}
