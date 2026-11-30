#!/usr/bin/env node
// The clean-room logger: the PostToolUse and UserPromptSubmit hook (SPEC
// D-02, D-04, D-09). Like the guard it exits 0 at once, silently, in a project
// with no clean-room policy, before importing anything but node: built-ins.
// It never blocks a call: every path ends in exit 0.

import fs from "node:fs";
import path from "node:path";

const readStdin = () => {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
};

const parseInput = (raw) => {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

/** The policy path docs/kukulu.json names, else the default; an unreadable config means the default. */
function policyFile(root) {
  let rel = "docs/cleanroom.json";
  try {
    const named = JSON.parse(fs.readFileSync(path.join(root, "docs", "kukulu.json"), "utf8"))?.cleanroom?.policy;
    if (typeof named === "string" && named) rel = named;
  } catch {
    // no config, or not JSON: the default applies
  }
  return path.resolve(root, rel);
}

const input = parseInput(readStdin());
const root = process.env.CLAUDE_PROJECT_DIR || input?.cwd || process.cwd();
if (!fs.existsSync(policyFile(root))) {
  // General mode (SPEC B-02): a role agent's usage goes to .kukulu/metrics/usage.jsonl. Every other event, and every
  // project that is not a project of this plugin, leaves here at once; the log socket means a sandbox, where the controller owns the files.
  try {
    if ((input?.hook_event_name === "SubagentStop" || input?.hook_event_name === "Stop") && !process.env.KUKULU_LOG_SOCKET) {
      const configured = fs.existsSync(path.join(root, "docs", "kukulu.json"));
      const archived = !configured && archivedDir(root) !== null;
      if (configured || archived) {
        const record = usageFromClaudeCode(input);
        // After an archive (rule b) a role agent of the flight, or a session already in the file, still counts; no one else.
        const wanted = configured ? record.role !== null : (record.role !== null && record.role !== "controller") || knownSession(root, record.session);
        if (wanted) {
          const dir = path.join(root, ".kukulu", "metrics");
          const fresh = !fs.existsSync(dir);
          fs.mkdirSync(dir, { recursive: true });
          if (fresh) excludeMetrics(root);
          fs.appendFileSync(path.join(dir, "usage.jsonl"), `${JSON.stringify(record)}\n`);
        }
      }
    }
  } catch {
    // the hook never blocks anything
  }
  process.exit(0);
}

let cr = null;
const UNREACHABLE = "the log socket is unreachable, so this call cannot be logged; restart the session with node scripts/sandbox.mjs run";

// Inside the boundary the log lives outside it: entries go to the log socket (SPEC C-02), and the logger never
// calls appendEntry then. The client is inlined here, never shared with the guard, because gate check 3 pins
// each script by hash. It throws when the socket cannot be reached or the reply is late or an error.
async function sendToSocket(entry, timeoutMs) {
  const net = await import("node:net");
  const reply = await new Promise((resolve) => {
    let buf = "";
    const c = net.createConnection(process.env.KUKULU_LOG_SOCKET);
    const timer = setTimeout(() => { c.destroy(); resolve(null); }, timeoutMs);
    c.once("connect", () => c.write(`${JSON.stringify(entry)}\n`));
    c.on("data", (d) => {
      buf += d;
      if (!buf.includes("\n")) return;
      clearTimeout(timer);
      c.end();
      try { resolve(JSON.parse(buf.split("\n")[0])); } catch { resolve(null); }
    });
    c.once("error", () => { clearTimeout(timer); resolve(null); });
    c.once("close", () => { clearTimeout(timer); resolve(null); });
  });
  if (!reply || reply.error) throw new Error(UNREACHABLE);
}

/** Append an entry to the log, or send it to the log socket when this process runs inside the boundary. */
async function record(logPath, fields) {
  if (process.env.KUKULU_LOG_SOCKET) return sendToSocket(fields, cr.LOG_SOCKET_TIMEOUT_MS);
  return cr.appendEntry(logPath, fields);
}

/** The archive directory of a flight that has been archived (`state.archived.dir`), else null. */
function archivedDir(root) {
  try {
    const dir = JSON.parse(fs.readFileSync(path.join(root, ".kukulu", "state.json"), "utf8"))?.archived?.dir;
    return typeof dir === "string" && dir ? dir : null;
  } catch {
    return null;
  }
}

/** Whether `session` already appears in usage.jsonl: after an archive only a session of that flight may add to it. */
function knownSession(root, session) {
  if (typeof session !== "string" || !session) return false;
  try {
    return fs.readFileSync(path.join(root, ".kukulu", "metrics", "usage.jsonl"), "utf8").split("\n").some((l) => {
      try {
        return JSON.parse(l)?.session === session;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/**
 * Stage and round from `.kukulu/state.json`, as the usage record wants them: both from the open span of the timeline
 * (its last record when that is a start), so a review that requested changes keeps its own round and not the next one's.
 * Null when no span is open or the file cannot say.
 */
function stageAndRound() {
  try {
    let st = JSON.parse(fs.readFileSync(path.join(root, ".kukulu", "state.json"), "utf8"));
    // After an archive the live state has no timeline: the flight's own is in its archive directory.
    if (!(Array.isArray(st?.timeline) && st.timeline.length) && typeof st?.archived?.dir === "string") {
      try {
        st = JSON.parse(fs.readFileSync(path.join(root, st.archived.dir, "state.json"), "utf8"));
      } catch {
        // an unreadable archive state says nothing
      }
    }
    const spans = Array.isArray(st?.timeline) ? st.timeline.filter((r) => r && (r.event === "start" || r.event === "end")) : [];
    const last = spans.at(-1);
    if (last?.event !== "start") return { stage: null, round: null };
    return { stage: typeof last.stage === "string" ? last.stage : null, round: Number.isInteger(last.round) ? last.round : null };
  } catch {
    return { stage: null, round: null };
  }
}

/**
 * Keep the clone's own exclude file naming .kukulu/metrics/, so the usage file never shows up as untracked. The file
 * is found without a process: .git is a directory, or a file whose gitdir line names a worktree directory whose
 * commondir file names the shared one. Every failure is ignored.
 */
function excludeMetrics(root) {
  try {
    const dotGit = path.join(root, ".git");
    let gitDir = dotGit;
    if (fs.statSync(dotGit).isFile()) {
      const named = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, "utf8"))?.[1]?.trim();
      if (!named) return;
      gitDir = path.resolve(root, named);
      try {
        gitDir = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, "commondir"), "utf8").trim());
      } catch {
        // not a linked worktree: the gitdir is the common one
      }
    }
    const file = path.join(gitDir, "info", "exclude");
    let text = "";
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      // no exclude file yet
    }
    if (text.split("\n").some((l) => l.trim() === ".kukulu/metrics/")) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${text && !text.endsWith("\n") ? "\n" : ""}.kukulu/metrics/\n`);
  } catch {
    // the hook never blocks anything
  }
}

/**
 * The usage record of one agent (docs/metrics.md), from its Claude Code transcript. This is the only place that
 * knows the transcript format. Each request counts once (the first line of a repeated requestId); an unreadable
 * transcript is the six-key error record, never a failure.
 */
function usageFromClaudeCode(hookInput) {
  // A Stop is the controller session's own: its role is fixed, it has no agent type, and the subagents' sidechain rows
  // in its transcript are dropped below so its record never holds their requests.
  const controller = hookInput.hook_event_name === "Stop";
  const type = !controller && typeof hookInput.agent_type === "string" ? hookInput.agent_type : null;
  const head = {
    v: 1,
    harness: "claude-code",
    session: typeof hookInput.session_id === "string" && hookInput.session_id ? hookInput.session_id : null,
    agent: type && type.length ? type : null,
    role: controller ? "controller" : (type?.match(/^kukulu[-:](planner|implementer|reviewer|summarizer)$/)?.[1] ?? null),
  };
  const file = controller ? hookInput.transcript_path : hookInput.agent_transcript_path || hookInput.transcript_path;
  try {
    const rows = [];
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line);
        if (row && typeof row === "object" && !Array.isArray(row) && !(controller && row.isSidechain === true)) rows.push(row);
      } catch {
        continue;
      }
    }
    const n = (v) => (typeof v === "number" ? v : 0);
    const time = (row) => Date.parse(row.timestamp);
    const conv = rows.filter((r) => (r.type === "user" || r.type === "assistant") && typeof r.timestamp === "string" && !Number.isNaN(time(r)));
    // One pass over the conversation, so each request below looks both up instead of scanning (linear, not quadratic).
    const position = new Map(conv.map((r, i) => [r, i]));
    const lastOfRequest = new Map();
    for (const r of conv) if (typeof r.requestId === "string") lastOfRequest.set(r.requestId, r);
    const seen = new Set();
    const models = {};
    const stamps = [];
    let cost = 0;
    let costed = true;
    let counted = 0;
    let active = 0;
    let timed = false;
    for (const row of rows) {
      const usage = row.message?.usage;
      if (row.type !== "assistant" || !usage || typeof usage !== "object") continue;
      if (typeof row.requestId === "string") {
        if (seen.has(row.requestId)) continue;
        seen.add(row.requestId);
      }
      const m = (models[row.message.model ?? "unknown"] ??= { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
      m.requests += 1;
      m.input += n(usage.input_tokens);
      m.output += n(usage.output_tokens);
      m.cacheRead += n(usage.cache_read_input_tokens);
      m.cacheWrite += n(usage.cache_creation_input_tokens);
      if (typeof row.timestamp === "string") stamps.push(row.timestamp);
      if (typeof row.costUSD === "number") cost += row.costUSD;
      else costed = false;
      counted += 1;
      const at = position.get(row) ?? -1;
      if (at > 0) {
        const lastRow = (typeof row.requestId === "string" ? lastOfRequest.get(row.requestId) : null) ?? row;
        active += Math.max(0, time(lastRow) - time(conv[at - 1]));
        timed = true;
      }
    }
    if (!counted) throw new Error("the transcript has no assistant line with usage");
    const items = (row) => (Array.isArray(row.message?.content) ? row.message.content : []);
    // Tool waits: a call runs from its row's timestamp to the first later row that answers it. A call with no answer, or
    // a row with no parseable timestamp, is skipped. Overlapping calls count once in toolMs; longestToolMs is the longest
    // single call. The wait includes any time the harness spent asking for permission; the transcript cannot say.
    const pending = new Map();
    const spans = [];
    for (const row of rows) {
      const at = time(row);
      for (const item of items(row)) {
        if (item?.type === "tool_use" && typeof item.id === "string" && !Number.isNaN(at)) pending.set(item.id, at);
        else if (item?.type === "tool_result" && pending.has(item.tool_use_id)) {
          if (!Number.isNaN(at)) spans.push([pending.get(item.tool_use_id), at]);
          pending.delete(item.tool_use_id);
        }
      }
    }
    spans.sort((a, b) => a[0] - b[0]);
    let toolMs = 0;
    let reach = -Infinity;
    for (const [from, to] of spans) {
      toolMs += Math.max(0, to - Math.max(from, reach));
      reach = Math.max(reach, to);
    }
    stamps.sort();
    return {
      ...head,
      ...stageAndRound(),
      models,
      first: stamps[0] ?? null,
      last: stamps.at(-1) ?? null,
      activeMs: timed ? Math.round(active) : null,
      toolMs: spans.length ? Math.round(toolMs) : null,
      longestToolMs: spans.length ? Math.round(Math.max(...spans.map(([from, to]) => Math.max(0, to - from)))) : null,
      toolCalls: rows.reduce((t, r) => t + items(r).filter((i) => i?.type === "tool_use").length, 0),
      toolErrors: rows.reduce((t, r) => t + items(r).filter((i) => i?.type === "tool_result" && i.is_error === true).length, 0),
      apiErrors: rows.filter((r) => r.isApiErrorMessage === true).length,
      cost: costed ? Math.round(cost * 1e6) / 1e6 : null,
    };
  } catch (e) {
    return { ...head, error: String(e instanceof Error ? e.message : e).split("\n")[0] };
  }
}

try {
  cr = await import("../mcp/cleanroom.mjs");
  if (!input) throw new Error("the hook input is empty or not a JSON object");
  const logPath = cr.logPathFor(root, process.env);
  const ctx = cr.projectContext(root);
  if (cr.loggingActive(ctx, logPath) && input.hook_event_name === "PostToolUse") {
    await record(logPath, { kind: "allowed", decision: "allowed", reason: null, ...cr.entryFields(input, ctx) });
  }
  if (cr.loggingActive(ctx, logPath) && input.hook_event_name === "UserPromptSubmit") {
    const fields = cr.entryFields(input, ctx);
    await record(logPath, {
      kind: "human",
      role: "operator",
      task: fields.task,
      model: fields.model,
      session: fields.session,
      tool: null,
      decision: null,
      target: cr.truncateTarget(String(input.prompt ?? "")),
    });
  }
  if (cr.loggingActive(ctx, logPath) && input.hook_event_name === "SubagentStop") {
    await record(logPath, { kind: "usage", ...cr.entryFields(input, ctx), tool: null, decision: null, target: null, data: usageFromClaudeCode(input) });
  }
  if (cr.loggingActive(ctx, logPath) && input.hook_event_name === "Stop") {
    // The controller's cumulative record; its entry role is "session", so no per-role recount counts it.
    await record(logPath, { kind: "usage", ...cr.entryFields(input, ctx), tool: null, decision: null, target: null, data: usageFromClaudeCode(input) });
  }
  // Any other event is not ours.
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  if (process.env.KUKULU_LOG_SOCKET) {
    // Under the socket the call must not go unlogged: fail closed, with the reason on stderr.
    process.stderr.write(`kukulu clean-room logger: ${message === UNREACHABLE ? UNREACHABLE : `${UNREACHABLE} (${message})`}\n`);
    process.exit(1);
  }
  try {
    if (!cr) throw new Error(message);
    const logPath = cr.logPathFor(root, process.env);
    if (cr.loggingActive(cr.projectContext(root), logPath)) cr.appendEntry(logPath, { kind: "allowed", tool: "unknown", decision: null, reason: `logger-error: ${message}` });
  } catch (inner) {
    process.stderr.write(`kukulu clean-room logger: could not log (${message}); ${inner instanceof Error ? inner.message : String(inner)}\n`);
  }
}
process.exit(0);
