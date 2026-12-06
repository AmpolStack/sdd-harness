#!/usr/bin/env node
/**
 * Git pre-commit guard. Blocks staging a change to an approved spec or to
 * harness state. Runs independently of the agent engine.
 */
import { spawnSync } from "node:child_process";
import { findProjectRoot, loadPolicy } from "./policy.mjs";
import { isApprovedSpec } from "./state.mjs";
import { normalizePath } from "./glob.mjs";

const root = findProjectRoot(process.cwd());
const policy = loadPolicy(root);
const result = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 8 * 1024 * 1024,
});

if (result.status !== 0) {
  console.error("sdd-harness: git diff --cached failed; commit blocked.");
  process.exit(1);
}

const files = result.stdout.split("\0").map(normalizePath).filter(Boolean);
const violations = [];

for (const file of files) {
  if (file.startsWith(".sdd/state/")) {
    violations.push(`${file}: harness state must not be committed`);
    continue;
  }
  if (file.endsWith("/spec.md") && isApprovedSpec(root, policy, file)) {
    violations.push(`${file}: approved spec is immutable`);
  }
}

if (violations.length > 0) {
  console.error("sdd-harness: commit blocked by spec immutability.");
  for (const violation of violations) console.error(`- ${violation}`);
  console.error("Write a delta under specs/<feature>/changes/ or an archive entry instead.");
  process.exit(1);
}
