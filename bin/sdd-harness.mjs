#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.SDD_SOURCE = path.resolve(HERE, "..");
await import("../harness/runtime/cli.mjs");
