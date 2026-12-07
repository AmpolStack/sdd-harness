import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { install } from "../harness/runtime/install.mjs";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { readSession } from "../harness/runtime/state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-opencode-adapter-"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
  install({ target: dir, source: ROOT, engines: ["opencode"] });
  fs.mkdirSync(path.join(dir, "src", "payments"), { recursive: true });
  fs.mkdirSync(path.join(dir, "specs", "payments"), { recursive: true });
  return dir;
}

function makeContext(root, agentRef) {
  const hooks = {};
  const ctx = {
    location: { directory: root },
    session: {
      get: async () => ({ agent: agentRef.value }),
      context: async () => [],
      hook: (name, fn) => {
        hooks[`session.${name}`] = fn;
      },
    },
    tool: {
      hook: (name, fn) => {
        hooks[`tool.${name}`] = fn;
      },
    },
    event: {
      subscribe: async function* subscribe() {
        return;
      },
    },
  };
  return { ctx, hooks };
}

async function loadPlugin(root) {
  const file = path.join(root, ".opencode", "plugins", "sdd-harness.js");
  const module = await import(`${pathToFileURL(file).href}?v=${Date.now()}`);
  return module.default;
}

test("OpenCode plugin registers hooks and enforces the same policy", async () => {
  const repo = tempRepo();
  const agentRef = { value: "sdd-implementer" };
  const { ctx, hooks } = makeContext(repo, agentRef);
  const plugin = await loadPlugin(repo);
  assert.equal(plugin.id, "sdd-harness");
  await plugin.setup(ctx);
  assert.equal(typeof hooks["tool.execute.before"], "function");
  assert.equal(typeof hooks["tool.execute.after"], "function");
  assert.equal(typeof hooks["session.prompt"], "function");

  const before = hooks["tool.execute.before"];
  const inside = path.join(repo, "src", "payments", "charge.ts");
  await assert.doesNotReject(() =>
    before({ tool: "write", input: { filePath: inside, content: "x" }, sessionID: "s1" }),
  );

  const outside = path.join(repo, "scripts", "deploy.sh");
  await assert.rejects(
    () => before({ tool: "write", input: { filePath: outside, content: "x" }, sessionID: "s1" }),
    (error) => error.code === "WRITE_SCOPE" && /WRITE_SCOPE/.test(error.message),
  );

  await assert.rejects(
    () => before({ tool: "bash", input: { command: "rm -rf /" }, sessionID: "s1" }),
    /BASH_DENIED/,
  );

  agentRef.value = "orchestrator-dev";
  await assert.rejects(
    () => before({ tool: "task", input: { agent: "general-purpose" }, sessionID: "s1" }),
    /DELEGATION_ALLOWLIST/,
  );
  await assert.doesNotReject(() =>
    before({ tool: "task", input: { agent: "sdd-implementer" }, sessionID: "s1" }),
  );

  const audit = path.join(repo, ".sdd", "state", "audit.jsonl");
  assert.equal(fs.existsSync(audit), true);
  const events = fs.readFileSync(audit, "utf8").trim().split(/\r?\n/).map(JSON.parse);
  assert.ok(events.some((event) => event.code === "WRITE_SCOPE"));
  assert.ok(events.some((event) => event.code === "BASH_DENIED"));
  assert.ok(events.some((event) => event.type === "delegation" && event.code === "DELEGATION_ALLOWLIST"));
});

test("OpenCode plugin setup does not block on the event stream", async () => {
  const repo = tempRepo();
  const agentRef = { value: "sdd-implementer" };
  const hooks = {};
  const ctx = {
    location: { directory: repo },
    session: {
      get: async () => ({ agent: agentRef.value }),
      context: async () => [],
      hook: (name, fn) => {
        hooks[`session.${name}`] = fn;
      },
    },
    tool: {
      hook: (name, fn) => {
        hooks[`tool.${name}`] = fn;
      },
    },
    event: {
      subscribe: async function* subscribe() {
        yield { type: "session.idle", data: { sessionID: "never" } };
        await new Promise(() => {});
      },
    },
  };
  const plugin = await loadPlugin(repo);
  const timeout = new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error("setup blocked on the event stream")), 1500);
    timer.unref?.();
  });
  await Promise.race([plugin.setup(ctx), timeout]);
  assert.equal(typeof hooks["tool.execute.before"], "function");
});

test("OpenCode plugin caches the mode and records test evidence", async () => {
  const repo = tempRepo();
  const agentRef = { value: "sdd-test-runner" };
  const { ctx, hooks } = makeContext(repo, agentRef);
  const plugin = await loadPlugin(repo);
  await plugin.setup(ctx);

  hooks["session.prompt"]({ prompt: { text: "/sdd-new payments --mode auto" } });
  const policy = loadPolicy(repo);
  const session = readSession(repo, policy);
  assert.equal(session.active, true);
  assert.equal(session.mode, "auto");
  assert.equal(session.feature, "payments");
  assert.equal(session.agent, "orchestrator-dev");

  await hooks["tool.execute.after"]({
    tool: "bash",
    input: { command: "npm test" },
    sessionID: "s1",
    output: { exitCode: 0, stdout: "12 passed" },
  });
  const evidence = JSON.parse(
    fs.readFileSync(path.join(repo, ".sdd", "state", "gate", "payments", "tests.json"), "utf8"),
  );
  assert.equal(evidence.runs.length, 1);
  assert.equal(evidence.runs[0].exitCode, 0);
});
