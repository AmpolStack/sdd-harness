import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install } from "../harness/runtime/install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-claude-adapter-"));
  install({ target: dir, source: ROOT, engines: ["claude"] });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.mkdirSync(path.join(dir, "specs", "payments"), { recursive: true });
  return dir;
}

function hook(root, event, payload) {
  const file = path.join(root, ".claude", "hooks", "sdd-hook.mjs");
  const result = spawnSync(process.execPath, [file, event], {
    cwd: root,
    encoding: "utf8",
    input: JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });
  return {
    status: result.status,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
    json: result.stdout.trim() ? JSON.parse(result.stdout.trim()) : null,
  };
}

test("Claude hook denies scoped writes and records a structured reason", () => {
  const repo = tempRepo();
  hook(repo, "prompt", { prompt: "/sdd-new payments --mode auto" });

  const outside = hook(repo, "pre-write", {
    agent_type: "sdd-specifier",
    tool_name: "Write",
    tool_input: { file_path: path.join(repo, "src", "charge.ts"), content: "x" },
  });
  assert.equal(outside.status, 0);
  assert.equal(outside.json.hookSpecificOutput.permissionDecision, "deny");
  assert.match(outside.json.hookSpecificOutput.permissionDecisionReason, /WRITE_SCOPE/);

  const reviewer = hook(repo, "pre-write", {
    agent_type: "sdd-reviewer",
    tool_name: "Write",
    tool_input: { file_path: path.join(repo, "src", "charge.ts"), content: "x" },
  });
  assert.match(reviewer.json.hookSpecificOutput.permissionDecisionReason, /NO_WRITE/);

  const allowed = hook(repo, "pre-write", {
    agent_type: "sdd-specifier",
    tool_name: "Write",
    tool_input: { file_path: path.join(repo, "specs", "payments", "spec.md"), content: "# Payments" },
  });
  assert.equal(allowed.status, 0);
  assert.equal(allowed.stdout, "");
});

test("Claude hook blocks destructive shell and bad delegation", () => {
  const repo = tempRepo();
  hook(repo, "prompt", { prompt: "/sdd-new payments --mode auto" });

  const bash = hook(repo, "pre-bash", {
    agent_type: "sdd-implementer",
    tool_name: "Bash",
    tool_input: { command: "rm -rf /" },
  });
  assert.match(bash.json.hookSpecificOutput.permissionDecisionReason, /BASH_DENIED/);

  const delegation = hook(repo, "pre-delegation", {
    agent_type: "orchestrator-dev",
    tool_name: "Agent",
    tool_input: { subagent_type: "general-purpose" },
  });
  assert.match(delegation.json.hookSpecificOutput.permissionDecisionReason, /DELEGATION_ALLOWLIST/);
});

test("Claude hook records test evidence, review verdict and HALT", () => {
  const repo = tempRepo();
  hook(repo, "prompt", { prompt: "/sdd-new payments --mode auto" });

  hook(repo, "post-bash", {
    agent_type: "sdd-test-runner",
    tool_name: "Bash",
    tool_input: { command: "npm test" },
    tool_response: { exit_code: 0, stdout: "12 passed" },
  });
  const evidence = JSON.parse(
    fs.readFileSync(path.join(repo, ".sdd", "state", "gate", "payments", "tests.json"), "utf8"),
  );
  assert.equal(evidence.runs[0].exitCode, 0);

  hook(repo, "subagent-stop", {
    agent_type: "sdd-reviewer",
    last_assistant_message: "VERDICT: PASS\nfindings: none",
  });
  const review = JSON.parse(
    fs.readFileSync(path.join(repo, ".sdd", "state", "gate", "payments", "review.json"), "utf8"),
  );
  assert.equal(review.verdict, "PASS");

  hook(repo, "subagent-stop", {
    agent_type: "sdd-specifier",
    last_assistant_message: "done",
  });
  const halt = JSON.parse(fs.readFileSync(path.join(repo, ".sdd", "state", "HALT"), "utf8"));
  assert.equal(halt.phase, "post-specifier");
  assert.equal(halt.code, "GATE_SPEC_MISSING");

  const blocked = hook(repo, "pre-delegation", {
    agent_type: "orchestrator-dev",
    tool_name: "Agent",
    tool_input: { subagent_type: "sdd-planner" },
  });
  assert.match(blocked.json.hookSpecificOutput.permissionDecisionReason, /HALT|GATE_SPEC_MISSING/);
});
