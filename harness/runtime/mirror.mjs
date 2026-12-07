import fs from "node:fs";
import path from "node:path";
import { agentIds } from "./policy.mjs";
import {
  renderClaudeAgent,
  renderClaudeCommand,
  renderOpencodeAgent,
  renderOpencodeCommand,
  splitFrontmatter,
} from "./render.mjs";

export const MIRROR_ENGINES = ["claude", "opencode"];

export function engineRoot(engine) {
  if (engine === "claude") return ".claude";
  if (engine === "opencode") return ".opencode";
  throw new Error(`Unknown engine: ${engine}`);
}

/**
 * The provider assets navori discovers in this repository. Hooks, settings and
 * the OpenCode plugin are intentionally not part of the mirror: navori does not
 * register imported hooks, and deterministic enforcement still comes from
 * `sdd-harness init`.
 */
export function mirrorEntries(source, policy, engine) {
  const root = engineRoot(engine);
  const entries = [];

  for (const id of agentIds(policy)) {
    const body = fs.readFileSync(path.join(source, "harness", "agents", `${id}.md`), "utf8");
    entries.push({
      path: `${root}/agents/${id}.md`,
      content: engine === "claude"
        ? renderClaudeAgent(policy, id, body)
        : renderOpencodeAgent(policy, id, body),
    });
  }

  for (const id of Object.keys(policy.commands)) {
    const raw = fs.readFileSync(path.join(source, "harness", "commands", `${id}.md`), "utf8");
    const { body } = splitFrontmatter(raw);
    entries.push({
      path: `${root}/commands/${id}.md`,
      content: engine === "claude"
        ? renderClaudeCommand(policy, id, policy.commands[id], body)
        : renderOpencodeCommand(policy, id, policy.commands[id], body),
    });
  }

  const skills = path.join(source, "harness", "skills");
  for (const id of fs.readdirSync(skills).sort()) {
    const file = path.join(skills, id, "SKILL.md");
    if (!fs.existsSync(file)) continue;
    entries.push({ path: `${root}/skills/${id}/SKILL.md`, content: fs.readFileSync(file, "utf8") });
  }

  return entries;
}

export function mirrorFiles(source, policy, engines = MIRROR_ENGINES) {
  const entries = [];
  for (const engine of engines) entries.push(...mirrorEntries(source, policy, engine));
  return entries;
}

/** Every file under the engine's asset roots (`agents`, `commands`, `skills`). */
export function providerAssetFiles(root, engine) {
  const base = path.join(root, engineRoot(engine));
  const found = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) found.push(path.relative(root, file).split(path.sep).join("/"));
    }
  }
  for (const name of ["agents", "commands", "skills"]) walk(path.join(base, name));
  return found;
}

/** Write the self-hosted provider roots; only changed files are touched. */
export function renderMirror({ root, source, policy, engines = MIRROR_ENGINES }) {
  const written = [];
  const unchanged = [];
  const removed = [];
  const entries = mirrorFiles(source, policy, engines);
  const expected = new Set(entries.map((entry) => entry.path));

  for (const entry of entries) {
    const file = path.join(root, entry.path);
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (current === entry.content) {
      unchanged.push(entry.path);
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entry.content, "utf8");
    written.push(entry.path);
  }

  for (const engine of engines) {
    for (const rel of providerAssetFiles(root, engine)) {
      if (expected.has(rel)) continue;
      fs.rmSync(path.join(root, rel), { force: true });
      removed.push(rel);
    }
  }
  return { written, unchanged, removed };
}

/** Compare the committed provider roots with a fresh render. */
export function checkMirror({ root, source, policy, engines = MIRROR_ENGINES }) {
  const problems = [];
  let checked = 0;
  const entries = mirrorFiles(source, policy, engines);
  const expected = new Set(entries.map((entry) => entry.path));
  for (const entry of entries) {
    checked += 1;
    const file = path.join(root, entry.path);
    if (!fs.existsSync(file)) {
      problems.push(`missing ${entry.path}`);
      continue;
    }
    if (fs.readFileSync(file, "utf8") !== entry.content) problems.push(`drift ${entry.path}`);
  }
  for (const engine of engines) {
    for (const rel of providerAssetFiles(root, engine)) {
      if (!expected.has(rel)) problems.push(`unexpected ${rel}`);
    }
  }
  return { ok: problems.length === 0, checked, problems };
}
