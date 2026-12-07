import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import {
  evaluateBash,
  evaluateDelegation,
  evaluateToolCall,
  evaluateWrite,
} from "../harness/runtime/guard.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const policy = loadPolicy(ROOT);

test("write scope allows DESIGN.md and design/**, denies everything else", () => {
  for (const target of ["DESIGN.md", "design/tokens.json", "design/nested/variables.css"]) {
    assert.equal(evaluateWrite({ root: ROOT, target, policy }).decision, "allow", target);
  }
  for (const target of ["src/app.ts", "README.md", ".design-harness/policy.json", "../outside.md"]) {
    assert.equal(evaluateWrite({ root: ROOT, target, policy }).decision, "deny", target);
  }
});

test("a failed lint blocks publishing DESIGN.md but not derived artifacts", () => {
  const lint = { errors: 2, warnings: 0 };
  const blocked = evaluateWrite({ root: ROOT, target: "DESIGN.md", policy, lint });
  assert.equal(blocked.decision, "deny");
  assert.equal(blocked.code, "LINT_BLOCKED");
  assert.equal(evaluateWrite({ root: ROOT, target: "design/tokens.json", policy, lint }).decision, "allow");
});

test("bash allowlist accepts only the design tools", () => {
  const allowed = [
    "npx brandmd https://example.com -o design/DESIGN.draft.md",
    "npx designlang https://example.com",
    "npx --package @google/design.md designmd lint DESIGN.md",
    "npx --package @google/design.md designmd export --format dtcg DESIGN.md > design/tokens.json",
    "npx --package=@google/design.md designmd lint DESIGN.md",
    "npx @google/design.md lint DESIGN.md",
  ];
  for (const command of allowed) {
    assert.equal(evaluateBash({ root: ROOT, command, policy }).decision, "allow", command);
  }

  const denied = [
    "rm -rf .",
    "git status",
    "npx brandmd https://example.com && rm -rf .",
    "npx brandmd https://example.com | cat",
    "npx brandmd https://example.com > src/design.md",
    "node -e \"process.exit(0)\"",
  ];
  for (const command of denied) {
    assert.equal(evaluateBash({ root: ROOT, command, policy }).decision, "deny", command);
  }
});

test("delegation is always denied", () => {
  assert.equal(evaluateDelegation().decision, "deny");
  const decision = evaluateToolCall({
    root: ROOT,
    policy,
    agentId: "design-specifier",
    toolName: "task",
    toolInput: { subagent_type: "sdd-implementer" },
  });
  assert.equal(decision.decision, "deny");
  assert.equal(decision.code, "DELEGATION_DENIED");
});

test("other agents and read-only tools are untouched", () => {
  assert.equal(evaluateToolCall({
    root: ROOT,
    policy,
    agentId: "sdd-implementer",
    toolName: "write",
    toolInput: { file_path: "src/app.ts" },
  }).decision, "allow");

  assert.equal(evaluateToolCall({
    root: ROOT,
    policy,
    agentId: "design-specifier",
    toolName: "read",
    toolInput: { file_path: "src/app.ts" },
  }).decision, "allow");
});
