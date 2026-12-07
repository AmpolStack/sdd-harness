#!/usr/bin/env node
/**
 * Render the self-hosted provider roots (`.claude/` and `.opencode/`) from the
 * canonical `harness/` source.
 *
 * The committed roots are what `navx add source` discovers. Hooks, settings and
 * the OpenCode plugin are deliberately excluded: navori does not register
 * imported hooks, and deterministic enforcement still comes from
 * `sdd-harness init`.
 *
 * Usage:
 *   node scripts/render-self.mjs           # write changed files
 *   node scripts/render-self.mjs --check   # fail on drift (CI and doctor)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "../harness/runtime/policy.mjs";
import { checkMirror, renderMirror, MIRROR_ENGINES } from "../harness/runtime/mirror.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const policy = loadPolicy(ROOT);

if (process.argv.includes("--check")) {
  const result = checkMirror({ root: ROOT, source: ROOT, policy, engines: MIRROR_ENGINES });
  if (!result.ok) {
    console.error(`self-host: FAIL (${result.problems.length} problem(s))`);
    for (const problem of result.problems) console.error(`  ${problem}`);
    console.error("run: node scripts/render-self.mjs");
    process.exitCode = 1;
  } else {
    console.log(`self-host: PASS (${result.checked} files)`);
  }
} else {
  const result = renderMirror({ root: ROOT, source: ROOT, policy, engines: MIRROR_ENGINES });
  console.log(`self-host: ${result.written.length} written, ${result.unchanged.length} unchanged, ${result.removed.length} removed`);
  for (const file of result.written) console.log(`  ${file}`);
  for (const file of result.removed) console.log(`  removed ${file}`);
}
