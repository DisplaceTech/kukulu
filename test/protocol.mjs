// MCP wire protocol: handshake, tool discovery, framing, and error mapping.
// The server speaks newline-delimited JSON-RPC 2.0 by hand, so the framing is
// worth testing as carefully as the tools it carries.

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { finish, ok, eq, like, mkRepo, startServer, plannedRepo, setState, readFile, git } from "./harness.mjs";

const EXPECTED_TOOLS = [
  "kukulu_status",
  "kukulu_next",
  "kukulu_plan_commit",
  "kukulu_run_start",
  "kukulu_task_next",
  "kukulu_task_done",
  "kukulu_task_block",
  "kukulu_task_reopen",
  "kukulu_verify",
  "kukulu_stream_finish",
  "kukulu_run_finish",
  "kukulu_run_halt",
  "kukulu_run_resume",
  "kukulu_flight_options",
  "kukulu_cleanroom_record",
  "kukulu_feedback_log",
  "kukulu_mutate",
  "kukulu_review_submit",
  "kukulu_summary_commit",
  "kukulu_similarity",
  "kukulu_attest",
  "kukulu_flight_archive",
  "kukulu_pr_finalize",
  "kukulu_release",
  "kukulu_agents_sync",
  "kukulu_config_show",
  "kukulu_metrics",
];

const repo = mkRepo();
const s = startServer(repo);

// -------------------------------------------------------------- handshake

const init = await s.rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "protocol-suite", version: "0" },
});
eq(init.jsonrpc, "2.0", "initialize reply is JSON-RPC 2.0");
eq(init.result.serverInfo.name, "kukulu", "serverInfo.name is kukulu");
like(init.result.serverInfo.version, /^\d+\.\d+\.\d+$/, "serverInfo.version is semver");
eq(init.result.protocolVersion, "2025-06-18", "initialize echoes the client's protocol version");
ok(init.result.capabilities && init.result.capabilities.tools, "server advertises the tools capability");

const initDefault = await s.rpc("initialize", { capabilities: {} });
eq(initDefault.result.protocolVersion, "2025-06-18", "initialize falls back to a default protocol version");

eq(Object.keys((await s.rpc("ping", {})).result).length, 0, "ping returns an empty result");

// -------------------------------------------------------------- notifications

const before = s.messages.length;
s.notify("notifications/initialized", {});
s.notify("notifications/cancelled", { requestId: 1 });
await s.settle();
eq(s.messages.length, before, "notifications draw no reply");

// -------------------------------------------------------------- tools/list

const list = (await s.rpc("tools/list", {})).result.tools;
eq(list.length, EXPECTED_TOOLS.length, `tools/list exposes ${EXPECTED_TOOLS.length} tools`);
eq(list.map((t) => t.name).join(","), EXPECTED_TOOLS.join(","), "tools are listed in pipeline order");

let schemasOk = true;
let describedOk = true;
let leakedOk = true;
for (const t of list) {
  if (t.inputSchema?.type !== "object" || t.inputSchema.additionalProperties !== false) schemasOk = false;
  if (!t.description || t.description.length < 40) describedOk = false;
  if ("fn" in t) leakedOk = false;
}
ok(schemasOk, "every tool has a closed object input schema");
ok(describedOk, "every tool carries a description the model can act on");
ok(leakedOk, "tools/list does not leak the server-side handler");

const byName = Object.fromEntries(list.map((t) => [t.name, t]));
like(byName.kukulu_next.description, /runner probe[\s\S]*halt[\s\S]*docs\/METRICS\.json/, "kukulu_next's description names the activation probe, the runner halt and docs/METRICS.json");
ok(!/Writes only/.test(byName.kukulu_next.description), "...and no longer says it writes only the timeline");
ok(/activateSeconds[^.;]*per runner/.test(byName.kukulu_status.description) && !/last runner activation/.test(byName.kukulu_status.description), "kukulu_status's description says activateSeconds is a per-runner total, not the last wait");
ok(/partition is invalid, it also writes a record/.test(byName.kukulu_next.description), "kukulu_next's description gives the wave record a verb");
ok(!readFileSync(new URL("../docs/mcp-tools.md", import.meta.url), "utf8").includes("writes only the stage timeline"), "docs/mcp-tools.md's overview no longer says kukulu_next writes only the stage timeline");
like(byName.kukulu_status.description, /counters[\s\S]*harness[\s\S]*activateSeconds/, "kukulu_status's description names counters, harness and activateSeconds");
like(byName.kukulu_pr_finalize.description, /chore: flight metrics/, "kukulu_pr_finalize's description names the chore: flight metrics commit");
eq(JSON.stringify(byName.kukulu_mutate.inputSchema.properties.filter.type), JSON.stringify(["string", "array"]), "kukulu_mutate's filter takes a string or a list");
eq(byName.kukulu_status.inputSchema.required, undefined, "read-only tools take no required arguments");
eq(byName.kukulu_task_done.inputSchema.required.join(","), "id,log", "task_done requires id and log");
eq(byName.kukulu_task_block.inputSchema.required.join(","), "id,reason", "task_block requires id and reason");
eq(byName.kukulu_review_submit.inputSchema.required.join(","), "verdict", "review_submit requires a verdict");
like(byName.kukulu_flight_options.inputSchema.properties.maxRoundsHard.description, /^a review numbered above this that requests changes halts the flight; an approving review ends it$/, "flight_options describes maxRoundsHard as halting only a review that requests changes");
eq(
  byName.kukulu_review_submit.inputSchema.properties.verdict.enum.join("|"),
  "APPROVED|CHANGES REQUESTED",
  "review_submit constrains the verdict to the two legal values",
);
eq(
  byName.kukulu_review_submit.inputSchema.properties.tasks.items.required.join(","),
  "title,goal,files,tests,source",
  "fix tasks require title, goal, files, tests and source",
);

// -------------------------------------------------------------- error mapping

const unknownTool = await s.rpc("tools/call", { name: "kukulu_nope", arguments: {} });
eq(unknownTool.error.code, -32602, "unknown tool is an invalid-params error");
like(unknownTool.error.message, /kukulu_nope/, "unknown tool error names the tool");

const unknownMethod = await s.rpc("resources/list", {});
eq(unknownMethod.error.code, -32601, "unknown method is a method-not-found error");

// A tool that throws a ToolError is a *result* with isError, not a transport
// error: the model is supposed to read the message and correct itself.
const toolFailure = await s.rpc("tools/call", { name: "kukulu_task_next", arguments: {} });
ok(!toolFailure.error, "a failing tool is not reported as a transport error");
eq(toolFailure.result.isError, true, "a failing tool sets isError on the result");
like(toolFailure.result.content[0].text, /PROGRESS\.md/, "the tool error explains what is missing");
ok(toolFailure.result.structuredContent === undefined, "an ordinary refusal carries no structuredContent");

const planFailure = await s.rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} });
eq(planFailure.result.isError, true, "plan_commit with no plan is a refusal");
ok(Array.isArray(planFailure.result.structuredContent?.problems), "...carrying structuredContent.problems as an array");
ok(!/\bat \S+:\d+:\d+/.test(toolFailure.result.content[0].text), "an expected tool error carries no stack trace");

// -------------------------------------------------------------- framing

const badLine = await new Promise((resolve) => {
  const seen = s.messages.length;
  s.raw("{not json}\n");
  const iv = setInterval(() => {
    if (s.messages.length > seen) {
      clearInterval(iv);
      resolve(s.messages[seen]);
    }
  }, 10);
});
eq(badLine.error.code, -32700, "a malformed line is a parse error");
eq(badLine.id, null, "a parse error replies with a null id");

s.raw("\n   \n");
await s.settle();
ok(true, "blank lines are ignored");

// Two requests in one write, and one request split across two writes.
const batched = Promise.all([s.rpc("ping", {}), s.rpc("ping", {})]);
ok((await batched).every((m) => m.result), "two frames in flight are both answered");

const splitId = 9001;
const splitReply = new Promise((resolve) => {
  const iv = setInterval(() => {
    const m = s.messages.find((x) => x.id === splitId);
    if (m) {
      clearInterval(iv);
      resolve(m);
    }
  }, 10);
});
s.raw('{"jsonrpc":"2.0","id":9001,"me');
await s.settle();
s.raw('thod":"ping","params":{}}\n');
ok((await splitReply).result, "a frame split across two writes is reassembled");

await s.stop();
eq(s.proc.exitCode, 0, "the server exits cleanly when stdin closes");

// -------------------------------------------------------------- the harness's name (P2-03)

{
  const repo = plannedRepo();
  const harnessOf = () => JSON.parse(readFile(repo, ".kukulu/state.json")).harness;
  /** One server process that sends `info` as clientInfo (or none), makes one timeline write, and stops. */
  const session = async (clientInfo, reopen = true) => {
    const srv = startServer(repo);
    try {
      const params = { protocolVersion: "2025-06-18", capabilities: {} };
      if (clientInfo !== undefined) params.clientInfo = clientInfo;
      const reply = await srv.rpc("initialize", params);
      if (reopen) setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
      await srv.call("kukulu_next");
      return { reply, status: await srv.call("kukulu_status") };
    } finally {
      await srv.stop();
    }
  };
  const a = await session({ name: "claude-code", version: "9.9.9" });
  eq(JSON.stringify(harnessOf()), '[{"name":"claude-code","version":"9.9.9"}]', "initialize's clientInfo reaches state.harness on the next timeline write");
  eq(JSON.stringify(a.status.harness), JSON.stringify(harnessOf()), "...and kukulu_status.harness reports it");
  await session({ name: "claude-code", version: "9.9.9" });
  eq(harnessOf().length, 1, "the same client is recorded once");
  await session({ name: "other-harness", version: "1.2.3" });
  eq(harnessOf().map((h) => `${h.name}@${h.version}`).join(","), "claude-code@9.9.9,other-harness@1.2.3", "a second client is appended in first-seen order");
  await session({ name: "no-version" });
  eq(harnessOf().at(-1).version, null, "a clientInfo without a version records version null");
  await session(undefined);
  eq(JSON.stringify(harnessOf().at(-1)), '{"name":"unknown","version":null}', "a client that sends no clientInfo is recorded as unknown with version null");
  const bare = startServer(mkRepo());
  const reply = await bare.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  eq(JSON.stringify(Object.keys(reply.result).sort()) + "|" + reply.result.serverInfo.name, '["capabilities","protocolVersion","serverInfo"]|kukulu', "initialize's reply is unchanged");
  await bare.stop();
}

// -------------------------------------------------------------- a repeated call is refused (P3-04)

{
  const repo = mkRepo();
  const srv = startServer(repo);
  await srv.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
  const call = async (name, args = {}) => (await srv.rpc("tools/call", { name, arguments: args })).result;
  const TEXT = (n, tool) => `${tool} has been called ${n} times in a row with the same arguments, and repeating it changes nothing. If you are the flight controller: call kukulu_next for the next stage, or kukulu_run_halt({ reason: "<what failed>" }) if a stage failed.`;
  const answers = [];
  for (let i = 0; i < 4; i++) answers.push(Boolean((await call("kukulu_config_show")).isError));
  eq(answers.join(","), "false,false,false,false", "four identical kukulu_config_show calls answer");
  const fifth = await call("kukulu_config_show");
  eq(fifth.isError + "|" + fifth.content[0].text, `true|${TEXT(5, "kukulu_config_show")}`, "...and the fifth is refused with the text (no plan on disk: the message ends before the halt sentence)");
  eq(Boolean((await call("kukulu_config_show")).isError), true, "every call after it is refused too");
  await call("kukulu_status");
  eq(Boolean((await call("kukulu_config_show")).isError), false, "a different tool between them resets the count");
  for (let i = 0; i < 3; i++) await call("kukulu_config_show");
  eq(Boolean((await call("kukulu_config_show")).isError), true, "(setup) the count is back at five");
  for (let i = 0; i < 4; i++) await call("kukulu_config_show", { x: i });
  eq(Boolean((await call("kukulu_config_show", { x: 99 })).isError), false, "different arguments reset the count");
  await call("kukulu_status");
  for (let i = 0; i < 4; i++) await call("kukulu_agents_sync");
  eq(Boolean((await call("kukulu_config_show")).isError), false, "kukulu_agents_sync is counted separately from kukulu_config_show");
  let refusedStatus = 0;
  for (let i = 0; i < 10; i++) if ((await call("kukulu_status")).isError) refusedStatus++;
  eq(refusedStatus, 0, "kukulu_status is never refused for repetition (ten calls)");
  eq(git(repo, ["status", "--porcelain"]).includes("state.json") + "|" + existsSync(path.join(repo, ".kukulu", "metrics", "counters.json")), "false|false", "with no plan on disk nothing is written");
  await srv.stop();
}

finish();
