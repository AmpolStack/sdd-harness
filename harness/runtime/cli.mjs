#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicy, findProjectRoot } from "./policy.mjs";
import { readSession, writeSession, readGrants } from "./state.mjs";
import { runGate, gateSummary } from "./gatekeeper.mjs";
import { doctorExitCode, formatDoctor, runDoctor } from "./doctor.mjs";
import { install, uninstall, VERSION } from "./install.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function defaultSource() {
  const envSource = process.env.SDD_SOURCE;
  if (envSource) return path.resolve(envSource);
  const packageRoot = path.resolve(HERE, "..", "..");
  if (fs.existsSync(path.join(packageRoot, "harness", "policy.json"))) return packageRoot;
  return path.resolve(HERE, "..");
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

function rootFrom(args) {
  if (args.target) return path.resolve(args.target);
  const fromHere = path.resolve(HERE, "..", "..");
  if (fs.existsSync(path.join(fromHere, ".sdd", "policy.json"))) return fromHere;
  return findProjectRoot(process.cwd());
}

function printHelp() {
  console.log(`sdd-harness ${VERSION}

Usage:
  sdd-harness init [--engine claude|opencode|both] [--target <dir>] [--force]
  sdd-harness doctor [--target <dir>] [--json] [--permissions] [--commands] [--hooks] [--guardrails] [--assets]
  sdd-harness mode get|set <auto|interactive|step>|off [--target <dir>]
  sdd-harness gate <phase> <feature> [--target <dir>]
  sdd-harness grants [--target <dir>]
  sdd-harness uninstall [--target <dir>]

Phases: post-specifier, post-planner, post-implementer, post-test-runner, post-reviewer, post-archiver.`);
}

function enginesFrom(args) {
  const raw = args.engine ?? "both";
  if (raw === "both") return ["claude", "opencode"];
  if (raw === "claude" || raw === "opencode") return [raw];
  throw new Error(`Unknown engine: ${raw}. Use claude, opencode or both.`);
}

function cmdInit(args) {
  const target = rootFrom(args);
  const source = args.source ? path.resolve(args.source) : defaultSource();
  if (!fs.existsSync(path.join(source, "harness", "policy.json"))) {
    throw new Error(
      "init needs the sdd-harness package sources. Run it from the cloned repository or pass --source <sdd-harness>.",
    );
  }
  const result = install({ target, source, engines: enginesFrom(args), force: Boolean(args.force) });
  console.log(`sdd-harness installed in ${result.root}`);
  console.log(`engines: ${result.engines.join(", ")}`);
  console.log(`files: ${result.files.length}`);
  for (const warning of result.warnings) console.log(`warning: ${warning}`);
  console.log("");
  console.log("next: sdd-harness doctor");
}

function cmdDoctor(args) {
  const target = rootFrom(args);
  const root = args.source ? path.resolve(args.source) : target;
  const policy = loadPolicy(root);
  const checks = runDoctor({ root, policy, target });
  const filtered = filterChecks(checks, args);
  console.log(formatDoctor(filtered, { json: Boolean(args.json) }));
  process.exitCode = doctorExitCode(filtered);
}

function filterChecks(checks, args) {
  if (args.permissions) return checks.filter((item) => ["RQ2", "RQ3", "RQ6"].includes(item.id));
  if (args.commands) return checks.filter((item) => item.id === "RQ1");
  if (args.hooks) return checks.filter((item) => ["RQ4", "RQ5", "RQ9"].includes(item.id));
  if (args.guardrails) return checks.filter((item) => ["RQ5", "RQ9"].includes(item.id));
  if (args.assets) return checks.filter((item) => ["RQ10", "RQ11", "RQ12"].includes(item.id));
  return checks;
}

function cmdMode(args) {
  const [action, value] = args._;
  const target = rootFrom(args);
  const policy = loadPolicy(target);
  if (action === "get" || !action) {
    console.log(JSON.stringify(readSession(target, policy), null, 2));
    return;
  }
  if (action === "off" || action === "reset") {
    const session = writeSession(target, policy, { active: false, agent: null, flow: null });
    console.log(JSON.stringify({ active: session.active, mode: session.mode }, null, 2));
    return;
  }
  if (action !== "set") throw new Error("mode expects get, set or off");
  if (!policy.modes.allowed.includes(value)) {
    throw new Error(`Unknown mode: ${value}. Use ${policy.modes.allowed.join(", ")}.`);
  }
  const session = writeSession(target, policy, { mode: value });
  console.log(JSON.stringify({ mode: session.mode, feature: session.feature, active: session.active }, null, 2));
}

function cmdGate(args) {
  const [phase, feature] = args._;
  if (!phase || !feature) throw new Error("gate expects <phase> <feature>");
  const target = rootFrom(args);
  const policy = loadPolicy(target);
  const result = runGate({ root: target, policy, phase, feature, message: args.message });
  console.log(JSON.stringify(gateSummary(result), null, 2));
  process.exitCode = result.status === "PASS" ? 0 : 1;
}

function cmdGrants(args) {
  const target = rootFrom(args);
  const policy = loadPolicy(target);
  console.log(JSON.stringify({ grants: readGrants(target, policy) }, null, 2));
}

function cmdUninstall(args) {
  const result = uninstall({ target: rootFrom(args) });
  console.log(`sdd-harness removed from ${result.root}`);
  console.log("specs/, plans/ and .sdd/memory/ were preserved.");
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
      case "mode":
        args._ = [args._[0], args._[1]].filter(Boolean);
        cmdMode(args);
        break;
      case "gate":
        cmdGate(args);
        break;
      case "grants":
        cmdGrants(args);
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
    console.error(`sdd-harness: ${error.message}`);
    process.exitCode = 1;
  }
}

main();
