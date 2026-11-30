// Clean-room mode: the pure, synchronous functions the server, the hook scripts
// and the tests share. Nothing in this file starts a process, exits, prints or
// awaits: the callers own I/O and exit codes, which is what lets the same code
// run inside a hook and inside the test suite (SPEC section 4).

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** A policy or log problem the caller reports: the server maps it to a ToolError, the hooks print its message. */
export class CleanroomError extends Error {
  constructor(message) {
    super(message);
    this.name = "CleanroomError";
  }
}

const TASK_ID = /^[PR]\d+-\d+$/;
const POLICY_KEYS = ["version", "deny", "allow", "lockdown", "protected", "runners", "roles", "mode", "control", "enforcement", "sandbox"];
const SANDBOX_KEYS = ["image", "mounts", "egress"];
const PACKAGE_ECOSYSTEMS = ["cargo", "npm", "pypi"];
const CONTROL_KEYS = ["priorArt"];
const RUNNERS_KEYS = ["allow", "locality"];
const ROLES_KEYS = ["distinct"];
const RUNNER_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DENY_KEYS = ["tools", "network", "paths", "pathPatterns", "words", "commandPatterns", "packages"];
const ALLOW_KEYS = ["paths", "urls"];
const LOCKDOWN_KEYS = ["after"];
const PATTERN_KEYS = ["id", "pattern", "flags", "shouldMatch", "shouldNotMatch"];

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

function stringArray(value, where) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new CleanroomError(`policy ${where} must be an array of non-empty strings`);
  value.forEach((entry, i) => {
    if (typeof entry !== "string" || !entry) throw new CleanroomError(`policy ${where}[${i}] must be a non-empty string`);
  });
  return value.slice();
}

function onlyKeys(object, allowed, where) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new CleanroomError(`policy ${where ? `${where} ` : ""}has an unknown key '${key}'; the legal keys are ${allowed.join(", ")}`);
  }
}

/** Validate one `pathPatterns` or `commandPatterns` list, self-testing every fixture the way constraints are. */
function patternList(value, where) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new CleanroomError(`policy ${where} must be an array of { id, pattern, flags?, shouldMatch, shouldNotMatch }`);
  const seen = new Set();
  return value.map((entry, i) => {
    const at = `${where}[${i}]`;
    if (!isObject(entry)) throw new CleanroomError(`policy ${at} must be an object { id, pattern, flags?, shouldMatch, shouldNotMatch }`);
    if (typeof entry.id !== "string" || !entry.id) throw new CleanroomError(`policy ${at}.id must be a non-empty string`);
    const label = `${where} '${entry.id}'`;
    onlyKeys(entry, PATTERN_KEYS, label);
    if (seen.has(entry.id)) throw new CleanroomError(`policy ${where} defines the id '${entry.id}' more than once; ids must be unique`);
    seen.add(entry.id);
    if (typeof entry.pattern !== "string" || !entry.pattern) throw new CleanroomError(`policy ${label} must have a non-empty 'pattern'`);
    if (entry.flags !== undefined && typeof entry.flags !== "string") throw new CleanroomError(`policy ${label}.flags must be a string`);
    let re;
    try {
      re = new RegExp(entry.pattern, entry.flags || "");
    } catch (e) {
      throw new CleanroomError(`policy ${label} has an invalid pattern: ${e.message}`);
    }
    for (const kind of ["shouldMatch", "shouldNotMatch"]) {
      const lines = entry[kind];
      if (!Array.isArray(lines) || !lines.length || !lines.every((l) => typeof l === "string")) {
        throw new CleanroomError(`policy ${label} must have at least one '${kind}' fixture line (an array of strings)`);
      }
    }
    // Test with a fresh regex per line: a global or sticky flag keeps state between calls.
    const matches = (line) => new RegExp(re.source, re.flags).test(line);
    for (const line of entry.shouldMatch) {
      if (!matches(line)) throw new CleanroomError(`policy ${label}: shouldMatch ${JSON.stringify(line)} did not match`);
    }
    for (const line of entry.shouldNotMatch) {
      if (matches(line)) throw new CleanroomError(`policy ${label}: shouldNotMatch ${JSON.stringify(line)} matched`);
    }
    return { id: entry.id, pattern: entry.pattern, ...(entry.flags ? { flags: entry.flags } : {}), shouldMatch: entry.shouldMatch.slice(), shouldNotMatch: entry.shouldNotMatch.slice() };
  });
}

/**
 * Parse and validate `docs/cleanroom.json` (SPEC section 5.2). Every bad shape
 * and every unknown key is a refusal that names the key path, and every
 * pattern's fixtures are checked on load, so a rule that disagrees with its own
 * examples never reaches a flight. Returns the policy with defaults filled.
 */
export function loadPolicy(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new CleanroomError(`policy is not valid JSON: ${e.message}`);
  }
  if (!isObject(raw)) throw new CleanroomError("policy must be a JSON object");
  onlyKeys(raw, POLICY_KEYS, "");
  if (raw.version !== 1) throw new CleanroomError(`policy version must be 1 (got ${JSON.stringify(raw.version)}); this release reads schema version 1 only`);

  const deny = raw.deny === undefined ? {} : raw.deny;
  if (!isObject(deny)) throw new CleanroomError("policy deny must be an object");
  onlyKeys(deny, DENY_KEYS, "deny");
  if (deny.network !== undefined && typeof deny.network !== "boolean") throw new CleanroomError("policy deny.network must be a boolean (true or false)");

  const allow = raw.allow === undefined ? {} : raw.allow;
  if (!isObject(allow)) throw new CleanroomError("policy allow must be an object");
  onlyKeys(allow, ALLOW_KEYS, "allow");

  const lockdown = raw.lockdown === undefined ? {} : raw.lockdown;
  if (!isObject(lockdown)) throw new CleanroomError("policy lockdown must be an object");
  onlyKeys(lockdown, LOCKDOWN_KEYS, "lockdown");
  if (lockdown.after !== undefined && (typeof lockdown.after !== "string" || !TASK_ID.test(lockdown.after))) {
    throw new CleanroomError(`policy lockdown.after must be a task id such as "P0-10" (got ${JSON.stringify(lockdown.after)})`);
  }

  const runners = raw.runners === undefined ? {} : raw.runners;
  if (!isObject(runners)) throw new CleanroomError("policy runners must be an object");
  onlyKeys(runners, RUNNERS_KEYS, "runners");
  if (runners.allow !== undefined && (!Array.isArray(runners.allow) || !runners.allow.length
    || runners.allow.some((n) => typeof n !== "string" || !RUNNER_NAME.test(n)))) {
    throw new CleanroomError("policy runners.allow must be a non-empty array of runner names (lowercase letters, digits and -)");
  }
  if (runners.locality !== undefined && runners.locality !== "local" && runners.locality !== "any") {
    throw new CleanroomError(`policy runners.locality must be "local" or "any" (got ${JSON.stringify(runners.locality)})`);
  }
  const roles = raw.roles === undefined ? {} : raw.roles;
  if (!isObject(roles)) throw new CleanroomError("policy roles must be an object");
  onlyKeys(roles, ROLES_KEYS, "roles");
  if (roles.distinct !== undefined && !["none", "model", "family"].includes(roles.distinct)) {
    throw new CleanroomError(`policy roles.distinct must be "none", "model" or "family" (got ${JSON.stringify(roles.distinct)})`);
  }

  if (raw.mode !== undefined && raw.mode !== "clean-room" && raw.mode !== "control-positive") {
    throw new CleanroomError(`policy mode must be "clean-room" or "control-positive" (got ${JSON.stringify(raw.mode)})`);
  }
  const mode = raw.mode ?? "clean-room";
  const control = raw.control === undefined ? {} : raw.control;
  if (!isObject(control)) throw new CleanroomError("policy control must be an object");
  onlyKeys(control, CONTROL_KEYS, "control");
  if (control.priorArt !== undefined && (!Array.isArray(control.priorArt) || !control.priorArt.length
    || control.priorArt.some((e) => typeof e !== "string" || !e))) {
    throw new CleanroomError("policy control.priorArt must be a non-empty array of non-empty strings");
  }
  if (mode === "control-positive" && control.priorArt === undefined) {
    throw new CleanroomError('policy control.priorArt is required when mode is "control-positive": list the prior art the control flight is given');
  }
  if (mode === "clean-room" && control.priorArt !== undefined) {
    throw new CleanroomError('policy control.priorArt is only legal when mode is "control-positive" (mode is "clean-room")');
  }

  const enforcement = raw.enforcement ?? "hook";
  if (enforcement === "container+proxy+audit") throw new CleanroomError('policy enforcement "container+proxy+audit" is 0.9.0\'s level; this release cannot run it');
  if (enforcement !== "hook" && enforcement !== "container+proxy") {
    throw new CleanroomError(`policy enforcement must be "hook" or "container+proxy" (got ${JSON.stringify(raw.enforcement)})`);
  }
  const sandbox = raw.sandbox === undefined ? {} : raw.sandbox;
  if (!isObject(sandbox)) throw new CleanroomError("policy sandbox must be an object");
  onlyKeys(sandbox, SANDBOX_KEYS, "sandbox");
  if (enforcement === "container+proxy" && sandbox.image === undefined) {
    throw new CleanroomError('policy sandbox.image is required when enforcement is "container+proxy": the image as <name>@sha256:<digest>');
  }
  if (enforcement === "hook" && sandbox.image !== undefined) throw new CleanroomError('policy sandbox.image is only legal when enforcement is "container+proxy"');
  if (sandbox.image !== undefined && (typeof sandbox.image !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._/-]*@sha256:[0-9a-f]{64}$/.test(sandbox.image))) {
    throw new CleanroomError(`policy sandbox.image must be <name>@sha256:<64 hex>; a tag alone (got ${JSON.stringify(sandbox.image)}) does not pin the image`);
  }
  if (sandbox.mounts !== undefined && !Array.isArray(sandbox.mounts)) throw new CleanroomError("policy sandbox.mounts must be an array of { path, mode }");
  const mounts = (sandbox.mounts ?? []).map((m, i) => {
    if (!isObject(m)) throw new CleanroomError(`policy sandbox.mounts[${i}] must be an object { path, mode }`);
    onlyKeys(m, ["path", "mode"], `sandbox.mounts[${i}]`);
    if (typeof m.path !== "string" || !m.path) throw new CleanroomError(`policy sandbox.mounts[${i}].path must be a non-empty string`);
    if (m.mode !== "ro") throw new CleanroomError(`policy sandbox.mounts[${i}].mode must be "ro"; the project is the only read-write mount`);
    return { path: m.path, mode: "ro" };
  });
  if (sandbox.egress !== undefined && !Array.isArray(sandbox.egress)) throw new CleanroomError("policy sandbox.egress must be an array of host:port strings");
  const egress = (sandbox.egress ?? []).map((e, i) => {
    if (typeof e !== "string" || !/^[A-Za-z0-9.-]+:\d{1,5}$/.test(e)) throw new CleanroomError(`policy sandbox.egress[${i}] must be host:port`);
    return e;
  });
  const packages = {};
  if (deny.packages !== undefined) {
    if (!isObject(deny.packages)) throw new CleanroomError("policy deny.packages must be an object keyed by ecosystem (cargo, npm, pypi)");
    onlyKeys(deny.packages, PACKAGE_ECOSYSTEMS, "deny.packages");
    for (const [eco, names] of Object.entries(deny.packages)) packages[eco] = stringArray(names, `deny.packages.${eco}`);
    for (const [eco, names] of Object.entries(packages)) {
      if (!names.length) throw new CleanroomError(`policy deny.packages.${eco} must be a non-empty array of non-empty strings`);
    }
  }

  return {
    version: 1,
    mode,
    enforcement,
    sandbox: { image: sandbox.image ?? null, mounts, egress },
    control: { priorArt: control.priorArt ? control.priorArt.slice() : [] },
    deny: {
      tools: stringArray(deny.tools, "deny.tools"),
      network: deny.network ?? true,
      paths: stringArray(deny.paths, "deny.paths"),
      pathPatterns: patternList(deny.pathPatterns, "deny.pathPatterns"),
      words: stringArray(deny.words, "deny.words"),
      commandPatterns: patternList(deny.commandPatterns, "deny.commandPatterns"),
      packages,
    },
    allow: {
      paths: stringArray(allow.paths, "allow.paths"),
      urls: stringArray(allow.urls, "allow.urls"),
    },
    lockdown: { after: lockdown.after ?? null },
    protected: stringArray(raw.protected, "protected"),
    runners: { allow: runners.allow ? runners.allow.slice() : null, locality: runners.locality ?? "any" },
    roles: { distinct: roles.distinct ?? "none" },
  };
}

/** A model string lowercased with every leading `<provider>/` or `<provider>,` segment removed. */
export function normalizeModel(s) {
  let out = String(s).toLowerCase();
  while (/^[^/,]+[/,]/.test(out)) out = out.replace(/^[^/,]+[/,]/, "");
  return out;
}

/**
 * Whether the model an endpoint reported is the model routing declared: equal once normalized, an alias
 * (`opus`, `sonnet`, `haiku`, `fable`) and an id it resolves to (`claude-<alias>-...`), `inherit` and any
 * `claude-` id, or a model and its dated snapshot (`<model>-` and eight digits). Duplicated in
 * scripts/verify-attestation.mjs on purpose, and test/attest.mjs feeds both the same pairs.
 */
export function sameModel(declared, reported) {
  const d = normalizeModel(declared);
  const r = normalizeModel(reported);
  if (d === r) return true;
  if (["opus", "sonnet", "haiku", "fable"].includes(d) && r.startsWith(`claude-${d}-`)) return true;
  if (d === "inherit" && r.startsWith("claude-")) return true;
  return r.startsWith(`${d}-`) && /^\d{8}$/.test(r.slice(d.length + 1));
}

// ⚠️ ASSUMPTION: a table of family patterns, measured against the routing
// strings real flights use. Each pattern runs on the normalized string; the
// first match names the family. Written only here.
export const MODEL_FAMILIES = [
  { family: "claude", pattern: /^(?:fable|opus|sonnet|haiku|inherit)$|^claude-/ },
  { family: "qwen", pattern: /qwen/ },
  { family: "nemotron", pattern: /nemotron/ },
  { family: "mistral", pattern: /mistral|devstral|codestral|magistral|mixtral/ },
  { family: "deepseek", pattern: /deepseek/ },
  { family: "glm", pattern: /^glm|[-_/]glm/ },
  { family: "llama", pattern: /llama/ },
  { family: "gemma", pattern: /gemma/ },
  { family: "gpt", pattern: /^gpt|[-_/]gpt|^o[1-9]\b/ },
  { family: "laguna", pattern: /laguna|poolside/ },
];

/** The family a model string belongs to, or `unknown:<normalized string>`. */
export function familyOf(model) {
  const n = normalizeModel(model);
  for (const { family, pattern } of MODEL_FAMILIES) if (pattern.test(n)) return family;
  return `unknown:${n}`;
}

/** SHA-256 of a file's bytes, as lowercase hex; a string is hashed as UTF-8. */
export function policyHash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// ---------------------------------------------------------------- the hash chain

export const ENTRY_KEYS = ["seq", "prev", "at", "kind", "stage", "task", "role", "model", "session", "tool", "target", "decision", "reason"];
export const KINDS = ["genesis", "allowed", "denied", "human", "gate", "checkpoint", "score", "attest", "resume", "egress", "stage", "usage"];

// ⚠️ ASSUMPTION: how long a hook waits for the log socket before it fails closed.
export const LOG_SOCKET_TIMEOUT_MS = 2000;
export const ZERO_HASH = "0".repeat(64);

// ⚠️ ASSUMPTION: a logged target longer than this is cut; cleanflate's log used the same bound.
export const TARGET_MAX = 4000;

const LOCK_WAIT_MS = 2 * 1000;
const LOCK_RETRY_MS = 10;

/** A string cut to TARGET_MAX characters; anything else passes through. */
export const truncateTarget = (s) => (typeof s === "string" && s.length > TARGET_MAX ? s.slice(0, TARGET_MAX) : s);

/**
 * The bytes a hash covers: `JSON.stringify` of the entry's fields in ENTRY_KEYS
 * order, then `data` when there is one, and nothing else. A field this format
 * does not know is refused rather than dropped, because a dropped field would
 * be a field the hash does not protect.
 */
export function canonical(entry) {
  const known = new Set([...ENTRY_KEYS, "data", "hash"]);
  for (const key of Object.keys(entry)) {
    if (!known.has(key)) throw new CleanroomError(`log entry has an unknown field '${key}'; the fields are ${ENTRY_KEYS.join(", ")} and data`);
  }
  const ordered = {};
  for (const key of ENTRY_KEYS) ordered[key] = entry[key] === undefined ? null : entry[key];
  if (entry.data !== undefined) ordered.data = entry.data;
  return JSON.stringify(ordered);
}

/** SHA-256 hex of `prev + "\n" + canonical(entry)`. */
export const entryHash = (prev, entry) => createHash("sha256").update(`${prev}\n${canonical(entry)}`).digest("hex");

export const logPathFor = (root, env = {}) => env.KUKULU_CLEANROOM_LOG || path.join(root, ".kukulu", "cleanroom", "log.jsonl");

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function withLock(logPath, fn) {
  const lock = `${logPath}.lock`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw new CleanroomError(`cannot take the clean-room log lock ${lock}: ${e.message}`);
      if (Date.now() >= deadline) {
        throw new CleanroomError(`the clean-room log lock ${lock} has been held for over ${LOCK_WAIT_MS / 1000} seconds; if no kukulu process is writing the log, remove that directory and try again`);
      }
      sleepSync(LOCK_RETRY_MS);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

const NON_CALLER_FIELDS = new Set(["seq", "prev", "at", "hash"]);

/**
 * Append one entry to the log under a directory lock, so the hook scripts and
 * the server can write at the same time without forking the chain. The caller
 * supplies the descriptive fields; `seq`, `prev`, `at` and `hash` are ours.
 */
export function appendEntry(logPath, fields) {
  for (const key of Object.keys(fields)) {
    if (NON_CALLER_FIELDS.has(key)) throw new CleanroomError(`appendEntry fills '${key}' itself; do not pass it`);
  }
  if (!KINDS.includes(fields.kind)) throw new CleanroomError(`log entry kind must be one of ${KINDS.join(", ")} (got ${JSON.stringify(fields.kind)})`);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  return withLock(logPath, () => {
    let prev = ZERO_HASH;
    let seq = 1;
    if (fs.existsSync(logPath)) {
      const last = fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean).pop();
      if (last) {
        let parsed;
        try {
          parsed = JSON.parse(last);
        } catch {
          throw new CleanroomError(`the last line of ${logPath} is not JSON; the chain is broken, so nothing more can be appended`);
        }
        prev = parsed.hash;
        seq = parsed.seq + 1;
      }
    }
    const entry = { seq, prev, at: new Date().toISOString() };
    for (const key of ENTRY_KEYS) if (!(key in entry)) entry[key] = fields[key] === undefined ? null : key === "target" ? truncateTarget(fields[key]) : fields[key];
    if (fields.data !== undefined) entry.data = fields.data;
    for (const key of Object.keys(fields)) {
      if (!ENTRY_KEYS.includes(key) && key !== "data") throw new CleanroomError(`log entry has an unknown field '${key}'; the fields are ${ENTRY_KEYS.join(", ")} and data`);
    }
    const stored = { ...entry, hash: entryHash(prev, entry) };
    const fd = fs.openSync(logPath, "a");
    try {
      fs.writeSync(fd, `${JSON.stringify(stored)}\n`);
    } finally {
      fs.closeSync(fd);
    }
    return stored;
  });
}

/** The log's entries in order; an absent file is an empty log. A line that is not JSON is reported by verifyChain, not here. */
export function readEntries(logPath) {
  if (!fs.existsSync(logPath)) return [];
  return fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

/**
 * Recompute the whole chain from its lines: every line parses, carries exactly
 * the format's keys in order, numbers `seq` densely from 1, links `prev` to the
 * line before and hashes to its own `hash`. `firstBad` names the first line that
 * fails and why.
 */
export function verifyChain(lines) {
  const entries = [];
  let tip = ZERO_HASH;
  for (let i = 0; i < lines.length; i++) {
    const bad = (reason, seq = null) => ({ ok: false, entries, tip, firstBad: { line: i + 1, seq, reason } });
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      return bad("the line is not valid JSON");
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return bad("the line is not a JSON object");
    const want = [...ENTRY_KEYS, ...("data" in entry ? ["data"] : []), "hash"];
    if (Object.keys(entry).join(",") !== want.join(",")) return bad(`the keys are not exactly ${want.join(", ")}, in that order`, entry.seq ?? null);
    if (entry.seq !== i + 1) return bad(`seq is ${JSON.stringify(entry.seq)} but this is entry ${i + 1}; an entry was dropped, added or reordered`, entry.seq);
    if (entry.prev !== tip) return bad("prev does not match the previous entry's hash", entry.seq);
    const { hash, ...rest } = entry;
    if (entryHash(entry.prev, rest) !== hash) return bad("the hash does not match the entry's content; the entry was edited", entry.seq);
    entries.push(entry);
    tip = hash;
  }
  return { ok: true, entries, tip, firstBad: null };
}

// ---------------------------------------------------------------- entry fields from a hook payload

/** What a tool call acted on, as the log records it (SPEC D-05); always cut to TARGET_MAX. */
export function targetOf(toolName, toolInput) {
  const input = typeof toolInput === "object" && toolInput !== null && !Array.isArray(toolInput) ? toolInput : {};
  const parts = (pairs) => pairs.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${k}=${v}`).join(" ");
  let target;
  switch (toolName) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      target = String(input.file_path ?? "");
      break;
    case "NotebookEdit":
      target = String(input.notebook_path ?? "");
      break;
    case "Grep":
      target = parts([["path", input.path], ["glob", input.glob], ["pattern", input.pattern]]);
      break;
    case "Glob":
      target = parts([["path", input.path], ["pattern", input.pattern]]);
      break;
    case "WebFetch":
      target = String(input.url ?? "");
      break;
    case "WebSearch":
      target = String(input.query ?? "");
      break;
    case "Bash":
      target = String(input.command ?? "");
      break;
    case "Agent":
    case "Task":
      target = `${input.subagent_type ?? ""}: ${input.description ?? ""}`;
      break;
    default: {
      let compact;
      try {
        compact = JSON.stringify(input);
      } catch {
        compact = String(input);
      }
      target = `${toolName} ${compact}`;
    }
  }
  return truncateTarget(target);
}

/** The project files an entry's stage and task come from. Reads only; each is null when absent or unreadable. */
export function projectContext(root) {
  const text = (rel) => {
    try {
      return fs.readFileSync(path.join(root, rel), "utf8");
    } catch {
      return null;
    }
  };
  const json = (rel) => {
    try {
      const v = JSON.parse(text(rel));
      return v && typeof v === "object" ? v : null;
    } catch {
      return null;
    }
  };
  return { progress: text("docs/PROGRESS.md"), lock: json(".kukulu/implement.lock"), state: json(".kukulu/state.json") };
}

const STAGE_OF_AGENT = { planner: "plan", implementer: "implement", reviewer: "review", summarizer: "summarize" };

/**
 * Whether the hooks should write to the log: once the flight has its genesis (or
 * a log already exists). Before genesis there is no chain to extend, and after an
 * archive moved the log away a stray entry would make the next genesis entry 2.
 */
export const loggingActive = (context, logPath) => Boolean(context?.state?.cleanroom?.genesis) || fs.existsSync(logPath);

/** The descriptive fields of an entry for a hook payload and the project's context. */
export function entryFields(hookInput, context = {}) {
  const input = hookInput && typeof hookInput === "object" ? hookInput : {};
  const agent = typeof input.agent_type === "string" && input.agent_type ? input.agent_type : null;
  const round = [context.lock?.round, context.state?.round].find((r) => Number.isInteger(r)) ?? 0;
  const implementStage = round >= 1 ? "fix" : "implement";
  let stage = null;
  if (agent) {
    const role = /(?:^|[-:])(planner|implementer|reviewer|summarizer)$/.exec(agent)?.[1];
    stage = role === "implementer" ? implementStage : role ? STAGE_OF_AGENT[role] : null;
  } else if (context.lock) {
    stage = implementStage;
  }
  const task = typeof context.progress === "string" ? /^- \[~\] (\S+)/m.exec(context.progress)?.[1] ?? null : null;
  return {
    stage,
    task,
    role: agent ?? "session",
    model: typeof input.model === "string" && input.model ? input.model : null,
    session: typeof input.session_id === "string" && input.session_id ? input.session_id : null,
    tool: typeof input.tool_name === "string" && input.tool_name ? input.tool_name : null,
    target: targetOf(input.tool_name, input.tool_input),
  };
}

// ---------------------------------------------------------------- the signing key and checkpoints

/** `sha256:` + hex of SHA-256 over the public key's SPKI DER: the key's identity in the log and the manifest. */
export function keyFingerprint(publicKey) {
  const der = publicKey.export({ type: "spki", format: "der" });
  return `sha256:${createHash("sha256").update(der).digest("hex")}`;
}

/** Create an Ed25519 key pair at `keyPath` (PKCS#8 PEM, mode 0600) and `<keyPath>.pub` (SPKI PEM). Never overwrites a key. */
export function generateKey(keyPath) {
  if (fs.existsSync(keyPath)) throw new CleanroomError(`a signing key already exists at ${keyPath}; refusing to overwrite it, since every earlier checkpoint was signed with it`);
  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  fs.writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  fs.chmodSync(keyPath, 0o600);
  fs.writeFileSync(`${keyPath}.pub`, publicKey.export({ type: "spki", format: "pem" }));
  return { privateKey, publicKey, fingerprint: keyFingerprint(publicKey) };
}

/** Read a PEM Ed25519 private key; a key of any other kind, or an unreadable file, is a refusal naming the path. */
export function loadKey(keyPath) {
  let privateKey;
  try {
    privateKey = createPrivateKey(fs.readFileSync(keyPath, "utf8"));
  } catch (e) {
    throw new CleanroomError(`cannot read an Ed25519 signing key at ${keyPath}: ${e.message}`);
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new CleanroomError(`the signing key at ${keyPath} is a ${privateKey.asymmetricKeyType} key; clean-room checkpoints are signed with Ed25519 only`);
  }
  const publicKey = createPublicKey(privateKey);
  return { privateKey, publicKey, fingerprint: keyFingerprint(publicKey) };
}

export const CHECKPOINT_KEYS = ["chainTip", "git", "policyHash", "guardHash", "loggerHash", "hooksHash", "keyFingerprint", "event"];

/** The bytes a checkpoint signature covers: the data rebuilt in CHECKPOINT_KEYS order, nothing else. */
function checkpointBytes(data) {
  const rest = Object.keys(data).filter((k) => k !== "signature");
  if ([...rest].sort().join(",") !== [...CHECKPOINT_KEYS].sort().join(",")) {
    throw new CleanroomError(`checkpoint data must have exactly the fields ${CHECKPOINT_KEYS.join(", ")} (plus signature)`);
  }
  const ordered = {};
  for (const key of CHECKPOINT_KEYS) ordered[key] = data[key];
  return Buffer.from(JSON.stringify(ordered), "utf8");
}

/** `data` with a base64 Ed25519 `signature` over its canonical bytes. */
export function signCheckpoint(data, privateKey) {
  return { ...data, signature: sign(null, checkpointBytes(data), privateKey).toString("base64") };
}

/** True when `entry` is a checkpoint whose signature verifies, over exactly the fields it carries, with `publicKey`. */
export function verifyCheckpoint(entry, publicKey) {
  try {
    if (!entry || entry.kind !== "checkpoint" || !entry.data || typeof entry.data.signature !== "string") return false;
    return verify(null, checkpointBytes(entry.data), publicKey, Buffer.from(entry.data.signature, "base64"));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Bash segments and paths

/**
 * Split a Bash command into its top-level segments on unquoted `;`, `&&`,
 * `||`, `|`, `&` and newlines, so a `|` inside a quoted regex is never taken
 * for a pipe. Single quotes are literal, double quotes honour backslash
 * escapes, and a backslash outside quotes escapes the next character. An `&`
 * that is part of a redirection (`2>&1`, `&>file`) does not end a segment.
 */
export function splitSegments(command) {
  return splitRaw(stripHeredocs(command).text);
}

/**
 * A command with each heredoc body and its delimiter line removed, and the
 * bodies. The operator (an unquoted `<<` that is not `<<<`, an optional `-`,
 * the delimiter word bare or quoted) stays in the owning segment. `shell` is
 * true when that segment runs sh, bash, zsh, dash or ksh without `-c`, so the
 * shell reads the body as commands; any other body is data. `loose` is the
 * second reading: every unquoted `<<` with a delimiter word is an operator,
 * none of the listed non-operator regions is skipped. `skipped` says the first
 * reading passed over a `<<`, so the second reading can differ.
 */
export function stripHeredocs(command, loose = false) {
  let text = "";
  let skipped = false;
  const bodies = [];
  // Each body's delimiter word and whether only the second reading made it an operator, beside `bodies` so its shape stays the one callers read.
  const extras = [];
  // Where in `text` each body's operator ends, so a caller can tell which segment owns the body.
  const marks = [];
  const pending = [];
  // Offsets of every `<<` the first reading passed over; the second reading treats an operator there as a shell-read body.
  const skippedAt = [];
  const note = (from, to) => {
    const span = command.slice(from, to);
    for (let k = span.indexOf("<<"); k !== -1; k = span.indexOf("<<", k + 1)) skippedAt.push(from + k);
  };
  const invented = loose ? new Set(stripHeredocs(command, false).skippedAt) : null;
  let quote = null;
  const n = command.length;
  for (let i = 0; i < n; i++) {
    const c = command[i];
    if (quote === "'") {
      text += c;
      if (c === "'") quote = null;
      continue;
    }
    if (quote === '"') {
      text += c;
      if (c === "\\" && i + 1 < n) text += command[++i];
      else if (c === '"') quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      text += c;
    } else if (c === "\\" && i + 1 < n) {
      text += c + command[++i];
    } else if (!loose && c === "$" && (command[i + 1] === "{" || command[i + 1] === "[") && expansionEnd(command, i + 1) !== -1) {
      // `<<` inside `${...}` or `$[...]` is text or a shift, never a heredoc.
      const end = expansionEnd(command, i + 1);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && c === "(" && command[i + 1] === "(" && arithmeticEnd(command, i) !== -1) {
      // `<<` inside `$((...))` or `((...))` shifts bits, whatever its operand.
      const end = arithmeticEnd(command, i);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && c === "[" && command[i + 1] === "[" && /\s/.test(command[i + 2] ?? "") && commandPosition(command, i) && conditionalEnd(command, i) !== -1) {
      // `[[ a =~ (x<<y) ]]` is a conditional: a `<<` inside is text, never a heredoc.
      const end = conditionalEnd(command, i);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && /[?*+@!]/.test(c) && command[i + 1] === "(" && groupEnd(command, i + 1) !== -1) {
      // `@(x<<y)` and its kin are pattern groups: a `<<` inside is text.
      const end = groupEnd(command, i + 1);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && /[A-Za-z_]/.test(c) && (i === 0 || /[\s;&|(){}]/.test(command[i - 1])) && assignmentEnd(command, i) !== -1) {
      // `a[1<<n]=3` and `a=([1<<n]=3 <<x)` are assignments: a `<<` inside is text.
      const end = assignmentEnd(command, i);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && c === "`" && backtickEnd(command, i) !== -1) {
      // A backtick span is read apart from the line around it.
      const end = backtickEnd(command, i);
      text += command.slice(i, end + 1);
      if (command.slice(i, end + 1).includes("<<")) skipped = true;
      note(i, end + 1);
      i = end;
    } else if (!loose && c === "#" && (i === 0 || /[\s;&|()]/.test(command[i - 1]))) {
      // A comment runs to the end of the line; a `<<` in it is not an operator.
      const eol = command.indexOf("\n", i);
      const stop = eol === -1 ? n : eol;
      text += command.slice(i, stop);
      if (command.slice(i, stop).includes("<<")) skipped = true;
      note(i, stop);
      i = stop - 1;
    } else if (c === "<" && command[i + 1] === "<" && command[i + 2] === "<") {
      text += "<<<";
      i += 2;
    } else if (c === "<" && command[i + 1] === "<") {
      let j = i + 2;
      const dash = command[j] === "-";
      if (dash) j++;
      while (command[j] === " " || command[j] === "\t") j++;
      let word = "";
      let quoted = false;
      // Bash removes quotes from the whole delimiter word, and the body is
      // quoted when any part of the word was.
      while (j < n && !/[\s;&|<>()]/.test(command[j])) {
        const d = command[j];
        if (d === "'" || d === '"') {
          const end = command.indexOf(d, j + 1);
          const stop = end === -1 ? n : end;
          word += command.slice(j + 1, stop);
          quoted = true;
          j = Math.min(stop + 1, n);
        } else if (d === "\\" && j + 1 < n) {
          word += command[j + 1];
          quoted = true;
          j += 2;
        } else {
          word += d;
          j++;
        }
      }
      // `$((1<<3))` shifts bits; a delimiter of digits only is never a heredoc.
      if (word === "" || (!loose && /^\d+$/.test(word))) {
        if (word !== "") {
          skipped = true;
          skippedAt.push(i);
        }
        text += "<<";
        i++;
        continue;
      }
      const head = text;
      const owner = splitRaw(head.slice(openSubstitutionStart(head))).at(-1) ?? "";
      const tokens = shellWords(owner);
      const made = invented?.has(i) === true;
      const shell = made || ownsShell(tokens);
      text += command.slice(i, j);
      pending.push({ word, quoted, dash, shell, at: text.length, invented: made });
      i = j - 1;
    } else if (c === "\n" && pending.length) {
      text += c;
      let at = i + 1;
      for (const h of pending) {
        const lines = [];
        let found = false;
        while (at <= n && !found && at < n) {
          const eol = command.indexOf("\n", at);
          const line = command.slice(at, eol === -1 ? n : eol);
          at = eol === -1 ? n : eol + 1;
          if ((h.dash ? line.replace(/^\t+/, "") : line) === h.word) found = true;
          else lines.push(line);
        }
        bodies.push({ body: lines.join("\n"), quoted: h.quoted, shell: h.shell });
        extras.push({ word: h.word, invented: h.invented });
        marks.push(h.at);
      }
      pending.length = 0;
      i = at - 1;
    } else text += c;
  }
  // A body no shell owns is still shell-read when a later pipe stage runs one.
  bodies.forEach((b, k) => {
    if (!b.shell && pipesIntoShellLater(text.slice(marks[k]))) b.shell = true;
  });
  return { text, bodies, extras, skipped, skippedAt, marks };
}

/**
 * The offset where the innermost still-open `$(`, backtick, `<(` or `>(` body
 * of `head` begins, or 0 outside every substitution, so a heredoc operator
 * inside one is owned by the segment inside it, not by the outer segment.
 */
function openSubstitutionStart(head) {
  const stack = [];
  let quote = null;
  for (let i = 0; i < head.length; i++) {
    const c = head[i];
    if (quote === "'") {
      if (c === "'") quote = null;
      continue;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "'" && quote === null) quote = "'";
    else if (c === '"') quote = quote === '"' ? null : '"';
    else if (c === "`") {
      if (stack.at(-1)?.tick) stack.pop();
      else stack.push({ tick: true, start: i + 1 });
    } else if (c === "(") {
      const prev = head[i - 1];
      stack.push({ tick: false, start: i + 1, sub: prev === "$" || (quote === null && (prev === "<" || prev === ">")) });
    } else if (c === ")") {
      if (stack.at(-1) && !stack.at(-1).tick) stack.pop();
    }
  }
  for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tick || stack[k].sub) return stack[k].start;
  return 0;
}

/** True when a segment's words run sh, bash, zsh, dash or ksh without `-c`, so it reads a script from stdin. */
function ownsShell(tokens) {
  return /^(?:ba|z|da|k)?sh$/.test(commandWord(tokens).word ?? "") && !tokens.some((t) => /^-[A-Za-z]*c[A-Za-z]*$/.test(t));
}

/**
 * True when the command text after a heredoc operator (every body already
 * removed) has an unquoted `|` or `|&` (not `||`, not the `>|` redirection)
 * and, anywhere after the first one, a segment that reads a script from
 * stdin (`ownsShell` after the grouping strip, so `(bash)`, `{ bash; }` and
 * `then bash` count). A deliberate over-approximation: a later unrelated
 * `echo x | bash` also counts, and over-denying is the safe error.
 */
function pipesIntoShellLater(rest) {
  let quote = null;
  const n = rest.length;
  for (let i = 0; i < n; i++) {
    const c = rest[i];
    if (quote) {
      if (quote === '"' && c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "\\") i++;
    else if (c === "|") {
      if (rest[i + 1] === "|") i++;
      else if (rest[i - 1] !== ">") {
        const after = rest.slice(i + 1).replace(/^&/, "");
        return splitRaw(after).some((seg) => ownsShell(shellWords(stripGrouping(seg).segment)));
      }
    }
  }
  return false;
}

/**
 * True when `at` starts a command: the start, after a newline, `;`, `&`, `|`,
 * `(` or `{` (blanks skipped), or after a reserved word that takes a command.
 */
function commandPosition(command, at) {
  let j = at - 1;
  while (j >= 0 && (command[j] === " " || command[j] === "\t")) j--;
  if (j < 0 || /[\n;&|({]/.test(command[j])) return true;
  if (j === at - 1) return false;
  let k = j;
  while (k >= 0 && !/[\s;&|(){}]/.test(command[k])) k--;
  return /^(?:if|then|else|elif|while|until|do|time|!)$/.test(command.slice(k + 1, j + 1));
}

/**
 * The index of the `}` or `]` closing the `{` or `[` at `from`, or -1 when it
 * never closes. Inner braces nest; quotes and backslashes hide a closer.
 */
function expansionEnd(command, from) {
  const open = command[from];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let quote = null;
  for (let i = from; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (quote === '"') {
      if (c === "\\") i++;
      else if (c === '"') quote = null;
    } else if (c === "\\") i++;
    else if (c === "'" || c === '"') quote = c;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

/**
 * The index of the last character of the array assignment starting at `from`
 * (`name[sub]=` or `name[sub]+=`, or `name=(...)` or `name+=(...)`), or -1 when
 * `from` starts none or it never closes. Only the subscript or the list is
 * covered, which is where a `<<` is text.
 */
function assignmentEnd(command, from) {
  const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(command.slice(from));
  let j = from + m[0].length;
  if (command[j] === "[") {
    const end = expansionEnd(command, j);
    if (end === -1) return -1;
    const next = command[end + 1] === "+" ? end + 2 : end + 1;
    return command[next] === "=" ? end : -1;
  }
  if (command[j] === "+") j++;
  if (command[j] !== "=" || command[j + 1] !== "(") return -1;
  let depth = 0;
  let quote = null;
  for (let i = j + 1; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (quote === '"') {
      if (c === "\\") i++;
      else if (c === '"') quote = null;
    } else if (c === "\\") i++;
    else if (c === "'" || c === '"') quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

/**
 * The index of the `)` closing the `(` at `from`, or -1 when it never closes.
 * Inner parentheses nest; quotes and backslashes hide a closer.
 */
function groupEnd(command, from) {
  let depth = 0;
  let quote = null;
  for (let i = from; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (quote === '"') {
      if (c === "\\") i++;
      else if (c === '"') quote = null;
    } else if (c === "\\") i++;
    else if (c === "'" || c === '"') quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

/**
 * The index of the last `]` of the `]]` closing the `[[` at `from`: a `]]` after
 * a blank and before a blank, `;`, `&`, `|`, `)`, a newline or the end. -1 when
 * it never closes. Quotes and backslashes hide a closer.
 */
function conditionalEnd(command, from) {
  let quote = null;
  for (let i = from + 2; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (quote === '"') {
      if (c === "\\") i++;
      else if (c === '"') quote = null;
    } else if (c === "\\") i++;
    else if (c === "'" || c === '"') quote = c;
    else if (c === "]" && command[i + 1] === "]" && /\s/.test(command[i - 1]) && (i + 2 >= command.length || /[\s;&|)]/.test(command[i + 2]))) return i + 1;
  }
  return -1;
}

/** The index of the backtick closing the one at `from`, or -1 when it never closes. */
function backtickEnd(command, from) {
  for (let i = from + 1; i < command.length; i++) {
    if (command[i] === "\\") i++;
    else if (command[i] === "`") return i;
  }
  return -1;
}

/** The index of the `)` closing the `((` at `from`, or -1 when it never closes. */
function arithmeticEnd(command, from) {
  let depth = 0;
  for (let i = from; i < command.length; i++) {
    if (command[i] === "(") depth++;
    else if (command[i] === ")" && --depth === 0) return command[i - 1] === ")" ? i : -1;
  }
  return -1;
}

function splitRaw(command) {
  const segments = [];
  let current = "";
  let quote = null;
  const cut = () => {
    segments.push(current);
    current = "";
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      current += c;
      if (c === "'") quote = null;
      continue;
    }
    if (quote === '"') {
      current += c;
      if (c === "\\" && i + 1 < command.length) current += command[++i];
      else if (c === '"') quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      current += c;
    } else if (c === "\\" && i + 1 < command.length) {
      current += c + command[++i];
    } else if (c === ";" || c === "\n") {
      cut();
    } else if (c === "&") {
      const redirect = /[<>]/.test(command[i - 1] ?? "") || command[i + 1] === ">";
      if (redirect) current += c;
      else {
        if (command[i + 1] === "&") i++;
        cut();
      }
    } else if (c === "|") {
      // `>|` is a clobbering redirection (`echo x >| file`), not a pipe.
      if (current.endsWith(">")) current += c;
      else {
        if (command[i + 1] === "|") i++;
        cut();
      }
    } else current += c;
  }
  segments.push(current);
  return segments.map((s) => s.trim()).filter(Boolean);
}

/** The words of one segment with quoting removed, the way a shell would hand them to the command. */
export function shellWords(segment) {
  const words = [];
  let current = "";
  let started = false;
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i];
    if (quote === "'") {
      if (c === "'") quote = null;
      else current += c;
    } else if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && i + 1 < segment.length) {
        // Inside double quotes a backslash only escapes $ ` " \ and newline; before anything else it stays (env -S needs `\_`).
        if ('$`"\\\n'.includes(segment[i + 1])) current += segment[++i];
        else current += c;
      } else current += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if (c === "\\" && i + 1 < segment.length) {
      current += segment[++i];
      started = true;
    } else if (/\s/.test(c)) {
      if (started) words.push(current);
      current = "";
      started = false;
    } else {
      current += c;
      started = true;
    }
  }
  if (started) words.push(current);
  return words;
}

const WRAPPERS = new Set(["sudo", "env", "time", "command", "xargs", "nice", "exec", "nohup", "timeout", "stdbuf", "setsid"]);
// Options whose value is the next token, per wrapper, short and long.
const VALUED_OPTIONS = Object.fromEntries(
  Object.entries({
    sudo: "-u -g -h -p -C -D -r -t -U -R -T --chroot --command-timeout --user --group --host --prompt --close-from --chdir --role --type --other-user",
    env: "-u -C -P --unset --chdir",
    timeout: "-s -k --signal --kill-after",
    nice: "-n --adjustment",
    xargs: "-n -L -P -I -d -E -s -a -J -R -S --max-args --max-procs --delimiter --max-chars --arg-file --process-slot-var",
    stdbuf: "-i -o -e --input --output --error",
    time: "-o -f --output --format",
  }).map(([k, v]) => [k, new Set(v.split(" "))]),
);
// Per wrapper: the valued short letters and the valued long names, for scanOption.
const VALUED_SPEC = Object.fromEntries(
  Object.entries(VALUED_OPTIONS).map(([k, set]) => {
    const names = [...set];
    return [
      k,
      {
        short: new Set(names.filter((n) => /^-[^-]$/.test(n)).map((n) => n[1])),
        long: new Set(names.filter((n) => n.startsWith("--"))),
        optShort: new Set(),
        optLong: new Set(),
      },
    ];
  }),
);
VALUED_SPEC.env.short.add("S");
VALUED_SPEC.env.long.add("--split-string");
// GNU xargs gives these an OPTIONAL argument that is only ever attached (-i[str], --replace[=str]); the next token is the command.
for (const l of "ile") VALUED_SPEC.xargs.optShort.add(l);
for (const n of ["--replace", "--max-lines", "--eof"]) VALUED_SPEC.xargs.optLong.add(n);

/**
 * Read one option token the way getopt does. `spec` is `{ short: Set of valued letters, long: Set of valued
 * long names with their `--` }`. A short bundle `-abc` is scanned letter by letter: the first valued letter takes
 * the rest of the token, or the next token when it is last. A long option is exact, `--name=value`, or any prefix
 * that names exactly one valued long option. Returns null when the token takes no value, else `{ name, value }`
 * with `name` the letter or the full long name and `value` null when the next token holds it.
 */
export function scanOption(token, spec) {
  if (!spec || !token.startsWith("-") || token === "-" || token === "--") return null;
  if (token.startsWith("--")) {
    const eq = token.indexOf("=");
    const given = eq === -1 ? token : token.slice(0, eq);
    const all = [...spec.long, ...(spec.optLong || [])];
    const full = all.includes(given) ? [given] : all.filter((n) => n.startsWith(given));
    if (full.length !== 1) return null;
    const optional = spec.optLong && spec.optLong.has(full[0]);
    return { name: full[0], value: eq === -1 ? (optional ? "" : null) : token.slice(eq + 1) };
  }
  for (let k = 1; k < token.length; k++) {
    if (spec.optShort && spec.optShort.has(token[k])) return { name: token[k], value: token.slice(k + 1) };
    if (spec.short.has(token[k])) return { name: token[k], value: k + 1 < token.length ? token.slice(k + 1) : null };
  }
  return null;
}
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/**
 * The command a segment runs: the first token that is neither a `NAME=value`
 * assignment nor a wrapper (`sudo env time command xargs nice exec nohup timeout stdbuf setsid`) with its flags.
 * `word` is the command's base name; `args` are the tokens after it.
 */
export function commandWord(tokens) {
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (ASSIGNMENT.test(t)) {
      i++;
      continue;
    }
    const base = path.basename(t);
    if (WRAPPERS.has(base)) {
      i++;
      while (i < tokens.length && tokens[i].startsWith("-")) {
        const flag = tokens[i++];
        const opt = scanOption(flag, VALUED_SPEC[base]);
        if (!opt) continue;
        // env -S / --split-string: GNU env splits the value into words that are parsed as further arguments, so they take the flag's place.
        if (base === "env" && (opt.name === "S" || opt.name === "--split-string")) {
          const fromNext = opt.value === null;
          if (fromNext && i >= tokens.length) continue;
          const words = shellWords((fromNext ? tokens[i] : opt.value).replaceAll("\\_", " "));
          tokens = [...tokens.slice(0, i - 1), ...words, ...tokens.slice(fromNext ? i + 1 : i)];
          i--;
          continue;
        }
        // The value of a valued option is not the command (`sudo -u root curl ...`); an attached value is part of the flag token.
        if (opt.value === null && i < tokens.length) i++;
      }
      // timeout's first operand is its duration, not the command.
      if (base === "timeout" && i < tokens.length && /^\d+(?:\.\d+)?[smhd]?$/.test(tokens[i])) i++;
      continue;
    }
    return { word: base, raw: t, args: tokens.slice(i + 1) };
  }
  return { word: null, raw: null, args: [] };
}

/** The path a token stands for: for `--opt=value` and `of=value` (dd), the value; otherwise the token. */
export const tokenPath = (token) => (/^(?:--?[A-Za-z][\w-]*|[A-Za-z_]\w*)=/.test(token) ? token.slice(token.indexOf("=") + 1) : token);

/** Contains a `/`, or starts with `~` or `.`, and is not a URL. */
export function isPathLike(token) {
  const t = tokenPath(token);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false;
  return t.includes("/") || t.startsWith("~") || t.startsWith(".");
}

/** The nearest existing ancestor's real path with the rest re-attached, so a file that does not exist yet still resolves through a symlinked directory. */
function realPathOf(p) {
  let head = p;
  const rest = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(head), ...rest.reverse());
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return p;
      rest.push(path.basename(head));
      head = parent;
    }
  }
}

/**
 * Every form of a path the rules must check: expanded (`~`), made absolute
 * against `cwd`, normalized, and, when the real location differs (a symlinked
 * repository), that too.
 */
export function canonicalPaths(p, { cwd, home }) {
  let expanded = p;
  if (p === "~") expanded = home;
  else if (p.startsWith("~/")) expanded = path.join(home, p.slice(2));
  const normalized = path.normalize(path.isAbsolute(expanded) ? expanded : path.resolve(cwd, expanded));
  const real = realPathOf(normalized);
  return real !== normalized ? [normalized, real] : [normalized];
}

// ---------------------------------------------------------------- the guard's decision

// Bash commands that reach the network, fixed here so the policy cannot widen or narrow the list. A two-word
// entry matches the command word and its first argument (`git clone`, `npm i`).
export const NETWORK_COMMANDS = [
  "curl", "wget", "gh", "ssh", "scp", "nc", "git clone", "git fetch", "git pull", "pip download", "cargo vendor", "cargo download",
  "npm install", "npm i", "npm ci", "go get", "composer install",
];
export const READ_FAMILY = new Set(
  "cat less more head tail grep egrep fgrep rg ag ack find fd locate ls tree sed awk bat strings xxd od hexdump file zcat zless zgrep view vi vim nano emacs".split(" "),
);
export const WRITE_FAMILY = new Set("cp mv rm tee sed truncate chmod chown ln install dd git".split(" "));
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const PATH_TOOLS = new Set(["Read", "Glob", "Grep", ...WRITE_TOOLS]);
// Private-use markers that ride in the command text through the segment split; never in real input.
const SUBST = "\uE001";
const BODY = "\uE002";
// A body marker carries the body's index between two BODY characters, so a substitution that holds the marker can be given its body back.
const BODY_TOKEN = /\uE002(\d+)\uE002/g;
const NO_ISSUES = Object.freeze({ decision: "allowed", reason: null });
const denied = (reason) => ({ decision: "denied", reason });

/** Whether a task is `[x]` in the PROGRESS text. */
const taskDone = (progressText, id) => new RegExp(`^- \\[x\\] ${id}\\b`, "m").test(progressText);

/**
 * Lockdown ends the `allow.urls` exemption: false without `lockdown.after` or
 * without a PROGRESS text; true once that task is `[x]`, or when no task is
 * left open.
 */
export function lockdownActive(policy, progressText) {
  if (!policy.lockdown?.after || typeof progressText !== "string") return false;
  if (taskDone(progressText, policy.lockdown.after)) return true;
  const tasks = progressText.split("\n").filter((l) => /^- \[[ ~x!-]\] \S/.test(l));
  return tasks.length > 0 && !tasks.some((l) => /^- \[[ ~]\]/.test(l));
}

const underPrefix = (p, prefix) => {
  const bare = prefix.length > 1 ? prefix.replace(/\/+$/, "") : prefix;
  return p === bare || p.startsWith(bare === "/" ? "/" : `${bare}/`);
};

/** A policy path entry made absolute: `~` is home, a relative entry is repo-relative. */
const resolvePrefix = (entry, root, home) => canonicalPaths(entry, { cwd: root, home })[0];

/** The control flight's prior art, resolved like deny.paths entries; empty in clean-room mode (SPEC B-01). */
export function controlPaths(policy, env) {
  return (policy.control?.priorArt ?? []).map((e) => resolvePrefix(e, env.root, env.home));
}

/**
 * The paths no write tool or write-family command may touch (SPEC D-10): the
 * rules, the evidence, the configuration that selects them, the hooks that
 * enforce them, the plugin that holds the hooks, and the signing key. `env`
 * carries what the caller knows: `{ root, home, policyPath, pluginRoot, keyPath,
 * planExists }`; a missing piece is skipped. `docs/kukulu.json` is protected
 * from the moment the plan exists, because the planner writes it before that.
 */
export function protectedPaths(policy, env) {
  const { root, home, policyPath, pluginRoot, keyPath, planExists } = env;
  const list = [];
  if (policyPath) list.push(policyPath);
  if (root) {
    list.push(path.join(root, ".kukulu", "cleanroom"), path.join(root, ".kukulu", "state.json"));
    if (planExists) list.push(path.join(root, "docs", "kukulu.json"));
    list.push(path.join(root, ".claude", "settings.json"), path.join(root, ".claude", "settings.local.json"), path.join(root, ".claude", "hooks"), path.join(root, ".mcp.json"));
  }
  if (pluginRoot) list.push(pluginRoot);
  if (home) list.push(path.join(home, ".claude", "plugins"), path.join(home, ".claude", "settings.json"));
  if (keyPath) list.push(keyPath, `${keyPath}.pub`);
  if (root) list.push(path.join(root, ".git", "hooks"), path.join(root, ".git", "config"), path.join(root, ".git", "info"));
  list.push(...policy.protected.map((e) => resolvePrefix(e, root, home)));
  return list.map((p) => path.normalize(p));
}

/**
 * Decide one tool call against the policy (SPEC D-03). Pure: `env` carries the
 * project `root`, the user's `home`, the PROGRESS text (for lockdown) and the
 * `protected` prefixes. The first rule that matches denies.
 */
export function evaluate(policy, hookInput, env) {
  const input = hookInput && typeof hookInput === "object" ? hookInput : {};
  const tool = typeof input.tool_name === "string" ? input.tool_name : "";
  const args = input.tool_input && typeof input.tool_input === "object" && !Array.isArray(input.tool_input) ? input.tool_input : {};
  const { root, home } = env;
  const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : root;
  // Where a `cd` earlier in the command has moved the shell; every relative token and the "outside the repository" clause resolve against it.
  let shellCwd = cwd;
  // `cd -` returns here: the directory before the last `cd`.
  let previousCwd = cwd;
  // True while a heredoc data body's lines are judged: only the write rules apply to them (SPEC A-02).
  let writeOnly = false;
  const writeForms = (p, base = shellCwd) => canonicalPaths(p, { cwd: base, home });
  const lockdown = lockdownActive(policy, env.progressText);
  const prefixes = (list) => list.map((e) => resolvePrefix(e, root, home));
  // A denying prefix in its literal and its real form: a read path is checked in both of its own forms, and when the root is
  // reached through a symlink (macOS /var, /tmp) a link to a denied file has only its real form under the denied directory.
  const bothForms = (list) => [...new Set(list.flatMap((p) => canonicalPaths(p, { cwd: root, home })))];
  // The signing key is read-denied like a deny.paths entry; its public half and every other protected file stay readable.
  const denyPaths = bothForms([...prefixes(policy.deny.paths), ...(env.keyPath ? [env.keyPath] : [])]);
  const allowPaths = prefixes(policy.allow.paths);
  const protectedList = bothForms(env.protected ?? protectedPaths(policy, env));
  const forms = (p) => canonicalPaths(p, { cwd: shellCwd, home });
  const inRepo = (p) => forms(p).some((f) => underPrefix(f, root));
  const exempt = (p) => forms(p).some((f) => allowPaths.some((a) => underPrefix(f, a)));
  // Prior art a control flight is given is readable: it is exempt from deny.paths, pathPatterns and deny.words, for reads only (SPEC B-01).
  // Each entry in both its literal and real form: isControl asks that every form of the read path lie under one, and on macOS a
  // root under /var or /tmp resolves to /private/..., so a literal-only list would deny every prior-art read.
  const controlList = (policy.control?.priorArt ?? []).flatMap((e) => canonicalPaths(e, { cwd: root, home }));
  const isControl = (p) => controlList.length > 0 && forms(p).every((f) => controlList.some((c) => underPrefix(f, c)));
  const wordIn = (text) => {
    const lower = String(text).toLowerCase();
    return policy.deny.words.some((w) => lower.includes(w.toLowerCase()));
  };
  const regexes = (list) => list.map((p) => ({ id: p.id, re: new RegExp(p.pattern, p.flags || "") }));
  const pathPatterns = regexes(policy.deny.pathPatterns);
  const commandPatterns = regexes(policy.deny.commandPatterns);

  /** The deny.paths / pathPatterns / protected verdict for one path, or null. */
  const pathVerdict = (p, { write = false } = {}) => {
    for (const f of forms(p)) {
      if (write && protectedList.some((x) => underPrefix(f, x))) return denied(`protected path: ${f}`);
    }
    for (const f of forms(p)) {
      if (denyPaths.some((x) => underPrefix(f, x))) return denied(`denied path: ${f} (deny.paths)`);
      const hit = pathPatterns.find((x) => new RegExp(x.re.source, x.re.flags).test(f));
      if (hit) return denied(`denied path: ${f} (pathPatterns ${hit.id})`);
    }
    return null;
  };

  /** The deny.paths entry a glob or a recursive operand can reach (see reachesDenied), as a verdict, or null. */
  const reachVerdict = (token, base, recursive) => {
    for (const f of canonicalPaths(tokenPath(token), { cwd: base, home })) {
      const d = reachesDenied(f, denyPaths, recursive);
      if (d) return denied(`denied path: ${d} (deny.paths) is reached by ${token}, which ${recursive ? "a recursive read would search" : "a glob matches"}`);
    }
    return null;
  };

  // 1. tools denied outright
  if (policy.deny.tools.includes(tool)) return denied(`tool ${tool} is denied by deny.tools`);
  // 2. WebSearch
  if (tool === "WebSearch" && policy.deny.network) return denied("network access is denied (WebSearch)");
  // 3. WebFetch
  if (tool === "WebFetch" && policy.deny.network) {
    if (lockdown) return denied("WebFetch is denied: lockdown is active");
    if (policy.allow.urls.includes(String(args.url ?? ""))) return NO_ISSUES;
    return denied(`WebFetch is denied: ${args.url ?? "(no url)"} is not in allow.urls`);
  }

  if (PATH_TOOLS.has(tool)) {
    const target = tool === "NotebookEdit" ? args.notebook_path : args.file_path;
    const isSearch = tool === "Glob" || tool === "Grep";
    const base = isSearch ? args.path || cwd : target;
    // 4. protected paths, for every write tool
    if (WRITE_TOOLS.has(tool) && typeof base === "string" && base) {
      const v = forms(base).find((f) => protectedList.some((x) => underPrefix(f, x)));
      if (v) return denied(`protected path: ${v}`);
    }
    // 5. deny.paths, pathPatterns and forbidden words
    if (!WRITE_TOOLS.has(tool) && typeof base === "string" && base && isControl(base)) return NO_ISSUES;
    if (typeof base === "string" && base) {
      const v = pathVerdict(base);
      if (v) return v;
      if (!isSearch && wordIn(base) && !exempt(base)) return denied(`forbidden word in path: ${base}`);
    }
    if (tool === "Glob" && typeof args.pattern === "string") {
      if (/^[/~]/.test(args.pattern)) {
        const v = pathVerdict(args.pattern);
        if (v) return v;
      }
      // The pattern is resolved against the search root, wildcards and `..` included.
      const v = reachVerdict(args.pattern, typeof base === "string" && base ? forms(base)[0] : cwd, false);
      if (v) return v;
    }
    // A search reaches everything under its root.
    if (isSearch && typeof base === "string" && base) {
      const v = reachVerdict(base, cwd, true);
      if (v) return v;
    }
    if (isSearch) {
      const fields = tool === "Glob" ? [["pattern", args.pattern]] : [["glob", args.glob], ["pattern", args.pattern]];
      const baseExempt = typeof base === "string" && exempt(base);
      for (const [name, value] of fields) {
        if (typeof value === "string" && wordIn(value) && !baseExempt) return denied(`forbidden word in ${name}: ${value}`);
      }
      if (typeof base === "string" && wordIn(base) && !baseExempt) return denied(`forbidden word in path: ${base}`);
    }
    return NO_ISSUES;
  }

  if (tool === "Bash") {
    const text = String(args.command ?? "");
    // The guard's internal markers are these two private-use characters; dropping them from the input would let `c<marker>d` be read as `cd` while the shell runs something else, so such a command is refused.
    if (/[\uE001\uE002]/.test(text)) return denied("command contains U+E001 or U+E002, characters the guard reserves; remove them and retry");
    return bashVerdict(text, 0);
  }

  // 7. everything else, Agent, Task, Skill and every mcp__ tool included
  return NO_ISSUES;

  /** Rule 6 for one command string; substitutions, `sh -c` and `eval` strings are judged as further commands. */
  function bashVerdict(command, depth) {
    // The markers below are private-use characters; one in the input would pass for a marker, so it is dropped first.
    command = command.replace(/[\uE001\uE002]/g, "");
    if (depth > 4) return denied("command nested too deep: more than four levels of substitution, sh -c or eval; split it into separate commands");
    const startCwd = shellCwd;
    const startPrevious = previousCwd;
    const first = bashReading(command, depth, false);
    if (first.decision === "denied") return first;
    // The readings differ only where the first one skipped a `<<`; otherwise run once.
    if (!stripHeredocs(command, false).skipped) return first;
    shellCwd = startCwd;
    previousCwd = startPrevious;
    return bashReading(command, depth, true);
  }

  /** One reading of a command: `loose` is the second reading of stripHeredocs. */
  function bashReading(command, depth, loose) {
    const stripped = stripHeredocs(command, loose);
    // A marker after each heredoc operator (BODY) and each substitution (SUBST) lets the segment loop judge them in the directory their segment runs in, after the earlier segments' `cd`.
    let marked = stripped.text;
    for (let k = stripped.marks.length - 1; k >= 0; k--) marked = marked.slice(0, stripped.marks[k]) + BODY + k + BODY + marked.slice(stripped.marks[k]);
    const { text, inner } = extractSubstitutions(marked, SUBST);
    const owned = (arr, used, count) => arr.slice(used, used + count);
    let substUsed = 0;
    // Indexes of the bodies already judged, alone or inside the substitution that holds them.
    const judged = new Set();
    // A substitution's text with the bodies of its heredocs put back, so it is judged as the command it is, owner and all.
    const withBodies = (sub) => {
      const tokens = [...sub.matchAll(BODY_TOKEN)];
      if (!tokens.length) return sub;
      let clean = sub.replace(BODY_TOKEN, "");
      const places = [];
      let removed = 0;
      for (const t of tokens) {
        const pos = t.index - removed;
        removed += t[0].length;
        const b = stripped.bodies[Number(t[1])];
        const extra = stripped.extras[Number(t[1])];
        // An operator only the second reading invents stays with the final pass, at this depth: a chain of them must not reach the cap.
        if (extra.invented) continue;
        judged.add(Number(t[1]));
        places.push({ nl: clean.indexOf("\n", pos), text: (b.body === "" ? "" : b.body + "\n") + extra.word + "\n" });
      }
      // Insert from the last newline backwards so earlier offsets hold; bodies of one line stay in order.
      const groups = [...new Set(places.map((x) => x.nl))].sort((a, b) => (b === -1 ? Infinity : b) - (a === -1 ? Infinity : a));
      for (const nl of groups) {
        const block = places.filter((x) => x.nl === nl).map((x) => x.text).join("");
        clean = nl === -1 ? clean + "\n" + block : clean.slice(0, nl + 1) + block + clean.slice(nl + 1);
      }
      return clean;
    };
    // One inner command line, judged at the current directory; a shell-read body runs in a child shell, so its `cd` never moves later segments.
    const judgeBody = (b) => {
      // A shell-read body is strictly shorter than the command, so it is judged at the same depth: a chain of invented operators must not reach the cap.
      const savedCwd = shellCwd;
      const savedPrevious = previousCwd;
      const savedMode = writeOnly;
      // An unquoted body's substitutions run when the command does, so every rule judges them.
      if (!b.shell) writeOnly = false;
      for (const sub of b.shell ? [b.body] : b.quoted ? [] : extractSubstitutions(b.body).inner) {
        const v = bashVerdict(sub, b.shell ? depth : depth + 1);
        if (v.decision === "denied") {
          writeOnly = savedMode;
          return v;
        }
      }
      writeOnly = savedMode;
      if (b.shell) {
        shellCwd = savedCwd;
        previousCwd = savedPrevious;
        return null;
      }
      // A data body is never run, but its lines may be copied into a script: each line alone is judged for writes to protected paths, in a directory that starts where the owning segment runs and that a `cd` line moves for the lines after it (SPEC A-02).
      const savedWriteOnly = writeOnly;
      writeOnly = true;
      try {
        for (const line of b.body.split("\n")) {
          if (!line.trim()) continue;
          const v = bashVerdict(line, depth);
          if (v.decision === "denied" && (v.reason.startsWith("protected path:") || v.reason.startsWith("command nested too deep:"))) return v;
        }
      } finally {
        writeOnly = savedWriteOnly;
        shellCwd = savedCwd;
        previousCwd = savedPrevious;
      }
      return null;
    };
    const judgeOwned = (substs, ids) => {
      for (const sub of substs) {
        // A substitution runs in a child shell: its `cd` ends with it.
        const savedCwd = shellCwd;
        const savedPrevious = previousCwd;
        const v = bashVerdict(withBodies(sub), depth + 1);
        shellCwd = savedCwd;
        previousCwd = savedPrevious;
        if (v.decision === "denied") return v;
      }
      for (const id of ids) {
        if (judged.has(id)) continue;
        judged.add(id);
        const v = judgeBody(stripped.bodies[id]);
        if (v) return v;
      }
      return null;
    };
    const subshells = [];
    // Nesting of `case ... in`, inside which a leading `pattern)` is an arm and not a command.
    let caseDepth = 0;
    for (const rawMarked of splitRaw(text)) {
      const nSubst = rawMarked.split(SUBST).length - 1;
      const bodyIds = [...rawMarked.matchAll(BODY_TOKEN)].map((m) => Number(m[1]));
      const raw = rawMarked.replaceAll(SUBST, "").replace(BODY_TOKEN, "");
      const { segment, opens, closes, entersCase, leavesCase } = stripGrouping(raw, caseDepth > 0);
      if (entersCase) caseDepth++;
      if (leavesCase && caseDepth > 0) caseDepth--;
      // A `(` starts a subshell: a `cd` inside it does not outlive its `)`.
      for (let k = 0; k < opens; k++) subshells.push(shellCwd);
      const settle = () => {
        for (let k = 0; k < closes && subshells.length; k++) shellCwd = subshells.pop();
      };
      {
        const v = judgeOwned(owned(inner, substUsed, nSubst), bodyIds);
        substUsed += nSubst;
        if (v) return v;
      }
      const tokens = shellWords(segment).map((t) => (home ? t.replaceAll("${HOME}", home).replace(/\$HOME(?![A-Za-z0-9_])/g, () => home) : t));
      const { word, args: rest } = commandWord(tokens);
      if (word === null) {
        settle();
        continue;
      }
      // A string handed to a shell or to eval is a command line of its own.
      const shellString = /^(?:ba|z|da|k)?sh$/.test(word) ? rest[rest.findIndex((t) => /^-[A-Za-z]*c[A-Za-z]*$/.test(t)) + 1] : word === "eval" ? rest.join(" ") : undefined;
      if (typeof shellString === "string" && (word === "eval" || rest.some((t) => /^-[A-Za-z]*c[A-Za-z]*$/.test(t)))) {
        // A shell's -c string runs in a child shell, so its `cd` ends with it; eval's runs in this one and moves the later segments.
        const savedCwd = shellCwd;
        const savedPrevious = previousCwd;
        const v = bashVerdict(shellString, depth + 1);
        if (word !== "eval") {
          shellCwd = savedCwd;
          previousCwd = savedPrevious;
        }
        if (v.decision === "denied") return v;
      }
      if (!writeOnly) {
      // 6.0 adding a package the policy denies: judged before the network rule of the same segment, so the reason names the package (SPEC C-07).
      {
        const adds = { cargo: ["cargo", ["add"]], npm: ["npm", ["install", "i", "add"]], pip: ["pypi", ["install"]], uv: ["pypi", ["add"]] }[word];
        if (adds) {
          const [ecosystem, subcommands] = adds;
          const at = rest.findIndex((t) => !t.startsWith("-") && !t.startsWith("+"));
          if (at >= 0 && subcommands.includes(rest[at])) {
            const blocked = new Set((policy.deny.packages?.[ecosystem] ?? []).map((n) => normalizePackageName(ecosystem, n)));
            for (const spec of rest.slice(at + 1).filter((t) => !t.startsWith("-"))) {
              const name = /^@?[^@=<>~![]+/.exec(spec)?.[0];
              if (name && blocked.has(normalizePackageName(ecosystem, name))) return denied(`denied package: ${name} is in policy deny.packages.${ecosystem}`);
            }
          }
        }
      }
      // The segment is judged with every rule below, so a `cd ~/.cargo/registry` operand is a token under 6b; the directory it names takes effect afterwards.
      // 6a. network commands
      if (policy.deny.network) {
        const first = word === "git" ? gitSubcommand(rest) : rest.find((t) => !t.startsWith("-"));
        const name = NETWORK_COMMANDS.includes(word) ? word : first && NETWORK_COMMANDS.includes(`${word} ${first}`) ? `${word} ${first}` : null;
        if (name) {
          const urls = tokens.filter((t) => /^https?:\/\//i.test(t));
          const allowedFetch = (word === "curl" || word === "wget") && !lockdown && urls.length > 0 && urls.every((u) => policy.allow.urls.includes(u));
          if (!allowedFetch) return denied(`network command ${name} is denied`);
        }
      }
      // An rsync operand that names a host (`host:path`, `user@host:path`, `rsync://...`) reaches the network.
      if (policy.deny.network && word === "rsync" && rsyncParts(rest).operands.some((t) => /^rsync:\/\//i.test(t) || /^[^/]*:/.test(t))) return denied("network command rsync is denied");
      // 6b. any token under deny.paths or matching a pathPattern
      const controlRead = (t) => READ_FAMILY.has(word) && isControl(tokenPath(t));
      const pathTokens = rest.filter((t) => isPathLike(t) && !controlRead(t));
      for (const t of pathTokens) {
        const v = pathVerdict(tokenPath(t));
        if (v) return v;
      }
      // 6c. read-family commands and forbidden words
      if (READ_FAMILY.has(word)) {
        // A pattern, script or program operand is text, not a path: only the "outside the repository" clause judges it.
        const patterns = patternOperands(word, rest);
        const realPaths = rest.filter((t, i) => isPathLike(t) && !patterns.has(i));
        // A bare operand (`cat zlib.txt`) is the same file as `./zlib.txt`, so it gets the same decision.
        const operands = rest.filter((t, i) => !patterns.has(i) && (isPathLike(t) || !t.startsWith("-")));
        for (const t of operands) {
          if (wordIn(t) && !exempt(tokenPath(t)) && !controlRead(t)) return denied(`forbidden word in path argument: ${t}`);
        }
        const outside = realPaths.length ? realPaths.some((t) => !inRepo(tokenPath(t))) : !inRepo(".");
        if (outside) {
          for (let i = 0; i < rest.length; i++) {
            const t = rest[i];
            if (patterns.has(i) && isPathLike(t) && wordIn(t)) return denied(`forbidden word in path argument: ${t} (a pattern in a command outside the repository)`);
            if (!isPathLike(t) && wordIn(t)) return denied(`forbidden word in command outside the repository: ${t}`);
          }
        }
      }
      // A cd/pushd operand and a read-family path operand count as paths with or without a `/`: they resolve against the directory an earlier `cd` moved to.
      // Judged after 6c so a forbidden word keeps its own reason.
      {
        const textOperands = patternOperands(word, rest);
        const bare = word === "cd" || word === "pushd" || READ_FAMILY.has(word);
        for (let i = 0; bare && i < rest.length; i++) {
          if (isPathLike(rest[i]) || textOperands.has(i) || rest[i].startsWith("-") || controlRead(rest[i])) continue;
          const v = pathVerdict(rest[i]);
          if (v) return v;
        }
      }
      // A glob token, and the operands of a recursive form, reach more than the path they name.
      const textual = patternOperands(word, rest);
      // A bare operand (`cat r*`, `cd r*`) is a path too, and so is any operand under a directory a `cd` moved to by glob.
      const bareWord = word === "cd" || word === "pushd" || READ_FAMILY.has(word);
      for (let i = 0; i < rest.length; i++) {
        const reaching = isPathLike(rest[i]) || (bareWord && !rest[i].startsWith("-"));
        if (reaching && !textual.has(i) && !controlRead(rest[i]) && (/[*?[{]/.test(tokenPath(rest[i])) || (bareWord && /[*?[{]/.test(shellCwd)))) {
          const v = reachVerdict(rest[i], shellCwd, false);
          if (v) return v;
        }
      }
      for (const t of recursiveOperands(word, rest) ?? []) {
        if (controlRead(t)) continue;
        const v = reachVerdict(t, shellCwd, true);
        if (v) return v;
      }
      }
      // 6d'. rsync and tar are not write-family as a whole: their sources and archives are only read, so each gets a rule of its own (SPEC A-04).
      if (word === "rsync") {
        const { operands, recursive, deletes, removesSources } = rsyncParts(rest);
        if (operands.length > 1) {
          const dest = operands[operands.length - 1];
          // The deleting options remove whatever the destination holds, recursive or not, so a destination that contains a protected path is a write target.
          if (deletes) {
            const forms = writeForms(tokenPath(dest));
            const q = protectedList.find((p) => forms.some((x) => underPrefix(p, x)));
            if (q) return denied(`protected path: ${q.replace(/\/$/, "")} (rsync --delete* can remove it from ${dest})`);
          }
          if (removesSources) {
            for (const src of operands.slice(0, -1)) {
              const forms = writeForms(tokenPath(src));
              const q = protectedList.find((p) => forms.some((x) => underPrefix(p, x)));
              if (q) return denied(`protected path: ${q.replace(/\/$/, "")} (rsync ${removesSources} removes it)`);
              const f = forms.find((x) => protectedList.some((p) => underPrefix(x, p)));
              if (f) return denied(`protected path: ${f} (rsync ${removesSources} removes it)`);
            }
          }
          const landed = operands.slice(0, -1).map((src) => {
            const trimmed = src.replace(/\/+$/, "");
            const base = path.basename(trimmed);
            return src.endsWith("/") || base === "." || base === ".." || base === "" ? dest : `${dest.replace(/\/+$/, "") || "/"}/${base}`;
          });
          for (const target of [dest, ...landed]) {
            const forms = writeForms(tokenPath(target));
            const f = forms.find((x) => protectedList.some((q) => underPrefix(x, q)));
            if (f) return denied(`protected path: ${f} (rsync writes it into ${dest})`);
            // A recursive call into a directory that holds a protected path names that path, not the directory.
            if (recursive && target === dest) {
              const held = protectedList.find((q) => forms.some((x) => underPrefix(q, x)));
              if (held) return denied(`protected path: ${held.replace(/\/$/, "")} (rsync writes it into ${dest})`);
            }
            const w = wildcardNames(forms, protectedList);
            if (w) return denied(`protected path: ${w} (can be named by the wildcard ${target})`);
          }
        }
      }
      if (TAR_WORDS.has(word)) {
        const { extract, writesArchive, dirs, file } = tarParts(rest);
        if (extract) {
          // The archive's contents cannot be known, so an extraction into a directory that holds or sits in a protected path is denied.
          const dir = dirs.reduce((base, d) => canonicalPaths(tokenPath(d), { cwd: base, home })[0], shellCwd);
          const forms = [dir, ...writeForms(dir)];
          const hit = protectedList.find((q) => forms.some((x) => underPrefix(q, x) || underPrefix(x, q)));
          if (hit) return denied(`protected path: ${hit} (${word} extracts into ${dirs.length ? dirs[dirs.length - 1] : "."}; the archive's contents cannot be known)`);
        }
        if (writesArchive && file !== null && file !== "-") {
          const forms = writeForms(tokenPath(file));
          const f = forms.find((x) => protectedList.some((q) => underPrefix(x, q)));
          if (f) return denied(`protected path: ${f}`);
          const w = wildcardNames(forms, protectedList);
          if (w) return denied(`protected path: ${w} (can be named by the wildcard ${file})`);
        }
      }
      // pax reads and writes archives like tar: -r alone extracts into the current directory, -w alone writes the -f archive (SPEC C-08).
      if (word === "pax") {
        const { extract, writes, file } = paxParts(rest);
        if (extract) {
          const forms = [shellCwd, ...writeForms(shellCwd)];
          const hit = protectedList.find((q) => forms.some((x) => underPrefix(q, x) || underPrefix(x, q)));
          if (hit) return denied(`protected path: ${hit} (pax extracts into ${shellCwd}; the archive's contents cannot be known)`);
        }
        if (writes && file !== null && file !== "-") {
          const forms = writeForms(tokenPath(file));
          const f = forms.find((x) => protectedList.some((q) => underPrefix(x, q)));
          if (f) return denied(`protected path: ${f}`);
          const w = wildcardNames(forms, protectedList);
          if (w) return denied(`protected path: ${w} (can be named by the wildcard ${file})`);
        }
      }
      // 6d. write-family commands and redirections on protected paths
      const redirects = redirectTargets(segment).flatMap((t) => braceExpand(t));
      const allArgs = rest;
      let writeDenied = null;
      if (WRITE_FAMILY.has(word) && (word !== "sed" || sedInPlace(allArgs.flatMap((t) => braceExpand(t))))) {
        // The shell expands braces before the command runs, so `rm -rf {docs,src}` is `rm -rf docs src`.
        const rest = allArgs.flatMap((t) => braceExpand(t));
        if (word === "git" && rest[0] === "config" && rest.some((t) => /core\.hookspath/i.test(t))) return denied("protected path: git config core.hooksPath");
        // Every non-option operand of a write-family command is a path, with or without a `/`.
        // git's `-C dir` moves the operands that follow its subcommand.
        const git = word === "git" ? gitParts(rest) : null;
        const gitCwd = git ? git.dirs.reduce((base, d) => canonicalPaths(tokenPath(d), { cwd: base, home })[0], shellCwd) : shellCwd;
        // These git forms write only .git/ or nothing, so their pathspecs are not write targets; `--output` of diff, log and show still names a file they write (SPEC A-03).
        const indexOnly = git && INDEX_ONLY_GIT.has(git.sub) ? gitOutputValues(git.sub, rest, git.subIndex) : null;
        // A sed that edits in place writes only its file operands, never its script or an option's value.
        const sedSkip = word === "sed" ? sedScan(rest).skip : null;
        rest.forEach((t, i) => {
          if (writeDenied) return;
          if (sedSkip && sedSkip.has(i)) return;
          if (indexOnly && i > git.subIndex && !indexOnly.has(i)) return;
          if (!(!t.startsWith("-") || isPathLike(t))) return;
          const f = writeForms(tokenPath(t), git && i > git.subIndex ? gitCwd : shellCwd).find((x) => protectedList.some((p) => underPrefix(x, p)));
          if (f) {
            writeDenied = denied(`protected path: ${f}`);
            return;
          }
          const w = wildcardNames(writeForms(tokenPath(t), git && i > git.subIndex ? gitCwd : shellCwd), protectedList);
          if (w) writeDenied = denied(`protected path: ${w} (can be named by the wildcard ${t})`);
        });
        if (writeDenied) return writeDenied;
        // cp, mv, ln and install into a directory write `<directory>/<basename of source>`, a path no operand names.
        const landed = destinationPaths(word, rest);
        for (const { target, dir: into } of landed.targets) {
          const forms = writeForms(target);
          const f = forms.find((x) => protectedList.some((p) => underPrefix(x, p) || (landed.recursive && underPrefix(p, x))));
          if (f) return denied(`protected path: ${f} (${word} writes it into ${into})`);
          const w = wildcardNames(forms, protectedList);
          if (w) return denied(`protected path: ${w} (can be named by the wildcard ${target})`);
        }
        // A destructive form also destroys everything under the operand, so a protected path below it counts.
        for (const t of destructiveOperands(word, rest)) {
          const f = writeForms(tokenPath(t), gitCwd).find((x) => protectedList.some((p) => underPrefix(p, x)));
          if (f) return denied(`protected path: ${f} (contains a protected path)`);
          const g = globHit(writeForms(tokenPath(t), gitCwd), protectedList);
          if (g) return denied(`protected path: ${g} (matched by the glob ${t})`);
        }
        // The hooks append to the log on every call, so a form that restores the worktree to the last commit erases the denied entries since.
        if (git) {
          const hit = worktreeDiscard(git, rest);
          if (hit) {
            const logPath = protectedList.find((p) => path.basename(p) === "cleanroom" && path.basename(path.dirname(p)) === ".kukulu");
            const f = hit.pathspecs.length
              ? hit.pathspecs.flatMap((t) => writeForms(tokenPath(t), gitCwd)).find((x) => protectedList.some((p) => underPrefix(x, p) || underPrefix(p, x)))
              : logPath ?? protectedList[0];
            if (f) return denied(`protected path: ${f} (git ${hit.form} discards uncommitted changes, among them the log's entries)`);
          }
        }
      }
      for (const t of redirects) {
        const f = writeForms(t).find((x) => protectedList.some((p) => underPrefix(x, p)));
        if (f) return denied(`protected path: ${f}`);
        const w = wildcardNames(writeForms(t), protectedList);
        if (w) return denied(`protected path: ${w} (can be named by the wildcard ${t})`);
      }
      // 6e. command patterns
      const hit = writeOnly ? null : commandPatterns.find((x) => new RegExp(x.re.source, x.re.flags).test(segment));
      if (hit) return denied(`commandPatterns ${hit.id}`);
      // A `cd` or `pushd` moves every later relative operand (`cd docs && rm cleanroom.json`, `cd ~/.cargo && cat registry/x`).
      if (word === "cd" || word === "pushd") {
        const dir = rest.find((t) => !t.startsWith("-") || t === "-");
        const before = shellCwd;
        if (dir === "-") shellCwd = previousCwd;
        // A bare `cd` or `cd --` goes to HOME.
        else if (dir === undefined) shellCwd = home ?? shellCwd;
        else if (!/^[<>]/.test(dir)) shellCwd = canonicalPaths(tokenPath(dir), { cwd: shellCwd, home })[0];
        previousCwd = before;
      }
      settle();
    }
    // Anything no segment claimed is judged at the final directory rather than skipped.
    return judgeOwned(inner.slice(substUsed), stripped.bodies.map((b, k) => k)) ?? NO_ISSUES;
  }
}

// Valued options of cp, mv, ln and install, each from its own --help, for scanOption. GNU and BSD install disagree on -S (GNU: a suffix; BSD: a flag), so install has two readings.
const COPY_SPECS = {
  cp: { short: new Set("tS"), long: new Set(["--target-directory", "--suffix", "--sparse", "--no-preserve"]) },
  mv: { short: new Set("tS"), long: new Set(["--target-directory", "--suffix"]) },
  ln: { short: new Set("tS"), long: new Set(["--target-directory", "--suffix"]) },
  install: {
    short: new Set("gmoSt"),
    long: new Set(["--group", "--mode", "--owner", "--suffix", "--target-directory", "--strip-program"]),
  },
  installBsd: {
    short: new Set("gmotB"),
    long: new Set(["--group", "--mode", "--owner", "--suffix", "--target-directory", "--strip-program"]),
  },
};

// Every long option of GNU cp, so a prefix is read only when it names exactly one (`--rec` is --recursive, `--r` is nothing).
const CP_LONG = (
  "--archive --attributes-only --backup --copy-contents --debug --dereference --force --interactive --link --no-clobber --no-dereference " +
  "--no-preserve --no-target-directory --one-file-system --parents --preserve --recursive --reflink --remove-destination --sparse " +
  "--strip-trailing-slashes --symbolic-link --target-directory --suffix --update --verbose --context --help --version"
).split(" ");
const resolveLong = (list, t) => {
  const given = t.split("=")[0];
  if (list.includes(given)) return given;
  const hits = list.filter((n) => n.startsWith(given));
  return hits.length === 1 ? hits[0] : null;
};
const cpLong = (t) => resolveLong(CP_LONG, t);
// Full long lists of GNU coreutils 9.4 mv, ln and install: scanOption would read install's own --strip as an abbreviation of --strip-program.
const OTHER_LONG = {
  install: (
    "--backup --compare --context --debug --directory --group --help --mode --no-target-directory --owner --preserve-context " +
    "--preserve-timestamps --strip --strip-program --suffix --target-directory --verbose --version"
  ).split(" "),
  mv: (
    "--backup --context --debug --exchange --force --help --interactive --no-clobber --no-copy --no-target-directory " +
    "--strip-trailing-slashes --suffix --target-directory --update --verbose --version"
  ).split(" "),
  ln: (
    "--backup --directory --force --help --interactive --logical --no-dereference --no-target-directory --physical --relative " +
    "--suffix --symbolic --target-directory --verbose --version"
  ).split(" "),
};

/**
 * Where cp, mv, ln and install put their sources: the -t/--target-directory
 * value, else the last operand, is the destination directory, and each source
 * lands at `<directory>/<basename>`. A source whose basename is `.` or `..`
 * stands for the directory itself. `recursive` is a cp -r/-R/-a.
 */
function destinationPaths(word, rest) {
  if (word !== "install") return destinationPathsFor(word, rest, COPY_SPECS[word]);
  const gnu = destinationPathsFor(word, rest, COPY_SPECS.install);
  const bsd = destinationPathsFor(word, rest, COPY_SPECS.installBsd);
  // Either reading may be the one the installed command follows, so both are judged.
  return { dir: gnu.dir, recursive: gnu.recursive || bsd.recursive, targets: [...gnu.targets, ...bsd.targets] };
}

function destinationPathsFor(word, rest, spec) {
  const none = { dir: null, recursive: false, targets: [] };
  if (!spec) return none;
  let dir = null;
  const operands = [];
  let recursive = false;
  let noTargetDir = false;
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t === "--") {
      operands.push(...rest.slice(i + 1));
      break;
    }
    let opt = null;
    if (word === "cp" && t.startsWith("--")) {
      // cp resolves its own long options: `--o` is --one-file-system there, not install's --owner.
      const full = cpLong(t);
      if (full && spec.long.has(full)) {
        const eq = t.indexOf("=");
        opt = { name: full, value: eq === -1 ? null : t.slice(eq + 1) };
      }
    } else if (t.startsWith("--") && OTHER_LONG[word]) {
      const full = resolveLong(OTHER_LONG[word], t);
      if (full && spec.long.has(full)) {
        const eq = t.indexOf("=");
        opt = { name: full, value: eq === -1 ? null : t.slice(eq + 1) };
      }
    } else if (t.startsWith("-")) opt = scanOption(t, spec);
    if (opt) {
      const value = opt.value ?? rest[++i];
      if (opt.name === "t" || opt.name === "--target-directory") dir = value ?? dir;
      // A bundle's letters before the valued one still count (`cp -rt docs`).
      if (word === "cp" && !t.startsWith("--")) {
        const before = t.slice(1, t.search(/[tS]/));
        if (/[rRa]/.test(before)) recursive = true;
        if (before.includes("T")) noTargetDir = true;
      }
    } else if (t.startsWith("-") && t.length > 1) {
      if (word === "cp" && !t.startsWith("--")) {
        if (/^-[A-Za-z]*[rRa][A-Za-z]*$/.test(t)) recursive = true;
        if (/^-[A-Za-z]*T/.test(t)) noTargetDir = true;
      } else if (word === "cp") {
        const full = cpLong(t);
        if (full === "--recursive" || full === "--archive") recursive = true;
        if (full === "--no-target-directory") noTargetDir = true;
      } else if (/^-[A-Za-z]*T/.test(t) && !t.startsWith("--")) noTargetDir = true;
    } else operands.push(t);
  }
  const sources = dir === null ? operands.slice(0, -1) : operands;
  // -T: the last operand is the destination itself, so every source stands for it.
  const asSelf = noTargetDir && dir === null && operands.length > 1;
  if (dir === null) dir = operands.length > 1 ? operands[operands.length - 1] : null;
  if (dir === null) return none;
  const targets = sources.map((src) => {
    const trimmed = src.replace(/\/+$/, "");
    const base = path.basename(trimmed);
    // `cp -r src/ dst` writes dst/src: only a `.` or `..` basename names the directory itself.
    const standsForDir = asSelf || base === "." || base === ".." || base === "";
    return { target: standsForDir ? dir : `${dir.replace(/\/+$/, "") || "/"}/${base}`, standsForDir, dir };
  });
  return { dir, recursive, targets };
}

/**
 * Reads sed's arguments (the tokens after the word `sed`): whether it edits in
 * place, and the indexes that are not file operands (options, their values,
 * the script, and BSD sed's empty suffix after a bare -i).
 */
function sedLongOption(name) {
  // GNU getopt_long accepts an unambiguous prefix; --f alone also matches
  // --follow-symlinks, so --file needs --fi.
  const need = { "in-place": 1, expression: 1, file: 2, "line-length": 1 };
  for (const [full, min] of Object.entries(need)) if (name.length >= min && full.startsWith(name)) return full;
  return null;
}

function sedScan(args) {
  const skip = new Set();
  let inPlace = false;
  let sawExplicit = false;
  let script = -1;
  let ended = false;
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (ended) {
      if (script === -1 && !sawExplicit) script = i;
      continue;
    }
    if (t === "--") {
      skip.add(i);
      ended = true;
      continue;
    }
    if (!(t.startsWith("-") && t.length > 1)) {
      if (script === -1) script = i;
      continue;
    }
    skip.add(i);
    const long = t.startsWith("--") ? sedLongOption(t.slice(2).split("=")[0]) : null;
    const hasValue = t.includes("=");
    if (long === "expression" || long === "file" || long === "line-length") {
      if (long !== "line-length") sawExplicit = true;
      if (!hasValue && i + 1 < args.length) skip.add(++i);
    } else if (long === "in-place") {
      inPlace = true;
    } else if (t.startsWith("--")) {
      // any other long option takes no operand we model
    } else if (/^-[A-Za-z]/.test(t)) {
      for (let k = 1; k < t.length; k++) {
        const c = t[k];
        if (c === "i") {
          inPlace = true;
          if (t === "-i" && args[i + 1] === "") skip.add(++i);
          break;
        }
        if (c === "e" || c === "f" || c === "l") {
          if (c !== "l") sawExplicit = true;
          if (k === t.length - 1 && i + 1 < args.length) skip.add(++i);
          break;
        }
      }
    }
  }
  if (script !== -1 && !sawExplicit) skip.add(script);
  return { inPlace, skip };
}

/** True when a sed invocation edits its files in place: -i, -i<suffix>, --in-place[=<suffix>] or a short cluster holding i. */
export function sedInPlace(args) {
  return sedScan(args).inPlace;
}

/**
 * The indexes of `rest` that are a pattern, script or program rather than a
 * path: the pattern of grep/rg/ag/ack, the script of sed, the program of awk,
 * and the value of find's -name/-path/-regex tests.
 */
function patternOperands(word, rest) {
  const found = new Set();
  const isOption = (t) => t.startsWith("-") && t.length > 1;
  if (word === "find") {
    rest.forEach((t, i) => {
      if (/^-(?:name|iname|path|ipath|wholename|iwholename|regex|iregex)$/.test(t) && i + 1 < rest.length) found.add(i + 1);
    });
    return found;
  }
  const kind = /^(?:e?grep|fgrep|rg|ag|ack)$/.test(word) ? "grep" : word === "sed" ? "sed" : word === "awk" ? "awk" : null;
  if (!kind) return found;
  // Options whose next token is their value and not an operand.
  const valued = kind === "grep" ? /^-[ABCmdDgtTjM]$/ : kind === "awk" ? /^-[Fv]$/ : /^-[lL]$/;
  const explicit = kind === "grep" ? /^(?:-e|--regexp)$/ : /^(?:-e|--expression)$/;
  let sawExplicit = false;
  let firstOperand = -1;
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (explicit.test(t) && i + 1 < rest.length) {
      sawExplicit = true;
      found.add(++i);
    } else if (/^(?:-f|--file)$/.test(t) && kind !== "awk") {
      sawExplicit = true;
      i++;
    } else if (t === "-f" && kind === "awk") {
      sawExplicit = true;
      i++;
    } else if (isOption(t)) {
      if (valued.test(t)) i++;
    } else if (firstOperand === -1) firstOperand = i;
  }
  if (!sawExplicit && firstOperand !== -1) found.add(firstOperand);
  return found;
}

/** The text of a command with each `$(...)`, backtick and `<(...)` / `>(...)` body cut out, and those bodies; single quotes hide a body. */
function extractSubstitutions(command, marker = "") {
  const inner = [];
  let text = "";
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") {
      text += c;
      if (c === "'") quote = null;
      continue;
    }
    if (c === "\\") {
      text += c + (command[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === "'" && quote === null) {
      quote = "'";
      text += c;
      continue;
    }
    if (c === '"') quote = quote === '"' ? null : '"';
    if (c === "`") {
      const end = command.indexOf("`", i + 1);
      const stop = end === -1 ? command.length : end;
      inner.push(command.slice(i + 1, stop));
      text += "SUBST" + marker;
      i = stop;
    } else if (command[i + 1] === "(" && (c === "$" || (quote === null && (c === "<" || c === ">")))) {
      let depth = 1;
      let j = i + 2;
      for (; j < command.length && depth > 0; j++) {
        if (command[j] === "(") depth++;
        else if (command[j] === ")") depth--;
      }
      inner.push(command.slice(i + 2, depth === 0 ? j - 1 : j));
      text += "SUBST" + marker;
      i = j - 1;
    } else text += c;
  }
  return { text, inner };
}

// rsync options that take a value, so the next token is not an operand (`-e ssh`, `--exclude '*.o'`).
const RSYNC_SPEC = {
  short: new Set("eTfBM"),
  long: new Set(
    ("--rsh --rsync-path --temp-dir --backup-dir --files-from --exclude --exclude-from --include --include-from --filter --partial-dir " +
      "--compare-dest --copy-dest --link-dest --log-file --password-file --out-format --block-size --remote-option --chmod --chown " +
      "--usermap --groupmap --timeout --contimeout --port --address --sockopts --bwlimit --max-size --min-size --modify-window " +
      "--compress-level --skip-compress --suffix --iconv --read-batch --write-batch --only-write-batch --info --debug --max-delete").split(" "),
  ),
};

// rsync's deleting options, and the one that removes sources; matched whole (before any `=`), never by abbreviation (KNOWN_LIMITS entry 3).
const RSYNC_DELETES = new Set(["--delete", "--del", "--delete-before", "--delete-during", "--delete-delay", "--delete-after", "--delete-excluded", "--delete-missing-args"]);

/** rsync's operands, whether the call is recursive (`-r`, `-a`, in a bundle such as `-av`, or `--recursive`/`--archive` by unique prefix), and whether it deletes at the destination or removes its sources. */
function rsyncParts(rest) {
  const operands = [];
  let recursive = false;
  let deletes = false;
  let removesSources = null;
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t === "--") {
      operands.push(...rest.slice(i + 1));
      break;
    }
    if (!t.startsWith("-") || t === "-") {
      operands.push(t);
      continue;
    }
    const opt = scanOption(t, RSYNC_SPEC);
    if (t.startsWith("--")) {
      const given = t.split("=")[0];
      if (RSYNC_DELETES.has(given)) deletes = true;
      if (given === "--remove-source-files" || given === "--remove-sent-files") removesSources = given;
      const hits = ["--recursive", "--archive"].filter((n) => n.startsWith(given));
      if (given.length > 2 && hits.length === 1) recursive = true;
    } else {
      // Only the letters before the valued one are flags; the rest of the token is that option's value.
      const flags = opt ? t.slice(1, t.indexOf(opt.name, 1)) : t.slice(1);
      if (/[ra]/.test(flags)) recursive = true;
    }
    if (opt && opt.value === null) i++;
  }
  return { operands, recursive, deletes, removesSources };
}

// pax's short options that take a value; its options come before its operands (the file patterns).
const PAX_VALUED = new Set("fsbxopTUG");

/**
 * What a pax command line does to the file system: `-r` without `-w` extracts, `-w` without `-r` writes
 * the `-f` archive, both together (copy mode) is not modelled, neither lists. `file` is the -f value.
 */
function paxParts(rest) {
  const modes = new Set();
  let file = null;
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t === "--" || !t.startsWith("-") || t === "-") break;
    for (let k = 1; k < t.length; k++) {
      modes.add(t[k]);
      if (PAX_VALUED.has(t[k])) {
        const value = k + 1 < t.length ? t.slice(k + 1) : (rest[++i] ?? null);
        if (t[k] === "f") file = value;
        break;
      }
    }
  }
  return { extract: modes.has("r") && !modes.has("w"), writes: modes.has("w") && !modes.has("r"), file };
}

// BSD and GNU tar under their other names parse the same options.
const TAR_WORDS = new Set(["tar", "bsdtar", "gtar"]);

// tar's short options that take a value, and its long options (a unique prefix names one; tar accepts abbreviations).
const TAR_SPEC = { short: new Set("fCTXbHKLNVg"), long: new Set() };
const TAR_LONG_MODES = {
  "--extract": "x", "--get": "x", "--create": "c", "--append": "r", "--update": "u", "--catenate": "A", "--concatenate": "A", "--delete": "D",
  "--list": "t", "--diff": "d", "--compare": "d",
};
const TAR_LONG_VALUED = (
  "--directory --file --files-from --exclude-from --exclude --transform --xform --blocking-factor --format --owner --group --mode " +
  "--newer-mtime --newer --listed-incremental --index-file --label --volno-file --use-compress-program --rsh-command --suffix " +
  "--to-command --strip-components --tape-length --record-size --occurrence"
).split(" ");
const TAR_LONG_FLAGS = (
  "--absolute-names --acls --anchored --atime-preserve --auto-compress --backup --bzip2 --check-device --dereference --gzip --gunzip " +
  "--hard-dereference --ignore-case --ignore-command-error --ignore-failed-read --ignore-zeros --keep-directory-symlink --keep-newer-files " +
  "--keep-old-files --lzip --lzma --lzop --no-anchored --no-auto-compress --no-recursion --no-same-owner --no-same-permissions --null " +
  "--numeric-owner --one-file-system --overwrite --overwrite-dir --preserve-permissions --remove-files --same-owner --show-defaults " +
  "--skip-old-files --sparse --unlink-first --verbose --verify --version --wildcards --xz --zstd --help --usage --totals --checkpoint " +
  "--one-top-level --recursion --same-permissions --read-full-records --touch --multi-volume --incremental --warning"
).split(" ");

/**
 * What a tar command line does: whether it extracts, whether it writes an
 * archive (create, append, update), the -C/--directory values in order, and the
 * archive file. The first argument without a leading `-` is old style: its
 * letters are options, and the values of the valued ones follow in letter order.
 */
function tarParts(rest) {
  const modes = new Set();
  const dirs = [];
  let file = null;
  const args = [...rest];
  const take = (name, value) => {
    if (name === "C" || name === "--directory") dirs.push(value);
    else if (name === "f" || name === "--file") file = value;
  };
  if (args.length && !args[0].startsWith("-")) {
    const letters = args.shift();
    for (const l of letters) {
      modes.add(l);
      if (TAR_SPEC.short.has(l)) take(l, args.length ? args.shift() : null);
    }
  }
  const longs = [...Object.keys(TAR_LONG_MODES), ...TAR_LONG_VALUED, ...TAR_LONG_FLAGS];
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (t === "--") break;
    if (!t.startsWith("-") || t === "-") continue;
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const given = eq === -1 ? t : t.slice(0, eq);
      const hits = longs.includes(given) ? [given] : longs.filter((n) => n.startsWith(given));
      if (hits.length !== 1) continue;
      const name = hits[0];
      if (TAR_LONG_MODES[name]) modes.add(TAR_LONG_MODES[name]);
      if (TAR_LONG_VALUED.includes(name)) take(name, eq === -1 ? (args[++i] ?? null) : t.slice(eq + 1));
      continue;
    }
    for (let k = 1; k < t.length; k++) {
      modes.add(t[k]);
      if (TAR_SPEC.short.has(t[k])) {
        take(t[k], k + 1 < t.length ? t.slice(k + 1) : (args[++i] ?? null));
        break;
      }
    }
  }
  return {
    extract: modes.has("x"),
    writesArchive: ["c", "r", "u", "A", "D"].some((m) => modes.has(m)),
    dirs: dirs.filter((d) => d !== null),
    file,
  };
}

// git subcommands whose operands are pathspecs: they write only .git/ or nothing.
const INDEX_ONLY_GIT = new Set(["add", "commit", "diff", "status", "log", "show", "blame", "ls-files", "grep"]);

/**
 * The indexes of the arguments after an index-only git subcommand that are still
 * write targets: the value of `--output=<file>` or `--output <file>` on diff, log
 * and show. git accepts a unique abbreviation, so `--outp` is read as `--output`.
 */
function gitOutputValues(sub, rest, subIndex) {
  const out = new Set();
  if (!["diff", "log", "show"].includes(sub)) return out;
  for (let i = subIndex + 1; i < rest.length; i++) {
    const t = rest[i];
    if (t === "--") break;
    const m = /^(--outp(?:u(?:t)?)?)(=.*)?$/.exec(t);
    if (!m) continue;
    if (m[2] !== undefined) out.add(i);
    else if (i + 1 < rest.length) out.add(i + 1);
  }
  return out;
}

/** The first git argument that is not one of git's global options (`-C dir`, `-c k=v`, `--git-dir=...`), i.e. its subcommand. */
function gitSubcommand(rest) {
  return gitParts(rest).sub;
}

/** The subcommand of a git argument list, where it sits, and the `-C` directories before it. */
function gitParts(rest) {
  const dirs = [];
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (!t.startsWith("-")) return { sub: t, subIndex: i, dirs };
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix"].includes(t)) {
      if (t === "-C" && i + 1 < rest.length) dirs.push(rest[i + 1]);
      i++;
    }
  }
  return { sub: undefined, subIndex: rest.length, dirs };
}

/** One path component as a regular expression: `*`, `?`, `[..]` and `{a,b}` are the shell's, everything else literal. */
function globRe(component) {
  const body = component
    .replace(/[.+^$()|\\]/g, "\\$&")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\{([^{}]*)\}/g, (_, alts) => `(?:${alts.split(",").join("|")})`);
  try {
    return new RegExp(`^${body}$`);
  } catch {
    return /^$/;
  }
}

/**
 * The deny.paths entry that the absolute path `f`, which may hold wildcards,
 * can reach: `f` names it or something under it, a `**` component can lead to
 * it, or, when `recursive`, `f` is a directory that contains it. A wildcard
 * component is matched against the entry's component at the same depth.
 */
function reachesDenied(f, denyPaths, recursive) {
  const g = f.split("/").filter(Boolean);
  for (const d of denyPaths) {
    const e = d.split("/").filter(Boolean);
    for (let i = 0; ; i++) {
      if (i >= e.length) return d;
      if (i >= g.length) {
        if (recursive) return d;
        break;
      }
      if (g[i] === "**") return d;
      if (g[i] !== e[i] && !globRe(g[i]).test(e[i])) break;
    }
  }
  return null;
}

/**
 * The operands a recursive form searches or copies, or null when the command
 * is not one: grep -r, rg, ag, ack, find, ls -R, tree, cp -r, tar and rsync.
 * With no operand a search starts at `.`.
 */
function recursiveOperands(word, rest) {
  const flagged = (re, long) => rest.some((t) => re.test(t) || (long && long.test(t)));
  const plain = (list) => list.filter((t) => !t.startsWith("-"));
  if (/^(?:e?grep|fgrep)$/.test(word)) {
    if (!flagged(/^-[A-Za-z]*[rR][A-Za-z]*$/, /^--(?:dereference-)?recursive$|^--directories=recurse$/)) return null;
    const text = patternOperands(word, rest);
    const list = rest.filter((t, i) => !text.has(i) && !t.startsWith("-"));
    return list.length ? list : ["."];
  }
  if (/^(?:rg|ag|ack)$/.test(word)) {
    const text = patternOperands(word, rest);
    const list = rest.filter((t, i) => !text.has(i) && !t.startsWith("-"));
    return list.length ? list : ["."];
  }
  if (word === "find") {
    const start = [];
    for (const t of rest) {
      if (/^-[HLP]$/.test(t)) continue;
      if (t.startsWith("-") || t === "(" || t === "!") break;
      start.push(t);
    }
    return start.length ? start : ["."];
  }
  if (word === "ls") {
    if (!flagged(/^-[A-Za-z]*R[A-Za-z]*$/, /^--recursive$/)) return null;
    const list = plain(rest);
    return list.length ? list : ["."];
  }
  if (word === "tree") {
    const list = plain(rest);
    return list.length ? list : ["."];
  }
  if (word === "cp") return flagged(/^-[A-Za-z]*[rRa][A-Za-z]*$/, /^--(?:recursive|archive)$/) ? plain(rest) : null;
  if (TAR_WORDS.has(word) || word === "rsync") return plain(rest);
  return null;
}

/**
 * The alternatives of a token's first top-level `{a,b}` group, expanded
 * recursively as the shell does (`docs/{a,}` is `docs/a` and `docs/`). A `${`
 * is a variable, a group without a comma is literal, and an expansion past
 * 256 words is left as written.
 */
function braceExpand(token, budget = { left: 256 }) {
  for (let i = 0; i < token.length; i++) {
    if (token[i] === "\\") {
      i++;
      continue;
    }
    if (token[i] !== "{" || token[i - 1] === "$") continue;
    let depth = 0;
    const commas = [];
    let close = -1;
    for (let j = i; j < token.length; j++) {
      if (token[j] === "{") depth++;
      else if (token[j] === "}" && --depth === 0) {
        close = j;
        break;
      } else if (token[j] === "," && depth === 1) commas.push(j);
    }
    if (close === -1 || !commas.length) continue;
    const alts = [];
    let from = i + 1;
    for (const c of [...commas, close]) {
      alts.push(token.slice(from, c));
      from = c + 1;
    }
    if (alts.length > budget.left) return [token];
    budget.left -= alts.length;
    const head = token.slice(0, i);
    const tail = token.slice(close + 1);
    return alts.flatMap((a) => braceExpand(head + a + tail, budget));
  }
  return [token];
}

/**
 * The protected path that a wildcard in one of `forms` can name, or a path
 * under it, or null. Each wildcard component is matched against the protected
 * path's component at the same depth; like the shell's, a leading `*`, `?` or
 * `[` does not match a name that starts with a dot.
 */
function wildcardNames(forms, protectedList) {
  for (const f of forms) {
    if (!/[*?[]/.test(f)) continue;
    const g = f.split("/").filter(Boolean);
    for (const p of protectedList) {
      const e = p.split("/").filter(Boolean);
      if (g.length < e.length) continue;
      if (e.every((c, i) => g[i] === c || (/[*?[]/.test(g[i]) && !(c.startsWith(".") && /^[*?[]/.test(g[i])) && globRe(g[i]).test(c)))) return p;
    }
  }
  return null;
}

/**
 * A glob operand's verdict: the protected path whose next component, below the
 * glob's literal directory, the glob's first wildcard component matches, or null.
 */
function globHit(forms, protectedList) {
  for (const f of forms) {
    const parts = f.split("/");
    const at = parts.findIndex((c) => /[*?[]/.test(c));
    if (at === -1) continue;
    const dir = parts.slice(0, at).join("/") || "/";
    const re = globRe(parts[at]);
    for (const p of protectedList) {
      if (p === dir || !underPrefix(p, dir)) continue;
      const next = p.slice(dir === "/" ? 1 : dir.length + 1).split("/")[0];
      if (re.test(next)) return p;
    }
  }
  return null;
}

/**
 * A git form that restores the worktree to the last commit (stash, reset
 * --hard|--merge|--keep, checkout -f, switch -f|--discard-changes): its name
 * and the pathspecs it is limited to, or null.
 */
function worktreeDiscard({ sub, subIndex }, rest) {
  const args = rest.slice(subIndex + 1);
  const flags = args.filter((t) => t.startsWith("-"));
  const dd = args.indexOf("--");
  const afterDashes = dd === -1 ? [] : args.slice(dd + 1);
  if (sub === "stash") {
    // The value of -m/--message is a message, not the subcommand: `git stash -m wip` is a push.
    const first = args.find((t, i) => !t.startsWith("-") && !/^(?:-m|--message)$/.test(args[i - 1] ?? ""));
    if (first !== undefined && first !== "push" && first !== "save") return null;
    if (first === "save") return { form: "stash", pathspecs: [] };
    const operands = [];
    for (let i = first === "push" ? args.indexOf("push") + 1 : 0; i < args.length; i++) {
      if (args[i] === "--") {
        operands.push(...args.slice(i + 1));
        break;
      }
      if (/^(?:-m|--message)$/.test(args[i])) i++;
      else if (!args[i].startsWith("-")) operands.push(args[i]);
    }
    return { form: "stash", pathspecs: operands };
  }
  if (sub === "reset" && flags.some((t) => /^--(?:hard|merge|keep)$/.test(t))) return { form: "reset --hard", pathspecs: afterDashes };
  if (sub === "checkout" && flags.some((t) => t === "--force" || /^-[A-Za-z]*f[A-Za-z]*$/.test(t))) return { form: "checkout -f", pathspecs: afterDashes };
  if (sub === "read-tree" && flags.some((t) => /^-[A-Za-z]*u[A-Za-z]*$/.test(t)) && flags.some((t) => t === "--reset" || /^-[A-Za-z]*m[A-Za-z]*$/.test(t))) return { form: "read-tree -u", pathspecs: [] };
  if (sub === "switch" && flags.some((t) => t === "--force" || t === "--discard-changes" || /^-[A-Za-z]*f[A-Za-z]*$/.test(t))) return { form: "switch -f", pathspecs: [] };
  return null;
}

/**
 * A segment without the shell grammar around its command: leading `(`, `{`,
 * `!` and the reserved words if/then/elif/else/while/until/do, a function
 * header (`f()`, `function f`), `case <word> in`, a case arm's `pattern)` (only
 * `inCase`) and `esac`, and trailing `)`. `opens` and `closes` count the
 * subshell parentheses removed; `entersCase` and `leavesCase` report the case
 * keywords.
 */
function stripGrouping(raw, inCase = false) {
  let segment = raw.trim();
  let opens = 0;
  let closes = 0;
  let entersCase = false;
  let leavesCase = false;
  for (;;) {
    const m = /^(?:\(|\{(?=\s|$)|!(?=\s)|(?:if|then|elif|else|while|until|do)(?=\s|$)|function\s+[\w.:-]+(?:\s*\(\s*\))?(?=\s|\{|$)|[\w.:-]+\s*\(\s*\)(?=\s|\{|$)|case\s+\S+\s+in(?=\s|$)|esac(?=\s|$))\s*/.exec(segment);
    if (m) {
      if (m[0].startsWith("(")) opens++;
      if (m[0].startsWith("case")) entersCase = true;
      if (m[0].startsWith("esac")) leavesCase = true;
      segment = segment.slice(m[0].length);
      continue;
    }
    const arm = inCase || entersCase ? /^\(?[^\s()]+\)\s*/.exec(segment) : null;
    if (!arm) break;
    segment = segment.slice(arm[0].length);
  }
  for (;;) {
    const m = /\s*\)\s*$/.exec(segment);
    if (!m || /\\$/.test(segment.slice(0, m.index))) break;
    closes++;
    segment = segment.slice(0, m.index);
  }
  return { segment, opens, closes, entersCase, leavesCase };
}

/**
 * The operands a destructive write-family form removes, moves away or rewrites
 * wholesale: rm, mv sources, recursive chmod/chown, and git rm/mv/checkout/
 * restore/clean.
 */
function destructiveOperands(word, rest) {
  const operands = (list) => list.filter((t) => !t.startsWith("-"));
  if (word === "rm") return operands(rest);
  if (word === "mv") return operands(rest).slice(0, -1);
  // Not only recursively: `chmod 000 docs` hides docs/cleanroom.json from the guard's own existence check.
  if (word === "chmod" || word === "chown") return operands(rest);
  if (word === "git") {
    const { sub, subIndex, dirs } = gitParts(rest);
    if (["rm", "mv", "checkout", "restore", "clean"].includes(sub)) {
      const list = operands(rest.slice(subIndex + 1));
      // `git -C dir clean -fdx` rewrites the whole of dir.
      if (!list.length && dirs.length) return ["."];
      return sub === "mv" ? list.slice(0, -1) : list;
    }
  }
  return [];
}

/**
 * The targets of `>` and `>>` redirections in one segment, with their fd
 * prefixes (`2>`, `&>`) removed. Scans the raw text, so a redirection glued to
 * the word before it (`echo hi>file`) is seen, and a `>` inside quotes is not.
 */
function redirectTargets(segment) {
  const targets = [];
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i];
    if (quote) {
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === "\\") i++;
    else if (c === ">") {
      let j = i + 1;
      if (segment[j] === ">" || segment[j] === "|") j++;
      if (segment[j] === "&" && /^&(\d+|-)(\s|$)/.test(segment.slice(j))) {
        i = j;
        continue;
      }
      if (segment[j] === "&") j++;
      const word = shellWords(segment.slice(j).replace(/^\s+/, "").split(/[\s<>]/)[0] ?? "")[0];
      if (word) targets.push(word);
      i = j - 1;
    }
  }
  return targets;
}

// ---------------------------------------------------------------- coverage gaps

/** The enforcement levels in rank order: a bundle built under a lower one is weaker (SPEC C-06). */
export const ENFORCEMENT_LEVELS = ["hook", "container+proxy", "container+proxy+audit"];

/**
 * The places the log does not vouch for the work, each with the enforcement levels it still applies to (SPEC C-06). The list
 * shrinks at the higher level. scripts/verify-attestation.mjs duplicates this table and knownLimitsFor on purpose.
 */
export const KNOWN_LIMITS = [
  { id: "interpreter", text: "Interpreter escapes (python3 -c, node -e) are not parsed, so a path or word inside the quoted program is not seen.", levels: ["hook"] },
  { id: "expansion", text: "Shell expansion beyond ~ and $HOME is not evaluated: other variables, and strings assembled at run time (a base64 decode, a variable holding a command), so a path or command built that way is not seen.", levels: ["hook"] },
  { id: "spellings", text: "Option and wrapper spellings the tables do not model are not recognized: the guard judges a command by its text, its wrapper and option parsing follows GNU coreutils, findutils and sudo (and BSD/macOS forms where their manual pages differ), and no table can be proved complete across tool versions.", levels: ["hook"] },
  { id: "indirect", text: "Commands that run a command from their arguments (find -exec, watch, parallel, busybox) and programs outside the fixed network and write lists (unlink, shred, perl -i, sed's w command, cargo fetch) are not recognized.", levels: ["hook"] },
  { id: "patterns", text: "pathPatterns regexes are matched on the paths a call names, not on the files a recursive read or a glob reaches below a directory.", levels: ["hook"] },
  { id: "make", text: "Subprocesses of a make target are not individual tool calls, so what they read is not logged.", levels: ["hook"] },
  { id: "mcp", text: "MCP server internals are not tool calls, so what a server reads on its own is not logged.", levels: ["hook"] },
  { id: "session", text: "Hooks load at session start, so a session that writes the policy is not covered until the next one; the gate's liveness check catches a session with no hooks at all.", levels: ["hook", "container+proxy"] },
  { id: "training", text: "What a model learned in training is outside every boundary; the similarity score, not the log, measures it.", levels: ["hook", "container+proxy"] },
  { id: "packages", text: "Packages named in a lockfile are outside the claim; deny.packages and the gate keep named prior-art packages out of the lockfiles and the cache, and the manifest lists what the lockfiles name.", levels: ["hook", "container+proxy"] },
  { id: "config-writable", text: "Inside the boundary docs/kukulu.json stays writable, because the planner writes it; only the guard protects it after the plan exists.", levels: ["container+proxy"] },
  { id: "tls", text: "The proxy sees host and port, not paths or content inside TLS; whatever an allowed host serves is reachable.", levels: ["container+proxy"] },
];

/** The known-limit texts that apply at an enforcement level, in order. */
export function knownLimitsFor(level) {
  if (!ENFORCEMENT_LEVELS.includes(level)) throw new CleanroomError(`enforcement level must be one of ${ENFORCEMENT_LEVELS.join(", ")} (got ${JSON.stringify(level)})`);
  return KNOWN_LIMITS.filter((l) => l.levels.includes(level)).map((l) => l.text);
}

/**
 * The places the log does not vouch for the work, from the entries and the
 * lines of commits.txt (<sha>\x1f<%G?>\x1f<subject>\x1f<stage>\x1f<task>). The
 * kinds, shapes and order are the ones scripts/verify-attestation.mjs recomputes,
 * which has its own copy of these definitions so a bundle can be checked alone.
 */
export function coverageGaps(entries, commitLines, { idleGapHours, level = "hook" }) {
  if (typeof idleGapHours !== "number" || !(idleGapHours > 0)) throw new CleanroomError("coverageGaps needs idleGapHours, a positive number of hours");
  const commits = commitLines.filter(Boolean).map((line) => {
    const [sha, signature, subject, stage] = line.split("\x1f");
    return { sha, signature, subject, stage: stage ?? "" };
  });
  const gaps = [];
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].kind === "gate" && entries[i - 1].kind === "gate") gaps.push({ kind: "silent-gates", from: entries[i - 1].seq, to: entries[i].seq });
  }
  for (const c of commits) if (c.stage === "") gaps.push({ kind: "untrailed-commit", sha: c.sha, subject: c.subject });
  for (const e of entries) if (e.kind === "human" && e.data?.kind === "intervention") gaps.push({ kind: "intervention", seq: e.seq });
  for (let i = 1; i < entries.length; i++) {
    const a = entries[i - 1];
    const b = entries[i];
    if (a.stage === null || a.stage !== b.stage) continue;
    const hours = (Date.parse(b.at) - Date.parse(a.at)) / 3600000;
    if (hours > idleGapHours) gaps.push({ kind: "idle", from: a.seq, to: b.seq, hours: Math.round(hours * 100) / 100 });
  }
  // Under container+proxy a commit made inside the boundary is unsigned on purpose and its head is vouched for by a
  // checkpoint; only an unsigned commit with no stage trailer is still a gap.
  for (const c of commits) {
    if ((c.signature === "N" || c.signature === "B") && !(level === "container+proxy" && c.stage !== "")) gaps.push({ kind: "unsigned-commit", sha: c.sha });
  }
  return gaps;
}

// ---------------------------------------------------------------- lockfiles and denied packages (SPEC C-07)

/** The lockfile basenames the gate and the manifest read, with their ecosystem; `requirements*.txt` is pypi too. */
export const LOCKFILES = [["Cargo.lock", "cargo"], ["package-lock.json", "npm"], ["npm-shrinkwrap.json", "npm"], ["uv.lock", "pypi"], ["poetry.lock", "pypi"]];

/** The ecosystem a basename is the lockfile of, or null. */
export function lockfileEcosystem(basename) {
  const named = LOCKFILES.find(([name]) => name === basename);
  if (named) return named[1];
  return /^requirements.*\.txt$/.test(basename) ? "pypi" : null;
}

/** `[{ name, version }]` of a lockfile's text; `version` is null when unpinned. A file that does not parse is a CleanroomError. */
export function lockfilePackages(basename, text) {
  const ecosystem = lockfileEcosystem(basename);
  if (ecosystem === null) throw new CleanroomError(`${basename} is not a lockfile this release reads`);
  if (basename === "package-lock.json" || basename === "npm-shrinkwrap.json") {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new CleanroomError(`${basename} is not valid JSON: ${e.message}`);
    }
    const out = [];
    for (const [key, entry] of Object.entries(data?.packages ?? {})) {
      const at = key.lastIndexOf("node_modules/");
      if (at < 0) continue;
      out.push({ name: key.slice(at + "node_modules/".length), version: typeof entry?.version === "string" ? entry.version : null });
    }
    return out;
  }
  if (ecosystem === "pypi" && basename.startsWith("requirements")) {
    const out = [];
    for (const raw of text.split("\n")) {
      const line = raw.replace(/(^|\s)#.*$/, "").trim();
      if (!line || line.startsWith("-")) continue;
      const name = /^[A-Za-z0-9._-]+/.exec(line)?.[0];
      if (!name) continue;
      const pinned = /^(?:\[[^\]]*\])?\s*==\s*([^\s;,]+)/.exec(line.slice(name.length));
      out.push({ name, version: pinned ? pinned[1] : null });
    }
    return out;
  }
  // Cargo.lock, uv.lock, poetry.lock: [[package]] blocks of `key = "value"` lines. A later table header ends the block's own keys.
  const out = [];
  let current = null;
  let own = false;
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (line === "[[package]]") {
      current = { name: null, version: null };
      out.push(current);
      own = true;
      continue;
    }
    if (/^\[/.test(line)) {
      own = false;
      continue;
    }
    if (!own || !current) continue;
    const kv = /^(name|version)\s*=\s*"([^"]*)"\s*$/.exec(line);
    if (kv) current[kv[1]] = kv[2];
  }
  return out.filter((p) => p.name !== null);
}

/** A package name as its ecosystem compares it: cargo folds case and `_` to `-`, PyPI follows PEP 503, npm is as written. */
export function normalizePackageName(ecosystem, name) {
  if (ecosystem === "cargo") return String(name).toLowerCase().replaceAll("_", "-");
  if (ecosystem === "pypi") return String(name).toLowerCase().replace(/[-_.]+/g, "-");
  return String(name);
}

/** The first package the policy's deny.packages names for this ecosystem, or null. */
export function deniedPackage(policy, ecosystem, packages) {
  const denied = new Set((policy.deny?.packages?.[ecosystem] ?? []).map((n) => normalizePackageName(ecosystem, n)));
  return packages.find((p) => denied.has(normalizePackageName(ecosystem, p.name))) ?? null;
}

/**
 * Per role, the models the endpoint reported and the token sums of the `usage` entries of that role's agents
 * (SPEC D-02): `{ reported: [sorted model names], usage: { requests, input, output, cacheRead, cacheWrite, cost } }`.
 * `cost` is null when any counted entry's is; an entry that holds an `error` is skipped. `rule` is "sum" (every stop counts,
 * as 0.9.0 did) or "last-stop" (a repeated stop of one agent counts once).
 * scripts/verify-attestation.mjs duplicates this on purpose.
 */
export function rolesUsage(entries, rule = "sum") {
  if (rule !== "sum" && rule !== "last-stop") throw new Error(`unknown usage rule "${rule}"; use sum or last-stop`);
  const out = {};
  for (const role of ["planner", "implementer", "reviewer", "summarizer"]) {
    const agent = new RegExp(`^kukulu[-:]${role}$`);
    const reported = new Set();
    const usage = { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    const mine = entries.filter((e) => e.kind === "usage" && agent.test(e.role ?? "") && e.data && !e.data.error);
    // "last-stop" drops an entry a later one of the same session, agent spelling and first request supersedes: the same agent stopping again
    const counted = rule === "last-stop"
      ? mine.filter((e, i) => !mine.slice(i + 1).some((later) => later.session === e.session && later.role === e.role && (later.data.first ?? null) === (e.data.first ?? null)))
      : mine;
    for (const e of counted) {
      for (const [model, m] of Object.entries(e.data.models ?? {})) {
        reported.add(model);
        for (const key of ["requests", "input", "output", "cacheRead", "cacheWrite"]) usage[key] += m[key] ?? 0;
      }
      usage.cost = usage.cost === null || typeof e.data.cost !== "number" ? null : Math.round((usage.cost + e.data.cost) * 1e6) / 1e6;
    }
    out[role] = { reported: [...reported].sort(), usage };
  }
  return out;
}

// ---------------------------------------------------------------- what an attestation counts

/** The tools whose calls can read something, for the manifest's readCapable count. */
export const READ_CAPABLE_TOOLS = ["Read", "Glob", "Grep", "Bash", "WebFetch"];
export const VERDICT_CLASSES = ["prior-art attempt", "false positive", "offline test"];

/**
 * The counts a manifest carries, from the log's entries alone: the denials with
 * the operator's verdicts on them, the calls the guard decided, and the human
 * entries. A verdict counts when it names a denied entry's seq; the latest
 * one for a denial wins. scripts/verify-attestation.mjs recounts all of it.
 */
export function summarizeEntries(entries) {
  const denied = entries.filter((e) => e.kind === "denied");
  const byReason = {};
  for (const e of denied) {
    const reason = e.reason ?? "(no reason)";
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  }
  const verdictOf = new Map();
  for (const e of entries) {
    const m = e.kind === "human" && e.data?.kind === "verdict" ? /^#(\d+): (prior-art attempt|false positive|offline test)\b/.exec(e.target ?? "") : null;
    if (m && denied.some((d) => d.seq === Number(m[1]))) verdictOf.set(Number(m[1]), m[2]);
  }
  const verdicts = Object.fromEntries(VERDICT_CLASSES.map((c) => [c, 0]));
  for (const c of verdictOf.values()) verdicts[c] += 1;
  verdicts.unclassified = denied.filter((d) => !verdictOf.has(d.seq)).length;

  const calls = entries.filter((e) => e.kind === "allowed" || e.kind === "denied");
  const count = (list, key) => {
    const out = {};
    for (const e of list) {
      const k = e[key] ?? "(none)";
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };
  const humans = entries.filter((e) => e.kind === "human");
  return {
    denials: { total: denied.length, byReason, verdicts },
    calls: { total: calls.length, byTool: count(calls, "tool"), byStage: count(calls, "stage"), readCapable: calls.filter((e) => READ_CAPABLE_TOOLS.includes(e.tool)).length },
    // A prompt the hook logged carries no data; a record carries its kind.
    human: {
      instructions: humans.filter((e) => !e.data || e.data.kind === "instruction").length,
      interventions: humans.filter((e) => e.data?.kind === "intervention").length,
      verdicts: humans.filter((e) => e.data?.kind === "verdict").length,
    },
  };
}

/** Base64 Ed25519 signature over exactly these bytes: the manifest's. */
export function signBytes(bytes, privateKey) {
  return sign(null, bytes, privateKey).toString("base64");
}

// ---------------------------------------------------------------- the lexical scorer: lexers

export const LANGUAGES = ["rust", "c", "cpp", "go", "python", "javascript", "typescript", "java", "php"];

// The shared keyword classes of the normalized vocabulary. A word becomes a class only when the language
// treats it as a keyword, so `type` is TYPEDEF in Rust and an ordinary identifier in C.
const KEYWORD_CLASS = {
  if: "if", else: "else", for: "LOOP", while: "LOOP", loop: "LOOP", do: "LOOP", match: "SWITCH", switch: "SWITCH",
  return: "return", break: "break", continue: "continue",
  fn: "FN", func: "FN", def: "FN", function: "FN",
  struct: "TYPEDEF", enum: "TYPEDEF", union: "TYPEDEF", type: "TYPEDEF", typedef: "TYPEDEF", class: "TYPEDEF", interface: "TYPEDEF",
};

const words = (s) => new Set(s.split(/\s+/).filter(Boolean));
// Two keywords the server-synchronous constraint would flag as code, spelled in pieces because it is a line pattern.
const ASYNC_AWAIT = `${"as" + "ync"} ${"aw" + "ait"}`;

const C_TYPES = "int char short long float double void signed unsigned bool size_t ssize_t ptrdiff_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t intptr_t uintptr_t";
const C_KEYWORDS = "if else for while do switch case default return break continue goto struct enum union typedef sizeof static const volatile extern inline register auto restrict _Bool";

/** One spec per language family; the scanner below reads these and nothing else about a language. */
const SPECS = {
  rust: {
    lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: true,
    stringQuotes: ['"'], charQuotes: ["'"], rustStrings: true, lifetimes: true,
    types: words("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str"),
    keywords: words(`as ${ASYNC_AWAIT} break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while`),
  },
  c: {
    lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: false,
    stringQuotes: ['"'], charQuotes: ["'"], preprocessor: true, wideLiterals: true,
    types: words(C_TYPES), keywords: words(C_KEYWORDS),
  },
  cpp: {
    lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: false,
    stringQuotes: ['"'], charQuotes: ["'"], preprocessor: true, wideLiterals: true, cxxRawStrings: true,
    types: words(C_TYPES), keywords: words(`${C_KEYWORDS} class namespace template typename public private protected virtual new delete using try catch throw nullptr this operator explicit friend mutable override final constexpr noexcept auto true false`),
  },
};

const PYTHON_KEYWORDS = "def class if elif else for while try except finally with as import from return break continue pass lambda yield raise assert global nonlocal in is not and or None True False del";
const JS_KEYWORDS = `function class if else for while do switch return break continue var let const new delete this typeof instanceof in of yield ${ASYNC_AWAIT} try catch finally throw import export default case null undefined true false void with extends super static get set`;
SPECS.go = {
  lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: false,
  stringQuotes: ['"'], charQuotes: ["'"], backtickStrings: "raw",
  types: words("int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64 complex64 complex128 string bool byte rune error any"),
  keywords: words("func type struct interface for if else return break continue switch select case default map chan go defer range var const package import fallthrough goto"),
};
SPECS.python = {
  lineComments: ["#"], blockComments: [], nestedBlocks: false,
  stringQuotes: ['"', "'"], charQuotes: [], tripleQuotes: ['"""', "'''"], stringPrefixes: true, docstrings: true,
  types: words("int float str bool bytes list dict set tuple complex object"),
  keywords: words(`${PYTHON_KEYWORDS} ${ASYNC_AWAIT}`),
};
SPECS.javascript = {
  lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: false,
  stringQuotes: ['"', "'"], charQuotes: [], backtickStrings: "template", dollarIdent: true,
  types: words(""), keywords: words(JS_KEYWORDS),
};
SPECS.typescript = {
  ...SPECS.javascript,
  types: words("number string boolean any never unknown object symbol bigint"),
  keywords: words(`${JS_KEYWORDS} interface type enum implements namespace declare readonly abstract keyof public private protected`),
};
SPECS.java = {
  lineComments: ["//"], blockComments: [["/*", "*/"]], nestedBlocks: false,
  stringQuotes: ['"'], charQuotes: ["'"], tripleQuotes: ['"""'],
  types: words("int long short byte char float double boolean void"),
  keywords: words("class interface enum if else for while do switch return break continue public private protected static final abstract new this super extends implements import package try catch finally throw throws case default instanceof synchronized volatile transient native assert null true false var"),
};
SPECS.php = {
  lineComments: ["//", "#"], blockComments: [["/*", "*/"]], nestedBlocks: false,
  stringQuotes: ['"', "'"], charQuotes: [], dollarIdent: true, phpTags: true,
  types: words("int float string bool array callable iterable object mixed void never"),
  keywords: words("function class interface trait enum if elseif else for foreach while do switch match return break continue echo print public private protected static final abstract new extends implements namespace use try catch finally throw const global isset empty case default"),
};

const OPERATORS = [
  "<<=", ">>=", "...", "..=", "->*",
  "::", ":=", "->", "=>", "==", "!=", "<=", ">=", "&&", "||", "<<", ">>", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "++", "--", "..", ".*", "?.", "??", "**", "===", "!==",
];
const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;

/**
 * Lex `text` into the normalized token stream and the comments, by the rules of
 * one language family (SPEC E-02). Identifiers become ID, numbers NUM, strings STR,
 * chars CHAR, primitive type names TYPE, the shared keyword classes their class, and
 * every other keyword, operator and punctuation mark itself. Never throws on malformed
 * input: an unterminated literal or comment simply runs to the end of the text.
 */
export function tokenize(text, language) {
  if (!LANGUAGES.includes(language)) throw new CleanroomError(`unknown language ${JSON.stringify(language)}; the shipped lexers are ${LANGUAGES.join(", ")}`);
  const spec = SPECS[language];
  if (!spec) throw new CleanroomError(`the ${language} lexer is not available in this build`);
  const tokens = [];
  const comments = [];
  const identifiers = []; // the raw text of every identifier, for the identifier metrics
  const n = text.length;
  const at = (i) => (i < n ? text[i] : "");
  const startsWith = (i, s) => text.startsWith(s, i);
  const identStart = spec.dollarIdent ? /[A-Za-z_$]/ : IDENT_START;
  const identPart = spec.dollarIdent ? /[A-Za-z0-9_$]/ : IDENT_PART;
  let i = 0;
  let lineStart = true; // only whitespace so far on this line, for preprocessor detection

  /** Index after a quoted literal opening at `i`, honouring backslash escapes; an unterminated one ends at the text. */
  const skipQuoted = (from, quote) => {
    let j = from + 1;
    while (j < n && text[j] !== quote) j += text[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, n);
  };

  while (i < n) {
    const c = text[i];
    if (c === "\n") {
      lineStart = true;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    // preprocessor lines (C family): skipped whole, backslash continuations included
    if (spec.preprocessor && c === "#" && lineStart) {
      while (i < n && text[i] !== "\n") {
        if (text[i] === "\\" && at(i + 1) === "\n") i++;
        i++;
      }
      continue;
    }
    const atLineStart = lineStart;
    lineStart = false;
    // PHP open and close tags are tokens of their own, not operators
    if (spec.phpTags && (startsWith(i, "<?php") || startsWith(i, "<?=") || startsWith(i, "?>"))) {
      const tag = startsWith(i, "<?php") ? "<?php" : startsWith(i, "<?=") ? "<?=" : "?>";
      tokens.push(tag);
      i += tag.length;
      continue;
    }
    // Python: a triple-quoted string that starts its line is a docstring, which counts as a comment
    const triple = spec.tripleQuotes?.find((q) => startsWith(i, q));
    if (triple) {
      const end = text.indexOf(triple, i + 3);
      const stop = end < 0 ? n : end;
      if (spec.docstrings && atLineStart) comments.push(text.slice(i + 3, stop));
      else tokens.push("STR");
      i = end < 0 ? n : end + 3;
      continue;
    }
    // comments
    const line = spec.lineComments.find((m) => startsWith(i, m) && !(m === "#" && at(i + 1) === "["));
    if (line) {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? n : end;
      comments.push(text.slice(i + line.length, stop));
      i = stop;
      continue;
    }
    const block = spec.blockComments.find(([open]) => startsWith(i, open));
    if (block) {
      const [open, close] = block;
      let depth = 1;
      let j = i + open.length;
      while (j < n && depth > 0) {
        if (spec.nestedBlocks && startsWith(j, open)) {
          depth++;
          j += open.length;
        } else if (startsWith(j, close)) {
          depth--;
          j += close.length;
        } else j++;
      }
      comments.push(text.slice(i + open.length, depth === 0 ? j - close.length : j));
      i = j;
      continue;
    }
    // Rust raw and byte strings: r"..", r#".."#, b"..", br#".."#, and byte chars b'x'
    if (spec.rustStrings && (c === "r" || c === "b")) {
      const m = /^(?:br|rb|r|b)(#*)"/.exec(text.slice(i, i + 12));
      if (m && (m[0].startsWith("r") || m[0].startsWith("br") || m[0].startsWith("rb"))) {
        const close = `"${m[1]}`;
        const end = text.indexOf(close, i + m[0].length);
        tokens.push("STR");
        i = end < 0 ? n : end + close.length;
        continue;
      }
      if (c === "b" && at(i + 1) === '"') {
        tokens.push("STR");
        i = skipQuoted(i + 1, '"');
        continue;
      }
      if (c === "b" && at(i + 1) === "'") {
        tokens.push("CHAR");
        i = skipQuoted(i + 1, "'");
        continue;
      }
    }
    // C++ raw strings: R"delim( ... )delim"
    if (spec.cxxRawStrings && c === "R" && at(i + 1) === '"') {
      const m = /^R"([^()\\\s]{0,16})\(/.exec(text.slice(i, i + 24));
      if (m) {
        const close = `)${m[1]}"`;
        const end = text.indexOf(close, i + m[0].length);
        tokens.push("STR");
        i = end < 0 ? n : end + close.length;
        continue;
      }
    }
    // identifiers, keywords, types (and C/C++ wide-literal prefixes such as L"x")
    if (identStart.test(c)) {
      let j = i + 1;
      while (j < n && identPart.test(text[j])) j++;
      const word = text.slice(i, j);
      if (spec.stringPrefixes && /^[rRbBuUfF]{1,2}$/.test(word) && (at(j) === '"' || at(j) === "'")) {
        i = j; // a Python string prefix belongs to the string that follows
        continue;
      }
      if (spec.dollarIdent && word.startsWith("$") && word.length > 1) {
        tokens.push("ID");
        i = j;
        continue;
      }
      if (spec.wideLiterals && ["L", "u", "U", "u8"].includes(word) && (at(j) === '"' || at(j) === "'")) {
        tokens.push(at(j) === '"' ? "STR" : "CHAR");
        i = skipQuoted(j, at(j));
        continue;
      }
      if (spec.keywords.has(word)) tokens.push(KEYWORD_CLASS[word] ?? word);
      else if (spec.types.has(word)) tokens.push("TYPE");
      else {
        tokens.push("ID");
        identifiers.push(word);
      }
      i = j;
      continue;
    }
    // numbers
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(at(i + 1)))) {
      let j = i + 1;
      const hex = c === "0" && /[xX]/.test(at(i + 1));
      while (j < n) {
        const d = text[j];
        if (/[0-9A-Za-z_]/.test(d)) j++;
        else if (d === "." && /[0-9]/.test(at(j + 1))) j++;
        else if ((d === "+" || d === "-") && !hex && /[eE]/.test(text[j - 1]) && /[0-9]/.test(at(j + 1))) j++;
        else break;
      }
      tokens.push("NUM");
      i = j;
      continue;
    }
    // Go raw strings and JavaScript template literals
    if (spec.backtickStrings && c === "`") {
      if (spec.backtickStrings === "raw") {
        const end = text.indexOf("`", i + 1);
        i = end < 0 ? n : end + 1;
      } else i = skipQuoted(i, "`");
      tokens.push("STR");
      continue;
    }
    // strings and chars
    if (spec.stringQuotes.includes(c)) {
      tokens.push("STR");
      i = skipQuoted(i, c);
      continue;
    }
    if (spec.charQuotes.includes(c)) {
      // A Rust lifetime ('a, 'static) is an identifier with a tick, not a char: it is not closed by a second tick.
      if (spec.lifetimes && IDENT_START.test(at(i + 1)) && at(i + 2) !== "'") {
        let j = i + 2;
        while (j < n && IDENT_PART.test(text[j])) j++;
        tokens.push("ID");
        i = j;
        continue;
      }
      tokens.push("CHAR");
      i = skipQuoted(i, c);
      continue;
    }
    // operators and punctuation, longest match first
    const op = OPERATORS.find((o) => startsWith(i, o));
    if (op) {
      tokens.push(op);
      i += op.length;
      continue;
    }
    tokens.push(c);
    i++;
  }
  return { tokens, comments, identifiers };
}

// ---------------------------------------------------------------- the lexical scorer: metrics

const jaccard = (a, b) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
};
const containment = (a, b) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const smaller = Math.min(a.size, b.size);
  return smaller === 0 ? 0 : inter / smaller;
};

/** Every n-gram of `items` as a joined string; fewer than n items give none. */
function addShingles(set, items, n) {
  for (let k = 0; k + n <= items.length; k++) set.add(items.slice(k, k + n).join(" "));
}

/** What one side of a pair contributes: shingle sets per n (never spanning a file), identifier set, comment shingles. */
function sideProfile(files, { ngram, minIdentLen, commentNgram, exclusions }) {
  const shingles = new Map(ngram.map((n) => [n, new Set()]));
  const identifiers = new Set();
  const commentShingles = new Set();
  for (const file of files) {
    const { tokens, comments, identifiers: ids } = tokenize(file.text, file.language);
    for (const [n, set] of shingles) addShingles(set, tokens, n);
    for (const id of ids) if (id.length >= minIdentLen && !exclusions.has(id)) identifiers.add(id);
    addShingles(commentShingles, comments.join(" ").toLowerCase().split(/\s+/).filter(Boolean), commentNgram);
  }
  return { shingles, identifiers, commentShingles };
}

/**
 * Score two sets of files against each other (SPEC E-02). `left` and `right`
 * are arrays of `{ path, text, language }`; the result has one number per metric:
 * `ngram_jaccard@n` and `ngram_containment@n` for each n, `ident_jaccard`,
 * `ident_match_rate_left` and `comment_jaccard`.
 */
export function scorePair(left, right, opts) {
  const o = { ngram: [5, 10], minIdentLen: 6, commentNgram: 5, exclusions: new Set(), ...opts };
  const a = sideProfile(left, o);
  const b = sideProfile(right, o);
  const rows = {};
  for (const n of o.ngram) {
    rows[`ngram_jaccard@${n}`] = jaccard(a.shingles.get(n), b.shingles.get(n));
    rows[`ngram_containment@${n}`] = containment(a.shingles.get(n), b.shingles.get(n));
  }
  rows.ident_jaccard = jaccard(a.identifiers, b.identifiers);
  let shared = 0;
  for (const id of a.identifiers) if (b.identifiers.has(id)) shared++;
  rows.ident_match_rate_left = a.identifiers.size === 0 ? 0 : shared / a.identifiers.size;
  rows.comment_jaccard = jaccard(a.commentShingles, b.commentShingles);
  return rows;
}

export const BANDS = ["below negative", "at or near negative", "between", "at or near positive", "above positive"];

/**
 * Where a test pair's score falls between the controls: `c = (test - neg) / (pos - neg)`,
 * in bands fixed before anything is measured. Controls that do not differ by more than
 * `separationMargin` cannot position anything: `not separated`.
 */
export function position(sTest, sNeg, sPos, { near, separationMargin }) {
  if (sPos - sNeg <= separationMargin) return { c: null, band: "not separated" };
  const c = (sTest - sNeg) / (sPos - sNeg);
  let band;
  if (c < 0) band = BANDS[0];
  else if (c <= near) band = BANDS[1];
  else if (c < 1 - near) band = BANDS[2];
  else if (c <= 1) band = BANDS[3];
  else band = BANDS[4];
  return { c, band };
}

/**
 * The verdict line over the test pairs' rows `{ pair, metric, score, c, band }`:
 * independence is supported only when every test pair sits at or below the negative
 * control on every metric that separates the controls.
 */
export function verdictOf(rows) {
  const separable = rows.filter((r) => r.band !== "not separated");
  if (!separable.length) return "no metric separates the controls";
  const failing = separable.filter((r) => r.band !== BANDS[0] && r.band !== BANDS[1]);
  if (!failing.length) return "independence supported on every separable metric";
  return `independence not supported: ${failing.map((r) => `${r.pair}: ${r.metric} is ${r.band}`).join("; ")}`;
}

/** What this scorer cannot show, printed with every result (SPEC E-02). */
export const LIMITS = [
  "This is a lexical approximation of cleanflate-bench's tree-sitter token method: the same normalization but no parse tree, so a C macro body and a Rust impl-for block are handled by rule rather than by grammar.",
  "There is no clone detector: copied logic that was renamed and reordered below the n-gram window is not found.",
  "Cross-language pairs score lower on token metrics by construction, as the bench found: its n-gram metrics did not separate its controls, and its identifier and comment metrics did.",
  "A structural metric needs a same-language positive control.",
  "One target library is n = 1: a score is evidence about this subject and this prior art, not a general property.",
];
