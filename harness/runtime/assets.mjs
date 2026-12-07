/**
 * Portable asset contracts.
 *
 * The rules mirror the navori-x skill and agent authoring contracts:
 *   - skills: directory form, activation trigger, "Not for", metadata.type and
 *     a body cap (with an explicit, commented maxWords override);
 *   - agents: name/description/tools/model/effort/maxWords, a scoped Agent(...)
 *     delegation and an admission justification.
 *
 * They are enforced by `doctor` and by the test suite, so a new asset cannot
 * silently drift from the contract.
 */

export const SKILL_TYPES = {
  behavior: 200,
  reference: 500,
  tool: 300,
};

export const AGENT_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export const ADMISSION_GUARANTEES = ["quality", "speed", "tokens"];

const TRIGGER = /\b(use when|use before|use after|use proactively|use this when|applies when|applies before|applies after)\b/i;
const NOT_FOR = /\bnot for\b/i;

function scalar(value) {
  const text = String(value ?? "").trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

/**
 * Parse the small YAML subset used by harness assets: flat scalars, one nested
 * map (`metadata:`) and flat lists (`skills:`). It deliberately does not try to
 * be a general YAML parser.
 */
export function parseFrontmatter(text) {
  const source = String(text ?? "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {}, body: source.trim(), raw: "" };
  const data = {};
  let current = null;
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trimStart().startsWith("#")) continue;

    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && current) {
      if (!Array.isArray(data[current])) data[current] = [];
      data[current].push(scalar(item[1]));
      continue;
    }

    const nested = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (nested && current) {
      if (Array.isArray(data[current]) || typeof data[current] !== "object") data[current] = {};
      data[current][nested[1]] = scalar(nested[2]);
      continue;
    }

    const top = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (top) {
      if (top[2].trim() === "") {
        data[top[1]] = [];
        current = top[1];
      } else {
        data[top[1]] = scalar(top[2]);
        current = null;
      }
    }
  }
  return { data, body: source.slice(match[0].length).trim(), raw: match[1] };
}

export function wordCount(text) {
  return String(text ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function hasTrigger(description) {
  return TRIGGER.test(description);
}

function hasNotFor(description) {
  return NOT_FOR.test(description);
}

/** Shared description rules for skills and agents. */
export function descriptionContract(description, max) {
  const errors = [];
  const text = String(description ?? "");
  if (!text) errors.push("description is missing");
  if (text.length > max) errors.push(`description is ${text.length} chars (max ${max})`);
  if (text && !hasTrigger(text)) errors.push("description has no activation trigger");
  if (text && !hasNotFor(text)) errors.push('description has no "Not for" boundary');
  return errors;
}

/** True when a `maxWords` override carries a comment on the same or a nearby line. */
function hasOverrideReason(raw) {
  const lines = String(raw ?? "").split(/\r?\n/);
  const index = lines.findIndex((line) => /^\s*maxWords:\s*\d+/.test(line));
  if (index < 0) return false;
  return [lines[index], lines[index - 1], lines[index - 2]].some((line) =>
    line ? /#\s*\S+/.test(line) : false,
  );
}

/**
 * Validate one canonical skill. Returns a list of human-readable failures; an
 * empty list means the skill satisfies the portable contract.
 */
export function skillContract({ id, text }) {
  const errors = [];
  const { data, body, raw } = parseFrontmatter(text);

  if (data.name !== id) errors.push(`name must be "${id}"`);
  const description = String(data.description ?? "");
  errors.push(...descriptionContract(description, 500));

  const metadata = data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
    ? data.metadata
    : {};
  const type = String(metadata.type ?? "");
  if (!Object.hasOwn(SKILL_TYPES, type)) {
    errors.push(`metadata.type must be one of ${Object.keys(SKILL_TYPES).join(", ")}`);
  }
  const cap = SKILL_TYPES[type] ?? 0;
  const declared = Number(metadata.maxWords);
  const limit = Number.isInteger(declared) && declared > 0 ? declared : cap;
  if (Number.isInteger(declared) && declared > cap && !hasOverrideReason(raw)) {
    errors.push(`metadata.maxWords ${declared} exceeds the ${type} cap ${cap} without a comment reason`);
  }
  const words = wordCount(body);
  if (limit > 0 && words > limit) errors.push(`body is ${words} words (max ${limit})`);

  if (!/^## Before declaring done/m.test(body)) errors.push("missing '## Before declaring done' checklist");
  if (!/^- \[ \]/m.test(body)) errors.push("checklist has no unchecked item");
  if (!/re-run the whole list/i.test(body)) errors.push("checklist has no re-run instruction");
  return errors;
}

/**
 * Validate one rendered Claude agent (the provider asset navori imports).
 */
export function agentContract({ id, text, policy }) {
  const errors = [];
  const { data, body } = parseFrontmatter(text);
  const agent = policy.agents?.[id];
  if (!agent) return [`unknown policy agent ${id}`];

  if (data.name !== id) errors.push(`name must be "${id}"`);
  const description = String(data.description ?? "");
  errors.push(...descriptionContract(description, 340));

  const tools = String(data.tools ?? "");
  if (!tools) errors.push("tools is missing");
  if (/\bAgent\b(?!\s*\()/.test(tools)) errors.push("bare Agent tool; scope it as Agent(target, ...)");
  if ((agent.delegate ?? []).length > 0) {
    const expected = `Agent(${agent.delegate.join(", ")})`;
    if (!tools.includes(expected)) errors.push(`tools must include ${expected}`);
  } else if (tools.includes("Agent")) {
    errors.push("Agent is not allowed without a delegation allowlist");
  }
  if ((agent.write ?? []).length === 0 && /\b(Write|Edit)\b/.test(tools)) {
    errors.push("read-only agent lists Write or Edit");
  }
  if ((agent.bash ?? []).length === 0 && /\bBash\b/.test(tools)) {
    errors.push("agent without a shell allowlist lists Bash");
  }

  if (!data.model) errors.push("model is missing");
  if (!AGENT_EFFORTS.includes(String(data.effort ?? ""))) {
    errors.push(`effort must be one of ${AGENT_EFFORTS.join(", ")}`);
  }
  const maxWords = Number(data.maxWords);
  if (!Number.isInteger(maxWords) || maxWords < 1) {
    errors.push("maxWords must be a positive integer");
  } else if (wordCount(body) > maxWords) {
    errors.push(`body is ${wordCount(body)} words (max ${maxWords})`);
  }

  const listedSkills = Array.isArray(data.skills) ? data.skills : [];
  for (const skill of agent.skills ?? []) {
    if (!listedSkills.includes(skill)) errors.push(`skills must list ${skill}`);
  }

  const admission = agent.admission ?? {};
  if (!ADMISSION_GUARANTEES.includes(String(admission.guarantee ?? ""))) {
    errors.push(`admission.guarantee must be one of ${ADMISSION_GUARANTEES.join(", ")}`);
  }
  if (!admission.signal) errors.push("admission.signal is missing");
  if (!admission.retireWhen) errors.push("admission.retireWhen is missing");
  return errors;
}

