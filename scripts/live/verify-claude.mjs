#!/usr/bin/env node
/**
 * Live Claude Code verification.
 *
 * Creates a throwaway repository, installs the Claude adapter, and uses the
 * real `claude` CLI to validate agents/commands/skills and to prove that the
 * SessionStart and UserPromptSubmit hooks are dispatched. A full model turn
 * needs an authenticated Claude Code session; without one, that step is SKIP.
 *
 * Usage:
 *   node scripts/live/verify-claude.mjs [--keep]
 *
 * Environment:
 *   CLAUDE_BIN  path to the Claude Code executable (optional)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install } from "../../harness/runtime/install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const KEEP = process.argv.includes("--keep");
const TIMEOUT = Number(process.env.SDD_LIVE_TIMEOUT ?? 120_000);

function whichAll(binary) {
  const result = spawnSync(process.platform === "win32" ? "where.exe" : "which", [binary], {
    encoding: "utf8",
  });
  if (result.status !== 0) return [];
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function resolveClaude(pathCandidate) {
  if (!pathCandidate) return null;
  if (pathCandidate.toLowerCase().endsWith(".cmd")) {
    const exe = path.resolve(path.dirname(pathCandidate), "..", "@anthropic-ai", "claude-code", "bin", "claude.exe");
    if (fs.existsSync(exe)) return exe;
  }
  return pathCandidate;
}

function claudeBinary() {
  if (process.env.CLAUDE_BIN) return resolveClaude(process.env.CLAUDE_BIN);
  const candidates = whichAll("claude");
  const found =
    candidates.find((line) => line.toLowerCase().endsWith(".exe")) ??
    candidates.find((line) => line.toLowerCase().endsWith(".cmd")) ??
    candidates[0] ??
    null;
  return resolveClaude(found);
}

function run(command, args, cwd, env = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    input: "",
    timeout: TIMEOUT,
    maxBuffer: 32 * 1024 * 1024,
    shell: process.platform === "win32" && command.toLowerCase().endsWith(".cmd"),
    env: { ...process.env, ...env },
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error ? String(result.error.message) : null,
  };
}

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-live-claude-"));
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: dir });
  install({ target: dir, source: ROOT, engines: ["claude"] });
  return dir;
}

function check(name, result, predicate) {
  if (predicate(result)) {
    console.log(`PASS  ${name}`);
    return true;
  }
  console.log(`FAIL  ${name}`);
  const text = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/).slice(-5).join("\n");
  if (text) console.log(`      ${text}`);
  return false;
}

function main() {
  const binary = claudeBinary();
  if (!binary) {
    console.log("claude live: SKIP (claude binary not found; set CLAUDE_BIN)");
    console.log("install: npm i -g @anthropic-ai/claude-code");
    process.exitCode = 0;
    return;
  }

  const version = run(binary, ["--version"], ROOT);
  console.log(`claude live: ${binary}`);
  console.log(`version: ${version.stdout.trim() || version.stderr.trim()}`);
  console.log("");

  const repo = tempRepo();
  let failures = 0;

  const doctor = run(binary, ["doctor"], repo);
  if (!check("claude doctor", doctor, (result) => result.status === 0 && /No installation issues found/i.test(result.stdout))) {
    failures += 1;
  }

  for (const component of ["agents", "commands", "skills"]) {
    const result = run(binary, ["plugin", "validate", path.join(repo, ".claude", component)], repo);
    if (!check(`plugin validate ${component}`, result, (value) => value.status === 0 && /Validation passed/i.test(value.stdout))) {
      failures += 1;
    }
  }

  const debugFile = path.join(repo, ".sdd", "state", "claude-hooks-debug.txt");
  fs.mkdirSync(path.dirname(debugFile), { recursive: true });
  const prompt = run(binary, ["-p", "--debug=hooks", "--debug-file", debugFile, "Reply with OK."], repo);
  const debug = fs.existsSync(debugFile) ? fs.readFileSync(debugFile, "utf8") : "";
  const hookLoaded =
    debug.includes("sdd-hook.mjs session-start") && debug.includes("sdd-hook.mjs prompt");
  if (!check("SessionStart + UserPromptSubmit hooks dispatch", { status: 0, stdout: debug, stderr: "" }, () => hookLoaded)) {
    failures += 1;
  }

  if (prompt.status === 0) {
    console.log("PASS  authenticated model turn");
    console.log(`      ${prompt.stdout.trim().slice(0, 200)}`);
  } else if (/not logged in|login/i.test(`${prompt.stdout}\n${prompt.stderr}`)) {
    console.log("SKIP  authenticated model turn (Claude Code is not logged in on this machine)");
  } else {
    console.log("FAIL  authenticated model turn");
    console.log(`      ${`${prompt.stdout}\n${prompt.stderr}`.trim().split(/\r?\n/).slice(-5).join("\n")}`);
    failures += 1;
  }

  if (!KEEP) {
    try {
      fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
      console.log(`kept (cleanup failed): ${repo}`);
      console.log(`      ${error.message}`);
    }
  } else {
    console.log(`\nkept: ${repo}`);
  }

  console.log("");
  console.log(failures === 0 ? "claude live: PASS (or SKIP for the model turn)" : `claude live: FAIL (${failures})`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main();
