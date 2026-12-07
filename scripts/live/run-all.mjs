#!/usr/bin/env node
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const checks = [
  ["OpenCode", "verify-opencode.mjs"],
  ["Claude Code", "verify-claude.mjs"],
];

let failed = 0;
for (const [name, file] of checks) {
  console.log("=".repeat(72));
  console.log(name);
  console.log("=".repeat(72));
  const result = spawnSync(process.execPath, [path.join(HERE, file)], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) failed += 1;
  console.log("");
}

console.log(failed === 0 ? "live verification: PASS" : `live verification: FAIL (${failed})`);
process.exitCode = failed === 0 ? 0 : 1;
