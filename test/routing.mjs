// Per-role model routing (v0.2.0): merging the plugin's own agents/*.md
// defaults with an optional global file, an optional named profile inside
// it, and an optional docs/kukulu.json project override, then generating
// .claude/agents/kukulu-<role>.md from the result. kukulu_config_show is
// read-only; kukulu_agents_sync is the only tool that writes.
//
// Template validation (templates/kukulu.config.example.json and
// templates/ccr/*.json) is added alongside the templates themselves, not
// here.

import fs from "node:fs";
import path from "node:path";
import { familyOf } from "../mcp/cleanroom.mjs";
import {
  finish, ok, eq, like, isError,
  ROOT, mkDir, plannedRepo, withServer, tempPlugin, mkFakeGhBin, mkBareRemote, mkFakeGpg, useFakeSigner, setState,
  readFile, writeFile, hasFile, git, writeGlobalConfig, splitFrontmatter,
} from "./harness.mjs";

const ROLES = ["planner", "implementer", "reviewer", "summarizer"];
const AGENT_FILE = (role) => `.claude/agents/kukulu-${role}.md`;

/** The plugin's own default agent file for a role: frontmatter plus body. */
const pluginAgent = (role) => splitFrontmatter(readFile(ROOT, `agents/${role}.md`));

/** A fresh directory to hold a global-config fixture, separate from any project repo. */
const cfgDir = () => mkDir("kukulu-cfg-");

// ---------------------------------------------------------------- policies.archive default (C-02)

for (const [config, want, label] of [[{}, true, "config_show reports archive true by default"], [{ policies: { archive: false } }, false, "...and false when it is set"]]) {
  const repo = plannedRepo({ config });
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_config_show")).archive, want, label);
  });
}

await withServer(plannedRepo({ config: { policies: { holdUnclassified: "yes" } } }), async ({ call }) => {
  isError(await call("kukulu_status"), /policies\.holdUnclassified must be a boolean/, "policies.holdUnclassified: \"yes\" is refused");
});

await withServer(plannedRepo({ config: {} }), async ({ call }) => {
  const cs = await call("kukulu_config_show");
  eq(cs.policies.finalize + "|" + Object.keys(cs.policies).length, "ready|10", "kukulu_config_show reports finalize ready with no policies block");
  eq(cs.policies.holdUnclassified + "|" + cs.policySources.holdUnclassified, "false|default", "kukulu_config_show reports holdUnclassified false by default");
});

// ---------------------------------------------------------------- runners (A-01)

const RUNNERS_OK = {
  spark: { endpoint: "http://spark.example:8000", locality: "local", match: ["spark/"] },
  "spark-big": { endpoint: "http://spark.example:8001", locality: "local", match: ["spark/big-"] },
};
const withRunners = async (obj, fn) => {
  const repo = plannedRepo();
  await withServer(repo, fn, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), obj) } });
};

await withRunners({ runners: RUNNERS_OK }, async ({ call }) => {
  const cfg = await call("kukulu_config_show");
  eq(cfg.roles.planner.runner, "anthropic", "opus resolves to the built-in anthropic runner");
  eq(cfg.roles.planner.endpoint, "https://api.anthropic.com", "...with the Anthropic endpoint");
  eq(cfg.roles.planner.locality, "remote", "...and locality remote");
  eq(cfg.roles.planner.source.runner, "builtin", "...from the builtin source");
  ok(cfg.runners.spark && cfg.runners["spark-big"], "config_show returns the validated runners");
});
await withRunners({ runners: RUNNERS_OK, roles: { planner: { model: "claude-opus-5-5" } } }, async ({ call }) => {
  eq((await call("kukulu_config_show")).roles.planner.runner, "anthropic", "a claude-* id resolves to the built-in runner");
});
await withRunners({ runners: RUNNERS_OK, roles: { implementer: { model: "spark/big-nemotron" }, reviewer: { model: "spark/small" }, summarizer: { model: "other/x" } } }, async ({ call }) => {
  const cfg = await call("kukulu_config_show");
  eq(cfg.roles.implementer.runner, "spark-big", "the longest match prefix wins");
  eq(cfg.roles.implementer.endpoint, "http://spark.example:8001", "config_show reports each role's runner endpoint");
  eq(cfg.roles.implementer.source.runner, "global", "config_show reports each role's runner with its source");
  eq(cfg.roles.reviewer.runner, "spark", "a shorter prefix still matches its own models");
  eq(cfg.roles.reviewer.locality, "local", "...with the runner's locality");
  eq(cfg.roles.summarizer.runner, null, "an unmatched model resolves to runner null");
  eq(cfg.roles.summarizer.locality, "unknown", "...with locality unknown");
  eq(cfg.roles.summarizer.source.runner, "none", "...and source none");
  const rows = cfg.table.split("\n");
  eq(rows[0], "| role | agent | model | runner | served | activate | effort | source |", "the routing table has runner, served and activate columns");
  like(rows[3], /\| spark-big \|/, "...naming the runner in a row");
  like(rows[5], /\| other\/x \| – \|/, "...and – for an unmatched model");
});

const D = "sha256:" + "a".repeat(64);
for (const [runners, re, label] of [
  [{ "Bad_Name": { match: ["x/"] } }, /runners\.Bad_Name is not a runner name \(lowercase letters, digits and -, at most 40 characters\)/, "a bad runner name refuses"],
  [{ anthropic: { match: ["x/"] } }, /runners\.anthropic is reserved for the built-in Anthropic runner/, "the reserved name anthropic refuses"],
  [{ a: { colour: 1 } }, /runners\.a has an unknown key 'colour'/, "an unknown runner key refuses"],
  [{ a: { endpoint: "http://h:1/v1" } }, /runners\.a\.endpoint must be http\(s\):\/\/host\[:port\] with no path, query or credentials \(got "http:\/\/h:1\/v1"\)/, "an endpoint with a path refuses"],
  [{ a: { endpoint: "http://u:p@h:1" } }, /runners\.a\.endpoint must be http\(s\)/, "an endpoint with credentials refuses"],
  [{ a: { locality: "near" } }, /runners\.a\.locality must be "local" or "remote"/, "a bad locality refuses"],
  [{ a: { match: [] } }, /runners\.a\.match must be a non-empty array of model-string prefixes/, "an empty match list refuses"],
  [{ a: { match: ["x/"] }, b: { match: ["x/"] } }, /runners\.a\.match and .*runners\.b\.match both name the prefix "x\/"; a prefix may belong to one runner/, "a duplicate match prefix refuses"],
  [{ a: { identities: { "a/m": { weights: "sha256:abc" } } } }, /runners\.a\.identities\["a\/m"\]\.weights must be sha256:<64 hex>/, "a bad identity digest refuses"],
  [{ a: { identities: { "a/m": { weights: D, image: "nope" } } } }, /identities\["a\/m"\]\.image must be sha256:<64 hex>/, "a bad image digest refuses"],
  [[], /runners must be an object/, "a non-object runners refuses"],
]) {
  await withRunners({ runners }, async ({ call }) => {
    isError(await call("kukulu_config_show"), re, label);
  });
}

// ---------------------------------------------------------------- activation keys and the served id (P1-02)

{
  const limit = JSON.parse(fs.readFileSync(path.join(ROOT, ".mcp.json"), "utf8")).mcpServers.kukulu.timeout;
  const A = (extra) => ({ a: { endpoint: "http://h:1", locality: "local", match: ["x/"], ...extra } });
  for (const [runners, re, label] of [
    [A({ activate: "hot" }), /runners\.a\.activate must be "none", "warm" or "shape"$/, "activate \"hot\" is refused with the three legal values"],
    [{ a: { match: ["x/"], activate: "shape" } }, /runners\.a\.activate is "shape" but the runner has no endpoint to send the request to; add endpoint, or set activate to "none"/, "activate shape without an endpoint is refused"],
    [A({ activateTimeoutMs: 999 }), /runners\.a\.activateTimeoutMs must be an integer of at least 1000/, "activateTimeoutMs 999 is refused"],
    [A({ activateTimeoutMs: 1000.5 }), /runners\.a\.activateTimeoutMs must be an integer of at least 1000/, "activateTimeoutMs 1000.5 is refused"],
    [A({ activateTimeoutMs: limit }), new RegExp(`runners\\.a\\.activateTimeoutMs \\(${limit} ms\\) is at or above the MCP timeout \\(${limit} ms from \\.mcp\\.json\\); the client would abort kukulu_next first\\. Lower it, or raise the timeout`), "activateTimeoutMs at the MCP timeout is refused"],
    [A({ servedAs: ["x"] }), /runners\.a\.servedAs must map a model string to a non-empty string/, "servedAs as an array is refused"],
    [A({ servedAs: { "x/m": "" } }), /runners\.a\.servedAs must map a model string to a non-empty string/, "servedAs with an empty value is refused"],
    [A({ tokenEnv: "spark-token" }), /runners\.a\.tokenEnv must be an environment variable name such as SPARK_TOKEN/, "tokenEnv 'spark-token' is refused"],
    [{ a: { match: ["x/"], activate: "warm" } }, /runners\.a\.activate is "warm" but the runner has no endpoint to send the request to; add endpoint, or set activate to "none"/, "activate warm without an endpoint is refused"],
    [{ anthropic: { activate: "warm", endpoint: "http://h:1" } }, /runners\.anthropic is reserved for the built-in Anthropic runner/, "the four keys on a runner named anthropic are refused as reserved"],
  ]) {
    await withRunners({ runners }, async ({ call }) => {
      isError(await call("kukulu_config_show"), re, label);
    });
  }
  {
    // the default timeout is itself checked against the limit for a shape runner, as for a warm one
    const plugin = tempPlugin();
    fs.writeFileSync(path.join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: { kukulu: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs"], timeout: 1500000 } } }));
    await withServer(plannedRepo(), async ({ call }) => {
      isError(await call("kukulu_config_show"), /runners\.a\.activateTimeoutMs \(\d+ ms\) is at or above the MCP timeout \(1500000 ms from \.mcp\.json\)/, "activate shape with the default timeout at the MCP limit is refused");
    }, { server: path.join(plugin, "mcp", "server.mjs"), env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { runners: A({ activate: "shape" }) }) } });
  }
  await withRunners({ runners: { ...RUNNERS_OK, ...A({ activate: "shape" }) }, roles: { implementer: { model: "x/m" } } }, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.roles.implementer.activate, "shape", "a shape runner shows activate shape in config_show");
    like(cfg.table ?? JSON.stringify(cfg), /\| x\/m \| a \| m \| shape \|/, "...and in the routing table");
  });
  await withRunners({ runners: A({ activateTimeoutMs: limit - 1 }) }, async ({ call }) => {
    ok(!(await call("kukulu_config_show")).error, "an activateTimeoutMs one below the MCP timeout is accepted");
  });
  const roles = { implementer: { model: "spark/qwen38-27b" }, reviewer: { model: "spark/big-one" }, summarizer: { model: "x/x" } };
  await withRunners({ runners: { ...RUNNERS_OK, ...A({ servedAs: { "x/x": "custom-id" }, tokenEnv: "SPARK_TOKEN", activate: "warm" }) }, roles }, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.roles.implementer.served, "qwen38-27b", "the default strips the longest matching prefix");
    eq(cfg.roles.reviewer.served, "one", "...the longer of two prefixes wins (spark/big- over spark/)");
    eq(cfg.roles.summarizer.served, "custom-id", "servedAs overrides the strip");
    eq(cfg.roles.summarizer.activate + "|" + cfg.roles.implementer.activate, "warm|none", "activate is carried per role, none by default");
    eq(cfg.roles.implementer.activateTimeoutMs, 1800000, "activateTimeoutMs defaults to thirty minutes");
    eq(cfg.roles.planner.served + "|" + cfg.roles.planner.activate + "|" + cfg.roles.planner.activateTimeoutMs, "null|none|null", "an anthropic role has served null and activate none");
    const rows = cfg.table.split("\n");
    like(rows[3], /\| spark \| qwen38-27b \| none \|/, "the routing table shows the served id and activate");
    like(rows[2], /\| anthropic \| – \| – \|/, "...and – for both on an anthropic role");
    ok(cfg.runners.a.tokenEnv === "SPARK_TOKEN" && cfg.runners.a.activate === "warm" && cfg.runners.a.servedAs["x/x"] === "custom-id", "kukulu_config_show echoes the new runner keys");
  });
  await withRunners({ runners: { s: { endpoint: "http://h:1", locality: "local", match: ["spark/qwen"] } }, roles: { implementer: { model: "spark/qwen" } } }, async ({ call }) => {
    isError(await call("kukulu_config_show"), /runners\.s\.match entry 'spark\/qwen' equals the model string 'spark\/qwen', so no model id is left to ask the runner for; add a servedAs entry/, "a match prefix equal to the model string is refused");
  });
  await withRunners({ runners: { s: { endpoint: "http://h:1", locality: "local", match: ["spark/qwen"], servedAs: { "spark/qwen": "qwen" } } }, roles: { implementer: { model: "spark/qwen" } } }, async ({ call }) => {
    eq((await call("kukulu_config_show")).roles.implementer.served, "qwen", "a servedAs entry rescues a prefix equal to the model");
  });
}

// ---------------------------------------------------------------- prTitle validation (C-01)

for (const [value, got, label] of [
  [42, "42", "a number"],
  ["", '""', "an empty string"],
  ["x".repeat(121), "121 characters", "121 characters"],
  ["a\nb", "a newline", "a newline"],
]) {
  const repo = plannedRepo({ config: { prTitle: value } });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), new RegExp(`docs/kukulu\\.json prTitle must be 1 to 120 characters on one line; got ${got}$`), `prTitle: ${label} is refused`);
  });
}
{
  const repo = plannedRepo({ config: { prTitle: "x".repeat(120) } });
  await withServer(repo, async ({ call }) => {
    ok(!(await call("kukulu_status")).error, "a 120-character prTitle is accepted");
  });
}

{
  const repo = plannedRepo({ config: { prTitle: "\u{1F600}".repeat(61) } });
  await withServer(repo, async ({ call }) => {
    ok(!(await call("kukulu_status")).error, "a prTitle of 61 astral characters is accepted, counted in code points");
  });
}

// ---------------------------------------------------------------- defaults, no global file

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.globalConfig, "none", "no global config file is present");
    eq(cfg.profile, null, "no profile is selected");
    eq(cfg.projectOverride, false, "the project's kukulu.json carries no roles or permissionMode");
    eq(cfg.permissionMode, "acceptEdits", "the default permission mode is acceptEdits");
    eq(cfg.permissionModeSource, "default", "...with source default");
    eq(cfg.agentsGenerated.join(","), "", "nothing has been generated yet");
    eq(cfg.agentsStale.join(","), "", "nothing to be stale, either");
    for (const role of ROLES) {
      const { frontmatter: fm } = pluginAgent(role);
      eq(cfg.roles[role].model, fm.model, `${role}'s default model matches the plugin agent`);
      eq(cfg.roles[role].effort, fm.effort, `${role}'s default effort matches the plugin agent`);
      eq(cfg.roles[role].source.model, "default", `${role}'s model source is default`);
      eq(cfg.roles[role].source.effort, "default", `${role}'s effort source is default`);
      eq(cfg.roles[role].agent, `kukulu-${role}`, `${role}'s reported agent name is kukulu-${role}`);
    }
  });
}

// plugin defaults: opus for planner, reviewer and summarizer, sonnet for the implementer
{
  const want = { planner: ["opus", "high"], implementer: ["sonnet", "medium"], reviewer: ["opus", "high"], summarizer: ["opus", "medium"] };
  for (const role of ROLES) {
    const { frontmatter: fm } = pluginAgent(role);
    eq(fm.model, want[role][0], `plugin defaults: ${role} model is ${want[role][0]}`);
    eq(fm.effort, want[role][1], `plugin defaults: ${role} effort is ${want[role][1]}`);
  }
}

// ---------------------------------------------------------------- sync writes four files

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.changed.join(","), ROLES.join(","), "sync writes all four roles the first time");
    eq(r.unchanged.join(","), "", "nothing is unchanged yet");
    eq(r.exclude, "added", "the exclude pattern is added");
    eq(r.dir, ".claude/agents", "the reported directory is relative to the project");
    eq(git(repo, ["status", "--porcelain"]), "", "the generated files are excluded, so the tree stays clean");

    const exclude = readFile(repo, ".git/info/exclude");
    ok(exclude.includes(".claude/agents/kukulu-*.md"), "the pattern is present in .git/info/exclude");
    eq((exclude.match(/kukulu-\*\.md/g) || []).length, 1, "the pattern appears exactly once");

    const comment = "<!-- generated by kukulu_agents_sync; edit config, not this file -->\n\n";
    for (const role of ROLES) {
      ok(hasFile(repo, AGENT_FILE(role)), `${AGENT_FILE(role)} exists`);
      const text = readFile(repo, AGENT_FILE(role));
      const { frontmatter: fm, body } = splitFrontmatter(text);
      const plugin = pluginAgent(role);
      eq(fm.name, `kukulu-${role}`, `${role}'s generated name`);
      eq(fm.description, plugin.frontmatter.description, `${role}'s description is copied verbatim`);
      eq(fm.model, plugin.frontmatter.model, `${role}'s model matches the plugin default`);
      eq(fm.effort, plugin.frontmatter.effort, `${role}'s effort matches the plugin default`);
      eq(fm.permissionMode, "acceptEdits", `${role}'s permissionMode defaults to acceptEdits`);
      eq((fm.skills || []).join(","), (plugin.frontmatter.skills || []).join(","), `${role}'s skills match the plugin default`);
      eq(fm.tools, plugin.frontmatter.tools, `${role}'s tools: list matches the plugin default exactly`);
      eq(fm.color, plugin.frontmatter.color, `${role}'s color matches the plugin default`);
      ok(body.startsWith(comment), `${role}'s body starts with the generated-by comment`);
      const expectedRest = plugin.body.replace(/^\n+/, "").replace(/\s+$/, "") + "\n";
      eq(body.slice(comment.length), expectedRest, `${role}'s body is otherwise the plugin agent's body, trimmed`);
      ok(text.endsWith("\n") && !text.endsWith("\n\n"), `${role}'s generated file ends with exactly one newline`);
    }
  });
}

// ---------------------------------------------------------------- the agent file names the served id (P2-05)

{
  const modelOf = (repo, role) => splitFrontmatter(readFile(repo, AGENT_FILE(role))).frontmatter.model;
  const roles = {
    planner: { model: "opus" },
    implementer: { model: "spark/qwen38-27b" },
    reviewer: { model: "spark/big-one" },
    summarizer: { model: "nobody/knows" },
  };
  const runners = { spark: { ...RUNNERS_OK.spark, servedAs: { "spark/qwen38-27b": "spark/qwen38-27b" } }, "spark-big": { ...RUNNERS_OK["spark-big"], servedAs: { "spark/big-one": "custom-big" } } };
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_agents_sync");
    eq(modelOf(repo, "reviewer"), "custom-big", "a servedAs entry is what the file names");
    eq(modelOf(repo, "implementer"), "spark/qwen38-27b", "a servedAs entry mapping the model string to itself keeps the string");
    eq(modelOf(repo, "planner"), "opus", "an Anthropic alias is unchanged");
    eq(modelOf(repo, "summarizer"), "nobody/knows", "a model no runner matches is unchanged");
    const n = await call("kukulu_next");
    eq(n.model, "spark/qwen38-27b", "kukulu_next's model is still the model string");
  }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { runners, roles }) } });
  const plain = plannedRepo();
  await withServer(plain, async ({ call }) => {
    await call("kukulu_agents_sync");
    eq(modelOf(plain, "implementer"), "qwen38-27b", "a role on spark/qwen38-27b with prefix spark/ renders model: qwen38-27b");
    const file = AGENT_FILE("implementer");
    writeFile(plain, file, readFile(plain, file).replace("model: qwen38-27b", "model: spark/qwen38-27b"));
    ok((await call("kukulu_config_show")).agentsStale.includes("implementer"), "an agent file written with the prefixed string is reported stale");
    const r = await call("kukulu_agents_sync");
    eq(r.changed.join(",") + "|" + modelOf(plain, "implementer"), "implementer|qwen38-27b", "...and a sync rewrites it");
  }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { runners: RUNNERS_OK, roles }) } });
}

// ---------------------------------------------------------------- session: what the session will send (P2-06)

{
  const CLEAR = { ANTHROPIC_BASE_URL: "", ANTHROPIC_DEFAULT_SONNET_MODEL: "", ANTHROPIC_DEFAULT_OPUS_MODEL: "", ANTHROPIC_DEFAULT_HAIKU_MODEL: "", ANTHROPIC_MODEL: "", ANTHROPIC_AUTH_TOKEN: "", ANTHROPIC_API_KEY: "", KUKULU_SANDBOX: "" };
  const sessionOf = async (env, tool = "kukulu_config_show", roles = {}) => {
    const repo = plannedRepo();
    let out;
    await withServer(repo, async ({ call }) => { out = await call(tool); }, { env: { ...CLEAR, ...env, KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { roles }) } });
    return out;
  };
  const MAPPED = { ANTHROPIC_DEFAULT_SONNET_MODEL: "s", ANTHROPIC_DEFAULT_OPUS_MODEL: "o", ANTHROPIC_DEFAULT_HAIKU_MODEL: "h" };

  const a = await sessionOf({ ANTHROPIC_BASE_URL: "http://user:pw@router.local:3456/v1?x=1", ...MAPPED, ANTHROPIC_MODEL: "m" });
  eq(JSON.stringify(a.session.aliases) + "|" + a.session.baseUrl + "|" + a.session.model, '{"sonnet":"s","opus":"o","haiku":"h"}|router.local:3456|m', "session reports the base URL's host and port and the three aliases");
  eq(a.session.notes.filter((n) => /not mapped/.test(n)).length, 0, "...with no alias note when all three are mapped");
  const none = await sessionOf({});
  eq(none.session.baseUrl + "|" + none.session.notes.filter((n) => /alias/.test(n)).length, "null|0", "no base URL gives baseUrl null and no alias note");
  const one = await sessionOf({ ANTHROPIC_BASE_URL: "http://router.local:3456", ANTHROPIC_DEFAULT_SONNET_MODEL: "s", ANTHROPIC_DEFAULT_HAIKU_MODEL: "h" });
  eq(one.session.notes[0], "this session sends its requests to router.local:3456, and the opus alias is not mapped (ANTHROPIC_DEFAULT_OPUS_MODEL is unset). The flight controller asks for sonnet; a runner that does not serve it ends the session at once. Set the variable to a model the runner serves", "one unmapped alias gives the one-alias line");
  const three = await sessionOf({ ANTHROPIC_BASE_URL: "http://router.local:3456" });
  eq(three.session.notes[0], "this session sends its requests to router.local:3456, and the sonnet, opus and haiku aliases are not mapped (ANTHROPIC_DEFAULT_SONNET_MODEL, ANTHROPIC_DEFAULT_OPUS_MODEL and ANTHROPIC_DEFAULT_HAIKU_MODEL are unset). The flight controller asks for sonnet; a runner that does not serve it ends the session at once. Set the variables to models the runner serves", "three unmapped aliases give one line naming all three");
  const two = await sessionOf({ ANTHROPIC_BASE_URL: "http://router.local:3456", ANTHROPIC_DEFAULT_OPUS_MODEL: "o" });
  like(two.session.notes[0], /the sonnet and haiku aliases are not mapped \(ANTHROPIC_DEFAULT_SONNET_MODEL and ANTHROPIC_DEFAULT_HAIKU_MODEL are unset\)\./, "two give the two-alias wording");
  const home = await sessionOf({ ANTHROPIC_BASE_URL: "https://api.anthropic.com" });
  eq(home.session.notes.filter((n) => /alias|anthropic runner/.test(n)).length, 0, "api.anthropic.com as the base URL gives no alias note");
  const routed = await sessionOf({ ANTHROPIC_BASE_URL: "http://router.local:3456", ...MAPPED });
  eq(routed.session.notes.join("|").includes("planner is routed to opus on the anthropic runner, but this session sends every request to router.local:3456"), true, "a role on the anthropic runner behind another base URL is noted");
  const same = await sessionOf({}, "kukulu_config_show", { implementer: { model: "x/m" }, reviewer: { model: "x/m" } });
  eq(same.session.notes.includes("the reviewer and the implementer are both x/m; general mode allows it, and a review by the implementer's own model has been seen to pass faults an independent check found"), true, "the reviewer on the implementer's model is noted");
  const differ = await sessionOf({}, "kukulu_config_show", { implementer: { model: "x/m" }, reviewer: { model: "x/n" } });
  eq(differ.session.notes.filter((n) => /both/.test(n)).length, 0, "...and not when they differ");
  const secret = await sessionOf({ ANTHROPIC_BASE_URL: "http://uuser:URLPASS-77@router.local:3456", ANTHROPIC_AUTH_TOKEN: "TOKEN-MARKER-1", ANTHROPIC_API_KEY: "KEY-MARKER-2", ...MAPPED });
  ok(!JSON.stringify(secret).match(/TOKEN-MARKER-1|KEY-MARKER-2|URLPASS-77|uuser/), "a token variable's value is never in the result");
  const sandboxed = await sessionOf({ KUKULU_SANDBOX: "kukulu-x", KUKULU_SANDBOX_ENGINE: "docker", ANTHROPIC_BASE_URL: "http://router.local:3456" });
  eq(sandboxed.session, null, "session is null with KUKULU_SANDBOX set");
  const sync = await sessionOf({ ANTHROPIC_BASE_URL: "http://router.local:3456" }, "kukulu_agents_sync");
  eq(JSON.stringify(sync.session), JSON.stringify(three.session), "kukulu_agents_sync carries the same session");
}

// ---------------------------------------------------------------- a runner's effort level (P2-07)

{
  const A = (extra) => ({ a: { endpoint: "http://h:1", locality: "local", match: ["x/"], ...extra } });
  await withRunners({ runners: A({ effort: "extreme" }) }, async ({ call }) => {
    isError(await call("kukulu_config_show"), /runners\.a\.effort must be one of low, medium, high, xhigh, max$/, "runners.a.effort \"extreme\" is refused with the five levels");
  });
  const roles = { implementer: { model: "x/m", effort: "low" }, reviewer: { model: "y/n" } };
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.roles.implementer.effort + "|" + cfg.roles.implementer.source.effort, "high|runner", "kukulu_config_show reports the role's effort and its source runner");
    eq(cfg.effortDropped.implementer, "low", "the role's own effort is still listed in effortDropped");
    like(cfg.table, /\| implementer \| kukulu-implementer \| x\/m \| a \| m \| none \| high \| model:global effort:runner \|/, "the routing table shows the runner's level with source effort:runner");
    await call("kukulu_agents_sync");
    eq(splitFrontmatter(readFile(repo, AGENT_FILE("implementer"))).frontmatter.effort, "high", "a role on a runner with effort gets effort: <level> in its agent file");
    eq(splitFrontmatter(readFile(repo, AGENT_FILE("reviewer"))).frontmatter.effort, undefined, "a runner without effort renders no effort line");
  }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { runners: { ...A({ effort: "high" }), b: { endpoint: "http://h:2", locality: "local", match: ["y/"] } }, roles }) } });
}

// ---------------------------------------------------------------- permissions in the global file (P3-01)

{
  const refused = async (obj, re, label) => {
    await withRunners(obj, async ({ call }) => {
      isError(await call("kukulu_config_show"), re, label);
    });
  };
  const gp = (cfgObj) => (p) => new RegExp(p);
  await refused({ permissions: [] }, /^global config \S+ permissions must be an object$/, "permissions that is an array is refused");
  await refused({ permissions: { moad: "x" } }, /^global config \S+ permissions has an unknown key 'moad'$/, "an unknown permissions key is refused");
  await refused({ permissions: { allow: ["Read", ""] } }, /^global config \S+ permissions\.allow must be an array of non-empty strings with no newline$/, "permissions.allow with an empty string is refused");
  await refused({ permissions: { allow: ["Read\nBash"] } }, /^global config \S+ permissions\.allow must be an array of non-empty strings with no newline$/, "...with a newline is refused");
  await refused({ permissions: { allow: "Read" } }, /permissions\.allow must be an array of non-empty strings/, "...and a string instead of an array");
  for (const mode of ["auto", "bypassPermissions"]) {
    await refused({ permissions: { mode } }, new RegExp(`^permissions\\.mode "${mode}" is not written: Claude Code does not apply it from a project's local settings\\. Start the session with --permission-mode ${mode} yourself, or choose default, acceptEdits or dontAsk$`), `permissions.mode ${mode} is refused with the text`);
  }
  await refused({ permissions: { mode: "plan" } }, /^global config \S+ permissions\.mode must be one of default, acceptEdits, dontAsk$/, "permissions.mode plan is refused");
  for (const [i, rule] of ["Bash", "Bash(*)", "Bash(:*)", "Bash(**)"].entries()) {
    await refused({ permissions: { allow: ["Read", ...Array(0), rule] } }, new RegExp(`^permissions\\.allow\\[1\\] \\("${rule.replace(/[()*]/g, "\\$&")}"\\) allows every Bash command\\. Name the commands the flight needs, for example "Bash\\(npm test \\*\\)"$`), `${rule} is refused with the text`);
  }
  await refused({ profiles: { fast: { permissions: { mode: "plan" } } } }, /^global config \S+ profiles\.fast\.permissions\.mode must be one of default, acceptEdits, dontAsk$/, "a profile's bad permissions block names the profile");

  await withRunners({ permissions: { mode: "dontAsk", allow: ["Bash(npm test *)"] } }, async ({ call }) => {
    const p = (await call("kukulu_config_show")).permissions;
    eq(JSON.stringify(p), '{"mode":"dontAsk","allow":["Bash(npm test *)"],"source":{"mode":"global","allow":"global"}}', "kukulu_config_show reports the global mode and allow list with source global");
  });
  await withRunners({ permissions: { mode: "dontAsk", allow: ["Bash(npm test *)"] }, profile: "fast", profiles: { fast: { permissions: { allow: ["Bash(make *)"] } } } }, async ({ call }) => {
    const p = (await call("kukulu_config_show")).permissions;
    eq(JSON.stringify(p), '{"mode":"dontAsk","allow":["Bash(make *)"],"source":{"mode":"global","allow":"profile:fast"}}', "a profile's permissions replace the global ones key by key");
  });
  await withRunners({}, async ({ call }) => {
    eq(JSON.stringify((await call("kukulu_config_show")).permissions), '{"mode":null,"allow":[],"source":{"mode":"default","allow":"default"}}', "no permissions block resolves to mode null and an empty list");
  });
}

// ---------------------------------------------------------------- the sync writes the allow list and the mode (P3-02)

{
  const READ = `Read(/${ROOT}/**)`;
  const SETTINGS = ".claude/settings.local.json";
  const RECORD = ".claude/kukulu-permissions.json";
  const syncWith = async (repo, permissions) => {
    let out;
    await withServer(repo, async ({ call }) => { out = await call("kukulu_agents_sync"); }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), permissions === undefined ? {} : { permissions }) } });
    return out;
  };
  const settingsOf = (repo) => JSON.parse(readFile(repo, SETTINGS));

  {
    const repo = plannedRepo();
    const first = await syncWith(repo, undefined);
    eq(settingsOf(repo).permissions.allow.filter((x) => x === READ).length + "|" + first.settings.allowAdded.join(","), `1|${READ}`, "a sync writes the plugin-root Read rule once");
    const second = await syncWith(repo, undefined);
    eq(settingsOf(repo).permissions.allow.filter((x) => x === READ).length + "|" + second.settings.allowAdded.length, "1|0", "...a second sync adds no second entry and reports no allowAdded");
    ok(READ.startsWith("Read(//"), "(the rule's absolute path begins with a second slash)");
  }
  {
    const repo = plannedRepo();
    const r = await syncWith(repo, { mode: "dontAsk", allow: ["Bash(npm test *)"] });
    const f = settingsOf(repo);
    eq(f.permissions.defaultMode + "|" + f.permissions.allow.includes("Bash(npm test *)"), "dontAsk|true", "the configured rules and mode are written");
    eq(JSON.stringify(r.settings), JSON.stringify({ allowAdded: [READ, "Bash(npm test *)"], allowRemoved: [], defaultMode: "dontAsk", env: "added" }), "...and reported in settings");
    eq(JSON.stringify(JSON.parse(readFile(repo, RECORD))), JSON.stringify({ allow: [READ, "Bash(npm test *)"], defaultMode: "dontAsk", env: ["CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS"] }), "the record file lists what was added");
    ok(readFile(repo, ".git/info/exclude").split("\n").includes(RECORD) && git(repo, ["status", "--porcelain"]) === "", "the record file is excluded from git");
    const dropped = await syncWith(repo, {});
    eq(JSON.stringify(dropped.settings.allowRemoved) + "|" + dropped.settings.defaultMode + "|" + settingsOf(repo).permissions.allow.includes("Bash(npm test *)") + "|" + ("defaultMode" in settingsOf(repo).permissions), '["Bash(npm test *)"]|removed|false|false', "a rule removed from the config is removed from the file and reported in allowRemoved, and a mode no longer configured is removed and reported removed");
  }
  {
    const repo = plannedRepo();
    writeFile(repo, SETTINGS, JSON.stringify({ permissions: { allow: ["Bash(make *)"], defaultMode: "plan" } }));
    const r = await syncWith(repo, { mode: "dontAsk", allow: ["Bash(make *)"] });
    eq(r.settings.defaultMode + "|" + settingsOf(repo).permissions.defaultMode + "|" + r.settings.allowAdded.includes("Bash(make *)"), "unchanged|plan|false", "an operator's own defaultMode is left alone and reported unchanged");
    eq(JSON.parse(readFile(repo, RECORD)).allow.includes("Bash(make *)") + "|" + JSON.parse(readFile(repo, RECORD)).defaultMode, "false|null", "...and neither it nor an operator's own rule is recorded");
    await syncWith(repo, {});
    eq(settingsOf(repo).permissions.allow.includes("Bash(make *)") + "|" + settingsOf(repo).permissions.defaultMode, "true|plan", "an operator's own rule is left alone after the config drops it");
  }
  {
    const repo = plannedRepo();
    await syncWith(repo, { mode: "dontAsk" });
    writeFile(repo, SETTINGS, JSON.stringify({ ...settingsOf(repo), permissions: { ...settingsOf(repo).permissions, defaultMode: "default" } }));
    const r = await syncWith(repo, { mode: "acceptEdits" });
    eq(r.settings.defaultMode + "|" + settingsOf(repo).permissions.defaultMode + "|" + JSON.parse(readFile(repo, RECORD)).defaultMode, "unchanged|default|null", "a defaultMode the operator changed after a sync is left alone");
  }
  {
    const repo = plannedRepo();
    await syncWith(repo, { allow: ["Bash(make *)"] });
    const before = readFile(repo, SETTINGS);
    const recordBefore = readFile(repo, RECORD);
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_agents_sync"), /permissions\.mode "auto" is not written/, "(setup) a refused sync");
    }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { permissions: { mode: "auto", allow: ["Bash(other *)"] } }) } });
    eq(readFile(repo, SETTINGS) === before && readFile(repo, RECORD) === recordBefore, true, "a refused sync leaves settings.local.json byte-identical and the record unwritten");
    const fresh = plannedRepo();
    await withServer(fresh, async ({ call }) => { isError(await call("kukulu_agents_sync"), /permissions\.mode "auto" is not written/); }, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), { permissions: { mode: "auto" } }) } });
    ok(!hasFile(fresh, RECORD) && !hasFile(fresh, SETTINGS), "...and writes no record or settings file");
  }
  {
    const repo = plannedRepo();
    writeFile(repo, SETTINGS, "{ not json");
    const r = await syncWith(repo, { mode: "dontAsk", allow: ["Bash(make *)"] });
    eq(r.permissions.startsWith("failed:") + "|" + r.settings + "|" + readFile(repo, SETTINGS) + "|" + hasFile(repo, RECORD), "true|null|{ not json|false", "an invalid settings.local.json is never overwritten, permissions starts failed: and settings is null");
  }
  {
    const repo = plannedRepo();
    writeFile(repo, SETTINGS, JSON.stringify({ theme: "dark", env: { KEEP: "1" }, permissions: { deny: ["Read(.env)"], allow: ["Bash(x *)"] } }));
    await syncWith(repo, { mode: "acceptEdits", allow: ["Bash(y *)"] });
    const f = settingsOf(repo);
    eq(f.theme + "|" + f.env.KEEP + "|" + JSON.stringify(f.permissions.deny) + "|" + f.permissions.allow.slice(0, 1), 'dark|1|["Read(.env)"]|Bash(x *)', "every other key of the settings file survives a sync");
  }
}

// ---------------------------------------------------------------- the headless ceiling (P3-03)

{
  const VAR = "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS";
  const SETTINGS = ".claude/settings.local.json";
  const RECORD = ".claude/kukulu-permissions.json";
  const run = async (repo, env = {}, tool = "kukulu_agents_sync") => {
    let out;
    await withServer(repo, async ({ call }) => { out = await call(tool); }, { env: { ANTHROPIC_BASE_URL: "", [VAR]: "", KUKULU_CONFIG: writeGlobalConfig(cfgDir(), {}), ...env } });
    return out;
  };
  const repo = plannedRepo();
  const first = await run(repo);
  eq(first.settings.env + "|" + JSON.parse(readFile(repo, SETTINGS)).env[VAR], "added|0", "a sync adds the env key once and reports added");
  eq((await run(repo)).settings.env, "present", "...then present");
  eq(JSON.stringify(JSON.parse(readFile(repo, RECORD)).env), `["${VAR}"]`, "the record lists the env key");

  const own = plannedRepo();
  writeFile(own, SETTINGS, JSON.stringify({ env: { [VAR]: "600000", KEEP: "1" } }));
  const kept = await run(own);
  eq(kept.settings.env + "|" + JSON.parse(readFile(own, SETTINGS)).env[VAR] + "|" + JSON.parse(readFile(own, SETTINGS)).env.KEEP + "|" + JSON.stringify(JSON.parse(readFile(own, RECORD)).env), 'kept: 600000|600000|1|[]', "an operator's value is kept and reported kept: <value>, and is not recorded");

  const unset = await run(plannedRepo(), {}, "kukulu_config_show");
  const zero = await run(plannedRepo(), { [VAR]: "0" }, "kukulu_config_show");
  const other = await run(plannedRepo(), { [VAR]: "600000" }, "kukulu_config_show");
  eq(unset.session.headlessCeiling + "|" + zero.session.headlessCeiling + "|" + other.session.headlessCeiling, "null|0|600000", "session.headlessCeiling is the variable's value, or null");
  const NOTE = /^CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS is not 0 in this session\. If it is headless \(claude -p\), the harness stops a stage ten minutes after the controller's last turn\. It is now in \.claude\/settings\.local\.json for the next session; for this one, export it and start again$/;
  ok(NOTE.test(unset.session.notes.at(-1)) && NOTE.test(other.session.notes.at(-1)), "the ceiling note is present, and last, when the variable is unset or not 0");
  ok(!zero.session.notes.some((n) => /CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS/.test(n)), "...and absent when it is 0");
}

// ---------------------------------------------------------------- the MCP allow rule

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_config_show")).permissionRule, "missing", "config_show reports the rule as missing before any sync");
    const r = await call("kukulu_agents_sync");
    eq(r.permissions, "added", "the first sync adds the allow rule");
    const settings = JSON.parse(readFile(repo, ".claude/settings.local.json"));
    eq(settings.permissions.allow.join(","), `mcp__plugin_kukulu_kukulu,Read(/${ROOT}/**)`, "settings.local.json carries the MCP rule and the plugin-root read rule");
    eq((await call("kukulu_config_show")).permissionRule, "present", "config_show now reports it present");

    const r2 = await call("kukulu_agents_sync");
    eq(r2.permissions, "present", "a second sync reports the rule already present and writes nothing new");
    eq(
      JSON.parse(readFile(repo, ".claude/settings.local.json")).permissions.allow.length,
      2,
      "neither rule is duplicated",
    );
  });
}

{
  // An existing settings.local.json keeps every other key and allow entry.
  const repo = plannedRepo();
  writeFile(
    repo,
    ".claude/settings.local.json",
    JSON.stringify({ theme: "dark", permissions: { allow: ["Bash(npm test)"], deny: ["Bash(rm -rf /)"] } }, null, 2) + "\n",
  );
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.permissions, "added", "the rule is added alongside what was already there");
    const settings = JSON.parse(readFile(repo, ".claude/settings.local.json"));
    eq(settings.theme, "dark", "an unrelated top-level key survives");
    eq(settings.permissions.allow.join(","), `Bash(npm test),mcp__plugin_kukulu_kukulu,Read(/${ROOT}/**)`, "an existing allow entry survives, and the rules are appended");
    eq(settings.permissions.deny.join(","), "Bash(rm -rf /)", "an existing deny list survives untouched");
  });
}

{
  // The committed settings.json can carry the rule instead; nothing is written.
  const repo = plannedRepo();
  writeFile(repo, ".claude/settings.json", JSON.stringify({ permissions: { allow: ["mcp__plugin_kukulu_kukulu"] } }, null, 2) + "\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: commit the allow rule"]);
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_config_show")).permissionRule, "present", "config_show honours the committed settings.json too");
    const r = await call("kukulu_agents_sync");
    eq(r.permissions, "present", "sync reports present and writes nothing");
    ok(!hasFile(repo, ".claude/settings.local.json") || !JSON.parse(readFile(repo, ".claude/settings.local.json")).permissions.allow.includes("mcp__plugin_kukulu_kukulu"), "the MCP rule is not written to a local settings file when the committed one already covers it");
  });
}

{
  // Invalid JSON in settings.local.json is never overwritten.
  const repo = plannedRepo();
  writeFile(repo, ".claude/settings.local.json", "{not json");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    like(r.permissions, /^failed: .*settings\.local\.json.*not valid JSON/, "a corrupt settings.local.json is reported, not overwritten");
    eq(readFile(repo, ".claude/settings.local.json"), "{not json", "the corrupt file is left exactly as it was");
    eq((await call("kukulu_config_show")).permissionRule, "missing", "config_show reports missing rather than crashing");
  });
}

{
  // The exclude field covers both per-clone patterns.
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.exclude, "added", "the first sync adds both exclude patterns");
    const exclude = readFile(repo, ".git/info/exclude");
    ok(exclude.includes(".claude/settings.local.json"), "settings.local.json is excluded per clone, the same way the agent files are");

    const r2 = await call("kukulu_agents_sync");
    eq(r2.exclude, "present", "a second sync reports both patterns already present");
    eq((readFile(repo, ".git/info/exclude").match(/settings\.local\.json/g) || []).length, 1, "the settings.local.json pattern is not duplicated");
  });
}

// ---------------------------------------------------------------- a second sync is a no-op

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_agents_sync");
    const before = ROLES.map((role) => readFile(repo, AGENT_FILE(role)));

    const r2 = await call("kukulu_agents_sync");
    eq(r2.changed.join(","), "", "nothing changes on a second, identical sync");
    eq(r2.unchanged.join(","), ROLES.join(","), "all four roles are reported unchanged");
    eq(r2.exclude, "present", "the exclude pattern is already present");

    const after = ROLES.map((role) => readFile(repo, AGENT_FILE(role)));
    eq(JSON.stringify(after), JSON.stringify(before), "file contents are byte-identical after the second sync");
    const exclude = readFile(repo, ".git/info/exclude");
    eq((exclude.match(/kukulu-\*\.md/g) || []).length, 1, "the pattern still appears exactly once");
  });
}

// ---------------------------------------------------------------- restartRequired

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.restartRequired, false, "syncing four Anthropic-routed roles for the first time needs no restart");
  });
}

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), { roles: { implementer: { model: "Ollama/qwen3.6:35b-a3b" } } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.restartRequired, true, "a first-time sync with a router-routed role among the changed ones needs a restart");
  }, { env: { KUKULU_CONFIG: globalPath } });
}

{
  // F-02: a full claude-* id is reachable through the alias fallback, so it
  // needs no restart; the generated file still carries the id verbatim. An
  // unknown claude-* family is unreachable, like a non-Anthropic model.
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), { roles: { reviewer: { model: "claude-opus-5-5" } } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.restartRequired, false, "a first-time sync with a role on claude-opus-5-5 needs no restart");
    like(readFile(repo, ".claude/agents/kukulu-reviewer.md"), /^model: claude-opus-5-5$/m, "...and the generated agent still says the full id verbatim");
  }, { env: { KUKULU_CONFIG: globalPath } });

  const repo2 = plannedRepo();
  const globalPath2 = writeGlobalConfig(cfgDir(), { roles: { reviewer: { model: "claude-mystery-9" } } });
  await withServer(repo2, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.restartRequired, true, "a first-time sync with a role on an unknown claude-* family needs a restart");
  }, { env: { KUKULU_CONFIG: globalPath2 } });
}

{
  // A routing change to an *existing* directory is not a first population,
  // so even a router-routed role needs no restart the second time around.
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_agents_sync");
  });
  const globalPath = writeGlobalConfig(cfgDir(), { roles: { implementer: { model: "Ollama/qwen3.6:35b-a3b" } } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.changed.join(","), "implementer", "the routing change is picked up");
    eq(r.restartRequired, false, "but this process did not create the directory, so no restart is required");
  }, { env: { KUKULU_CONFIG: globalPath } });
}

// ---------------------------------------------------------------- kukulu_next before/after sync

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    let n = await call("kukulu_next");
    eq(n.stage, "implement", "a freshly planned repo has open tasks");
    eq(n.agent, "kukulu:implementer", "before sync, the plugin agent name is used");
    const modelBefore = n.model;
    ok(modelBefore, "a resolved model is reported even before sync");

    let s = await call("kukulu_status");
    eq(s.agentsGenerated.join(","), "", "nothing generated yet");

    await call("kukulu_agents_sync");

    n = await call("kukulu_next");
    eq(n.agent, "kukulu:implementer", "after this process's own first sync, the plugin agent is still named: the new directory loads next session");
    eq(n.model, modelBefore, "the resolved model is unchanged by sync");

    s = await call("kukulu_status");
    eq(s.agentsGenerated.join(","), ROLES.join(","), "status reports all four roles as generated");
  });
}

// ---------------------------------------------------------------- global file overrides

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), {
    roles: {
      implementer: { model: "claude-sonnet-5" },
      summarizer: { effort: "low" },
    },
    permissionMode: "bypassPermissions",
  });
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.globalConfig, globalPath, "the global config path is reported");
    eq(cfg.roles.implementer.model, "claude-sonnet-5", "the global file overrides the implementer's model");
    eq(cfg.roles.implementer.source.model, "global", "...with source global");
    eq(cfg.roles.implementer.effort, "medium", "the implementer's effort is untouched (merge is per key)");
    eq(cfg.roles.implementer.source.effort, "default", "...with source default");
    eq(cfg.roles.summarizer.effort, "low", "the global file overrides the summarizer's effort");
    eq(cfg.roles.summarizer.source.effort, "global", "...with source global");
    eq(cfg.roles.planner.source.model, "default", "the planner is untouched");
    eq(cfg.permissionMode, "bypassPermissions", "the global permissionMode wins over the acceptEdits default");
    eq(cfg.permissionModeSource, "global", "...with source global");

    await call("kukulu_agents_sync");
    const impl = splitFrontmatter(readFile(repo, AGENT_FILE("implementer"))).frontmatter;
    eq(impl.model, "claude-sonnet-5", "the generated implementer file carries the global model");
    eq(impl.effort, "medium", "...and keeps the default effort");
    eq(impl.permissionMode, "bypassPermissions", "...and carries the global permissionMode");
  }, { env: { KUKULU_CONFIG: globalPath } });
}

// ---------------------------------------------------------------- profile selected via env

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), {
    profiles: {
      local: {
        implementer: { model: "ollama,qwen3.6:35b-a3b" },
        reviewer: { model: "openrouter,deepseek/deepseek-v4-pro" },
      },
    },
  });
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.profile, "local", "the env-selected profile is reported");
    eq(cfg.profileSource, "env", "...with source env");
    eq(cfg.roles.implementer.model, "ollama,qwen3.6:35b-a3b", "the profile overrides the implementer's model");
    eq(cfg.roles.implementer.effort, undefined, "effort is dropped for a non-Anthropic model");
    eq(cfg.effortDropped.implementer, "medium", "the dropped effort is reported");
    eq(cfg.roles.reviewer.model, "openrouter,deepseek/deepseek-v4-pro", "the profile overrides the reviewer's model");
    eq(cfg.roles.reviewer.effort, undefined, "effort is dropped for the reviewer too");
    eq(cfg.roles.planner.model, "opus", "the planner is untouched by the profile");
    eq(cfg.roles.planner.effort, "high", "...and keeps its effort");

    await call("kukulu_agents_sync");
    const impl = splitFrontmatter(readFile(repo, AGENT_FILE("implementer"))).frontmatter;
    eq(impl.model, "ollama,qwen3.6:35b-a3b", "generated implementer file carries the profile's model");
    eq(impl.effort, undefined, "generated implementer file has no effort line");
    const rev = splitFrontmatter(readFile(repo, AGENT_FILE("reviewer"))).frontmatter;
    eq(rev.effort, undefined, "generated reviewer file has no effort line either");
    const pln = splitFrontmatter(readFile(repo, AGENT_FILE("planner"))).frontmatter;
    eq(pln.model, "opus", "generated planner file is untouched");
    eq(pln.effort, "high", "...and keeps its effort");

    const n = await call("kukulu_next");
    eq(n.model, "ollama,qwen3.6:35b-a3b", "kukulu_next reports the profile's implementer model");
  }, { env: { KUKULU_CONFIG: globalPath, KUKULU_PROFILE: "local" } });
}

// ---------------------------------------------------------------- profile selected via the file itself

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), {
    profile: "local",
    profiles: {
      local: { implementer: { model: "ollama,qwen3.6:35b-a3b" } },
      cheap: { implementer: { model: "haiku", effort: "medium" } },
    },
  });
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.profile, "local", "the file's own \"profile\" key is used when KUKULU_PROFILE is unset");
    eq(cfg.profileSource, "global", "...with source global");
    eq(cfg.roles.implementer.model, "ollama,qwen3.6:35b-a3b", "the file-selected profile applies");
  }, { env: { KUKULU_CONFIG: globalPath } });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.profile, "cheap", "KUKULU_PROFILE overrides the file's own \"profile\" key");
    eq(cfg.profileSource, "env", "...with source env");
    eq(cfg.roles.implementer.model, "haiku", "the env-selected profile applies instead");
  }, { env: { KUKULU_CONFIG: globalPath, KUKULU_PROFILE: "cheap" } });
}

// ---------------------------------------------------------------- project override

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), {
    profiles: { local: { implementer: { model: "ollama,qwen3.6:35b-a3b" } } },
    permissionMode: "bypassPermissions",
  });
  const existing = JSON.parse(readFile(repo, "docs/kukulu.json"));
  writeFile(repo, "docs/kukulu.json", `${JSON.stringify({ ...existing, roles: { reviewer: { model: "haiku" } }, permissionMode: "default" }, null, 2)}\n`);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "docs: project routing override"]);

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.projectOverride, true, "the project override is detected");
    eq(cfg.roles.reviewer.model, "haiku", "the project overrides the reviewer's model");
    eq(cfg.roles.reviewer.source.model, "project", "...with source project");
    eq(cfg.roles.reviewer.effort, "high", "haiku is an Anthropic alias, so effort is emitted again");
    eq(cfg.roles.implementer.model, "ollama,qwen3.6:35b-a3b", "the implementer still comes from the profile, untouched by the project");
    eq(cfg.roles.planner.source.model, "default", "the planner is untouched by either layer");
    eq(cfg.permissionMode, "default", "the project's permissionMode overrides the global one");
    eq(cfg.permissionModeSource, "project", "...with source project");

    const v = await call("kukulu_verify", { files: ["hello.txt"] });
    ok(v.results.length >= 1, "kukulu_verify still works; the routing keys leave the rest of kukulu.json alone");
  }, { env: { KUKULU_CONFIG: globalPath, KUKULU_PROFILE: "local" } });
}

// ---------------------------------------------------------------- effort survives for claude-* ids

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), { roles: { planner: { model: "claude-fable-5-1" } } });
  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.roles.planner.model, "claude-fable-5-1", "the planner's model is overridden to a full claude-* id");
    eq(cfg.roles.planner.effort, "high", "effort survives because claude-* counts as an Anthropic model");
    eq(cfg.effortDropped.planner, undefined, "nothing was dropped for the planner");
  }, { env: { KUKULU_CONFIG: globalPath } });
}

// ---------------------------------------------------------------- stale detection

{
  const repo = plannedRepo();
  const dir = cfgDir();

  await withServer(repo, async ({ call }) => {
    await call("kukulu_agents_sync");
    const cfg = await call("kukulu_config_show");
    eq(cfg.agentsStale.join(","), "", "freshly synced agents are not stale");
  }, { env: { KUKULU_CONFIG: writeGlobalConfig(dir, { roles: { implementer: { model: "sonnet" } } }) } });

  // Change the global file without re-syncing.
  const changedPath = writeGlobalConfig(dir, { roles: { implementer: { model: "haiku" } } });
  await withServer(repo, async ({ call }) => {
    let cfg = await call("kukulu_config_show");
    eq(cfg.agentsStale.join(","), "implementer", "config_show notices the implementer's generated file is now stale");
    ok(readFile(repo, AGENT_FILE("implementer")).includes("model: sonnet"), "config_show never rewrites the file itself");

    const r = await call("kukulu_agents_sync");
    eq(r.changed.join(","), "implementer", "sync catches the stale file up to the new config");

    cfg = await call("kukulu_config_show");
    eq(cfg.agentsStale.join(","), "", "nothing is stale after a fresh sync");
  }, { env: { KUKULU_CONFIG: changedPath } });
}

// ---------------------------------------------------------------- refusals

{
  const repo = plannedRepo();

  const cases = [
    [{ roles: { tester: { model: "x" } } }, /unknown role 'tester'/, "unknown role name"],
    [{ roles: { planner: { temperature: 1 } } }, /unknown key 'temperature'/, "unknown key in a role"],
    [{ roles: { planner: { effort: "ultra" } } }, /effort/, "bad effort value"],
    [{ permissionMode: "yolo" }, /permissionMode/, "bad permissionMode value"],
    [{ router: "x" }, /unknown key 'router'/, "unknown top-level key"],
  ];
  for (const [obj, re, label] of cases) {
    const globalPath = writeGlobalConfig(cfgDir(), obj);
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_config_show"), re, `config_show refuses: ${label}`);
      isError(await call("kukulu_next"), re, `next refuses with the same kind of error: ${label}`);
      isError(await call("kukulu_status"), re, `status refuses with the same kind of error: ${label}`);
      isError(await call("kukulu_agents_sync"), re, `agents_sync refuses: ${label}`);
      ok(!hasFile(repo, ".claude/agents"), `.claude/agents is never created on a refused sync (${label})`);
    }, { env: { KUKULU_CONFIG: globalPath } });
  }

  {
    const p = writeFile(cfgDir(), "kukulu-global.json", "{not json");
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_config_show"), /not valid JSON/, "invalid JSON in the global config");
    }, { env: { KUKULU_CONFIG: p } });
  }

  {
    const globalPath = writeGlobalConfig(cfgDir(), { profiles: { cheap: {} } });
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_config_show"), /profiles\.nope/, "KUKULU_PROFILE names a profile that does not exist");
    }, { env: { KUKULU_CONFIG: globalPath, KUKULU_PROFILE: "nope" } });
  }

  {
    const globalPath = writeGlobalConfig(cfgDir(), { profile: "nope" });
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_config_show"), /profiles\.nope/, "the global file's own \"profile\" key names a profile that does not exist");
    }, { env: { KUKULU_CONFIG: globalPath } });
  }

  {
    // An unselected profile is still validated, not only the one KUKULU_PROFILE picks.
    const globalPath = writeGlobalConfig(cfgDir(), {
      profiles: {
        local: { implementer: { model: "sonnet" } },
        broken: { implementer: { temperature: 1 } },
      },
    });
    await withServer(repo, async ({ call }) => {
      isError(await call("kukulu_config_show"), /unknown key 'temperature'/, "an unselected profile is validated too");
    }, { env: { KUKULU_CONFIG: globalPath, KUKULU_PROFILE: "local" } });
  }
}

// ---------------------------------------------------------------- not a git repository

{
  const dir = mkDir("kukulu-plain-routing-");
  await withServer(dir, async ({ call }) => {
    const r = await call("kukulu_agents_sync");
    eq(r.changed.join(","), ROLES.join(","), "sync still writes the four files outside a git repository");
    eq(r.exclude, "skipped: not a git repository", "the exclude step is skipped, not an error");
    for (const role of ROLES) ok(hasFile(dir, AGENT_FILE(role)), `${role}'s file is written anyway`);
  });
}

// ---------------------------------------------------------------- the shipped templates validate

{
  const repo = plannedRepo();
  const templatePath = `${ROOT}/templates/kukulu.config.example.json`;

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.globalConfig, templatePath, "the template file is read as the global config");
    eq(cfg.roles.implementer.model, "sonnet", "the template's un-profiled defaults resolve");
  }, { env: { KUKULU_CONFIG: templatePath } });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.profile, "local", "the template's local profile is selected");
    eq(cfg.roles.implementer.model, "Ollama/qwen3.6:35b-a3b", "the template's local profile resolves");
  }, { env: { KUKULU_CONFIG: templatePath, KUKULU_PROFILE: "local" } });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.profile, "cheap", "the template's cheap profile is selected");
    eq(cfg.roles.implementer.model, "haiku", "the template's cheap profile resolves");
  }, { env: { KUKULU_CONFIG: templatePath, KUKULU_PROFILE: "cheap" } });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    eq(cfg.runners.spark.activate, "warm", "the template's spark runner is warmed");
    eq(cfg.profile, "spark", "the template's spark profile is selected");
    eq(ROLES.map((r) => `${cfg.roles[r].runner}:${cfg.roles[r].served}:${cfg.roles[r].activate}`).join(","), "spark:qwen38-27b:warm,spark:qwen38-27b:warm,spark:nemotron-3.5-super-nvfp4:warm,spark:nemotron-3.5-super-nvfp4:warm", "the spark profile routes all four roles to the spark runner, with the served ids");
    ok(familyOf(cfg.roles.implementer.model) === "qwen" && familyOf(cfg.roles.reviewer.model) === "nemotron" && familyOf(cfg.roles.implementer.model) !== familyOf(cfg.roles.reviewer.model), "the spark profile's implementer and reviewer are different families");
  }, { env: { KUKULU_CONFIG: templatePath, KUKULU_PROFILE: "spark" } });

  for (const file of ["ollama.provider.json", "openrouter.provider.json"]) {
    const provider = JSON.parse(readFile(ROOT, `templates/ccr/${file}`)).provider;
    ok(provider.name, `${file} names a provider`);
    ok(provider.base_url, `${file} gives a base_url`);
    ok(provider.protocol, `${file} names a protocol`);
    ok(Array.isArray(provider.models) && provider.models.length > 0, `${file} lists at least one model`);
  }
}

// ---------------------------------------------------------------- description round-trips

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_agents_sync");
    for (const role of ROLES) {
      const { frontmatter: fm } = splitFrontmatter(readFile(repo, AGENT_FILE(role)));
      eq(fm.description, pluginAgent(role).frontmatter.description, `${role}'s description round-trips through the generated file exactly`);
    }
  });
}

// ---------------------------------------------------------------- FOUNDRY_* names are gone (0.7.0)

{
  const repo = plannedRepo();
  const globalPath = writeGlobalConfig(cfgDir(), {
    profiles: { local: { implementer: { model: "ollama,qwen3.6:35b-a3b" } } },
    roles: { implementer: { model: "opus" } },
  });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    ok(cfg.roles.implementer.model !== "opus", "FOUNDRY_CONFIG is ignored");
  }, { env: { KUKULU_CONFIG: "", FOUNDRY_CONFIG: globalPath, XDG_CONFIG_HOME: cfgDir() } });

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    ok(cfg.profile !== "local", "FOUNDRY_PROFILE does not select a profile");
  }, { env: { KUKULU_CONFIG: globalPath, FOUNDRY_PROFILE: "local" } });
}

{
  const repo = plannedRepo();
  const xdg = cfgDir();
  writeFile(xdg, "foundry/config.json", JSON.stringify({ roles: { implementer: { model: "haiku" } } }));
  const env = { KUKULU_CONFIG: "", XDG_CONFIG_HOME: xdg };

  await withServer(repo, async ({ call }) => {
    const cfg = await call("kukulu_config_show");
    ok(cfg.roles.implementer.model !== "haiku", "a foundry/config.json global file is not read");
  }, { env });

  await withServer(repo, async ({ call }) => {
    const before = await call("kukulu_config_show");
    ok(before.roles.implementer.model !== "opus", "the global file is absent at first");
    writeFile(xdg, "kukulu/config.json", JSON.stringify({ roles: { implementer: { model: "opus" } } }));
    const after = await call("kukulu_config_show");
    eq(after.roles.implementer.model, "opus", "kukulu_config_show re-reads the global config on every call");
  }, { env });
}

// ---------------------------------------------------------------- a command timeout the client would cut short (B-02)

{
  const LIMIT = 2000000; // the temp plugin's own small limit; the real plugin's number is never written here
  const withLimit = (timeout) => {
    const plugin = tempPlugin();
    const entry = { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs"], ...(timeout === undefined ? {} : { timeout }) };
    if (timeout !== null) fs.writeFileSync(path.join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: { kukulu: entry } }));
    return path.join(plugin, "mcp", "server.mjs");
  };
  const tail = (n) => ` is not below the plugin's MCP tool-call limit of ${LIMIT} ms \\(\\.mcp\\.json "timeout"\\); Claude Code would abort the call before the command ends\\. Lower it, or split the command\\.$`;
  const refuses = async (config, head, label) => {
    const server = withLimit(LIMIT);
    await withServer(plannedRepo({ config }), async ({ call }) => {
      isError(await call("kukulu_status"), new RegExp(`^docs/kukulu\\.json ${head}${tail()}`), label);
    }, { server });
  };
  const base = { verify: ["true"], commandTimeoutMs: 1000000 };
  await refuses({ ...base, commandTimeoutMs: LIMIT }, `commandTimeoutMs ${LIMIT}`, "commandTimeoutMs at the MCP limit is refused");
  await refuses({ ...base, verify: [{ cmd: "true", timeoutMs: LIMIT }] }, `verify\\[0\\]\\.timeoutMs ${LIMIT}`, "a verify entry at the MCP limit is refused");
  await refuses({ ...base, extraVerify: { "src/": ["true", { cmd: "true", timeoutMs: LIMIT }] } }, `extraVerify\\['src/'\\]\\[1\\]\\.timeoutMs ${LIMIT}`, "an extraVerify entry at the MCP limit is refused");
  await refuses({ ...base, parallel: { setup: [{ cmd: "true", timeoutMs: LIMIT }] } }, `parallel\\.setup\\[0\\]\\.timeoutMs ${LIMIT}`, "a parallel.setup entry at the MCP limit is refused");
  await refuses({ ...base, mutation: { targeted: { suite: { cmd: "true {filter}", timeoutMs: LIMIT } } } }, `mutation\\.targeted\\.suite\\.timeoutMs ${LIMIT}`, "a mutation.targeted entry at the MCP limit is refused");
  await withServer(plannedRepo({ config: { ...base, verify: [{ cmd: "true", timeoutMs: LIMIT - 1 }] } }), async ({ call }) => {
    const st = await call("kukulu_status");
    ok(!st.error && st.mcpTimeoutMs === LIMIT && st.longestCommandTimeoutMs === LIMIT - 1, "a command one millisecond below the limit loads");
  }, { server: withLimit(LIMIT) });
  for (const [label, timeout] of [["a timeout field", undefined], ["an .mcp.json file", null]]) {
    await withServer(plannedRepo({ config: { verify: [{ cmd: "true", timeoutMs: 999999999 }] } }), async ({ call }) => {
      const st = await call("kukulu_status");
      ok(!st.error && st.mcpTimeoutMs === null, `a plugin without ${label} refuses nothing and reports mcpTimeoutMs null`);
    }, { server: withLimit(timeout) });
  }
}

// ---------------------------------------------------------------- policies in the global file and profiles (D-02)

{
  const project = (policies) => plannedRepo({ config: policies === undefined ? {} : { policies } });
  const withGlobal = async (obj, repo, fn, env = {}) => withServer(repo, fn, { env: { KUKULU_CONFIG: writeGlobalConfig(cfgDir(), obj), ...env } });
  await withGlobal({ policies: { finalize: "draft", push: false } }, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.finalize + "|" + cs.policies.push, "draft|false", "a global policy wins over the default");
    eq(cs.policySources.finalize + "|" + cs.policySources.signing, "global|default", "policySources names where each key came from");
  });
  const layered = { policies: { finalize: "draft", mergeMethod: "squash" }, profiles: { fast: { policies: { finalize: "ready" } }, only: { policies: { push: false } } } };
  await withGlobal(layered, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.finalize + "|" + cs.policySources.finalize + "|" + cs.policySources.mergeMethod, "ready|profile:fast|global", "a profile policy wins over the global one");
  }, { KUKULU_PROFILE: "fast" });
  await withGlobal(layered, project({ finalize: "auto" }), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.finalize + "|" + cs.policySources.finalize, "auto|project", "a project policy wins over the profile");
  }, { KUKULU_PROFILE: "fast" });
  await withGlobal(layered, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.push + "|" + cs.policySources.push, "false|profile:only", "a profile with only policies is accepted");
  }, { KUKULU_PROFILE: "only" });
  const gp = (obj) => writeGlobalConfig(cfgDir(), obj);
  for (const [policies, re, label] of [
    [{ nope: 1 }, /policies has an unknown key 'nope'$/, "an unknown key"],
    [{ finalize: "x" }, /policies\.finalize must be one of auto, ready, draft; got "x"$/, "the enum form with ; got"],
    [{ push: "yes" }, /policies\.push must be a boolean$/, "the boolean form"],
  ]) {
    const file = gp({ policies });
    await withServer(project(), async ({ call }) => {
      const e = await call("kukulu_config_show");
      isError(e, new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} ${re.source}`), `a bad global policies shape refuses naming the global file: ${label}`);
    }, { env: { KUKULU_CONFIG: file } });
  }
  {
    const file = gp({ profiles: { fast: { policies: { push: "no" } } } });
    await withServer(project(), async ({ call }) => {
      isError(await call("kukulu_config_show"), /profiles\.fast\.policies\.push must be a boolean$/, "a bad profile policies shape refuses naming the profile");
    }, { env: { KUKULU_CONFIG: file } });
  }
  {
    const file = gp({ profiles: { fast: { policies: { nope: true } } } });
    await withServer(project(), async ({ call }) => {
      isError(await call("kukulu_config_show"), /profiles\.fast\.policies has an unknown key 'nope'$/, "a profile policies block with an unknown key names profiles.<name>.policies");
    }, { env: { KUKULU_CONFIG: file } });
  }
  await withGlobal({ policies: { metrics: false }, profiles: { fast: { policies: { metrics: true } } } }, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.metrics + "|" + cs.policySources.metrics, "false|global", "policies.metrics layers from the global file");
  });
  await withGlobal({ policies: { metrics: false }, profiles: { fast: { policies: { metrics: true } } } }, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.metrics + "|" + cs.policySources.metrics, "true|profile:fast", "...and from a profile over the global file");
  }, { KUKULU_PROFILE: "fast" });
  await withGlobal({}, project(), async ({ call }) => {
    const cs = await call("kukulu_config_show");
    eq(cs.policies.metrics + "|" + cs.policySources.metrics, "true|default", "policies.metrics defaults to true");
  });
  await withGlobal({ policies: { metrics: "no" } }, project(), async ({ call }) => {
    isError(await call("kukulu_config_show"), /global-config\.json policies\.metrics must be a boolean$/, "a non-boolean global policies.metrics is refused, naming the file");
  });
  await withGlobal({}, project({ metrics: 1 }), async ({ call }) => {
    isError(await call("kukulu_config_show"), /^docs\/kukulu\.json policies\.metrics must be a boolean$/, "a non-boolean project policies.metrics is refused");
  });
  await withGlobal({ policies: { finalize: "ready" } }, project({ signing: "off" }), async ({ call }) => {
    const n = await call("kukulu_next");
    like(n.prompt ?? "", /Run policies: signing=off, push=on, pr=draft, finalize=ready \(global\)\./, "the Run policies sentence names finalize and its source");
  });
  {
    const repo = project({ signing: "off" });
    git(repo, ["checkout", "-q", "-b", "build/x"]);
    writeFile(repo, "docs/SUMMARY.md", "# summary\n");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "P0-01: hello"]);
    setState(repo, { summarized: true, verdict: "APPROVED" });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: build summary"]);
    git(repo, ["remote", "add", "origin", mkBareRemote()]);
    const ghDir = mkFakeGhBin();
    writeFile(ghDir, "pr.json", fs.readFileSync(path.join(ROOT, "test", "fixtures", "gh", "pr-draft.json"), "utf8"));
    await withGlobal({ policies: { finalize: "draft" } }, repo, async ({ call }) => {
      const r = await call("kukulu_pr_finalize", { breaking: false });
      const calls = fs.existsSync(path.join(ghDir, "calls.log")) ? readFile(ghDir, "calls.log").split("\n").filter((c) => c.startsWith("pr ready") || c.startsWith("pr merge")) : [];
      ok(!r.error && calls.length === 0 && r.ready === false, "kukulu_pr_finalize honors a global finalize draft" + (r.error ? `: ${r.error}` : ""));
    }, { PATH: `${ghDir}:${process.env.PATH}` });
  }
}

// ---------------------------------------------------------------- a cargo test filter goes after -- (F-04)

{
  const statusWith = async (cmd) => {
    let out;
    await withServer(plannedRepo({ config: { mutation: { targeted: { rust: { cmd } } } } }), async ({ call }) => { out = await call("kukulu_status"); });
    return out;
  };
  isError(await statusWith("cargo test --workspace {filter}"), /^docs\/kukulu\.json mutation\.targeted\.rust\.cmd runs cargo test with \{filter\} before --; cargo test takes one TESTNAME, so a list filter fails\. Write it as "cargo test <options> -- \{filter\}"$/, "a cargo test targeted command with {filter} before -- is refused");
  isError(await statusWith("cargo test {filter} -- --nocapture"), /runs cargo test with \{filter\} before --/, "...also when -- comes after the filter");
  ok(!(await statusWith("cargo test --workspace -- {filter}")).error, "cargo test --workspace -- {filter} loads");
  isError(await statusWith("cargo build --release && cargo test {filter}"), /^docs\/kukulu\.json mutation\.targeted\.rust\.cmd runs cargo test with \{filter\} before --; cargo test takes one TESTNAME, so a list filter fails\. Write it as "cargo test <options> -- \{filter\}"$/, "a cargo test after another cargo command with {filter} before -- is refused");
  isError(await statusWith("cargo fmt -- --check && cargo test {filter}"), /^docs\/kukulu\.json mutation\.targeted\.rust\.cmd runs cargo test with \{filter\} before --; cargo test takes one TESTNAME, so a list filter fails\. Write it as "cargo test <options> -- \{filter\}"$/, "a cargo test whose only -- belongs to an earlier command is refused");
  ok(!(await statusWith("cargo fmt -- --check && cargo test -- {filter}")).error, "cargo fmt -- --check && cargo test -- {filter} loads");
  ok(!(await statusWith("cargo build && cargo test -- {filter}")).error, "cargo build && cargo test -- {filter} loads");
  ok(!(await statusWith("cargo +nightly test -- {filter}")).error, "cargo +nightly test -- {filter} loads");
  ok(!(await statusWith("vendor/bin/phpunit --filter {filter}")).error, "a non-cargo command with {filter} and no -- still loads");
}

// ---------------------------------------------------------------- scripts/runner-probe.mjs (P1-01)

{
  const PROBE = path.join(ROOT, "scripts", "runner-probe.mjs");
  const { spawn } = await import("node:child_process");
  const http = await import("node:http");
  /** Run the script without blocking this process's event loop, so the fake server can answer. */
  const run = (args, env = {}) => new Promise((resolve) => {
    const p = spawn(process.execPath, [PROBE, ...args], { env: { PATH: process.env.PATH, ...env } });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => { stdout += d; });
    p.stderr.on("data", (d) => { stderr += d; });
    p.on("close", (status) => resolve({ status, stdout, stderr, json: (() => { try { return JSON.parse(stdout); } catch { return null; } })() }));
  });
  const serve = async (handler) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => { seen.push({ method: req.method, url: req.url, headers: req.headers, body }); handler(req, res, body); });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
  };
  const json = (res, status, obj) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

  const a = await serve((req, res) => {
    if (req.url === "/v1/models") json(res, 200, { data: [{ id: "m-1" }, { id: "m-2" }] });
    else if (req.url === "/v1/messages" && JSON.parse(req.headers["x-test-nomodel"] ?? "false")) json(res, 200, {});
    else json(res, 200, { model: "served-x" });
  });
  const b = await serve((req, res) => json(res, 200, { ok: true }));
  const c = await serve((req, res) => { res.writeHead(404); res.end("no such\n   model  here"); });
  const hang = await serve(() => {});
  const echo = await serve((req, res) => json(res, 401, { error: `bad header ${req.headers.authorization}` }));
  const straddle = await serve((req, res) => { res.writeHead(401); res.end("x".repeat(280) + " auth was " + req.headers["x-api-key"]); });
  const redirect = await serve((req, res) => { res.writeHead(302, { location: `${a.url}/v1/models` }); res.end(); });
  try {
    const m = await run(["--endpoint", a.url, "--models"]);
    eq(JSON.stringify(m.json.served) + "|" + m.json.ok + "|" + m.json.status + "|" + m.status, '["m-1","m-2"]|true|200|0', "--models lists the ids of data[].id");
    const w = await run(["--endpoint", a.url, "--warm", "served-x"]);
    eq(w.json.reported + "|" + w.status, "served-x|0", "--warm reports the body's model");
    const w2 = await run(["--endpoint", b.url, "--warm", "served-x"]);
    eq(w2.json.ok + "|" + w2.json.reported, "true|null", "--warm reports null when the body has no model");
    const sent = b.seen[0];
    eq(sent.method + "|" + sent.url + "|" + sent.headers["content-type"] + "|" + sent.headers["anthropic-version"], "POST|/v1/messages|application/json|2023-06-01", "--warm sends POST /v1/messages with the json and anthropic-version headers");
    eq(JSON.stringify(JSON.parse(sent.body)), JSON.stringify({ model: "served-x", max_tokens: 1, messages: [{ role: "user", content: "ping" }] }), "...a body of model, max_tokens 1 and one ping message");
    const nf = await run(["--endpoint", c.url, "--models"]);
    eq(nf.json.ok + "|" + nf.json.status + "|" + nf.json.error + "|" + nf.status, "false|404|HTTP 404: no such model here|1", "a 404 with a body is ok false, status 404, error HTTP 404: <body>, exit 1");
    const slow = await run(["--endpoint", hang.url, "--models", "--timeout-ms", "300"]);
    eq(slow.json.error + "|" + slow.json.ok + "|" + slow.status, "no answer within 300 ms|false|1", "a server that never answers is no answer within <N> ms");
    const dead = await serve(() => {});
    const deadUrl = dead.url;
    await dead.close();
    const refused = await run(["--endpoint", deadUrl, "--models", "--timeout-ms", "60000"]);
    ok(refused.json.status === null && /^ECONNREFUSED/.test(refused.json.error) && refused.json.ms < 5000, "a refused connection fails at once with status null");
    const before = a.seen.length;
    const unset = await run(["--endpoint", a.url, "--models", "--token-env", "PROBE_TOKEN"]);
    eq(unset.json.error + "|" + unset.status + "|" + (a.seen.length === before), "the environment variable PROBE_TOKEN is not set|1|true", "an unset token variable is an error before any request");
    await run(["--endpoint", a.url, "--models", "--token-env", "PROBE_TOKEN"], { PROBE_TOKEN: "sekret-123" });
    const withToken = a.seen.at(-1);
    eq(withToken.headers["x-api-key"] + "|" + withToken.headers.authorization, "sekret-123|Bearer sekret-123", "the token reaches the runner as x-api-key and as a Bearer authorization");
    const leak = await run(["--endpoint", echo.url, "--models", "--token-env", "PROBE_TOKEN"], { PROBE_TOKEN: "sekret-123" });
    ok(leak.stdout.includes("<redacted>") && !leak.stdout.includes("sekret-123") && !leak.stderr.includes("sekret-123"), "a runner that echoes the Authorization header in a 401 body does not leak the token");
    const tok = "sk-SECRETTOKEN-0123456789abcdef";
    const cut = await run(["--endpoint", straddle.url, "--models", "--token-env", "PROBE_TOKEN"], { PROBE_TOKEN: tok });
    ok(!cut.stdout.includes(tok.slice(0, 8)) && !cut.stderr.includes(tok.slice(0, 8)) && /^HTTP 401: /.test(cut.json.error), "a token that straddles the 300-character cut is not leaked, not even in part");
    const seenA = a.seen.length;
    const red = await run(["--endpoint", redirect.url, "--models"]);
    ok(red.json.ok === false && red.json.status === 302 && a.seen.length === seenA, "a redirect is not followed");
    eq(m.stdout.split("\n").filter(Boolean).length + "|" + m.stdout.endsWith("\n"), "1|true", "the probe prints exactly one line");
    for (const [name, args] of [
      ["no --endpoint", ["--models"]],
      ["an endpoint with a path", ["--endpoint", "http://x.test/v1", "--models"]],
      ["an endpoint with credentials", ["--endpoint", "http://u:p@x.test", "--models"]],
      ["an endpoint that is not http", ["--endpoint", "ftp://x.test", "--models"]],
      ["both modes", ["--endpoint", a.url, "--models", "--warm", "x"]],
      ["neither mode", ["--endpoint", a.url]],
      ["--warm without an id", ["--endpoint", a.url, "--warm"]],
      ["a bad --timeout-ms", ["--endpoint", a.url, "--models", "--timeout-ms", "0"]],
      ["a bad --token-env", ["--endpoint", a.url, "--models", "--token-env", "lower"]],
      ["an unknown option", ["--endpoint", a.url, "--models", "--frob"]],
    ]) {
      const r = await run(args);
      ok(r.status === 2 && r.stdout === "" && /^usage: node scripts\/runner-probe\.mjs/m.test(r.stderr), `usage error: ${name} returns 2 with usage on stderr and nothing on stdout`);
    }
  } finally {
    for (const s of [a, b, c, hang, echo, straddle, redirect]) await s.close();
  }
  if (process.env.KUKULU_RUNNER_IT === "1" && process.env.KUKULU_RUNNER_IT_ENDPOINT) {
    const real = await run(["--endpoint", process.env.KUKULU_RUNNER_IT_ENDPOINT, "--models"]);
    ok(real.status === 0 && real.json.served.length > 0, "a real runner answers --models with a non-empty served list");
  } else {
    console.log("# skipped: set KUKULU_RUNNER_IT=1 and KUKULU_RUNNER_IT_ENDPOINT=<url> to probe a real runner");
  }
}

// ---------------------------------------------------------------- scripts/runner-probe.mjs --shape (P2-01)

{
  const PROBE = path.join(ROOT, "scripts", "runner-probe.mjs");
  const { spawn } = await import("node:child_process");
  const http = await import("node:http");
  const { SHAPE_MAX_TOKENS, HARNESS_SHAPE } = await import("../scripts/runner-probe.mjs");
  const run = (args, env = {}) => new Promise((resolve) => {
    const p = spawn(process.execPath, [PROBE, ...args], { env: { PATH: process.env.PATH, ...env } });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => { stdout += d; });
    p.stderr.on("data", (d) => { stderr += d; });
    p.on("close", (status) => resolve({ status, stdout, stderr, json: (() => { try { return JSON.parse(stdout); } catch { return null; } })() }));
  });
  const serve = async (handler) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => { seen.push({ method: req.method, url: req.url, headers: req.headers, body }); handler(req, res, body); });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
  };
  const reply = (res, status, obj) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  const codeOf = (body) => /The code is ([0-9a-f]+)\./.exec(JSON.parse(body).messages[1].content[0].text)?.[1];
  const FIXTURES = path.join(ROOT, "test", "fixtures", "runners");

  // answers by the first path segment of the model name the test asks for
  const fake = await serve((req, res, body) => {
    const m = JSON.parse(body).model;
    const code = codeOf(body);
    if (m === "returns") reply(res, 200, { model: "served-x", stop_reason: "tool_use", content: [{ type: "tool_use", name: "kukulu_ready", input: { code } }] });
    else if (m === "other") reply(res, 200, { model: "served-x", stop_reason: "tool_use", content: [{ type: "tool_use", name: "kukulu_ready", input: { code: "00000000" } }] });
    else if (m === "nocode") reply(res, 200, { model: "served-x", stop_reason: "tool_use", content: [{ type: "tool_use", name: "kukulu_ready", input: {} }] });
    else if (m === "text") reply(res, 200, { model: "served-x", stop_reason: "end_turn", content: [{ type: "text", text: "hello" }] });
    else if (m === "cut") reply(res, 200, { model: "served-x", stop_reason: "max_tokens", content: [{ type: "text", text: "..." }] });
    else if (m === "plain") { res.writeHead(200); res.end("not json"); }
    else if (m === "template") { res.writeHead(400, { "content-type": "application/json" }); res.end(fs.readFileSync(path.join(FIXTURES, "template-error-400.json"), "utf8")); }
    else if (m === "unknown") { res.writeHead(404, { "content-type": "application/json" }); res.end(fs.readFileSync(path.join(FIXTURES, "unknown-model-404.json"), "utf8")); }
    else if (m === "echo") { res.writeHead(401); res.end(`bad key ${req.headers["x-api-key"]} / ${req.headers.authorization}`); }
    else reply(res, 200, { model: "served-x", stop_reason: "tool_use", content: [{ type: "tool_use", name: "kukulu_ready", input: { code } }] });
  });
  try {
    const first = await run(["--endpoint", fake.url, "--shape", "returns"]);
    const sent = JSON.parse(fake.seen[0].body);
    eq(typeof sent.system + "|" + sent.messages.map((m) => m.role).join(",") + "|" + sent.messages.every((m) => Array.isArray(m.content) && m.content.length === 1 && m.content[0].type === "text") + "|" + sent.tools.length, "string|user,system|true|1", "the shape request has a string system, the two messages in order with those roles and list content, and exactly one tool");
    eq(fake.seen[0].method + "|" + fake.seen[0].url + "|" + fake.seen[0].headers["anthropic-version"], "POST|/v1/messages|2023-06-01", "...as POST /v1/messages with the anthropic-version header");
    eq(sent.max_tokens, SHAPE_MAX_TOKENS, "max_tokens equals the exported SHAPE_MAX_TOKENS");
    eq(sent.model + "|" + ("tool_choice" in sent), "returns|false", "the model is the served id, and there is no tool_choice");
    const c1 = codeOf(fake.seen[0].body);
    await run(["--endpoint", fake.url, "--shape", "returns"]);
    const c2 = codeOf(fake.seen[1].body);
    ok(/^[0-9a-f]{8}$/.test(c1) && /^[0-9a-f]{8}$/.test(c2) && c1 !== c2, "the code is eight hex characters and differs between two runs");
    ok(sent.messages[1].content[0].text.includes(c1) && !JSON.stringify([sent.system, sent.messages[0], sent.tools]).includes(c1), "the code appears only in the later system message");
    eq(first.json.toolUse + "|" + first.json.delivered, "true|true", "a reply that returns the code gives toolUse true and delivered true");
    eq(first.json.stop + "|" + first.json.checkedAgainst + "|" + JSON.stringify(first.json.covers) + "|" + first.json.reported + "|" + first.status, `tool_use|${HARNESS_SHAPE.checkedAgainst}|${JSON.stringify(HARNESS_SHAPE.covers)}|served-x|0`, "the success line carries stop, checkedAgainst and covers");
    eq((await run(["--endpoint", fake.url, "--shape", "other"])).json.delivered, false, "a reply with another code gives delivered false");
    eq((await run(["--endpoint", fake.url, "--shape", "nocode"])).json.delivered, false, "a tool call with no code gives delivered false");
    const text = (await run(["--endpoint", fake.url, "--shape", "text"])).json;
    eq(text.toolUse + "|" + text.delivered + "|" + text.stop, "false|null|end_turn", "a text reply gives toolUse false and delivered null");
    const cut = (await run(["--endpoint", fake.url, "--shape", "cut"])).json;
    eq(cut.toolUse + "|" + cut.delivered + "|" + cut.stop, "null|null|max_tokens", "stop_reason max_tokens with no tool block gives toolUse null");
    const plain = (await run(["--endpoint", fake.url, "--shape", "plain"])).json;
    eq(plain.ok + "|" + plain.toolUse + "|" + plain.delivered + "|" + plain.stop, "true|false|null|null", "a 2xx body that is not JSON gives toolUse false, delivered null and stop null");
    const tmpl = await run(["--endpoint", fake.url, "--shape", "template"]);
    const wording = JSON.parse(fs.readFileSync(path.join(FIXTURES, "template-error-400.json"), "utf8"));
    eq(tmpl.json.ok + "|" + tmpl.status + "|" + tmpl.json.status, "false|1|400", "the recorded template error gives ok false and exit 1");
    ok(tmpl.json.error.startsWith("HTTP 400: ") && tmpl.json.error.includes("Unable to generate parser for this template") && tmpl.json.error.includes(wording.error.message.split(" ").slice(0, 4).join(" ")), "...with the error's first words");
    const unknown = await run(["--endpoint", fake.url, "--shape", "unknown"]);
    eq(unknown.json.ok + "|" + unknown.json.status + "|" + unknown.status, "false|404|1", "a 404 for an unknown model gives ok false and exit 1");
    const echoed = await run(["--endpoint", fake.url, "--shape", "echo", "--token-env", "PROBE_TOKEN"], { PROBE_TOKEN: "sekret-456" });
    const seenToken = fake.seen.at(-1).headers;
    ok(seenToken["x-api-key"] === "sekret-456" && seenToken.authorization === "Bearer sekret-456" && !echoed.stdout.includes("sekret-456") && echoed.stdout.includes("<redacted>"), "the token reaches the fake in both headers and is absent from the output when the fake echoes it");
    for (const [name, args] of [
      ["--shape with no id", ["--endpoint", fake.url, "--shape"]],
      ["--shape followed by an option", ["--endpoint", fake.url, "--shape", "--timeout-ms", "5"]],
      ["--shape with --warm", ["--endpoint", fake.url, "--shape", "x", "--warm", "x"]],
      ["--shape with --models", ["--endpoint", fake.url, "--shape", "x", "--models"]],
    ]) {
      const r = await run(args);
      ok(r.status === 2 && r.stdout === "" && /^usage: node scripts\/runner-probe\.mjs/m.test(r.stderr) && /--shape <served id>/.test(r.stderr), `usage error: ${name} returns 2 with the usage text`);
    }
    like((await run(["--endpoint", fake.url, "--shape"])).stderr, /^runner-probe: --shape needs a served model id\n/, "--shape with no id says so");
  } finally {
    await fake.close();
  }
  if (process.env.KUKULU_RUNNER_IT === "1" && process.env.KUKULU_RUNNER_IT_ENDPOINT) {
    const list = await run(["--endpoint", process.env.KUKULU_RUNNER_IT_ENDPOINT, "--models"]);
    const real = await run(["--endpoint", process.env.KUKULU_RUNNER_IT_ENDPOINT, "--shape", list.json?.served?.[0] ?? "unknown"]);
    console.log(`# shape: toolUse ${real.json?.toolUse}, delivered ${real.json?.delivered}, stop ${real.json?.stop}`);
    ok(real.json !== null && real.stdout.trim().split("\n").length === 1, "a real runner's --shape prints one JSON line");
  }
}

finish();
