import fs from "node:fs";
import path from "node:path";

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function lintStateFile(root, policy) {
  return path.join(root, policy.paths?.state ?? ".design-harness/state", "lint.json");
}

export function readLintState(root, policy) {
  return readJson(lintStateFile(root, policy), null);
}

/**
 * Persist only counts and the command, never the full linter output. Counts
 * are enough for the publish guard and keep the state file small.
 */
export function writeLintState(root, policy, { command, exitCode, output = "" }) {
  const parsed = parseLintOutput(output, exitCode);
  const state = {
    command: String(command ?? ""),
    exitCode: Number(exitCode ?? 0),
    errors: parsed.errors,
    warnings: parsed.warnings,
    at: new Date().toISOString(),
  };
  writeJson(lintStateFile(root, policy), state);
  return state;
}

export function parseLintOutput(output, exitCode = 0) {
  const text = String(output ?? "").trim();
  if (text) {
    try {
      const value = JSON.parse(text);
      const errors = countSeverity(value, "error");
      const warnings = countSeverity(value, "warning");
      if (errors !== null) return { errors, warnings: warnings ?? 0 };
    } catch {
      // Fall through to text counting.
    }
  }
  const errorLines = text
    .split(/\r?\n/)
    .filter((line) => /\b(error|invalid)\b/i.test(line)).length;
  const warningLines = text
    .split(/\r?\n/)
    .filter((line) => /\bwarn(ing)?\b/i.test(line)).length;
  const failed = Number(exitCode ?? 0) !== 0;
  return {
    errors: failed ? Math.max(1, errorLines) : errorLines,
    warnings: warningLines,
  };
}

function countSeverity(value, severity) {
  if (!value || typeof value !== "object") return null;
  if (value.summary && typeof value.summary === "object") {
    const key = severity === "error" ? "errors" : "warnings";
    const count = Number(value.summary[key]);
    if (Number.isFinite(count)) return count;
  }
  if (Array.isArray(value.errors) || Array.isArray(value.warnings)) {
    return severity === "error" ? value.errors?.length ?? 0 : value.warnings?.length ?? 0;
  }
  const diagnostics = value.diagnostics ?? value.findings ?? value.results;
  if (Array.isArray(diagnostics)) {
    return diagnostics.filter((item) => String(item?.severity ?? item?.level ?? "").toLowerCase().startsWith(severity)).length;
  }
  return null;
}
