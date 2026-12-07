#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy } from "./policy.mjs";
import { checkMirror, renderMirror } from "./mirror.mjs";
import { doctorExitCode, formatDoctor, runDoctor } from "./doctor.mjs";
import { install, uninstall, VERSION } from "./install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function defaultSource() {
  if (process.env.DESIGN_HARNESS_SOURCE) return path.resolve(process.env.DESIGN_HARNESS_SOURCE);
  return path.resolve(HERE, "..", "..");
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=");
      if (inline !== undefined) args[key] = inline;
      else if (argv[index + 1] && !argv[index + 1].startsWith("-")) {
        args[key] = argv[index + 1];
        index += 1;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(arg);
    }
  }
  return args;
}

function printHelp() {
  console.log(`design-harness ${VERSION}

Usage:
  design-harness init [--engine claude|opencode|both] [--target <dir>] [--source <dir>] [--force]
  design-harness doctor [--target <dir>] [--source <dir>] [--json]
  design-harness render [--check]
  design-harness uninstall [--target <dir>]
  design-harness version

The source tree is this package. init copies the materialized agent, skills,
commands, hooks and engine config into a target repository.`);
}

function enginesFrom(args) {
  const raw = args.engine ?? "both";
  if (raw === "both") return ["claude", "opencode"];
  if (raw === "claude" || raw === "opencode") return [raw];
  throw new Error(`Unknown engine: ${raw}. Use claude, opencode or both.`);
}

function sourceFrom(args) {
  return path.resolve(args.source ?? defaultSource());
}

function cmdInit(args) {
  const source = sourceFrom(args);
  const target = path.resolve(args.target ?? process.cwd());
  if (!fs.existsSync(path.join(source, "harness", "policy.json"))) {
    throw new Error(
      "init needs the design-harness sources. Run it from the cloned package or pass --source <design-harness>.",
    );
  }
  const result = install({ target, source, engines: enginesFrom(args), force: Boolean(args.force) });
  console.log(`design-harness installed in ${result.root}`);
  console.log(`engines: ${result.engines.join(", ")}`);
  console.log(`files: ${result.files.length}`);
  for (const warning of result.warnings) console.log(`warning: ${warning}`);
  console.log("");
  console.log("next: design-harness doctor --target " + JSON.stringify(result.root));
}

function cmdDoctor(args) {
  const source = sourceFrom(args);
  const target = path.resolve(args.target ?? source);
  const installedPolicy = path.join(target, ".design-harness", "policy.json");
  const root = fs.existsSync(installedPolicy) ? target : source;
  const policy = loadPolicy(root);
  const checks = runDoctor({ root, policy, target });
  console.log(formatDoctor(checks, { json: Boolean(args.json) }));
  process.exitCode = doctorExitCode(checks);
}

function cmdRender(args) {
  const source = sourceFrom(args);
  const policy = loadPolicy(source);
  if (args.check) {
    const result = checkMirror({ root: source, source, policy });
    if (!result.ok) {
      console.error(`design-harness self-host: FAIL (${result.problems.length} problem(s))`);
      for (const problem of result.problems) console.error(`  ${problem}`);
      console.error("run: design-harness render");
      process.exitCode = 1;
    } else {
      console.log(`design-harness self-host: PASS (${result.checked} files)`);
    }
    return;
  }
  const result = renderMirror({ root: source, source, policy });
  console.log(`design-harness self-host: ${result.written.length} written, ${result.unchanged.length} unchanged, ${result.removed.length} removed`);
  for (const file of result.written) console.log(`  ${file}`);
  for (const file of result.removed) console.log(`  removed ${file}`);
}

function cmdUninstall(args) {
  const result = uninstall({ target: path.resolve(args.target ?? process.cwd()) });
  console.log(`design-harness removed from ${result.root}`);
  console.log("DESIGN.md and design/** were preserved.");
}

export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const command = args._.shift() ?? "help";
  try {
    switch (command) {
      case "init":
        cmdInit(args);
        break;
      case "doctor":
        cmdDoctor(args);
        break;
      case "render":
        cmdRender(args);
        break;
      case "uninstall":
        cmdUninstall(args);
        break;
      case "version":
      case "--version":
      case "-v":
        console.log(VERSION);
        break;
      case "help":
      case "--help":
      case "-h":
        printHelp();
        break;
      default:
        printHelp();
        process.exitCode = 1;
    }
  } catch (error) {
    console.error(`design-harness: ${error.message}`);
    process.exitCode = 1;
  }
}
