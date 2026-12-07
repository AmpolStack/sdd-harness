import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { renderClaudeAgent } from "../harness/runtime/render.mjs";
import { agentContract, skillContract } from "../harness/runtime/assets.mjs";
import { checkMirror, renderMirror, MIRROR_ENGINES } from "../harness/runtime/mirror.mjs";
import { install, uninstall } from "../harness/runtime/install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const policy = loadPolicy(ROOT);

function tempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "sdd-assets-"));
}

test("every canonical skill follows the portable contract", () => {
  const skills = path.join(ROOT, "harness", "skills");
  const ids = fs.readdirSync(skills);
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const text = fs.readFileSync(path.join(skills, id, "SKILL.md"), "utf8");
    assert.deepEqual(skillContract({ id, text }), [], id);
  }
});

test("a maxWords override needs an explicit comment reason", () => {
  const base = `---
name: example
description: Use when an example is needed. Not for production.
metadata:
  type: behavior
  maxWords: 999
---

# Example

## Before declaring done

- [ ] The example exists.

If any item fails, fix it and re-run the whole list.
`;
  assert.match(skillContract({ id: "example", text: base }).join("; "), /without a comment reason/);
  const reasoned = base.replace("  maxWords: 999", "  # the example carries a schema\n  maxWords: 999");
  assert.deepEqual(skillContract({ id: "example", text: reasoned }), []);
});

test("every rendered agent follows the navori agent contract", () => {
  for (const id of Object.keys(policy.agents)) {
    const body = fs.readFileSync(path.join(ROOT, "harness", "agents", `${id}.md`), "utf8");
    const text = renderClaudeAgent(policy, id, body);
    assert.deepEqual(agentContract({ id, text, policy }), [], id);
  }
});

test("the orchestrator delegates through a scoped Agent tool", () => {
  const body = fs.readFileSync(path.join(ROOT, "harness", "agents", "orchestrator-dev.md"), "utf8");
  const text = renderClaudeAgent(policy, "orchestrator-dev", body);
  assert.match(text, /Agent\(sdd-specifier, sdd-planner, sdd-implementer, sdd-test-runner, sdd-reviewer, sdd-archiver\)/);
  assert.doesNotMatch(text, /tools:.*\bAgent\b(?!\()/);
});

test("the committed provider roots are in sync", () => {
  const result = checkMirror({ root: ROOT, source: ROOT, policy, engines: MIRROR_ENGINES });
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
});

test("the mirror detects drift and writes to a fresh root", () => {
  const repo = tempRepo();
  const first = renderMirror({ root: repo, source: ROOT, policy, engines: MIRROR_ENGINES });
  assert.ok(first.written.length > 0);
  assert.equal(checkMirror({ root: repo, source: ROOT, policy, engines: MIRROR_ENGINES }).ok, true);

  const file = path.join(repo, ".claude", "agents", "sdd-reviewer.md");
  fs.appendFileSync(file, "\nlocal edit\n");
  const stale = path.join(repo, ".claude", "agents", "stale.md");
  fs.writeFileSync(stale, "stale\n");
  const drift = checkMirror({ root: repo, source: ROOT, policy, engines: MIRROR_ENGINES });
  assert.equal(drift.ok, false);
  assert.ok(drift.problems.some((problem) => problem.startsWith("drift .claude/agents/sdd-reviewer.md")));
  assert.ok(drift.problems.includes("unexpected .claude/agents/stale.md"));

  const repaired = renderMirror({ root: repo, source: ROOT, policy, engines: MIRROR_ENGINES });
  assert.ok(repaired.removed.includes(".claude/agents/stale.md"));
  assert.equal(fs.existsSync(stale), false);
});

test("reinstall preserves a user-edited asset unless forced", () => {
  const repo = tempRepo();
  install({ target: repo, source: ROOT, engines: ["claude"] });
  const file = path.join(repo, ".claude", "agents", "sdd-reviewer.md");
  fs.appendFileSync(file, "\nuser edit\n");

  const second = install({ target: repo, source: ROOT, engines: ["claude"] });
  assert.match(fs.readFileSync(file, "utf8"), /user edit/);
  assert.ok(
    second.skipped.some(
      (item) => item.path === ".claude/agents/sdd-reviewer.md" && item.reason === "user-modified",
    ),
  );

  install({ target: repo, source: ROOT, engines: ["claude"], force: true });
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /user edit/);
});

test("uninstall removes harness files but keeps user edits", () => {
  const repo = tempRepo();
  install({ target: repo, source: ROOT, engines: ["claude"] });
  const file = path.join(repo, ".claude", "agents", "sdd-reviewer.md");
  const skill = path.join(repo, ".claude", "skills", "sdd-review", "SKILL.md");
  fs.appendFileSync(file, "\nuser edit\n");

  uninstall({ target: repo });
  assert.equal(fs.existsSync(skill), false);
  assert.match(fs.readFileSync(file, "utf8"), /user edit/);
  const settings = JSON.parse(fs.readFileSync(path.join(repo, ".claude", "settings.json"), "utf8"));
  const commands = Object.values(settings.hooks ?? {}).flatMap((groups) =>
    groups.flatMap((group) => (group.hooks ?? []).map((handler) => handler.command)),
  );
  assert.equal(commands.includes("node"), false);
});
