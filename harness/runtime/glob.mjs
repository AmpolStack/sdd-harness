/**
 * Path and command glob utilities. Zero dependencies so the same module runs in
 * Claude Code hooks, OpenCode plugins, the CLI and the test suite.
 */

export function normalizePath(value) {
  if (typeof value !== "string") return "";
  let out = value.replace(/\\/g, "/").trim();
  out = out.replace(/\/+/g, "/");
  if (out.startsWith("./")) out = out.slice(2);
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

/**
 * Convert an absolute or cwd-relative path to a repo-relative POSIX path.
 * Returns null when the path escapes the root.
 */
export function toRelative(root, filePath) {
  const normalizedRoot = normalizePath(root).replace(/\/$/, "");
  let candidate = normalizePath(filePath);
  if (!candidate) return null;

  const absolute = candidate.startsWith("/") || /^[a-zA-Z]:\//.test(candidate);
  if (absolute) {
    const rootWithSlash = `${normalizedRoot}/`.toLowerCase();
    const lower = candidate.toLowerCase();
    if (lower === normalizedRoot.toLowerCase()) return "";
    if (!lower.startsWith(rootWithSlash)) return null;
    candidate = candidate.slice(normalizedRoot.length + 1);
  }

  // Reject traversal that survives normalization.
  const parts = [];
  for (const part of candidate.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

export function globToRegExp(pattern) {
  const normalized = normalizePath(pattern);
  let source = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        index += 1;
        if (normalized[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
      continue;
    }
    if (char === "?") {
      source += "[^/]";
      continue;
    }
    source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  source += "$";
  return new RegExp(source);
}

export function matchGlob(pattern, value) {
  return globToRegExp(pattern).test(normalizePath(value));
}

export function matchesAny(patterns, value) {
  if (!Array.isArray(patterns)) return false;
  return patterns.some((pattern) => matchGlob(pattern, value));
}

export function isUnder(relPath, directory) {
  const dir = normalizePath(directory).replace(/\/$/, "");
  const value = normalizePath(relPath);
  return value === dir || value.startsWith(`${dir}/`);
}

/** Match one shell segment against one allowlist entry. */
export function matchCommand(pattern, segment) {
  const raw = String(pattern ?? "").trim();
  const command = String(segment ?? "").trim();
  if (!raw || !command) return false;
  if (raw.includes("*") || raw.includes("?")) {
    return globToRegExp(raw).test(command);
  }
  return command === raw || command.startsWith(`${raw} `);
}
