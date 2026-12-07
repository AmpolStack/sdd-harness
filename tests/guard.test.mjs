import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { matchGlob, toRelative } from "../harness/runtime/glob.mjs";
import {
  evaluateBash,
  evaluateDelegation,
  evaluateWrite,
} from "../harness/runtime/guard.mjs";
import { issueGrant } from "../harness/runtime/state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const policy = loadPolicy(ROOT);

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-harness-"));
  fs.mkdirSync(path.join(dir, "specs", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".sdd", "memory", "entries"), { recursive: true });
  return dir;
}

test("glob matching respects path segments", () => {
  assert.equal(matchGlob("src/**", "src/payments/charge.ts"), true);
  assert.equal(matchGlob("src/**", "scripts/deploy.sh"), false);
  assert.equal(matchGlob("specs/**", "specs/payments/spec.md"), true);
  assert.equal(matchGlob("specs/*/spec.md", "specs/payments/spec.md"), true);
  assert.equal(toRelative("C:/repo", "C:\\repo\\src\\a.ts"), "src/a.ts");
  assert.equal(toRelative("/repo", "/repo/../etc/passwd"), null);
});

test("write scope is enforced per agent", () => {
  const repo = tempRepo();
  const allowed = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-specifier",
    filePath: path.join(repo, "specs", "payments", "spec.md"),
    content: "# spec",
    tool: "Write",
    session: { active: true },
  });
  assert.equal(allowed.decision, "allow");

  const outside = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-specifier",
    filePath: path.join(repo, "src", "payments", "charge.ts"),
    content: "x",
    tool: "Write",
    session: { active: true },
  });
  assert.equal(outside.decision, "deny");
  assert.equal(outside.code, "WRITE_SCOPE");
});

test("reviewer and test-runner cannot write", () => {
  const repo = tempRepo();
  for (const agentId of ["sdd-reviewer", "sdd-test-runner"]) {
    const result = evaluateWrite({
      policy,
      root: repo,
      agentId,
      filePath: path.join(repo, "src", "payments", "charge.ts"),
      content: "x",
      tool: "Write",
      session: { active: true },
    });
    assert.equal(result.decision, "deny");
    assert.equal(result.code, "NO_WRITE");
  }
});

test("approved specs are immutable for every agent", () => {
  const repo = tempRepo();
  const spec = path.join(repo, "specs", "payments", "spec.md");
  fs.writeFileSync(spec, "# Payments\n");
  fs.writeFileSync(path.join(repo, "specs", "payments", ".approved"), "approved_at: now\n");

  for (const agentId of ["sdd-specifier", "sdd-archiver"]) {
    const result = evaluateWrite({
      policy,
      root: repo,
      agentId,
      filePath: spec,
      content: "changed",
      tool: "Write",
      session: { active: true },
    });
    assert.equal(result.decision, "deny");
    assert.equal(result.code, "SPEC_IMMUTABLE", agentId);
  }
});

test("only the specifier may author a spec", () => {
  const repo = tempRepo();
  const spec = path.join(repo, "specs", "payments", "spec.md");
  const result = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-archiver",
    filePath: spec,
    content: "# Payments\n",
    tool: "Write",
    session: { active: true },
  });
  assert.equal(result.decision, "deny");
  assert.equal(result.code, "SPEC_OWNER");
});

test("memory confidence and provenance are enforced", () => {
  const repo = tempRepo();
  const memory = path.join(repo, ".sdd", "memory", "entries", "payments-root.json");
  const base = {
    title: "Root cause",
    topic: "payments/root-cause",
    feature: "payments",
    status: "active",
    timestamp: new Date().toISOString(),
    body: "The cache key ignored the tenant.",
  };

  const provisional = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-implementer",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "sdd-implementer", confidence: "provisional" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(provisional.decision, "allow");

  const escalated = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-implementer",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "sdd-implementer", confidence: "authoritative" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(escalated.decision, "deny");
  assert.equal(escalated.code, "MEMORY_CONFIDENCE");

  const reviewer = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-reviewer",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "sdd-reviewer", confidence: "provisional" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(reviewer.decision, "deny");

  const archiver = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-archiver",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "sdd-archiver", confidence: "authoritative" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(archiver.decision, "allow");

  const forged = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-archiver",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "someone-else", confidence: "authoritative" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(forged.decision, "deny");
  assert.equal(forged.code, "MEMORY_PROVENANCE");

  const missingFeature = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-archiver",
    filePath: memory,
    content: JSON.stringify({
      title: base.title,
      topic: base.topic,
      source_agent: "sdd-archiver",
      confidence: "authoritative",
      status: "active",
      timestamp: base.timestamp,
      body: base.body,
    }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(missingFeature.decision, "deny");
  assert.equal(missingFeature.code, "MEMORY_SCHEMA");

  const archiverProvisional = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-archiver",
    filePath: memory,
    content: JSON.stringify({ ...base, source_agent: "sdd-archiver", confidence: "provisional" }),
    tool: "Write",
    session: { active: true },
  });
  assert.equal(archiverProvisional.decision, "deny");
  assert.equal(archiverProvisional.code, "MEMORY_CONFIDENCE");
});

test("bash allowlist blocks compound and destructive commands", () => {
  const repo = tempRepo();
  const run = (agentId, command) =>
    evaluateBash({ policy, agentId, command, session: { active: true } });

  assert.equal(run("sdd-implementer", "npm test -- --run").decision, "allow");
  assert.equal(run("sdd-implementer", "npm run build").decision, "allow");
  assert.equal(run("sdd-implementer", "rm -rf /").code, "BASH_DENIED");
  assert.equal(run("sdd-implementer", "npm test && rm -rf /").code, "BASH_DENIED");
  assert.equal(run("sdd-implementer", "npm test | tee out.log").code, "BASH_COMPOUND");
  assert.equal(run("sdd-implementer", "curl https://example.com").code, "BASH_ALLOWLIST");
  assert.equal(run("orchestrator-dev", "git status").decision, "allow");
  assert.equal(run("orchestrator-dev", "git log --oneline -30").decision, "allow");
  assert.equal(run("orchestrator-dev", "git push").code, "BASH_ALLOWLIST");
  assert.equal(run("sdd-reviewer", "git status").code, "BASH_NO_SHELL");
});

test("delegation allowlist has no wildcard escape", () => {
  const repo = tempRepo();
  const run = (agentId, target) =>
    evaluateDelegation({ policy, agentId, target, session: { active: true } });

  assert.equal(run("orchestrator-dev", "sdd-implementer").decision, "allow");
  assert.equal(run("orchestrator-dev", "general-purpose").code, "DELEGATION_ALLOWLIST");
  assert.equal(run("orchestrator-dev", "*").code, "DELEGATION_WILDCARD");
  assert.equal(run("sdd-implementer", "sdd-implementer").code, "DELEGATION_NOT_ALLOWED");
});

test("a scoped grant can narrow but never widen the static scope", () => {
  const repo = tempRepo();
  issueGrant(repo, policy, { agentId: "sdd-implementer", scope: ["src/payments/charge.ts"], parentAgent: "orchestrator-dev" });

  const outsideGrant = evaluateWrite({
    policy,
    root: repo,
    agentId: "sdd-implementer",
    filePath: path.join(repo, "src", "payments", "refund.ts"),
    content: "x",
    tool: "Write",
    session: { active: true },
  });
  assert.equal(outsideGrant.decision, "deny");
  assert.equal(outsideGrant.code, "GRANT_SCOPE");

  const repo2 = tempRepo();
  const outsideStatic = evaluateWrite({
    policy,
    root: repo2,
    agentId: "sdd-implementer",
    filePath: path.join(repo2, "scripts", "deploy.sh"),
    content: "x",
    tool: "Write",
    session: { active: true },
  });
  assert.equal(outsideStatic.decision, "deny");
  assert.equal(outsideStatic.code, "WRITE_SCOPE");
});

test("inactive sessions leave normal repository permissions alone", () => {
  const repo = tempRepo();
  const write = evaluateWrite({
    policy,
    root: repo,
    agentId: null,
    filePath: path.join(repo, "src", "payments", "charge.ts"),
    content: "x",
    tool: "Write",
    session: { active: false },
  });
  assert.equal(write.decision, "allow");

  const bash = evaluateBash({ policy, agentId: null, command: "npm test", session: { active: false } });
  assert.equal(bash.decision, "allow");

  const destructive = evaluateBash({ policy, agentId: null, command: "rm -rf /", session: { active: false } });
  assert.equal(destructive.decision, "deny");
});
