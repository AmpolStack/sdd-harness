import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { normalizePath } from "./glob.mjs";

export function now() {
  return new Date().toISOString();
}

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
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
  return value;
}

export function appendJsonl(file, value) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, `${JSON.stringify(value)}\n`, "utf8");
}

export function stateDir(root, policy) {
  return path.join(root, policy.paths?.state ?? ".sdd/state");
}

export function sessionFile(root, policy) {
  return path.join(root, policy.modes?.stateFile ?? ".sdd/state/session.json");
}

export function readSession(root, policy) {
  const file = sessionFile(root, policy);
  const value = readJson(file, null);
  return {
    active: false,
    mode: policy.modes?.default ?? "interactive",
    feature: null,
    agent: null,
    flow: null,
    updatedAt: null,
    ...(value && typeof value === "object" ? value : {}),
  };
}

export function writeSession(root, policy, patch) {
  const current = readSession(root, policy);
  const next = { ...current, ...patch, updatedAt: now() };
  writeJson(sessionFile(root, policy), next);
  return next;
}

export function readImmutable(root, policy) {
  const registry = path.join(root, policy.immutability?.registry ?? ".sdd/state/immutable.json");
  const value = readJson(registry, { paths: [] });
  return Array.isArray(value?.paths) ? value.paths.map(normalizePath) : [];
}

export function markImmutable(root, policy, relPath) {
  const registry = path.join(root, policy.immutability?.registry ?? ".sdd/state/immutable.json");
  const current = readImmutable(root, policy);
  const value = normalizePath(relPath);
  if (!current.includes(value)) current.push(value);
  writeJson(registry, { paths: current, updatedAt: now() });
  return current;
}

export function isApprovedSpec(root, policy, relPath) {
  const value = normalizePath(relPath);
  const registry = readImmutable(root, policy);
  if (registry.includes(value)) return true;
  if (!value.endsWith("/spec.md")) return false;
  const marker = path.join(root, `${value.slice(0, -"/spec.md".length)}/${policy.immutability?.approvedMarker ?? ".approved"}`);
  return fs.existsSync(marker);
}

export function writeHalt(root, policy, halt) {
  const file = path.join(root, policy.gatekeeper?.haltFile ?? ".sdd/state/HALT");
  writeJson(file, { at: now(), ...halt });
  return file;
}

export function readHalt(root, policy) {
  const file = path.join(root, policy.gatekeeper?.haltFile ?? ".sdd/state/HALT");
  return readJson(file, null);
}

export function clearHalt(root, policy, phase) {
  const file = path.join(root, policy.gatekeeper?.haltFile ?? ".sdd/state/HALT");
  const current = readJson(file, null);
  if (!current) return false;
  if (phase && current.phase !== phase) return false;
  fs.rmSync(file, { force: true });
  return true;
}

export function gateFile(root, policy, feature, phase) {
  return path.join(root, policy.gatekeeper?.stateDir ?? ".sdd/state/gate", feature, `${phase}.json`);
}

export function readGate(root, policy, feature, phase) {
  return readJson(gateFile(root, policy, feature, phase), null);
}

export function writeGate(root, policy, feature, phase, result) {
  return writeJson(gateFile(root, policy, feature, phase), { phase, feature, at: now(), ...result });
}

export function grantsFile(root, policy) {
  return path.join(stateDir(root, policy), "grants.json");
}

export function issueGrant(root, policy, { agentId, scope, parentAgent }) {
  const file = grantsFile(root, policy);
  const grants = readJson(file, { grants: [] });
  const token = crypto.randomBytes(16).toString("hex");
  const grant = {
    token,
    agentId,
    parentAgent: parentAgent ?? null,
    scope: Array.isArray(scope) ? scope : [],
    issuedAt: now(),
  };
  grants.grants = Array.isArray(grants.grants) ? grants.grants : [];
  grants.grants.push(grant);
  writeJson(file, grants);
  return grant;
}

export function readGrants(root, policy) {
  const value = readJson(grantsFile(root, policy), { grants: [] });
  return Array.isArray(value?.grants) ? value.grants : [];
}

export function findGrant(root, policy, agentId) {
  const grants = readGrants(root, policy);
  for (let index = grants.length - 1; index >= 0; index -= 1) {
    if (grants[index].agentId === agentId) return grants[index];
  }
  return null;
}

export function auditFile(root, policy) {
  return path.join(stateDir(root, policy), "audit.jsonl");
}

export function audit(root, policy, event) {
  appendJsonl(auditFile(root, policy), { at: now(), ...event });
}
