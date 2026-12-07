/**
 * OpenCode adapter for the SDD harness.
 *
 * Two layers:
 * 1. Agent `permissions` in `.opencode/agents/*.md` (declarative, engine-enforced).
 * 2. This plugin (dynamic: spec immutability, memory provenance, HALT, scoped grants).
 *
 * A denial throws before the tool executes. The engine's own permission rules
 * remain the first line of defence if a future OpenCode version changes the
 * plugin hook contract.
 */
import {
  evaluateToolCall,
} from "../../.sdd/runtime/guard.mjs";
import { isHarnessAgent, loadPolicy } from "../../.sdd/runtime/policy.mjs";
import {
  audit,
  issueGrant,
  readHalt,
  readJson,
  readSession,
  writeSession,
} from "../../.sdd/runtime/state.mjs";
import { recordReview, recordTestEvidence, runGate, parseVerdict } from "../../.sdd/runtime/gatekeeper.mjs";
import { toRelative } from "../../.sdd/runtime/glob.mjs";

const PHASES = {
  "sdd-specifier": "post-specifier",
  "sdd-planner": "post-planner",
  "sdd-implementer": "post-implementer",
  "sdd-test-runner": "post-test-runner",
  "sdd-reviewer": "post-reviewer",
  "sdd-archiver": "post-archiver",
};

function toolNameOf(event) {
  return String(event?.tool ?? event?.name ?? event?.toolName ?? event?.input?.tool ?? "");
}

function toolInputOf(event) {
  return event?.input ?? event?.args ?? event?.toolInput ?? event?.arguments ?? {};
}

function sessionIdOf(event) {
  return event?.sessionID ?? event?.sessionId ?? event?.session?.id ?? event?.session?.sessionID ?? null;
}

function textFromMessage(message) {
  const content = message?.content ?? message?.parts ?? message?.text ?? "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text ?? part?.content ?? ""))
      .join("\n");
  }
  return "";
}

async function lastAssistantText(ctx, sessionID) {
  try {
    const messages = await ctx.session.context({ sessionID });
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message?.role === "assistant" || message?.type === "assistant") {
        const text = textFromMessage(message);
        if (text.trim()) return text;
      }
    }
  } catch {
    // Context is best-effort; the gate will report missing evidence.
  }
  return "";
}

export default {
  id: "sdd-harness",

  async setup(ctx) {
    const directory = ctx.location?.directory ?? ctx.app?.path?.cwd ?? process.cwd();
    const root = directory;
    const policy = loadPolicy(root);
    const controller = new AbortController();

    const agentFor = async (sessionID) => {
      if (sessionID) {
        try {
          const session = await ctx.session.get({ sessionID });
          const agent = session?.agent ?? session?.agentID ?? session?.agentId ?? session?.config?.agent;
          if (agent) return String(agent);
        } catch {
          // fall through to local state
        }
      }
      const state = readSession(root, policy);
      return state.active ? state.agent : null;
    };

    const featureFor = () => readSession(root, policy).feature;

    const deny = (code, reason, advice = "") => {
      const error = new Error(`[${code}] ${reason}${advice ? `. ${advice}` : ""}`);
      error.name = `SddHarness:${code}`;
      error.code = code;
      error.sdd = { code, reason, advice };
      throw error;
    };

    const before = async (event) => {
      const tool = toolNameOf(event);
      const input = toolInputOf(event);
      const sessionID = sessionIdOf(event);
      const agentId = await agentFor(sessionID);
      const session = readSession(root, policy);

      if (/^(task|subagent|agent)$/i.test(tool)) {
        const halt = readHalt(root, policy);
        if (halt) {
          deny(
            halt.code ?? "HALT",
            `the Gatekeeper halted ${halt.phase} for ${halt.feature}: ${halt.reason}`,
            halt.advice ?? "Resolve the diagnostic before delegating again.",
          );
        }
        const target = input.subagent_type ?? input.subagentType ?? input.agent ?? input.agentId ?? input.subagent;
        const decision = evaluateToolCall({
          policy,
          root,
          agentId,
          session,
          toolName: tool,
          toolInput: input,
        });
        audit(root, policy, { type: "delegation", agentId, target, decision: decision.decision, code: decision.code });
        if (decision.decision === "deny") deny(decision.code, decision.reason, decision.advice);
        return;
      }

      const decision = evaluateToolCall({
        policy,
        root,
        agentId,
        session,
        toolName: tool,
        toolInput: input,
      });
      audit(root, policy, {
        type: "tool",
        agentId,
        tool,
        decision: decision.decision,
        code: decision.code,
        target: input.filePath ?? input.file_path ?? input.path ?? input.command ?? null,
      });
      if (decision.decision === "deny") deny(decision.code, decision.reason, decision.advice);
    };

    const after = async (event) => {
      const tool = toolNameOf(event);
      const input = toolInputOf(event);
      const sessionID = sessionIdOf(event);
      const agentId = await agentFor(sessionID);
      const session = readSession(root, policy);
      const output = event?.output ?? event?.result ?? event?.response ?? {};

      if (/^(write|edit|patch)$/i.test(tool)) {
        const filePath = input.filePath ?? input.file_path ?? input.path ?? "";
        const memoryRoot = policy.paths?.memory ?? ".sdd/memory/entries";
        const relative = toRelative(root, filePath) ?? filePath.replace(/\\/g, "/");
        if (relative.startsWith(`${memoryRoot}/`)) {
          const entry = readJson(filePath, null);
          audit(root, policy, {
            type: "memory.saved",
            source_agent: entry?.source_agent ?? agentId,
            confidence: entry?.confidence ?? "unknown",
            status: entry?.status ?? "unknown",
            path: relative,
          });
        }
      }

      if (/^(bash|shell)$/i.test(tool) && agentId === "sdd-test-runner") {
        const command = String(input.command ?? "");
        if (/\b(test|coverage|pytest|vitest|jest|cargo test|go test)\b/i.test(command)) {
          const failed = event?.status === "error" || event?.status === "failed";
          const exitCode = failed ? 1 : Number(output.exitCode ?? output.exit_code ?? output.code ?? 0);
          const summary = String(output.stdout ?? output.output ?? output.stderr ?? event?.error?.message ?? "").trim().split(/\r?\n/).slice(-1)[0] ?? "";
          const feature = session.feature;
          if (feature) {
            recordTestEvidence({
              root,
              policy,
              feature,
              command,
              exitCode,
              summary: summary.slice(0, 300),
            });
          }
        }
      }
    };

    await ctx.tool.hook("execute.before", before);
    await ctx.tool.hook("execute.after", after);

    await ctx.session.hook("prompt", (event) => {
      const text = String(event?.prompt?.text ?? "");
      const command = /^\/(sdd-[a-z-]+|quick-[a-z-]+)\s+([^\s]+)/.exec(text.trim());
      if (!command) return;
      const definition = policy.commands[command[1]];
      if (!definition) return;
      const feature = command[2].replace(/^["']|["']$/g, "");
      const mode = /--mode\s+(auto|interactive|step)\b/.exec(text)?.[1] ?? readSession(root, policy).mode;
      const previous = readSession(root, policy);
      writeSession(root, policy, {
        active: true,
        mode: mode ?? policy.modes.default,
        feature,
        flow: command[1].startsWith("quick-") ? "quick" : "full",
        agent: definition.agent,
        command: command[1],
        previousFeature: previous.feature,
      });
    });

    const subagentStart = async (event) => {
      const agentId = event?.agent ?? event?.agentId ?? event?.agent_type ?? null;
      if (!agentId || !isHarnessAgent(String(agentId))) return;
      const session = readSession(root, policy);
      issueGrant(root, policy, { agentId: String(agentId), parentAgent: session.agent, scope: [] });
      audit(root, policy, { type: "grant.issued", agentId: String(agentId) });
    };

    const onIdle = async (event) => {
      const sessionID = event?.data?.sessionID ?? event?.sessionID ?? event?.properties?.sessionID;
      if (!sessionID) return;
      const agentId = await agentFor(sessionID);
      const phase = PHASES[agentId];
      if (!phase) return;
      const feature = featureFor();
      if (!feature) return;
      const message = await lastAssistantText(ctx, sessionID);
      if (agentId === "sdd-reviewer") {
        const verdict = parseVerdict(message);
        if (!verdict) return;
        recordReview({ root, policy, feature, agentId, message });
      }
      const result = runGate({ root, policy, phase, feature, message });
      audit(root, policy, { type: "gate", phase, feature, status: result.status, code: result.code ?? null, agentId });
      if (result.status === "PASS" && agentId === "sdd-archiver") {
        writeSession(root, policy, { active: false, completedFeature: feature });
      }
    };

    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.idle", "session.tool.called"],
          signal: controller.signal,
        })) {
          if (event.type === "session.idle") await onIdle(event);
          if (event.type === "session.tool.called" && /^(task|subagent)$/i.test(String(event.data?.id ?? ""))) {
            await subagentStart({ agent: event.data?.input?.agent ?? event.data?.input?.subagent_type });
          }
        }
      } catch {
        // The event stream is optional; the tool hooks still enforce the guards.
      }
    })();

    return () => controller.abort();
  },

  /**
   * V1 compatibility. OpenCode V1 calls server() and uses these handlers; V2
   * reads setup() and ignores server().
   */
  async server() {
    return {
      "tool.execute.before": async (input, output) => {
        const root = process.env.SDD_PROJECT_ROOT ?? input?.directory ?? process.cwd();
        const policy = loadPolicy(root);
        const session = readSession(root, policy);
        const agentId = input?.agent ?? (session.active ? session.agent : null);
        const decision = evaluateToolCall({
          policy,
          root,
          agentId,
          session,
          toolName: input?.tool ?? "",
          toolInput: output?.args ?? {},
        });
        if (decision.decision === "deny") {
          const error = new Error(`[${decision.code}] ${decision.reason}. ${decision.advice}`);
          error.name = `SddHarness:${decision.code}`;
          error.code = decision.code;
          error.sdd = { code: decision.code, reason: decision.reason, advice: decision.advice };
          throw error;
        }
      },
    };
  },
};
