import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { matchesAny, normalizePath, toRelative } from "./glob.mjs";
import { sourceRoots } from "./policy.mjs";
import {
  clearHalt,
  ensureDir,
  now,
  readGate,
  readJson,
  readSession,
  writeGate,
  writeHalt,
  writeJson,
} from "./state.mjs";

function fail(code, reason, advice) {
  return { status: "FAIL", code, reason, advice };
}

function pass(checks = []) {
  return { status: "PASS", checks };
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function headings(text) {
  return [...text.matchAll(/^##\s+(.+)$/gm)].map((match) => match[1].trim().toLowerCase());
}

function section(text, name) {
  const pattern = new RegExp(`^##\\s+${name}[^\\n]*$`, "im");
  const match = pattern.exec(text);
  if (!match) return "";
  const rest = text.slice(match.index + match[0].length);
  const next = /^##\s+.+$/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

function hasPlaceholder(text) {
  return /<[^>\n]{1,80}>/.test(text);
}

function checkSpec(text) {
  const required = ["outcome", "acceptance", "states", "tasks"];
  const present = headings(text);
  const missing = required.filter((name) => !present.some((heading) => heading.startsWith(name)));
  if (missing.length > 0) return fail("GATE_SPEC_SECTIONS", `spec is missing sections: ${missing.join(", ")}`);
  if (hasPlaceholder(text)) return fail("GATE_SPEC_PLACEHOLDER", "spec still contains <...> placeholders");
  for (const name of ["outcome", "acceptance", "tasks"]) {
    if (!section(text, name).replace(/[-*_`|]/g, "").trim()) {
      return fail("GATE_SPEC_EMPTY", `spec section is empty: ${name}`);
    }
  }
  const tasks = section(text, "tasks")
    .split(/\r?\n/)
    .filter((line) => /^\s*\d+[.)]\s+\S/.test(line));
  if (tasks.length === 0) return fail("GATE_SPEC_TASKS", "spec has no numbered tasks");
  if (tasks.length > 8) return fail("GATE_SPEC_TASKS", `spec has ${tasks.length} tasks; the limit is 8`);
  return pass([{ check: "spec sections", status: "PASS" }]);
}

function checkDelta(text) {
  const present = headings(text);
  if (!present.includes("added") || !present.includes("acceptance")) {
    return fail("GATE_DELTA_SECTIONS", "delta needs ADDED and Acceptance sections");
  }
  if (hasPlaceholder(text)) return fail("GATE_DELTA_PLACEHOLDER", "delta still contains <...> placeholders");
  if (!section(text, "acceptance").replace(/[-*_`|]/g, "").trim()) {
    return fail("GATE_DELTA_EMPTY", "delta Acceptance section is empty");
  }
  return pass([{ check: "delta sections", status: "PASS" }]);
}

function hasFileReference(line) {
  if (/`[^`]+`/.test(line)) return true;
  if (/\b[\w.-]+\/[\w./-]+/.test(line)) return true;
  if (
    /\b[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|py|go|rs|java|kt|kts|cs|rb|php|sql|yml|yaml|toml|sh|ps1|css|scss|html|xml|gradle|lock)\b/i.test(
      line,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Tasks accepted by the Gatekeeper. The planner may use a checkbox, a plain
 * bullet, or a numbered list. The task section is the only place inspected, so
 * bullets under Assumptions or Risks cannot masquerade as tasks.
 */
function planTasks(text) {
  return section(text, "tasks")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => {
      if (/^[-*]\s*\[[ xX]\]\s+\S/.test(line)) return true;
      if (/^[-*]\s+(?:T\d+|\d+[.)])\s+\S/.test(line)) return true;
      if (/^\d+[.)]\s+\S/.test(line)) return true;
      return false;
    });
}

function checkPlan(text, policy) {
  if (!/^##\s+Tasks\s*$/im.test(text)) return fail("GATE_PLAN_TASKS", "plan is missing ## Tasks");
  const minimum = Number(policy?.gatekeeper?.minPlanTasks ?? 1);
  const taskLines = planTasks(text);
  if (taskLines.length < minimum) {
    return fail("GATE_PLAN_ATOMIC", `plan needs at least ${minimum} atomic task(s)`);
  }
  const withoutPath = taskLines.filter((line) => !hasFileReference(line));
  if (withoutPath.length > 0) {
    return fail("GATE_PLAN_FILES", `plan task without a file reference: ${withoutPath[0]}`);
  }
  return pass([{ check: "plan tasks", status: "PASS", count: taskLines.length }]);
}

function walkFiles(root, rel, status, output) {
  const absolute = path.join(root, rel);
  let entries;
  try {
    entries = fs.readdirSync(absolute, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) walkFiles(root, child, status, output);
    else if (entry.isFile()) output.push({ status, path: child });
  }
}

function changedFiles(root) {
  const result = spawnSync("git", ["status", "--porcelain=v1", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) return null;
  const entries = result.stdout.split("\0");
  const files = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const rel = normalizePath(entry.slice(3));
    const absolute = path.join(root, rel);
    try {
      if (fs.statSync(absolute).isDirectory()) {
        walkFiles(root, rel, status, files);
      } else {
        files.push({ status, path: rel });
      }
    } catch {
      files.push({ status, path: rel });
    }
    if (status.includes("R") || status.includes("C")) index += 1;
  }
  return files;
}

function checkImplementation(root, policy) {
  const files = changedFiles(root);
  if (!files) return fail("GATE_GIT", "git status failed; cannot validate the implementation scope");
  if (files.length === 0) return fail("GATE_IMPL_EMPTY", "the implementation produced no file changes");

  const roots = sourceRoots(policy);
  const memory = policy.paths?.memory ?? ".sdd/memory/entries";
  const ignored =
    policy.gatekeeper?.ignoredChangePaths ?? [
      ".claude/**",
      ".opencode/**",
      ".git/**",
      ".githooks/**",
      ".gitignore",
      ".sdd/**",
      "specs/**",
      "plans/**",
    ];
  const allowed = [...roots, ...(policy.gatekeeper?.allowedChangePaths ?? [])];
  const relevant = files.filter((file) => !matchesAny(ignored, file.path));
  if (relevant.length === 0) return fail("GATE_IMPL_EMPTY", "no source files changed");

  for (const file of relevant) {
    const inSource = matchesAny(allowed, file.path) || (file.path.startsWith(`${memory}/`) && file.path.endsWith(".json"));
    if (!inSource) {
      return fail(
        "GATE_IMPL_SCOPE",
        `changed file outside the implementation scope: ${file.path}`,
        `Allowed: ${allowed.join(", ")}. Add the path to gatekeeper.allowedChangePaths for review tolerance; add it to the agent write scope only if the implementer must produce it.`,
      );
    }
    if (!file.status.includes("D") && !fs.existsSync(path.join(root, file.path))) {
      return fail("GATE_IMPL_MISSING", `changed file does not exist: ${file.path}`);
    }
  }
  return pass([{ check: "implementation scope", status: "PASS", files: relevant.map((file) => file.path) }]);
}

function checkTests(root, policy, feature) {
  const file = path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate", feature, "tests.json");
  const value = readJson(file, null);
  if (!value || !Array.isArray(value.runs) || value.runs.length === 0) {
    return fail("GATE_TESTS_MISSING", `no test evidence at ${normalizePath(path.relative(root, file))}`);
  }
  const failed = value.runs.filter((run) => Number(run.exitCode) !== 0);
  if (failed.length > 0) {
    return fail("GATE_TESTS_RED", `test run failed: ${failed[0].command} (exit ${failed[0].exitCode})`);
  }
  return pass([{ check: "test evidence", status: "PASS", runs: value.runs.length }]);
}

function checkReview(root, policy, feature) {
  const file = path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate", feature, "review.json");
  const value = readJson(file, null);
  if (!value) return fail("GATE_REVIEW_MISSING", "no review verdict recorded");
  if (value.verdict !== "PASS") {
    return fail("GATE_REVIEW_FAIL", `reviewer verdict: ${value.verdict ?? "unknown"}`);
  }
  const message = String(value.message ?? "");
  if (!/(?:^|\n)\s*(?:findings|evidence)\s*:/i.test(message)) {
    return fail(
      "GATE_REVIEW_EVIDENCE",
      "review PASS has no findings or evidence section",
      "The reviewer must include `findings:` and `evidence:` so the verdict is auditable.",
    );
  }
  return pass([{ check: "review verdict", status: "PASS" }]);
}

function checkArchive(root, policy, feature) {
  const specs = policy.paths?.specs ?? "specs";
  const archiveDir = path.join(root, specs, feature, "archive");
  if (!fs.existsSync(archiveDir)) return fail("GATE_ARCHIVE_MISSING", "archive directory is missing");
  const archives = fs.readdirSync(archiveDir).filter((name) => name.endsWith(".md"));
  if (archives.length === 0) return fail("GATE_ARCHIVE_EMPTY", "no archive entry was written");

  const marker = path.join(root, specs, feature, policy.immutability?.approvedMarker ?? ".approved");
  if (!fs.existsSync(marker)) return fail("GATE_APPROVED_MISSING", "the spec was not marked approved");

  const memoryRoot = path.join(root, policy.paths?.memory ?? ".sdd/memory/entries");
  const entries = fs.existsSync(memoryRoot)
    ? fs.readdirSync(memoryRoot).filter((name) => name.endsWith(".json"))
    : [];
  const authoritative = entries
    .map((name) => readJson(path.join(memoryRoot, name), null))
    .filter((entry) => entry?.confidence === "authoritative" && entry.feature === feature);
  if (authoritative.length === 0) {
    return fail(
      "GATE_MEMORY_MISSING",
      `no authoritative memory entry references feature ${feature}`,
      "Write an authoritative entry with feature set to the archived feature; null is not accepted for a feature archive.",
    );
  }
  return pass([{ check: "archive", status: "PASS", entries: archives.length }]);
}

export function recordTestEvidence({ root, policy, feature, command, exitCode, summary }) {
  if (!feature) return null;
  const file = path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate", feature, "tests.json");
  const current = readJson(file, { runs: [] });
  current.runs = Array.isArray(current.runs) ? current.runs : [];
  current.runs.push({ command, exitCode: Number(exitCode), summary: summary ?? "", at: now() });
  writeJson(file, current);
  return file;
}

export function parseVerdict(text) {
  if (typeof text !== "string") return null;
  const match = /VERDICT:\s*(PASS|FAIL)\b/i.exec(text);
  return match ? match[1].toUpperCase() : null;
}

export function recordReview({ root, policy, feature, agentId, message }) {
  if (!feature) return null;
  const verdict = parseVerdict(message);
  if (!verdict) return null;
  const file = path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate", feature, "review.json");
  writeJson(file, {
    feature,
    agentId,
    verdict,
    message: String(message).slice(0, 12000),
    at: now(),
  });
  return file;
}

export function runGate({ root, policy, phase, feature, message }) {
  if (!feature) {
    const error = new Error("gate requires a feature name");
    error.code = "GATE_FEATURE";
    throw error;
  }
  if (phase === "post-reviewer" && message) {
    recordReview({ root, policy, feature, agentId: "sdd-reviewer", message });
  }

  let result;
  const specs = policy.paths?.specs ?? "specs";
  const plans = policy.paths?.plans ?? "plans";

  if (phase === "post-specifier") {
    const specText = readText(path.join(root, specs, feature, "spec.md"));
    const deltaText = readText(path.join(root, specs, feature, "delta.md"));
    if (specText) result = checkSpec(specText);
    else if (deltaText) result = checkDelta(deltaText);
    else result = fail("GATE_SPEC_MISSING", `neither spec.md nor delta.md exists for ${feature}`);
  } else if (phase === "post-planner") {
    const planText = readText(path.join(root, plans, feature, "plan.md"));
    result = planText ? checkPlan(planText, policy) : fail("GATE_PLAN_MISSING", `plans/${feature}/plan.md is missing`);
  } else if (phase === "post-implementer") {
    result = checkImplementation(root, policy);
  } else if (phase === "post-test-runner") {
    result = checkTests(root, policy, feature);
  } else if (phase === "post-reviewer") {
    result = checkReview(root, policy, feature);
  } else if (phase === "post-archiver") {
    result = checkArchive(root, policy, feature);
  } else {
    result = fail("GATE_UNKNOWN_PHASE", `unknown phase: ${phase}`);
  }

  const previous = readGate(root, policy, feature, phase);
  const gate = writeGate(root, policy, feature, phase, result);
  if (result.status === "FAIL") {
    writeHalt(root, policy, {
      code: result.code,
      phase,
      feature,
      reason: result.reason,
      advice: result.advice ?? "",
    });
  } else {
    clearHalt(root, policy, phase);
  }
  return { ...result, phase, feature, previous: previous?.status ?? null, file: gate };
}

export function currentFeature(root, policy) {
  return readSession(root, policy).feature;
}

export function ensureGateLayout(root, policy) {
  ensureDir(path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate"));
  ensureDir(path.join(root, policy.paths?.state ?? ".sdd/state"));
}

export function gateSummary(result) {
  return {
    phase: result.phase,
    feature: result.feature,
    status: result.status,
    code: result.code,
    reason: result.reason,
  };
}
