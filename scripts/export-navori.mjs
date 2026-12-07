#!/usr/bin/env node
/**
 * Build a Navori-importable source tree from the canonical harness.
 *
 * `navx add source` discovers skills, agents and commands, but not this
 * repository's canonical layout (`harness/`). This script renders the Claude
 * adapter into the layout Navori expects and creates a local git commit so the
 * `file://` source can be pinned.
 *
 * It intentionally does not export hooks or the OpenCode plugin: Navori does
 * not register imported hooks and has no OpenCode hook renderer. For
 * deterministic enforcement, install with `sdd-harness init` instead.
 *
 * Usage:
 *   node scripts/export-navori.mjs [--out dist/navori]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install } from "../harness/runtime/install.mjs";
import { VERSION } from "../harness/runtime/install.mjs";
import { loadPolicy } from "../harness/runtime/policy.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const index = process.argv.indexOf("--out");
const OUT = path.resolve(index >= 0 ? process.argv[index + 1] : path.join(ROOT, "dist", "navori"));

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(source, target);
    else if (entry.isFile()) fs.copyFileSync(source, target);
  }
}

function main() {
  const policy = loadPolicy(ROOT);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "sdd-navori-export-"));
  try {
    install({ target: temp, source: ROOT, engines: ["claude"] });
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });

    copyTree(path.join(temp, ".claude", "agents"), path.join(OUT, "agents"));
    copyTree(path.join(temp, ".claude", "commands"), path.join(OUT, ".claude", "commands"));
    copyTree(path.join(temp, ".claude", "skills"), path.join(OUT, "skills"));

    fs.writeFileSync(
      path.join(OUT, "README.md"),
      `# sdd-harness — Navori export

Generated from sdd-harness v${VERSION}. Do not edit this tree by hand.

Import with:

\`\`\`bash
navx add source file://${OUT.replace(/\\/g, "/")} --yes --engine claude
\`\`\`

Catalog: ${Object.keys(policy.agents).length} agents, ${Object.keys(policy.commands).length} commands,
${fs.readdirSync(path.join(OUT, "skills")).length} skills.

## Limitation

Navori copies agents, skills and commands. It does not register imported hooks,
and it has no OpenCode hook renderer. The deterministic guardrails in this
harness require:

\`\`\`bash
node bin/sdd-harness.mjs init --target <repo> --engine claude|opencode|both
\`\`\`
`,
      "utf8",
    );

    const git = (args) =>
      spawnSync("git", args, {
        cwd: OUT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "sdd-harness",
          GIT_AUTHOR_EMAIL: "sdd-harness@localhost",
          GIT_COMMITTER_NAME: "sdd-harness",
          GIT_COMMITTER_EMAIL: "sdd-harness@localhost",
        },
      });
    git(["init", "-q"]);
    git(["add", "."]);
    git(["commit", "-qm", `sdd-harness v${VERSION} navori export`]);

    const commands = fs.readdirSync(path.join(OUT, ".claude", "commands")).length;
    const agents = fs.readdirSync(path.join(OUT, "agents")).length;
    const skills = fs.readdirSync(path.join(OUT, "skills")).length;
    console.log(`navori export: ${OUT}`);
    console.log(`catalog: ${skills} skills, ${agents} agents, ${commands} commands, 0 hooks`);
    console.log("");
    console.log("import:");
    console.log(`  navx add source file://${OUT.replace(/\\/g, "/")} --yes --engine claude`);
    console.log("");
    console.log("For deterministic hooks and OpenCode, install the harness instead.");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main();
