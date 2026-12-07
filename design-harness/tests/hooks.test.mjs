import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { install } from "../harness/runtime/install.mjs";

const SOURCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function setupTarget() {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "design-harness-hook-"));
  install({ target, source: SOURCE, engines: ["claude", "opencode"] });
  return target;
}

function runHook(target, event, payload) {
  return spawnSync(process.execPath, [path.join(target, ".claude", "hooks", "design-hook.mjs"), event], {
    cwd: target,
    env: { ...process.env, CLAUDE_PROJECT_DIR: target },
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
}

function decisionOf(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null;
}

test("the Claude hook allows DESIGN.md, denies out-of-scope writes and records lint evidence", () => {
  const target = setupTarget();
  try {
    const allowed = runHook(target, "pre-write", {
      agent_type: "design-specifier",
      tool_name: "Write",
      tool_input: { file_path: "DESIGN.md" },
    });
    assert.equal(decisionOf(allowed), null);

    const denied = runHook(target, "pre-write", {
      agent_type: "design-specifier",
      tool_name: "Write",
      tool_input: { file_path: "src/app.ts" },
    });
    const scope = decisionOf(denied);
    assert.equal(scope.permissionDecision, "deny");
    assert.match(scope.permissionDecisionReason, /WRITE_SCOPE/);

    const bash = runHook(target, "pre-bash", {
      agent_type: "design-specifier",
      tool_name: "Bash",
      tool_input: { command: "git status" },
    });
    assert.match(decisionOf(bash).permissionDecisionReason, /BASH_DENIED/);

    const recorded = runHook(target, "post-bash", {
      agent_type: "design-specifier",
      tool_name: "Bash",
      tool_input: { command: "npx --package @google/design.md designmd lint DESIGN.md --format json" },
      tool_response: {
        exit_code: 1,
        stdout: JSON.stringify({ findings: [], summary: { errors: 2, warnings: 0, infos: 0 } }),
      },
    });
    assert.equal(decisionOf(recorded), null);
    const state = JSON.parse(fs.readFileSync(path.join(target, ".design-harness", "state", "lint.json"), "utf8"));
    assert.equal(state.errors, 2);

    const blocked = runHook(target, "pre-write", {
      agent_type: "design-specifier",
      tool_name: "Write",
      tool_input: { file_path: "DESIGN.md" },
    });
    assert.match(decisionOf(blocked).permissionDecisionReason, /LINT_BLOCKED/);
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
});

test("the OpenCode plugin enforces scope, delegation and lint-before-publish", async () => {
  const target = setupTarget();
  try {
    const plugin = (await import(pathToFileURL(path.join(target, ".opencode", "plugins", "design-harness.js")).href)).default;
    const hooks = {};
    const ctx = {
      location: { directory: target },
      session: { get: async () => ({ agent: "design-specifier" }) },
      tool: {
        hook: async (name, handler) => {
          hooks[name] = handler;
        },
      },
    };
    await plugin.setup(ctx);
    const before = hooks["execute.before"];
    const after = hooks["execute.after"];
    assert.equal(typeof before, "function");
    assert.equal(typeof after, "function");

    await before({ tool: "write", input: { file_path: "DESIGN.md" }, sessionID: "s1" });
    await assert.rejects(
      () => before({ tool: "write", input: { file_path: "src/app.ts" }, sessionID: "s1" }),
      /WRITE_SCOPE/,
    );
    await assert.rejects(
      () => before({ tool: "task", input: { subagent_type: "sdd-implementer" }, sessionID: "s1" }),
      /DELEGATION_DENIED/,
    );

    await after({
      tool: "bash",
      input: { command: "npx --package @google/design.md designmd lint DESIGN.md --format json" },
      output: { exitCode: 1, stdout: JSON.stringify({ summary: { errors: 1, warnings: 0 } }) },
      sessionID: "s1",
    });
    await assert.rejects(
      () => before({ tool: "write", input: { file_path: "DESIGN.md" }, sessionID: "s1" }),
      /LINT_BLOCKED/,
    );
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
});
