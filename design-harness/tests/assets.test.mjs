import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentContract, skillContract } from "../harness/runtime/assets.mjs";
import { loadPolicy, validatePolicy } from "../harness/runtime/policy.mjs";
import { renderClaudeAgent } from "../harness/runtime/render.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const policy = loadPolicy(ROOT);

test("the policy validates", () => {
  assert.equal(validatePolicy(policy).name, "design-harness");
});

test("every skill satisfies the portable contract", () => {
  const dir = path.join(ROOT, "harness", "skills");
  const ids = fs.readdirSync(dir).sort();
  assert.deepEqual(ids, ["design-extract", "design-generate", "design-lint"]);
  for (const id of ids) {
    const text = fs.readFileSync(path.join(dir, id, "SKILL.md"), "utf8");
    assert.deepEqual(skillContract({ id, text }), [], id);
  }
});

test("the rendered Claude agent satisfies the agent contract", () => {
  for (const id of Object.keys(policy.agents)) {
    const body = fs.readFileSync(path.join(ROOT, "harness", "agents", `${id}.md`), "utf8");
    const rendered = renderClaudeAgent(policy, id, body);
    assert.deepEqual(agentContract({ id, text: rendered, policy }), [], id);
  }
});

test("every guardrail declares an existing hook", () => {
  for (const [name, guardrail] of Object.entries(policy.guardrails)) {
    assert.ok(guardrail.hook, name);
    assert.ok(policy.hooks[guardrail.hook], `${name} -> ${guardrail.hook}`);
  }
});
