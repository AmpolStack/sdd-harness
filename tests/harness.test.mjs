import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { runGate, recordTestEvidence, recordReview } from "../harness/runtime/gatekeeper.mjs";
import { runDoctor } from "../harness/runtime/doctor.mjs";
import { renderClaudeAgent, renderClaudeCommand, renderOpencodeAgent, renderClaudeSettings, permissionRules } from "../harness/runtime/render.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const policy = loadPolicy(ROOT);

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-gate-"));
  fs.mkdirSync(path.join(dir, "specs", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, "plans", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".sdd", "memory", "entries"), { recursive: true });
  return dir;
}

test("post-specifier accepts a complete spec and rejects placeholders", () => {
  const repo = tempRepo();
  const spec = path.join(repo, "specs", "payments", "spec.md");
  fs.writeFileSync(spec, `# Payments

## Outcome
A customer can pay an invoice.

## Acceptance script
1. Open the invoice. **Expected:** a Pay button.

## States
| State | What the user sees |
|---|---|
| Error | A retry action |

## Tasks
1. Render the pay action.
`);
  assert.equal(runGate({ root: repo, policy, phase: "post-specifier", feature: "payments" }).status, "PASS");

  fs.writeFileSync(spec, "# Payments\n\n## Outcome\n<actor> can pay.\n\n## Acceptance script\n1. x\n\n## States\nx\n\n## Tasks\n1. x\n");
  const failed = runGate({ root: repo, policy, phase: "post-specifier", feature: "payments" });
  assert.equal(failed.status, "FAIL");
  assert.equal(failed.code, "GATE_SPEC_PLACEHOLDER");
  assert.equal(fs.existsSync(path.join(repo, ".sdd", "state", "HALT")), true);
});

test("post-planner requires atomic file-referenced tasks", () => {
  const repo = tempRepo();
  const plan = path.join(repo, "plans", "payments", "plan.md");
  fs.writeFileSync(plan, "# Plan\n\n## Tasks\n- [ ] T1 — add charge — files: `src/payments/charge.ts`\n- [ ] T2 — add test — files: `src/payments/charge.test.ts`\n");
  assert.equal(runGate({ root: repo, policy, phase: "post-planner", feature: "payments" }).status, "PASS");

  fs.writeFileSync(plan, "# Plan\n\n## Tasks\n1. Add charge — files: src/payments/charge.ts\n");
  assert.equal(runGate({ root: repo, policy, phase: "post-planner", feature: "payments" }).status, "PASS");

  fs.writeFileSync(plan, "# Plan\n\n## Tasks\n1. Add charge without a file reference\n");
  const missing = runGate({ root: repo, policy, phase: "post-planner", feature: "payments" });
  assert.equal(missing.status, "FAIL");
  assert.equal(missing.code, "GATE_PLAN_FILES");

  const strict = { ...policy, gatekeeper: { ...policy.gatekeeper, minPlanTasks: 2 } };
  fs.writeFileSync(plan, "# Plan\n\n## Tasks\n- [ ] T1 — add charge — files: `src/payments/charge.ts`\n");
  assert.equal(runGate({ root: repo, policy: strict, phase: "post-planner", feature: "payments" }).code, "GATE_PLAN_ATOMIC");
});

test("post-implementer allows declared non-source changes", () => {
  const repo = tempRepo();
  spawnSync("git", ["init", "-q"], { cwd: repo });
  fs.writeFileSync(path.join(repo, "package.json"), "{}\n");
  fs.mkdirSync(path.join(repo, "migrations"), { recursive: true });
  fs.writeFileSync(path.join(repo, "migrations", "001-invoice.sql"), "select 1;\n");
  fs.mkdirSync(path.join(repo, "docs"), { recursive: true });
  fs.writeFileSync(path.join(repo, "docs", "payments.md"), "# Payments\n");
  fs.writeFileSync(path.join(repo, "README.md"), "# Test\n");
  fs.writeFileSync(path.join(repo, "src", "payments", "charge.ts"), "export const charge = 1;\n");
  assert.equal(runGate({ root: repo, policy, phase: "post-implementer", feature: "payments" }).status, "PASS");

  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(repo, "scripts", "deploy.sh"), "echo no\n");
  const outside = runGate({ root: repo, policy, phase: "post-implementer", feature: "payments" });
  assert.equal(outside.status, "FAIL");
  assert.equal(outside.code, "GATE_IMPL_SCOPE");
});

test("test and review gates read harness-owned evidence", () => {
  const repo = tempRepo();
  recordTestEvidence({ root: repo, policy, feature: "payments", command: "npm test", exitCode: 0, summary: "12 passed" });
  assert.equal(runGate({ root: repo, policy, phase: "post-test-runner", feature: "payments" }).status, "PASS");

  recordReview({ root: repo, policy, feature: "payments", agentId: "sdd-reviewer", message: "VERDICT: PASS\nfindings: none" });
  assert.equal(runGate({ root: repo, policy, phase: "post-reviewer", feature: "payments" }).status, "PASS");

  recordReview({ root: repo, policy, feature: "payments", agentId: "sdd-reviewer", message: "VERDICT: PASS" });
  const bare = runGate({ root: repo, policy, phase: "post-reviewer", feature: "payments" });
  assert.equal(bare.status, "FAIL");
  assert.equal(bare.code, "GATE_REVIEW_EVIDENCE");
});

test("post-archiver requires archive, marker and authoritative memory", () => {
  const repo = tempRepo();
  fs.mkdirSync(path.join(repo, "specs", "payments", "archive"), { recursive: true });
  fs.writeFileSync(path.join(repo, "specs", "payments", "archive", "pay.md"), "# Archive\n");
  fs.writeFileSync(path.join(repo, "specs", "payments", ".approved"), "approved_at: now\n");
  fs.writeFileSync(
    path.join(repo, ".sdd", "memory", "entries", "payments-decision.json"),
    JSON.stringify({
      title: "Decision",
      topic: "payments/decision",
      feature: "payments",
      source_agent: "sdd-archiver",
      confidence: "authoritative",
      status: "active",
      timestamp: new Date().toISOString(),
      body: "Charge synchronously.",
    }),
  );
  assert.equal(runGate({ root: repo, policy, phase: "post-archiver", feature: "payments" }).status, "PASS");

  fs.writeFileSync(
    path.join(repo, ".sdd", "memory", "entries", "payments-decision.json"),
    JSON.stringify({
      title: "Decision",
      topic: "payments/decision",
      feature: null,
      source_agent: "sdd-archiver",
      confidence: "authoritative",
      status: "active",
      timestamp: new Date().toISOString(),
      body: "Global decision only.",
    }),
  );
  const wrongFeature = runGate({ root: repo, policy, phase: "post-archiver", feature: "payments" });
  assert.equal(wrongFeature.status, "FAIL");
  assert.equal(wrongFeature.code, "GATE_MEMORY_MISSING");
});

test("doctor passes on the harness source", () => {
  const checks = runDoctor({ root: ROOT, policy, target: ROOT });
  const failed = checks.filter((check) => check.status !== "PASS");
  assert.deepEqual(failed, []);
});

test("reviewer renders without write and without a wildcard delegation", () => {
  const body = fs.readFileSync(path.join(ROOT, "harness", "agents", "sdd-reviewer.md"), "utf8");
  const claude = renderClaudeAgent(policy, "sdd-reviewer", body);
  assert.match(claude, /tools: Read, Glob, Grep/);
  assert.doesNotMatch(claude, /Write/);

  const opencode = renderOpencodeAgent(policy, "sdd-reviewer", body);
  assert.match(opencode, /^mode: all$/m);
  assert.match(opencode, /action: edit[\s\S]*?resource: "\*"[\s\S]*?effect: deny/);
  assert.doesNotMatch(opencode, /action: subagent[\s\S]*?resource: "\*"[\s\S]*?effect: allow/);

  const orchestrator = renderOpencodeAgent(
    policy,
    "orchestrator-dev",
    fs.readFileSync(path.join(ROOT, "harness", "agents", "orchestrator-dev.md"), "utf8"),
  );
  assert.match(orchestrator, /^mode: primary$/m);
});

test("command binds to its agent", () => {
  const body = "Do the thing.";
  const command = renderClaudeCommand(policy, "sdd-apply", policy.commands["sdd-apply"], body);
  assert.match(command, /agent: sdd-implementer/);
  assert.match(command, /context: fork/);
  assert.match(command, /disable-model-invocation: true/);

  for (const id of ["sdd-plan", "sdd-apply", "sdd-test", "sdd-verify", "sdd-archive", "quick-propose", "quick-apply", "quick-archive"]) {
    const rendered = renderClaudeCommand(policy, id, policy.commands[id], body);
    assert.match(rendered, /context: fork/, id);
    assert.match(rendered, new RegExp(`agent: ${policy.commands[id].agent}`), id);
  }

  const orchestrator = renderClaudeCommand(policy, "sdd-new", policy.commands["sdd-new"], body);
  assert.doesNotMatch(orchestrator, /context: fork/);
  assert.doesNotMatch(orchestrator, /agent: orchestrator-dev/);
});

test("claude settings register every guard hook", () => {
  const settings = JSON.stringify(renderClaudeSettings(policy));
  for (const event of ["pre-write", "pre-bash", "pre-delegation", "post-write", "subagent-start", "subagent-stop", "prompt"]) {
    assert.match(settings, new RegExp(event));
  }
});

test("opencode permission rules put broad denies before scoped allows", () => {
  const rules = permissionRules(policy, { ...policy.agents["sdd-implementer"], id: "sdd-implementer" });
  assert.deepEqual(rules[0], { action: "edit", resource: "*", effect: "deny" });
  assert.ok(rules.some((rule) => rule.action === "edit" && rule.resource === "src/**" && rule.effect === "allow"));
  assert.ok(rules.some((rule) => rule.action === "shell" && rule.resource === "*" && rule.effect === "deny"));
  assert.ok(rules.some((rule) => rule.action === "subagent" && rule.resource === "*" && rule.effect === "deny"));
});
