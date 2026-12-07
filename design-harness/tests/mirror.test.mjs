import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { checkMirror } from "../harness/runtime/mirror.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const policy = loadPolicy(ROOT);

test("the committed provider roots match the canonical source", () => {
  const result = checkMirror({ root: ROOT, source: ROOT, policy });
  assert.equal(result.ok, true, result.problems.join("\n"));
  assert.equal(result.checked, 14);
});

test("each engine gets the native frontmatter", () => {
  const claude = fs.readFileSync(path.join(ROOT, ".claude", "agents", "design-specifier.md"), "utf8");
  assert.match(claude, /^tools: .*Write, Edit, Bash/m);
  assert.match(claude, /^disallowedTools: Agent, Task/m);
  assert.match(claude, /^maxWords: 420/m);

  const opencode = fs.readFileSync(path.join(ROOT, ".opencode", "agents", "design-specifier.md"), "utf8");
  assert.match(opencode, /^mode: all/m);
  assert.match(opencode, /resource: "DESIGN\.md"/);
  assert.match(opencode, /resource: "design\/\*\*"/);
  assert.match(opencode, /resource: "\*"\n    effect: deny/);
});

test("all three commands exist for both engines", () => {
  for (const engine of [".claude", ".opencode"]) {
    for (const id of ["design-extract", "design-generate", "design-lint"]) {
      assert.ok(fs.existsSync(path.join(ROOT, engine, "commands", `${id}.md`)), `${engine}/${id}`);
    }
  }
});
