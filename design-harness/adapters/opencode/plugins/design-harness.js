/**
 * OpenCode adapter for design-harness.
 *
 * The agent frontmatter declares the permissions; this plugin enforces the
 * parts the engine cannot express: lint-before-publish and a structured
 * denial for any delegation attempt.
 */
import { evaluateDelegation, evaluateToolCall } from "../../.design-harness/runtime/guard.mjs";
import { loadPolicy } from "../../.design-harness/runtime/policy.mjs";
import { readLintState, writeLintState } from "../../.design-harness/runtime/state.mjs";

function toolNameOf(event) {
  return String(event?.tool ?? event?.name ?? event?.toolName ?? event?.input?.tool ?? "");
}

function toolInputOf(event) {
  return event?.input ?? event?.args ?? event?.toolInput ?? event?.arguments ?? {};
}

function sessionIdOf(event) {
  return event?.sessionID ?? event?.sessionId ?? event?.session?.id ?? event?.session?.sessionID ?? null;
}

function lintCommand(command) {
  return /designmd\s+lint|@google\/design\.md.*\blint\b/.test(String(command ?? ""));
}

function makeDeny(decision) {
  const error = new Error(`[${decision.code}] ${decision.reason}${decision.advice ? `. ${decision.advice}` : ""}`);
  error.name = `DesignHarness:${decision.code}`;
  error.code = decision.code;
  error.design = decision;
  return error;
}

export default {
  id: "design-harness",

  async setup(ctx) {
    const root = ctx.location?.directory ?? ctx.app?.path?.cwd ?? process.cwd();
    const policy = loadPolicy(root);

    const agentFor = async (sessionID) => {
      if (!sessionID) return null;
      try {
        const session = await ctx.session.get({ sessionID });
        return String(session?.agent ?? session?.agentID ?? session?.agentId ?? session?.config?.agent ?? "");
      } catch {
        return null;
      }
    };

    const before = async (event) => {
      const sessionID = sessionIdOf(event);
      const agentId = await agentFor(sessionID);
      if (agentId !== "design-specifier") return;
      const tool = toolNameOf(event);
      const input = toolInputOf(event);

      if (/^(task|subagent|agent)$/i.test(tool)) {
        throw makeDeny(evaluateDelegation());
      }

      const decision = evaluateToolCall({
        root,
        policy,
        agentId,
        toolName: tool,
        toolInput: input,
        lint: readLintState(root, policy),
      });
      if (decision.decision === "deny") throw makeDeny(decision);
    };

    const after = async (event) => {
      const sessionID = sessionIdOf(event);
      const agentId = await agentFor(sessionID);
      if (agentId !== "design-specifier") return;
      const tool = toolNameOf(event);
      if (!/^(bash|shell)$/i.test(tool)) return;
      const input = toolInputOf(event);
      const command = String(input.command ?? input.cmd ?? "");
      if (!lintCommand(command)) return;
      const output = event?.output ?? event?.result ?? event?.response ?? {};
      const failed = event?.status === "error" || event?.status === "failed";
      const exitCode = failed ? 1 : Number(output.exitCode ?? output.exit_code ?? output.code ?? 0);
      writeLintState(root, policy, {
        command,
        exitCode,
        output: String(output.stdout ?? output.output ?? output.stderr ?? event?.error?.message ?? ""),
      });
    };

    await ctx.tool.hook("execute.before", before);
    await ctx.tool.hook("execute.after", after);
    return () => {};
  },

  /** V1 compatibility: OpenCode V1 calls server() and uses these handlers. */
  async server() {
    return {
      "tool.execute.before": async (input, output) => {
        const root = process.env.DESIGN_HARNESS_ROOT ?? input?.directory ?? process.cwd();
        const policy = loadPolicy(root);
        const agentId = input?.agent ?? null;
        if (agentId !== "design-specifier") return;
        const tool = String(input?.tool ?? "");
        if (/^(task|subagent|agent)$/i.test(tool)) throw makeDeny(evaluateDelegation());
        const decision = evaluateToolCall({
          root,
          policy,
          agentId,
          toolName: tool,
          toolInput: output?.args ?? {},
          lint: readLintState(root, policy),
        });
        if (decision.decision === "deny") throw makeDeny(decision);
      },
    };
  },
};
