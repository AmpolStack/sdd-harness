import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { loadPolicy } from "./policy.mjs";
import { mirrorEntries } from "./mirror.mjs";
import {
  renderClaudeSettings,
  renderOpencodeConfig,
} from "./render.mjs";

export const VERSION = "0.1.0";

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function readManifest(file) {
  if (!fs.existsSync(file)) return { hashes: {} };
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return { ...value, hashes: value.hashes && typeof value.hashes === "object" ? value.hashes : {} };
  } catch {
    return { hashes: {} };
  }
}

/**
 * Write a harness-owned file. Engine assets are protected: a file that exists
 * on disk and differs from the hash recorded by the previous install is a user
 * edit, so it is skipped instead of overwritten. `force` replaces it on purpose.
 */
function writeFile(root, rel, content, files, options = {}) {
  const normalized = rel.replace(/\\/g, "/");
  const file = path.join(root, normalized);
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const previous = options.previousHashes?.[normalized];
  if (options.protect !== false && existing !== null && !options.force) {
    if (previous === undefined || sha256(existing) !== previous) {
      options.skipped?.push({
        path: normalized,
        reason: previous === undefined ? "existing-file" : "user-modified",
      });
      if (options.hashes && previous !== undefined) options.hashes[normalized] = previous;
      // A file from a previous install stays tracked so uninstall can see it;
      // a pre-existing user file is not adopted into the manifest.
      if (files && previous !== undefined) files.push(normalized);
      return false;
    }
  }
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content, "utf8");
  if (files) files.push(normalized);
  if (options.hashes) options.hashes[normalized] = sha256(content);
  return true;
}

function copyFile(source, root, rel, files, options = {}) {
  return writeFile(root, rel, fs.readFileSync(source, "utf8"), files, options);
}

function stripJsonc(text) {
  let out = "";
  let inString = false;
  let quote = "";
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (lineComment) {
      if (char === "\n") {
        lineComment = false;
        out += char;
      }
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (inString) {
      out += char;
      if (char === "\\") {
        out += text[index + 1] ?? "";
        index += 1;
      } else if (char === quote) {
        inString = false;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    out += char;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

function readConfig(file) {
  const text = fs.readFileSync(file, "utf8");
  return JSON.parse(stripJsonc(text));
}

function isSddHook(handler) {
  return handler?.command === "node" && Array.isArray(handler.args) && handler.args.some((arg) => String(arg).includes("sdd-hook.mjs"));
}

function mergeClaudeSettings(root, fragment, files, options = {}) {
  const file = path.join(root, ".claude", "settings.json");
  let current = {};
  if (fs.existsSync(file)) {
    try {
      current = readConfig(file);
    } catch (error) {
      throw new Error(`Cannot merge .claude/settings.json: ${error.message}`);
    }
  }
  current.hooks = current.hooks && typeof current.hooks === "object" ? current.hooks : {};
  for (const [event, groups] of Object.entries(fragment.hooks)) {
    const existing = Array.isArray(current.hooks[event]) ? current.hooks[event] : [];
    const kept = existing
      .map((group) => ({
        ...group,
        hooks: Array.isArray(group.hooks) ? group.hooks.filter((handler) => !isSddHook(handler)) : [],
      }))
      .filter((group) => group.hooks.length > 0 || group.matcher);
    current.hooks[event] = [...kept, ...groups];
  }
  current.permissions = current.permissions && typeof current.permissions === "object" ? current.permissions : {};
  current.permissions.deny = [...new Set([...(current.permissions.deny ?? []), ...(fragment.permissions.deny ?? [])])];
  writeFile(root, ".claude/settings.json", `${JSON.stringify(current, null, 2)}\n`, files, {
    ...options,
    protect: false,
  });
}

function mergeOpencodeConfig(root, fragment, files, options = {}) {
  const jsonc = path.join(root, ".opencode", "opencode.jsonc");
  const json = path.join(root, ".opencode", "opencode.json");
  const file = fs.existsSync(jsonc) ? jsonc : json;
  let current = {};
  if (fs.existsSync(file)) {
    try {
      current = readConfig(file);
    } catch (error) {
      throw new Error(`Cannot merge ${path.relative(root, file)}: ${error.message}`);
    }
  }
  const existing = Array.isArray(current.permissions) ? current.permissions : [];
  const signature = (rule) => JSON.stringify([rule.action, rule.resource, rule.effect]);
  const managed = new Set((fragment.permissions ?? []).map(signature));
  const kept = existing.filter((rule) => !managed.has(signature(rule)));
  current.$schema = current.$schema ?? fragment.$schema;
  current.permissions = [...kept, ...(fragment.permissions ?? [])];
  const target = file.endsWith(".jsonc") ? file : json;
  writeFile(root, path.relative(root, target), `${JSON.stringify(current, null, 2)}\n`, files, {
    ...options,
    protect: false,
  });
}

function gitignoreBlock() {
  return [
    "# sdd-harness:start",
    ".sdd/state/",
    ".sdd/handoffs/",
    "# sdd-harness:end",
    "",
  ].join("\n");
}

function updateGitignore(root) {
  const file = path.join(root, ".gitignore");
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (current.includes("# sdd-harness:start")) return false;
  fs.writeFileSync(file, `${current}${current.endsWith("\n") || current === "" ? "" : "\n"}${gitignoreBlock()}`, "utf8");
  return true;
}

function installGitHook(root, source, files, warnings, options = {}) {
  const sourceHook = path.join(source, "adapters", "git", "pre-commit");
  if (!fs.existsSync(sourceHook)) return;
  const rel = ".githooks/pre-commit";
  copyFile(sourceHook, root, rel, files, options);
  try {
    fs.chmodSync(path.join(root, rel), 0o755);
  } catch {
    // Windows ignores POSIX modes; Git for Windows still runs the script through sh.
  }
  const gitDir = path.join(root, ".git");
  if (!fs.existsSync(gitDir)) {
    warnings.push("No .git directory: the pre-commit guard was installed but is not active.");
    return;
  }
  try {
    const current = execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    if (current && current !== ".githooks") {
      warnings.push(`core.hooksPath is already ${current}; set it to .githooks to enable the pre-commit guard.`);
      return;
    }
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root, stdio: "ignore" });
  } catch {
    try {
      execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root, stdio: "ignore" });
    } catch {
      warnings.push("Could not set core.hooksPath; run: git config core.hooksPath .githooks");
    }
  }
}

function installShared(root, source, files, options = {}) {
  const policy = loadPolicy(source);
  writeFile(root, ".sdd/policy.json", `${JSON.stringify(policy, null, 2)}\n`, files, options);
  const runtime = path.join(source, "harness", "runtime");
  for (const name of fs.readdirSync(runtime)) {
    if (!name.endsWith(".mjs")) continue;
    copyFile(path.join(runtime, name), root, `.sdd/runtime/${name}`, files, options);
  }
  for (const dir of ["specs", "plans", ".sdd/memory/entries", ".sdd/state", ".sdd/handoffs"]) {
    ensureDir(path.join(root, dir));
  }
  writeFile(root, "specs/.gitkeep", "", files, options);
  writeFile(root, "plans/.gitkeep", "", files, options);
  writeFile(root, ".sdd/memory/entries/.gitkeep", "", files, options);
  return policy;
}

function installClaude(root, source, policy, files, warnings, options = {}) {
  for (const entry of mirrorEntries(source, policy, "claude")) {
    writeFile(root, entry.path, entry.content, files, options);
  }
  copyFile(
    path.join(source, "adapters", "claude", "hooks", "sdd-hook.mjs"),
    root,
    ".claude/hooks/sdd-hook.mjs",
    files,
    options,
  );
  mergeClaudeSettings(root, renderClaudeSettings(policy), files, options);
  warnings.push("Claude Code: run `claude` once and accept the project hooks when prompted.");
}

function installOpencode(root, source, policy, files, warnings, options = {}) {
  for (const entry of mirrorEntries(source, policy, "opencode")) {
    writeFile(root, entry.path, entry.content, files, options);
  }
  copyFile(
    path.join(source, "adapters", "opencode", "plugins", "sdd-harness.js"),
    root,
    ".opencode/plugins/sdd-harness.js",
    files,
    options,
  );
  mergeOpencodeConfig(root, renderOpencodeConfig(policy), files, options);
  warnings.push("OpenCode: restart the server after installing so the plugin and agents are discovered.");
}

export function install({ target, source, engines = ["claude", "opencode"], force = false }) {
  const root = path.resolve(target ?? process.cwd());
  const sourceRoot = path.resolve(source ?? process.cwd());
  const warnings = [];
  const files = [];
  const previous = readManifest(path.join(root, ".sdd", "manifest.json"));
  const hashes = {};
  const skipped = [];
  const options = { previousHashes: previous.hashes, hashes, skipped, force };
  const policy = installShared(root, sourceRoot, files, options);
  const selected = new Set(engines);
  if (selected.has("claude")) installClaude(root, sourceRoot, policy, files, warnings, options);
  if (selected.has("opencode")) installOpencode(root, sourceRoot, policy, files, warnings, options);
  installGitHook(root, sourceRoot, files, warnings, options);
  if (updateGitignore(root)) files.push(".gitignore");
  const manifest = {
    name: policy.name,
    version: VERSION,
    engines: [...selected],
    installedAt: new Date().toISOString(),
    files,
    hashes,
    skipped,
  };
  writeFile(root, ".sdd/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`, files, {
    ...options,
    protect: false,
  });
  for (const item of skipped) {
    warnings.push(`${item.path} skipped (${item.reason}); use --force to replace it.`);
  }
  return { root, engines: [...selected], files, warnings, skipped };
}

export function uninstall({ target }) {
  const root = path.resolve(target ?? process.cwd());
  const manifestFile = path.join(root, ".sdd", "manifest.json");
  if (!fs.existsSync(manifestFile)) {
    throw new Error("No .sdd/manifest.json found; nothing to uninstall.");
  }
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const merged = new Set([
    ".gitignore",
    ".claude/settings.json",
    ".opencode/opencode.json",
    ".opencode/opencode.jsonc",
  ]);
  for (const rel of manifest.files ?? []) {
    if (merged.has(rel)) continue;
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    const expected = manifest.hashes?.[rel];
    if (expected && sha256(fs.readFileSync(file, "utf8")) !== expected) continue;
    fs.rmSync(file, { force: true });
  }
  const settings = path.join(root, ".claude", "settings.json");
  if (fs.existsSync(settings)) {
    try {
      const value = JSON.parse(fs.readFileSync(settings, "utf8"));
      for (const [event, groups] of Object.entries(value.hooks ?? {})) {
        value.hooks[event] = groups
          .map((group) => ({
            ...group,
            hooks: (group.hooks ?? []).filter((handler) => !isSddHook(handler)),
          }))
          .filter((group) => group.hooks.length > 0 || group.matcher);
      }
      fs.writeFileSync(settings, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    } catch {
      // Leave a hand-edited settings file untouched.
    }
  }
  const gitignore = path.join(root, ".gitignore");
  if (fs.existsSync(gitignore)) {
    const text = fs.readFileSync(gitignore, "utf8");
    const next = text.replace(/\n?# sdd-harness:start[\s\S]*?# sdd-harness:end\n?/m, "\n");
    fs.writeFileSync(gitignore, next, "utf8");
  }
  fs.rmSync(path.join(root, ".sdd"), { recursive: true, force: true });
  return { root, removed: true };
}
