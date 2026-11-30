// kukulu_status and kukulu_next: the decision table that decides which agent
// runs next. Every branch of `next()` gets a case here, because a wrong answer
// sends an unattended flight down the wrong stage.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  ROOT, ONE_RULE, finish, ok, eq, like, isError,
  mkDir, mkFakeGpg, specRepo, plannedRepo, withServer, useLegacyLayout, mkBareRemote, mkFakeGhBin,
  writeFile, readFile, hasFile, setState, markTasks, git, subject, planDoc, progressDoc, DEFAULT_TASKS,
  cleanroomRepo, addPlan, logCall, mkFakeProbe, writeGlobalConfig,
} from "./harness.mjs";
import { readEntries } from "../mcp/cleanroom.mjs";

const ALL_DONE = { "P0-01": "x", "P0-02": "x", "P0-03": "x" };

// -------------------------------------------------------------- outside a repo

await withServer(mkDir(), async ({ call }) => {
  const s = await call("kukulu_status");
  eq(s.git.inRepo, false, "status reports a non-repository honestly");
  eq(s.specPresent, false, "status reports a missing SPEC");
  eq(s.counts, null, "status has no counts without PROGRESS.md");
  const n = await call("kukulu_next");
  eq(n.stage, "halt", "no SPEC anywhere → halt");
  like(n.reason, /SPEC\.md/, "the halt reason names the missing SPEC");
  eq(n.agent, null, "a halt has no agent to delegate to");
});

// -------------------------------------------------------------- plan stage

await withServer(specRepo(), async ({ call }) => {
  let n = await call("kukulu_next");
  eq(n.stage, "plan", "SPEC alone → plan");
  eq(n.agent, "kukulu:planner", "the plan stage delegates to the planner");
  eq(n.agentFallback, true, "with nothing generated yet, the stage falls back to the plugin agent");
  eq(n.fallbackAgent, "kukulu:planner", "the fallback agent is always named");
  eq(n.restartRequired, false, "an Anthropic-routed role never needs a restart");
  eq(n.round, 0, "a fresh flight is round 0");
  like(n.prompt, /docs\/SPEC\.md/, "the planner prompt points at the spec");
  like(n.prompt, /Do not write implementation code/, "the planner prompt forbids coding");

  await call("kukulu_agents_sync");
  n = await call("kukulu_next");
  eq(n.agentFallback, true, "this process created the agents directory itself, so fallback stays in effect");
  eq(n.agent, "kukulu:planner", "...and next names the plugin agent outright, not a generated one that cannot load yet (cleanflate F-22)");
  eq(n.restartRequired, false, "still no restart needed for an Anthropic-routed role");
});

// A role routed to a model the Agent tool cannot name, with nothing generated yet.
{
  const repo = specRepo();
  writeFile(repo, "docs/kukulu.json", JSON.stringify({ verify: ["true"], roles: { planner: { model: "Ollama/x" } } }, null, 2) + "\n");
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.agent, null, "a router-routed role with nothing generated has no agent to spawn");
    eq(n.agentFallback, true, "the file is absent, so fallback would apply if it could");
    eq(n.restartRequired, true, "but the Agent tool cannot name the model directly, so a restart is required");
  });
}

// F-02 (0.3.1 flight feedback): the Agent tool's `model` parameter takes only
// a family alias, so a fallback spawn for a role routed to a full claude-* id
// must be handed the alias — and told it is an approximation.
const routedReviewRepo = (model) => {
  const repo = plannedRepo();
  const cfgPath = path.join(repo, "docs/kukulu.json");
  const c = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  writeFile(repo, "docs/kukulu.json", JSON.stringify({ ...c, roles: { reviewer: { model } } }, null, 2) + "\n");
  markTasks(repo, ALL_DONE);
  setState(repo, { implemented: true });
  return repo;
};

for (const [model, agentModel, exact, label] of [
  ["claude-opus-5-5", "opus", false, "a full claude-* id maps to its family alias and is flagged inexact"],
  ["claude-fable-5-1", "fable", false, "a full fable id maps to fable"],
  ["sonnet", "sonnet", true, "an alias is passed through and exact"],
  ["inherit", null, true, "inherit means pass no model"],
]) {
  await withServer(routedReviewRepo(model), async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "review", `${model}: at the review stage`);
    eq(n.agentFallback, true, `${model}: nothing generated, so fallback applies`);
    eq(n.agentModel, agentModel, `${model}: ${label}`);
    eq(n.agentModelExact, exact, `${model}: agentModelExact`);
    eq(n.restartRequired, false, `${model}: reachable, so no restart`);
    eq(n.model, model, `${model}: model is still the routed value, for display`);
  });
}

await withServer(routedReviewRepo("claude-mystery-9"), async ({ call }) => {
  const n = await call("kukulu_next");
  eq(n.restartRequired, true, "a claude-* id of an unknown family is unreachable under fallback, like a non-Anthropic model");
  eq(n.agent, null, "...and has no agent to spawn");
});

await withServer(plannedRepo(), async ({ call }) => {
  await call("kukulu_agents_sync");
  const done = await call("kukulu_next");
  ok("agentModel" in done && "agentModelExact" in done, "every stage result carries agentModel and agentModelExact");
});

// A half-written plan is not a plan.
for (const missing of ["docs/PLAN.md", "docs/PROGRESS.md", "docs/kukulu.json"]) {
  const repo = plannedRepo();
  fs.rmSync(path.join(repo, missing));
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "plan", `missing ${missing} → back to plan`);
  });
}

// -------------------------------------------------------------- the plan-stage signing probe (B-04)

function archivedSpecRepo(policy) {
  const repo = specRepo("# Spec 2\n");
  writeFile(repo, "docs/flights/x/SPEC.md", "# Spec 1\n");
  writeFile(repo, "docs/flights/x/kukulu.json", JSON.stringify({ verify: ["true"], policies: { signing: policy } }) + "\n");
  setState(repo, { archived: { slug: "x", dir: "docs/flights/x", at: "2026-01-01T00:00:00Z" } });
  git(repo, ["config", "--local", "--unset", "commit.gpgsign"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: archived"]);
  return repo;
}

/** The operator's own signing in a temp global config; `failing` makes the fake gpg refuse to sign. */
function operatorSigning(failing) {
  const gpg = mkFakeGpg(failing ? { failAfter: 0 } : {});
  const file = path.join(path.dirname(gpg), "gitconfig");
  fs.writeFileSync(file, `[commit]\n\tgpgsign = true\n[gpg]\n\tformat = openpgp\n\tprogram = ${gpg}\n[user]\n\tsigningkey = 0123456789ABCDEF\n`);
  return { env: { GIT_CONFIG_GLOBAL: file } };
}

const PROBE_PREFIX = /^policies\.signing is 'required' and the signing probe failed: /;

for (const [label, policy, failing, probeReason] of [
  ["a required policy with a failing signer stops before planning", "required", true, true],
  ["a required policy with a working signer gives the plan reason", "required", false, false],
  ["an auto policy with a failing signer gives the plan reason", "auto", true, false],
]) {
  const repo = archivedSpecRepo(policy);
  const cfgBefore = readFile(repo, ".git/config");
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "plan", `${label}: the stage is plan`);
    if (probeReason) like(n.reason, PROBE_PREFIX, "...with the probe failure as the reason");
    else like(n.reason, /^no plan on disk/, "...with today's reason");
    eq(git(repo, ["status", "--porcelain"]), "", "...and no file changed");
    eq(readFile(repo, ".git/config"), cfgBefore, "...nor the local git config");
  }, operatorSigning(failing));
}

// -------------------------------------------------------------- implement stage

{
  const note = "Commits in this run are unsigned and kukulu_pr_finalize will not wait for signatures.";
  const repo = plannedRepo();
  setState(repo, { signing: "none" });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    ok(n.prompt.trimEnd().endsWith(note), "the Run policies sentence carries the signing note");
  });
  const on = plannedRepo();
  setState(on, { signing: "on" });
  await withServer(on, async ({ call }) => {
    const n = await call("kukulu_next");
    ok(!n.prompt.includes("kukulu_pr_finalize will"), "...and not when signing is on");
  });
}

await withServer(plannedRepo(), async ({ call }) => {
  const s = await call("kukulu_status");
  eq(s.counts.total, 3, "status counts every task");
  eq(s.counts.open, 3, "open counts todo plus in-progress");
  eq(s.branch, "(set by implement)", "status reads the Branch header verbatim");
  eq(s.reviewRoundsInPlan, 0, "a fresh plan has no review-fix sections");

  const n = await call("kukulu_next");
  eq(n.stage, "implement", "open tasks → implement");
  eq(n.agent, "kukulu:implementer", "the implement stage delegates to the implementer");
  like(n.reason, /3 open task/, "the reason counts the open tasks");
  like(n.prompt, /initial build/, "round 0's prompt says this is the initial build");
  like(n.prompt, /never ask a question/i, "the implementer prompt states the unattended contract");
});

// Round > 0 changes the prompt's framing.
{
  const repo = plannedRepo();
  setState(repo, { round: 2 });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.round, 2, "next reports the current round");
    eq(n.reviewRound, 3, "reviewRound is always round + 1");
    like(n.prompt, /review-fix round 2/, "a fix round's prompt names the round");
    like(n.prompt, /R2-\*/, "a fix round's prompt names the R-task pattern");
  });
}

// reviewRound tracks round + 1 everywhere in the decision table, including
// kukulu_status, not only the implement-stage prompt above.
for (const round of [0, 1, 5]) {
  const repo = plannedRepo();
  setState(repo, { round });
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).reviewRound, round + 1, `status reports reviewRound as round + 1 at round ${round}`);
    eq((await call("kukulu_next")).reviewRound, round + 1, `next reports reviewRound as round + 1 at round ${round}`);
  });
}

// The review stage's own prompt states the round it must be stamped with.
{
  const repo = plannedRepo();
  markTasks(repo, ALL_DONE);
  setState(repo, { implemented: true });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "review", "implemented and unreviewed → review");
    eq(n.reviewRound, 1, "the first review is round 1");
    like(n.prompt, /This review is round 1/, "the review prompt states its own round");
    like(n.prompt, /Round: 1.*docs\/REVIEW\.md/, "...and exactly what to write in REVIEW.md");
    like(n.prompt, /R1-<nn>/, "...and the id prefix for any same-round dependsOn");
  });
}

// status reads the lock's counter, in either format, or reports null.
{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).lockCounter, null, "no lock means no counter to report");
  });
}
{
  const repo = plannedRepo();
  writeFile(repo, ".kukulu/implement.lock", "3\n");
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).lockCounter, 3, "a legacy bare-number lock still reads back its count");
  });
}
{
  const repo = plannedRepo();
  writeFile(repo, ".kukulu/implement.lock", '{"count":7,"round":1}\n');
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).lockCounter, 7, "a JSON lock's count is read directly");
  });
}

// A lock with no open tasks means a run died before its handoff.
{
  const repo = plannedRepo();
  markTasks(repo, ALL_DONE);
  writeFile(repo, ".kukulu/implement.lock", "3\n");
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "a stale lock sends the flight back to implement");
    like(n.reason, /before kukulu_run_finish/, "the reason explains the stale lock");
  });
}

// No lock, no open tasks, nothing recorded: the handoff still has to happen.
{
  const repo = plannedRepo();
  markTasks(repo, ALL_DONE);
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "zero open tasks but no handoff → implement");
    like(n.reason, /no handoff recorded/, "the reason names the missing handoff");
  });
}

// -------------------------------------------------------------- review, summary, done

{
  const repo = plannedRepo();
  markTasks(repo, ALL_DONE);
  setState(repo, { implemented: true });
  await withServer(repo, async ({ call }) => {
    let n = await call("kukulu_next");
    eq(n.stage, "review", "implemented and unreviewed → review");
    eq(n.agent, "kukulu:reviewer", "the review stage delegates to the reviewer");
    like(n.prompt, /exactly once/, "the reviewer prompt caps the verdict at one submission");

    setState(repo, { reviewed: true, verdict: "APPROVED" });
    n = await call("kukulu_next");
    eq(n.stage, "summarize", "approved and unsummarized → summarize");
    eq(n.agent, "kukulu:summarizer", "the summarize stage delegates to the summarizer");

    setState(repo, { summarized: true });
    n = await call("kukulu_next");
    eq(n.stage, "done", "summarized → done");
    like(n.reason, /ready for a human to merge/, "done tells the human what is theirs to do");
  });
}

// CHANGES REQUESTED with nothing open is an impossible state; say so loudly.
{
  const repo = plannedRepo();
  markTasks(repo, ALL_DONE);
  setState(repo, { implemented: true, reviewed: true, verdict: "CHANGES REQUESTED" });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "halt", "changes requested with no fix tasks → halt");
    like(n.reason, /kukulu_review_submit should have queued them/, "the halt reason names the culprit");
  });
}

// -------------------------------------------------------------- round caps

// The round-cap decision belongs solely to kukulu_review_submit (V3-10);
// next() never re-derives it from round/maxRounds — open tasks past a round
// review_submit did *not* itself halt are still just the next implement
// stage, exactly like any other round. See test/review.mjs for the actual
// convergence and hard-cap halting behaviour.
{
  const repo = plannedRepo({ config: { maxRounds: 2 } });
  setState(repo, { round: 3 });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "open tasks send the flight to implement regardless of round or maxRounds; only state.halted can stop it");
  });
}

{
  const repo = plannedRepo();
  setState(repo, { halted: "stopped by hand" });
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "halt", "a halted state stays halted");
    eq(n.reason, `stopped by hand — once the cause is fixed, call kukulu_run_resume({ reason: "<what you fixed>" })`, "the recorded halt reason is passed through, followed by the resume instruction");
  });
}

// -------------------------------------------------------------- verdict parsing

for (const [body, expected, label] of [
  ["# Review\n**Verdict**: APPROVED\n", "APPROVED", "bold verdict"],
  ["# Review\nVerdict: CHANGES REQUESTED\n", "CHANGES REQUESTED", "plain verdict"],
  ["# Review\n**Verdict**: `APPROVED`\n", "APPROVED", "backticked verdict"],
  ["# Review\n**Verdict**: approved\n", "APPROVED", "lowercase verdict"],
  ["# Review\nRound: 4\n**Verdict:** APPROVED\n", "APPROVED", "verdict with the colon inside the bold"],
  ["# Review\n## Verdict\n\n**CHANGES REQUESTED**\n", "CHANGES REQUESTED", "verdict under its own heading"],
  ["# Review\n- **Verdict:** `approved`\n", "APPROVED", "verdict in a list item"],
  ["# Review\nThe verdict is pending; nothing is APPROVED yet.\n", null, "verdict word in prose"],
  ["# Review\nno verdict here\n", null, "missing verdict"],
]) {
  const repo = plannedRepo();
  writeFile(repo, "docs/REVIEW.md", body);
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.reviewVerdictInFile, expected, `status reads the ${label} from REVIEW.md`);
  });
}

// -------------------------------------------------------------- flight options (2026-09-30 cleanflate F-20)

{
  const today = new Date().toISOString().slice(0, 10);
  const line = (k, n, was) => `- ${today}: ${k} set to ${n} (was ${was}) by the operator through kukulu_flight_options.`;
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_options", { maxRounds: 5, maxRoundsHard: 8 });
    const plan = readFile(repo, "docs/PLAN.md");
    ok(plan.includes(`## Decisions\n\n- none\n${line("maxRounds", 5, 3)}\n${line("maxRoundsHard", 8, 6)}\n\n## Phase 0`), "a raised cap is recorded in PLAN.md's Decisions, before the next heading");
    eq(git(repo, ["show", "--name-only", "--format=", "HEAD"]).split("\n").sort().join(","), "docs/PLAN.md,docs/kukulu.json", "...and PLAN.md is in the same commit as docs/kukulu.json");
    const before = readFile(repo, "docs/PLAN.md");
    await call("kukulu_flight_options", { maxRounds: 5 });
    eq(readFile(repo, "docs/PLAN.md"), before, "an unchanged cap writes nothing to PLAN.md");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, "docs/PLAN.md", readFile(repo, "docs/PLAN.md").replace("## Decisions\n\n- none\n\n", ""));
  git(repo, ["commit", "-qam", "plan without decisions"]);
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_options", { maxRounds: 4 });
    const plan = readFile(repo, "docs/PLAN.md");
    ok(plan.endsWith(`\n\n## Decisions\n\n- ${new Date().toISOString().slice(0, 10)}: maxRounds set to 4 (was 3) by the operator through kukulu_flight_options.\n`), "a missing Decisions section is created");
  });
}

{
  const repo = plannedRepo();
  const hook = path.join(repo, ".git", "hooks", "commit-msg");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\nif head -n1 \"$1\" | grep -q '^chore: flight options'; then echo rejected >&2; exit 1; fi\n");
  fs.chmodSync(hook, 0o755);
  const plan = readFile(repo, "docs/PLAN.md");
  const cfgText = readFile(repo, "docs/kukulu.json");
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_options", { maxRounds: 9 }), /commit failed/, "a failed flight-options commit is an error");
    eq(readFile(repo, "docs/PLAN.md") + "|" + readFile(repo, "docs/kukulu.json"), plan + "|" + cfgText, "...PLAN.md and kukulu.json are byte-identical");
    eq(git(repo, ["diff", "--cached", "--name-only"]), "", "...nothing is staged");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...and HEAD did not move");
  });
}

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_options", {}), /pass at least one of maxRounds, maxRoundsHard/, "an empty options call is refused");
    isError(await call("kukulu_flight_options", { maxRounds: 0 }), /maxRounds must be a positive integer/, "a non-positive bound is refused");
    const r = await call("kukulu_flight_options", { maxRounds: 6, maxRoundsHard: 6 });
    eq(JSON.stringify(r.before), JSON.stringify({ maxRounds: 3, maxRoundsHard: 6 }), "the previous bounds are reported");
    eq(JSON.stringify(r.after), JSON.stringify({ maxRounds: 6, maxRoundsHard: 6 }), "...and the new ones");
    eq(git(repo, ["log", "-1", "--format=%s"]), "chore: flight options (maxRounds=6, maxRoundsHard=6)", "the change is one commit");
    const c = JSON.parse(readFile(repo, "docs/kukulu.json"));
    eq(c.maxRounds, 6, "docs/kukulu.json carries the new bound");
    eq(JSON.stringify(c.verify), JSON.stringify(["true"]), "...and keeps everything else");
    const again = await call("kukulu_flight_options", { maxRounds: 6 });
    eq(again.commit, null, "applying the same options twice commits nothing");
  });
}

// ---------------------------------------------------------------- resume (S-09)

{
  const repo = plannedRepo();
  const halted = "round 4 is non-converging, the 3rd non-converging round";
  setState(repo, { halted, haltCap: { cap: "maxRounds", round: 4, nonConverging: 3 } });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: halted"]);
  await withServer(repo, async ({ call }) => {
    const cfgBefore = readFile(repo, "docs/kukulu.json");
    const stateBefore = readFile(repo, ".kukulu/state.json");
    isError(await call("kukulu_flight_options", { maxRounds: 3, resume: true }), /pass maxRounds: 4 or more/, "resume with a bound that does not lift the cap is refused, naming 4");
    eq(readFile(repo, "docs/kukulu.json"), cfgBefore, "...docs/kukulu.json is unchanged");
    eq(readFile(repo, ".kukulu/state.json"), stateBefore, "...and so is state");
    isError(await call("kukulu_flight_options", { resume: true }), /pass at least one of/, "resume alone is refused");
    isError(await call("kukulu_flight_options", { maxRounds: 4, resume: "yes" }), /resume must be a boolean/, "a non-boolean resume is refused");
    const head = git(repo, ["rev-list", "--count", "HEAD"]);
    const r = await call("kukulu_flight_options", { maxRounds: 4, resume: true });
    eq(r.resumed, true, "a lifting resume succeeds");
    eq(Number(git(repo, ["rev-list", "--count", "HEAD"])) - Number(head), 1, "...in one commit");
    eq(subject(repo), "chore: flight options (maxRounds=4, resume)", "...with the resume subject");
    const st = JSON.parse(readFile(repo, ".kukulu/state.json"));
    ok(st.halted === null && st.haltCap === undefined, "...and halted and haltCap are cleared");
    eq((await call("kukulu_next")).stage, "implement", "the flight goes on to implement");
    isError(await call("kukulu_flight_options", { maxRounds: 5, resume: true }), /not halted; there is nothing to resume/, "resume when not halted is refused");
  });
}

{
  const repo = plannedRepo();
  setState(repo, { halted: "stopped by hand" });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_options", { maxRounds: 9, resume: true }), /not a round-cap halt.*stopped by hand/, "an operator halt is never cleared by resume, and the refusal names the reason");
  });
}

{
  const repo = plannedRepo();
  setState(repo, { halted: "hard", haltCap: { cap: "maxRoundsHard", round: 4 } });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_options", { maxRoundsHard: 3, resume: true }), /maxRoundsHard: 4 or more/, "a hard cap needs maxRoundsHard >= the round");
    const r = await call("kukulu_flight_options", { maxRoundsHard: 4, resume: true });
    eq(r.resumed, true, "maxRoundsHard: 4 lifts a hard cap at round 4");
  });
}

await withServer(specRepo(), async ({ call }) => {
  isError(await call("kukulu_flight_options", { maxRoundsHard: 4 }), /does not exist yet[\s\S]*plan stage/, "options are refused before the plan exists");
});

// -------------------------------------------------------------- counts and config

{
  const repo = plannedRepo();
  markTasks(repo, { "P0-01": "x", "P0-02": "!", "P0-03": "-" });
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.counts.done, 1, "done is counted");
    eq(s.counts.blocked, 1, "blocked is counted");
    eq(s.counts.skipped, 1, "skipped is counted");
    eq(s.counts.open, 0, "blocked and skipped are not open");
    eq(s.blocked.join(","), "P0-02", "status lists blocked ids");
    eq(s.skipped.join(","), "P0-03", "status lists skipped ids");
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "blocked tasks do not hold the flight open");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, "docs/kukulu.json", "{ this is not json }");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), /not valid JSON/, "a corrupt kukulu.json is reported, not swallowed");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, ".kukulu/state.json", "{ truncated");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.state.round, 0, "a corrupt state.json falls back to defaults rather than failing");
  });
}

// A PROGRESS.md without the section the parser needs is a hard error, not a guess.
{
  const repo = plannedRepo();
  writeFile(repo, "docs/PROGRESS.md", "# progress\nno sections here\n");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), /no '## Tasks' section/, "a PROGRESS.md with no Tasks section is rejected");
  });
}

// Log lines that look like tasks must not be counted as tasks.
{
  const repo = plannedRepo();
  const p = path.join(repo, "docs/PROGRESS.md");
  fs.writeFileSync(p, fs.readFileSync(p, "utf8") + "\n### P0-01 — abc1234\n- [ ] P9-99 not a task\n");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.counts.total, 3, "checkbox lines under ## Log are not tasks");
  });
}

// -------------------------------------------------------------- git facts

{
  const repo = plannedRepo();
  git(repo, ["checkout", "-q", "-b", "build/2020-01-01"]);
  writeFile(repo, "dirty.txt", "x");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.git.branch, "build/2020-01-01", "status reports the current branch");
    eq(s.git.dirty, true, "status notices an unclean tree");
    eq(s.git.hasOrigin, false, "status notices there is no origin");
    like(s.git.head, /^[0-9a-f]{7,}$/, "status reports a short head sha");
  });
}

// ---------------------------------------------------------------- artifacts (S-08)

{
  // an untracked kukulu.json with no plan is a stray artifact (project-c F-04)
  const repo = specRepo();
  writeFile(repo, "docs/kukulu.json", "{}\n");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.artifacts["kukulu.json"], "untracked", "an unstaged kukulu.json is untracked");
    eq(s.artifacts["PLAN.md"], "absent", "...PLAN.md is absent");
    eq(s.artifacts["SPEC.md"], "tracked", "...SPEC.md is tracked");
    eq(Object.keys(s.artifacts).join(","), "SPEC.md,PLAN.md,PROGRESS.md,HANDOFF.md,REVIEW.md,SUMMARY.md,kukulu.json", "...and the keys are exactly the seven artifacts");
    eq(s.strayArtifacts.join(","), "kukulu.json", "...so it is a stray artifact");
  });
}

{
  // mutant (b): strayArtifacts only while PLAN.md is absent
  const repo = plannedRepo();
  writeFile(repo, "docs/HANDOFF.md", "# handoff\n");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.artifacts["HANDOFF.md"], "untracked", "an untracked artifact beside a present plan is not stray: it is untracked");
    eq(s.strayArtifacts.length, 0, "...and strayArtifacts is empty");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, "docs/PLAN.md", readFile(repo, "docs/PLAN.md") + "\nedit\n");
  await withServer(repo, async ({ call }) => {
    const s = await call("kukulu_status");
    eq(s.artifacts["PLAN.md"], "modified", "a modified tracked artifact is modified");
    eq(s.strayArtifacts.length, 0, "...and nothing is stray");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, "docs/REVIEW.md", "# early\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "review: round 1 (on main)"]);
  git(repo, ["checkout", "-q", "-b", "build/2020-01-01"]);
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).lastReviewCommit, null, "lastReviewCommit is null with no review on the branch (main's own review: commit is not reported)");
    writeFile(repo, "docs/REVIEW.md", "# later\n");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "review: round 1"]);
    eq((await call("kukulu_status")).lastReviewCommit, git(repo, ["rev-parse", "--short", "HEAD"]), "after a review commit on the branch, its short sha");
  });
}

// ---------------------------------------------------------------- archive (S-07)

{
  const repo = plannedRepo({ config: { flight: "w1" } });
  setState(repo, { summarized: true, verdict: "APPROVED", reviewed: true, implemented: true });
  git(repo, ["checkout", "-q", "-b", "build/2020-01-01"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: build summary"]);
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_archive");
    const n = await call("kukulu_next");
    eq(n.stage, "done", "after an archive, kukulu_next is done");
    like(n.reason, /flight w1 is archived in docs\/flights\/w1/, "...and the reason names the slug");
    writeFile(repo, "docs/SPEC.md", "# Next spec\n");
    eq((await call("kukulu_next")).stage, "plan", "once SPEC.md changes, the stage is plan");
  });
}

{
  const repo = plannedRepo({ config: { flight: "w1" } });
  setState(repo, { summarized: true, verdict: "APPROVED", reviewed: true, implemented: true, timeline: [{ event: "start", stage: "summarize", round: 0, at: "2026-01-01T00:00:00.000Z" }, { event: "end", stage: "summarize", round: 0, at: "2026-01-01T00:01:00.000Z" }] });
  git(repo, ["checkout", "-q", "-b", "build/2020-01-01"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: build summary"]);
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_archive");
    const head = git(repo, ["rev-parse", "HEAD"]);
    const live = readFile(repo, ".kukulu/state.json");
    const n = await call("kukulu_next");
    eq(n.stage + "|" + git(repo, ["rev-parse", "HEAD"]) + "|" + (readFile(repo, ".kukulu/state.json") === live), `done|${head}|true`, "kukulu_next after an archive with a closed span moves no HEAD and leaves .kukulu/state.json byte-identical");
  });
}

for (const [config, re, label] of [
  [{ flight: "Bad" }, /flight must be a slug/, "flight: Bad"],
  [{ policies: { archive: "yes" } }, /policies\.archive must be a boolean/, "policies.archive: yes"],
  [{ policies: { finalize: "sometimes" } }, /policies\.finalize must be one of auto, ready, draft/, "policies.finalize: sometimes"],
  [{ policies: { mergeMethod: "ff" } }, /policies\.mergeMethod must be one of merge, squash, rebase/, "policies.mergeMethod: ff"],
]) {
  const repo = plannedRepo({ config });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), re, `${label} is refused`);
  });
}

// ---------------------------------------------------------------- prChecks

{
  const withOrigin = () => {
    const repo = plannedRepo();
    git(repo, ["remote", "add", "origin", mkBareRemote()]);
    return repo;
  };
  const ghEnv = (dir) => ({ env: { PATH: `${dir}:${process.env.PATH}` } });
  // A PATH holding git and nothing else, so no gh on the developer's machine can answer.
  const noGhPath = () => {
    const bin = mkDir("kukulu-nogh-");
    const gitBin = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    fs.symlinkSync(gitBin, path.join(bin, "git"));
    return bin;
  };
  const checks = async (repo, opts) => {
    let out;
    await withServer(repo, async ({ call }) => { out = (await call("kukulu_status")).prChecks; }, opts);
    return out;
  };
  const ghWith = (list, exit) => {
    const dir = mkFakeGhBin();
    writeFile(dir, "pr.json", '{"url":"https://github.invalid/pull/1","state":"OPEN","isDraft":true,"baseRefName":"main","headRefOid":"0123456789abcdef0123456789abcdef01234567"}\n');
    if (list !== undefined) writeFile(dir, "checks.json", typeof list === "string" ? list : JSON.stringify(list));
    if (exit !== undefined) writeFile(dir, "checks-exit", String(exit));
    return dir;
  };

  eq(await checks(withOrigin(), { env: { PATH: noGhPath() } }), null, "prChecks is null without gh");
  eq(await checks(plannedRepo(), ghEnv(ghWith([]))), null, "...null without an origin remote");
  const noPr = mkFakeGhBin();
  eq(await checks(withOrigin(), ghEnv(noPr)), null, "...null when the branch has no pull request");
  eq(JSON.stringify(await checks(withOrigin(), ghEnv(ghWith([{ name: "lint", state: "SUCCESS", link: "u1" }, { name: "test", state: "SKIPPED", link: "u2" }])))), JSON.stringify({ state: "pass", failing: [] }), "...pass");
  const fail = await checks(withOrigin(), ghEnv(ghWith([{ name: "lint", state: "SUCCESS", link: "u1" }, { name: "test", state: "FAILURE", link: "https://ci.invalid/test" }, { name: "slow", state: "PENDING", link: "u3" }], 1)));
  eq(JSON.stringify(fail), JSON.stringify({ state: "fail", failing: [{ name: "test", link: "https://ci.invalid/test" }] }), "...fail lists the failing check with its link, though gh exited non-zero");
  eq((await checks(withOrigin(), ghEnv(ghWith([{ name: "slow", state: "IN_PROGRESS", link: "u" }], 8)))).state, "pending", "...pending");
  eq(JSON.stringify(await checks(withOrigin(), ghEnv(ghWith([])))), JSON.stringify({ state: "none", failing: [] }), "...none for an empty list");
  like(await checks(withOrigin(), ghEnv(ghWith("no checks reported", 1))), /^unknown: /, "...unknown when gh pr checks prints no JSON");

  {
    // An older gh (2.45.0) has no `pr checks --json`; the REST API answers instead (D-01). Bodies come from recorded fixtures.
    const fx = (name) => fs.readFileSync(path.join(ROOT, "test", "fixtures", "gh", name), "utf8");
    const runsAll = JSON.parse(fx("check-runs.json"));
    const statusAll = JSON.parse(fx("status.json"));
    const apiGh = (runs, statuses) => {
      const dir = ghWith(undefined, 1);
      writeFile(dir, "checks-stderr", fx("pr-checks-unknown-flag.txt"));
      writeFile(dir, "api-check-runs.json", JSON.stringify({ ...runsAll, check_runs: runs }));
      writeFile(dir, "api-status.json", JSON.stringify({ ...statusAll, statuses }));
      return dir;
    };
    const named = (list, names) => list.filter((x) => names.includes(x.name ?? x.context));
    const fail = await checks(withOrigin(), ghEnv(apiGh(runsAll.check_runs, statusAll.statuses)));
    eq(fail.state + "|" + fail.via, "fail|gh api", "prChecks falls back to gh api and reports a failure");
    eq(fail.failing.map((f) => `${f.name} ${f.link}`).sort().join(","), ["failure", "cancelled", "timed_out", "action_required", "startup_failure"].map((c) => `run-${c} https://ci.invalid/run-${c}`).concat(["failure", "error"].map((c) => `status-${c} https://ci.invalid/status-${c}`)).sort().join(","), "...failing names and links exactly the failing runs and statuses");
    {
      const loose = apiGh(runsAll.check_runs, statusAll.statuses);
      writeFile(loose, "checks-stderr", fx("pr-checks-unknown-flag.txt").replace("unknown flag:", "Unknown flag"));
      eq((await checks(withOrigin(), ghEnv(loose))).via, "gh api", "prChecks falls back on an unknown flag message without the colon or in another case");
    }
    const pass = await checks(withOrigin(), ghEnv(apiGh(named(runsAll.check_runs, ["run-success", "run-neutral", "run-skipped"]), named(statusAll.statuses, ["status-success"]))));
    eq(JSON.stringify(pass), JSON.stringify({ state: "pass", failing: [], via: "gh api" }), "...reports pass");
    const pending = await checks(withOrigin(), ghEnv(apiGh(named(runsAll.check_runs, ["run-success", "run-in_progress"]), named(statusAll.statuses, ["status-success", "status-pending"]))));
    eq(pending.state, "pending", "...reports pending");
    eq((await checks(withOrigin(), ghEnv(apiGh([], [])))).state, "none", "...reports none");
    const broken = apiGh(runsAll.check_runs, statusAll.statuses);
    writeFile(broken, "api-fails", fx("api-bad-gateway.txt"));
    eq(await checks(withOrigin(), ghEnv(broken)), "unknown: HTTP 502: bad gateway", "a failing gh api call is unknown");
  }

  {
    // A gh that never answers `pr view` must not hang the synchronous server: the 30 s bound turns it into unknown.
    const hung = mkDir("kukulu-hung-gh-");
    writeFile(hung, "gh", '#!/bin/sh\ncase "$1" in --version) echo gh version 0;; pr) exec sleep 120;; esac\n');
    fs.chmodSync(path.join(hung, "gh"), 0o755);
    const started = Date.now();
    const out = await checks(withOrigin(), ghEnv(hung));
    like(out, /^unknown: .*timed out/, "prChecks is unknown when gh pr view hangs");
    ok(Date.now() - started < 60000, "...and kukulu_status returned within the bound");
  }

  {
    // `exec sleep` so no child keeps the pipe open past spawnSync's timeout; a hung --version reads as no gh.
    const hung = mkDir("kukulu-hung-version-gh-");
    writeFile(hung, "gh", '#!/bin/sh\ncase "$1" in --version) exec sleep 120;; esac\n');
    fs.chmodSync(path.join(hung, "gh"), 0o755);
    const started = Date.now();
    eq(await checks(withOrigin(), ghEnv(hung)), null, "prChecks is null when gh --version hangs");
    ok(Date.now() - started < 60000, "...and kukulu_status returned within the bound");
  }

  {
    const statusReview = async (config) => {
      let out;
      await withServer(plannedRepo(config ? { config } : {}), async ({ call }) => { out = (await call("kukulu_status")).review; });
      return out;
    };
    eq(JSON.stringify(await statusReview()), JSON.stringify({ mutationFixRounds: 2 }), "kukulu_status reports review.mutationFixRounds (the default)");
    eq(JSON.stringify(await statusReview({ review: { mutationFixRounds: 5 } })), JSON.stringify({ mutationFixRounds: 5 }), "...and a configured value");
  }

  const repo = withOrigin();
  const dir = ghWith([{ name: "t", state: "FAILURE", link: "u" }]);
  await withServer(repo, async ({ call }) => {
    const calls = () => (hasFile(dir, "calls.log") ? readFile(dir, "calls.log") : "");
    await call("kukulu_next");
    ok(!calls().includes("pr checks"), "kukulu_next does not call gh pr checks");
    await call("kukulu_status");
    ok(calls().includes("pr checks"), "...while kukulu_status does");
  }, ghEnv(dir));
}

// ---------------------------------------------------------------- plan_commit slug note

for (const [slug, expectNote, label] of [
  ["kukulu-tech-specification", "kukulu-tech", "plan_commit notes a flight slug ending in -specification"],
  ["kukulu-tech-spec", "kukulu-tech", "plan_commit notes a flight slug ending in -spec"],
  ["v0-7-0", null, "plan_commit has no notes for v0-7-0"],
]) {
  const repo = specRepo();
  const plan = plannedRepo({ config: { flight: slug, constraints: [ONE_RULE] } });
  writeFile(repo, "docs/PLAN.md", readFile(plan, "docs/PLAN.md"));
  writeFile(repo, "docs/PROGRESS.md", readFile(plan, "docs/PROGRESS.md"));
  writeFile(repo, "docs/kukulu.json", readFile(plan, "docs/kukulu.json"));
  writeFile(repo, "CLAUDE.md", "# rules\n");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_plan_commit");
    if (expectNote) like(r.notes.join("\n"), new RegExp(`flight '${slug}' ends in a spec suffix; derive it from the text before the title's dash \\(plan-build\\), e\\.g\\. '${expectNote}'`), label);
    else eq(r.notes.length, 0, label);
    ok(Boolean(r.commit), "...and still commits");
  });
}

// ---------------------------------------------------------------- plan_commit: a taken flight slug (C-03)

{
  const repo = specRepo();
  const plan = plannedRepo({ config: { flight: "w1", constraints: [ONE_RULE] } });
  writeFile(repo, "docs/SPEC.md", readFile(repo, "docs/SPEC.md") + "\nVersion: 0.8.1 Status: draft\n");
  writeFile(repo, "docs/PLAN.md", readFile(plan, "docs/PLAN.md"));
  writeFile(repo, "docs/PROGRESS.md", readFile(plan, "docs/PROGRESS.md"));
  writeFile(repo, "docs/kukulu.json", readFile(plan, "docs/kukulu.json"));
  writeFile(repo, "CLAUDE.md", "# rules\n");
  writeFile(repo, "docs/flights/w1/SPEC.md", "# old\n");
  git(repo, ["add", "docs/SPEC.md", "docs/flights"]);
  git(repo, ["commit", "-qm", "an earlier flight's archive"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  const before = git(repo, ["status", "--porcelain"]);
  await withServer(repo, async ({ call }) => {
    const e = await call("kukulu_plan_commit");
    isError(e, /\[flight\] docs\/flights\/w1\/ already holds an archived flight; set docs\/kukulu\.json's flight to an unused slug \(for example w1-0-8-1 or w1-2\) and call kukulu_plan_commit again/, "a flight slug that an archive already uses is refused with nothing written");
    eq(git(repo, ["rev-parse", "HEAD"]) + "|" + git(repo, ["status", "--porcelain"]), head + "|" + before, "...HEAD does not move and no file changes");
    writeFile(repo, "docs/kukulu.json", readFile(plan, "docs/kukulu.json").replace('"flight": "w1"', '"flight": "w1-0-8-1"'));
    const r = await call("kukulu_plan_commit");
    ok(!r.error && Boolean(r.commit), "a free slug passes" + (r.error ? `: ${r.error}` : ""));
  });
}

// ---------------------------------------------------------------- plan_commit (S-06)

{
  const repo = specRepo();
  const plan = plannedRepo({ config: { constraints: [ONE_RULE] } }); // only for its generated texts
  writeFile(repo, "docs/PLAN.md", readFile(plan, "docs/PLAN.md"));
  writeFile(repo, "docs/PROGRESS.md", readFile(plan, "docs/PROGRESS.md"));
  writeFile(repo, "docs/kukulu.json", readFile(plan, "docs/kukulu.json"));
  writeFile(repo, "CLAUDE.md", "# rules\n");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_plan_commit");
    eq(r.tasks, 3, "a valid plan commits: three tasks");
    eq(JSON.stringify(r.phases), JSON.stringify([{ phase: 0, tasks: 3 }]), "...in one phase");
    eq(subject(repo), "plan: derive build plan from SPEC", "...as plan: derive build plan from SPEC");
    eq((await call("kukulu_plan_commit")).commit, null, "a second call commits nothing");
  });
}

{
  // the branch the plan is committed on must be one run_start accepts
  const copyPlan = (repo) => {
    const plan = plannedRepo({ config: { constraints: [ONE_RULE] } });
    writeFile(repo, "docs/PLAN.md", readFile(plan, "docs/PLAN.md"));
    writeFile(repo, "docs/PROGRESS.md", readFile(plan, "docs/PROGRESS.md"));
    writeFile(repo, "docs/kukulu.json", readFile(plan, "docs/kukulu.json"));
    writeFile(repo, "CLAUDE.md", "# rules\n");
  };
  const repo = specRepo();
  copyPlan(repo);
  git(repo, ["checkout", "-q", "-b", "feature/x"]);
  await withServer(repo, async ({ rpc }) => {
    const e = (await rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} })).result;
    ok(e.isError, "plan_commit refuses a plan on a branch that is neither baseBranch nor a branchPrefix branch");
    like(e.content[0].text, /\[branch\] on 'feature\/x', but docs\/kukulu\.json baseBranch is 'main'; set baseBranch to 'feature\/x'/, "...with the message naming both fixes");
    eq(e.structuredContent.problems.map((p) => p.check).join(","), "branch", "...as check 'branch' alone");
  });
  git(repo, ["checkout", "-q", "main"]);
  await withServer(repo, async ({ call }) => {
    ok((await call("kukulu_plan_commit")).tasks === 3, "plan_commit accepts baseBranch");
  });
  const repo2 = specRepo();
  copyPlan(repo2);
  git(repo2, ["checkout", "-q", "-b", "build/2026-01-01"]);
  await withServer(repo2, async ({ call }) => {
    ok((await call("kukulu_plan_commit")).tasks === 3, "plan_commit accepts a branchPrefix branch");
  });
}

{
  // every problem at once (project-c F-07)
  const repo = specRepo();
  const planText = [
    "# Plan",
    "",
    "### P0-01: One",
    "**Depends on:** P0-02",
    "",
    "### P0-02 - Title",
    "**Depends on:** none",
    "",
    "### P0-03: Three",
    "**Depends on:** P0-03",
    "",
    "### P0-03: Three again",
    "**Depends on:** none",
    "",
    "### P0-05: Five",
    "**Depends on:** none",
    "",
  ].join("\n");
  writeFile(repo, "docs/PLAN.md", planText);
  writeFile(repo, "docs/PROGRESS.md", ["# P", "Branch: (x)", "Started: (x)", "", "## Tasks", "- [ ] P0-05 Five", "- [ ] P0-03 Three", "- [ ] P0-01 One", "", "## Log", ""].join("\n"));
  writeFile(repo, "docs/kukulu.json", JSON.stringify({ verify: ["true"], constraints: [{ id: "c", paths: ["src/"], pattern: "x", shouldMatch: ["x"], shouldNotMatch: ["y"], from: "P9-01" }] }));
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ rpc }) => {
    const e = (await rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} })).result;
    eq(e.isError, true, "a broken plan is refused");
    const text = e.content[0].text;
    like(text, /^\d+ problems? in the plan/, "...with a one-line count first");
    const checks = new Set(e.structuredContent.problems.map((p) => p.check));
    for (const c of ["heading", "duplicate", "sequence", "depends", "cycle", "progress", "from", "claude"]) ok(checks.has(c), `...and the list includes a ${c} problem`);
    const numbered = text.split("\n").filter((l) => /^\d+\. /.test(l)).length;
    eq(numbered, e.structuredContent.problems.length, "...with one numbered line per problem");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...and nothing was committed");
  });
}

/** A spec-only repo with an uncommitted plan whose P1-02 was split into P1-02a. */
function splitPlanRepo(progressPatch = (t) => t, { claude = "# rules\n", flight } = {}) {
  const repo = specRepo();
  const tasks = [
    { id: "P1-01", title: "One" },
    { id: "P1-02", title: "Two" },
    { id: "P1-02a", title: "Two and a half" },
    { id: "P1-03", title: "Three", depends: ["P1-02a"], goal: "see P1-02a, and not P1-02" },
  ];
  writeFile(repo, "docs/PLAN.md", planDoc(tasks));
  writeFile(repo, "docs/PROGRESS.md", progressPatch(progressDoc(tasks)));
  writeFile(repo, "docs/kukulu.json", JSON.stringify({ ...(flight ? { flight } : {}), verify: ["true"], constraints: [{ id: "c", paths: ["src/"], pattern: "x", shouldMatch: ["x"], shouldNotMatch: ["y"], from: "P1-03" }] }, null, 2) + "\n");
  writeFile(repo, "CLAUDE.md", claude);
  return repo;
}

{
  const repo = splitPlanRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_plan_commit", { renumber: true });
    eq(JSON.stringify(r.renumbered), JSON.stringify({ "P1-02a": "P1-03", "P1-03": "P1-04" }), "renumber rewrites a split task: the map");
    const plan = readFile(repo, "docs/PLAN.md");
    like(plan, /### P1-03: Two and a half/, "...the split heading takes its clean number");
    like(plan, /### P1-04: Three\n[\s\S]*\*\*Depends on:\*\* P1-03\b/, "...and the Depends on line follows it");
    like(plan, /see P1-03, and not P1-02/, "...prose is rewritten too, and P1-02 is untouched");
    ok(!/P1-02a/.test(plan), "...no suffixed id is left in PLAN.md");
    like(readFile(repo, "docs/PROGRESS.md"), /- \[ \] P1-03 Two and a half\n- \[ \] P1-04 Three/, "...PROGRESS.md's lines are rewritten");
    like(readFile(repo, "docs/kukulu.json"), /"from": "P1-04"/, "...and the from value follows its task");
    eq(subject(repo), "plan: derive build plan from SPEC", "...in the plan commit");
    ok(plan.includes("### P1-02: Two"), "...P1-02 keeps its heading");
  });
}

{
  // CLAUDE.md: only the flight's own notes section is rewritten.
  const claude = [
    "# rules", "", "Top of the file cites P1-03 and P1-02a as history.", "",
    "## Flight old-flight notes", "", "An earlier flight used P1-03 too.", "",
    "## Flight my-flight notes", "", "- P1-02a is split; P1-03 follows it.", "",
    "### A subsection", "", "Still the notes: P1-03.", "",
    "## Commit template", "", "Tail section cites P1-03 and P1-02a.", "",
  ].join("\n");
  const repo = splitPlanRepo((t) => t, { claude, flight: "my-flight" });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_plan_commit", { renumber: true });
    eq(JSON.stringify(r.notes), "[]", "(setup) renumber with the notes section present adds no note");
    const out = readFile(repo, "CLAUDE.md");
    like(out, /- P1-03 is split; P1-04 follows it\./, "renumber rewrites a split id inside the flight's CLAUDE.md notes");
    like(out, /### A subsection\n\nStill the notes: P1-04\./, "...a subsection of the notes is still the notes");
    like(out, /Top of the file cites P1-03 and P1-02a as history\./, "renumber leaves the same id outside the notes section unchanged: the top of the file");
    like(out, /An earlier flight used P1-03 too\./, "...and an earlier flight's section");
    like(out, /Tail section cites P1-03 and P1-02a\./, "the notes section ends at the next level-2 heading");
    eq(git(repo, ["show", "--name-only", "--format=", "HEAD"]).split("\n").includes("CLAUDE.md"), true, "...and CLAUDE.md is in the plan commit");
  });
}

{
  const claude = "# rules\n\nCites P1-02a here.\n";
  const repo = splitPlanRepo((t) => t, { claude, flight: "my-flight" });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_plan_commit", { renumber: true });
    eq(JSON.stringify(r.notes), JSON.stringify(['CLAUDE.md has no "## Flight my-flight notes" section; ids there were not renumbered']), "renumber notes a CLAUDE.md without the flight's notes section");
    eq(readFile(repo, "CLAUDE.md"), claude, "...and leaves CLAUDE.md byte-identical");
  });
  const noSlug = splitPlanRepo((t) => t, { claude });
  await withServer(noSlug, async ({ call }) => {
    const r = await call("kukulu_plan_commit", { renumber: true });
    eq(JSON.stringify(r.notes), JSON.stringify(["docs/kukulu.json has no flight slug; ids in CLAUDE.md were not renumbered"]), "renumber notes a config with no flight slug");
  });
}

{
  const claude = "# rules\n\n## Flight my-flight notes\n\nP1-02a then P1-03.\n";
  const repo = splitPlanRepo((t) => t, { claude, flight: "my-flight" });
  const hook = path.join(repo, ".git", "hooks", "commit-msg");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\nif head -n1 "$1" | grep -q '^plan:'; then echo rejected >&2; exit 1; fi\n`);
  fs.chmodSync(hook, 0o755);
  const before = ["docs/PLAN.md", "docs/PROGRESS.md", "docs/kukulu.json", "CLAUDE.md"].map((f) => readFile(repo, f));
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    ok((await call("kukulu_plan_commit", { renumber: true })).error, "a failed renumber commit is an error");
    ["docs/PLAN.md", "docs/PROGRESS.md", "docs/kukulu.json", "CLAUDE.md"].forEach((f, i) => eq(readFile(repo, f), before[i], `a failed renumber commit leaves ${f} byte-identical`));
    eq(git(repo, ["diff", "--cached", "--name-only"]), "", "...nothing is staged");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...HEAD did not move");
  });
}

{
  const repo = splitPlanRepo();
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_plan_commit"), /renumber: true/, "a suffix without renumber is refused, suggesting renumber");
    isError(await call("kukulu_plan_commit", { renumber: "yes" }), /renumber must be a boolean/, "a non-boolean renumber is refused");
  });
}

for (const [label, patch] of [
  ["a Started stamp", (t) => t.replace("Started: (set by implement)", "Started: 2026-10-07T00:00:00Z")],
  ["a task that is not [ ]", (t) => t.replace("- [ ] P1-01", "- [x] P1-01")],
]) {
  const repo = splitPlanRepo(patch);
  const before = { plan: readFile(repo, "docs/PLAN.md"), progress: readFile(repo, "docs/PROGRESS.md"), cfg: readFile(repo, "docs/kukulu.json") };
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_plan_commit", { renumber: true }), /only for a plan no run has touched/, `renumber is refused once a run has started: ${label}`);
    ok(readFile(repo, "docs/PLAN.md") === before.plan && readFile(repo, "docs/PROGRESS.md") === before.progress && readFile(repo, "docs/kukulu.json") === before.cfg, "...and every file is unchanged");
  });
}

{
  const repo = plannedRepo({ config: { policies: { signing: "sometimes" } } });
  await withServer(repo, async ({ rpc }) => {
    const e = (await rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} })).result;
    eq(e.structuredContent.problems.filter((p) => p.check === "config").length, 1, "a broken config is one config problem");
  });
}

{
  const repo = plannedRepo({ config: { permissions: { mode: "dontAsk" } } });
  const global = path.join(repo, ".kukulu-test-no-global.json");
  await withServer(repo, async ({ call, rpc }) => {
    isError(await call("kukulu_status"), new RegExp(`^docs/kukulu\\.json has a 'permissions' key\\. Permissions are the operator's and are read only from the global config \\(${global.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\); remove the key$`), "permissions in docs/kukulu.json is refused with the global path");
    const e = (await rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} })).result;
    const problems = (e.structuredContent?.problems ?? []).filter((p) => p.check === "config");
    ok(problems.length === 1 && /has a 'permissions' key/.test(JSON.stringify(problems[0])), "kukulu_plan_commit lists it as a config problem");
  });
}

// ---------------------------------------------------------------- a repeated call halts the flight (P3-04)

{
  const repo = plannedRepo();
  const TEXT = (n) => `kukulu_config_show has been called ${n} times in a row with the same arguments, and repeating it changes nothing. If you are the flight controller: call kukulu_next for the next stage, or kukulu_run_halt({ reason: "<what failed>" }) if a stage failed. The flight has been halted so that the next session starts from a clear state`;
  const REASON = (n) => `the flight controller called kukulu_config_show ${n} times in a row without calling kukulu_next or kukulu_run_halt; the session was looping`;
  const counters = () => JSON.parse(readFile(repo, ".kukulu/metrics/counters.json"));
  await withServer(repo, async ({ call }) => {
    for (let i = 0; i < 4; i++) await call("kukulu_config_show");
    const head = git(repo, ["rev-parse", "HEAD"]);
    const fifth = await call("kukulu_config_show");
    eq(fifth.error, TEXT(5), "with a plan on disk the fifth call is refused with the halt sentence");
    eq(JSON.parse(readFile(repo, ".kukulu/state.json")).halted, REASON(5), "...and halts the flight with the loop reason");
    eq(subject(repo) + "|" + git(repo, ["rev-list", "--count", `${head}..HEAD`]), "chore: run halted|1", "...in one chore: run halted commit");
    const entries = readFile(repo, ".kukulu/feedback.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.category === "controller-loop");
    eq(entries.length + "|" + entries[0].stage + "|" + entries[0].message, `1|controller|${REASON(5)}`, "...writes one controller-loop feedback entry");
    eq(counters().repeatRefusals, 1, "...and counts repeatRefusals");
    const after = git(repo, ["rev-parse", "HEAD"]);
    const sixth = await call("kukulu_config_show");
    eq(sixth.error, TEXT(6).replace("a clear state", "a clear state"), "a sixth call is refused too");
    eq(git(repo, ["rev-parse", "HEAD"]) + "|" + counters().repeatRefusals, `${after}|2`, "a sixth call makes no second commit, and counts repeatRefusals once more");
    const n = await call("kukulu_next");
    eq(n.stage, "halt", "(setup) the flight is halted");
    ok(!(await call("kukulu_run_resume", { reason: "stopped looping" })).error, "kukulu_run_resume clears the halt");
    eq(JSON.parse(readFile(repo, ".kukulu/state.json")).halted, null, "...and the state no longer holds it");
    for (let i = 0; i < 4; i++) await call("kukulu_config_show");
    ok(!(await call("kukulu_status")).error && !(await call("kukulu_verify")).error, "kukulu_verify is never refused for repetition");
  });
  const verifier = plannedRepo();
  await withServer(verifier, async ({ call }) => {
    let refused = 0;
    for (let i = 0; i < 7; i++) if ((await call("kukulu_verify")).error) refused++;
    eq(refused, 0, "kukulu_verify is never refused for repetition (seven calls)");
  });
  const bare = specRepo();
  const head = git(bare, ["rev-parse", "HEAD"]);
  await withServer(bare, async ({ call }) => {
    for (let i = 0; i < 6; i++) await call("kukulu_config_show");
    eq(hasFile(bare, ".kukulu/state.json") + "|" + hasFile(bare, ".kukulu/metrics/counters.json") + "|" + git(bare, ["rev-parse", "HEAD"]), `false|false|${head}`, "with no plan on disk nothing is written");
  });
}

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_next");
    await call("kukulu_next");
    eq(readFile(repo, ".git/info/exclude").split("\n").filter((l) => l === ".kukulu-scratch/").length, 1, "kukulu_next excludes .kukulu-scratch/ (once)");
  });
}

// ---------------------------------------------------------------- commits in kukulu_status and tree.commits (P4-07)

{
  const repo = plannedRepo();
  git(repo, ["checkout", "-q", "-b", "build/2020-01-01"]);
  for (const n of ["one", "two"]) {
    writeFile(repo, `${n}.txt`, "x\n");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", `add ${n}`]);
  }
  await withServer(repo, async ({ call }) => {
    const count = Number(git(repo, ["rev-list", "--count", `${git(repo, ["merge-base", "main", "HEAD"])}..HEAD`]));
    eq((await call("kukulu_status")).commits + "|" + count, "2|2", "kukulu_status.commits equals git rev-list --count since the merge base");
    // after a halt: the committed file counts its own commit
    await call("kukulu_next");
    setState(repo, { halted: "stopped by hand" });
    await call("kukulu_next");
    const metrics = JSON.parse(readFile(repo, "docs/METRICS.json"));
    const atHead = Number(git(repo, ["rev-list", "--count", `${git(repo, ["merge-base", "main", "HEAD"])}..HEAD`]));
    eq(subject(repo) + "|" + metrics.tree.commits + "|" + atHead, `chore: stage end|${atHead}|${atHead}`, "after a halt the committed file's tree.commits equals git's count");
  });
  const nobase = plannedRepo({ config: { baseBranch: "no-such-branch" } });
  await withServer(nobase, async ({ call }) => { eq((await call("kukulu_status")).commits, null, "kukulu_status.commits is null without a merge base"); });
}

// ---------------------------------------------------------------- kukulu_plan_commit dryRun (P4-08)

{
  const rule = (extra = {}) => ({ id: "no-never-marker", description: "d", paths: ["docs/"], exclude: ["docs/kukulu.json"], pattern: "NEVER-WRITTEN-MARKER", shouldMatch: ["NEVER-WRITTEN-MARKER x"], shouldNotMatch: ["fine"], ...extra });
  const planOf = (config, { tasks = DEFAULT_TASKS, progress = (t) => t } = {}) => {
    const repo = specRepo();
    writeFile(repo, "docs/PLAN.md", planDoc(tasks));
    writeFile(repo, "docs/PROGRESS.md", progress(progressDoc(tasks)));
    writeFile(repo, "docs/kukulu.json", typeof config === "string" ? config : JSON.stringify({ verify: ["true"], ...config }));
    writeFile(repo, "CLAUDE.md", "# rules\n");
    return repo;
  };
  const snapshot = (repo) => ["docs/PLAN.md", "docs/PROGRESS.md", "docs/kukulu.json", "CLAUDE.md"].map((f) => readFile(repo, f)).join("\0") + "|" + git(repo, ["rev-parse", "HEAD"]) + "|" + git(repo, ["status", "--porcelain"]);
  const dry = async (repo, args = { dryRun: true }) => { let r; await withServer(repo, async ({ call }) => { r = await call("kukulu_plan_commit", args); }); return r; };

  {
    const repo = planOf({ constraints: [rule()] });
    const before = snapshot(repo);
    const r = await dry(repo);
    eq(r.dryRun + "|" + r.ok + "|" + r.problems.length + "|" + r.tasks + "|" + JSON.stringify(r.constraints), 'true|true|0|3|{"ok":true,"total":1,"failing":[]}', "a dry run of a clean plan returns ok");
    eq(snapshot(repo), before, "...with every file byte-identical, HEAD unmoved and git status unchanged");
    ok(!hasFile(repo, ".kukulu/state.json") && !hasFile(repo, ".kukulu/metrics/counters.json") && !hasFile(repo, ".kukulu/feedback.jsonl"), "a dry run writes no state, counter or feedback file");
    const real = await dry(repo, {});
    ok(Boolean(real.commit) && !("dryRun" in real), "a real call after a dry run commits as before");
  }
  {
    const tasks = [{ id: "P0-01", title: "One", depends: ["P0-02"] }, { id: "P0-02", title: "Two" }];
    const r = await dry(planOf({ constraints: [rule({ shouldMatch: ["no such line"] })] }, { tasks }));
    const checks = r.problems.map((p) => p.check);
    eq(checks.includes("depends") + "|" + r.problems.find((p) => p.check === "constraint")?.id + "|" + r.ok, "true|no-never-marker|false", "a structural problem and a failing fixture are returned together");
    eq(JSON.stringify(r.constraints), '{"ok":false,"total":1,"failing":["no-never-marker"]}', "...with the failing rule in constraints");
  }
  {
    const r = await dry(planOf({ constraints: [rule({ pattern: "Test build plan", shouldMatch: ["Test build plan"], shouldNotMatch: ["other"], paths: ["docs/"] })] }));
    const hit = r.problems.find((p) => p.check === "constraint");
    eq(hit?.message, "docs/PLAN.md:1: # Test build plan", "a scan hit is returned with file and line");
  }
  {
    const waiting = (extra) => planOf({ constraints: [rule({ from: "P0-02", ...extra })] });
    const quiet = await dry(waiting({ pattern: "Test build plan", shouldMatch: ["Test build plan"], shouldNotMatch: ["other"] }));
    eq(quiet.constraints.failing.length + "|" + quiet.problems.filter((p) => p.check === "constraint").length, "0|0", "a from rule is inactive: not scanned, so a hit does not fail it");
    const broken = await dry(waiting({ shouldMatch: ["no such line"] }));
    eq(JSON.stringify(broken.constraints.failing), '["no-never-marker"]', "...but self-tested: a rule whose fixtures fail is failing");
  }
  {
    const repo = splitPlanRepo();
    const before = snapshot(repo);
    const r = await dry(repo, { renumber: true, dryRun: true });
    eq(JSON.stringify(r.renumbered) + "|" + (snapshot(repo) === before), '{"P1-02a":"P1-03","P1-03":"P1-04"}|true', "renumber with dryRun returns the map and renumbers nothing on disk");
    const started = splitPlanRepo((t) => t.replace("- [ ] P1-01", "- [x] P1-01"));
    const s = await dry(started, { renumber: true, dryRun: true });
    ok(s.problems.some((p) => p.check === "renumber" && /only for a plan no run has touched/.test(p.message)) && s.ok === false, "renumber on a started run is a problem, not a refusal");
  }
  {
    const r = await dry(planOf("{ not json"));
    eq(r.problems.some((p) => p.check === "config") + "|" + r.constraints, "true|null", "a config that is not valid JSON gives a config problem and constraints null");
  }
  await withServer(planOf({ constraints: [rule()] }), async ({ call }) => {
    isError(await call("kukulu_plan_commit", { dryRun: "yes" }), /^dryRun must be a boolean$/, "dryRun: \"yes\" is refused as not a boolean");
  });
}

// ---------------------------------------------------------------- stage prompts name the skill file (P3-06)

{
  const ROOT_ = ROOT;
  const sentence = (skill) => new RegExp(`^Run the K\\u016bkulu [a-z]+ stage[^.]*\\. (?:This is [^.]*\\. )?Your instructions are the ${skill} skill, which is already in your context\\. If it is not, read the file (\\S+) with the Read tool; it is a file to read, not a command to run\\.`);
  const check = (n, skill, label) => {
    const m = sentence(skill).exec(n.prompt);
    ok(m !== null && m[1] === path.join(ROOT_, "skills", skill, "SKILL.md") && fs.existsSync(m[1]), `the ${label} prompt names an existing SKILL.md under the plugin root`);
    ok(/^Run the K\u016bkulu [a-z]+ stage[^.]*\. Your instructions are the /.test(n.prompt) || label === "implement", `...the sentence follows the ${label} prompt's first sentence`);
    like(n.prompt, /it is a file to read, not a command to run/, `...and the ${label} prompt says it is a file to read, not a command to run`);
  };
  await withServer(specRepo(), async ({ call }) => { check(await call("kukulu_next"), "plan-build", "plan"); });
  await withServer(plannedRepo(), async ({ call }) => { check(await call("kukulu_next"), "implement", "implement"); });
  const rev = plannedRepo();
  markTasks(rev, ALL_DONE);
  setState(rev, { implemented: true });
  await withServer(rev, async ({ call }) => { check(await call("kukulu_next"), "review-build", "review"); });
  const sum = plannedRepo();
  markTasks(sum, ALL_DONE);
  setState(sum, { implemented: true, reviewed: true, verdict: "APPROVED" });
  await withServer(sum, async ({ call }) => { check(await call("kukulu_next"), "summarize", "summarize"); });
}

// ---------------------------------------------------------------- a stage offered again with nothing done (P3-05)

{
  const stateOf = (repo) => JSON.parse(readFile(repo, ".kukulu/state.json"));
  const reviewRepo = () => {
    const repo = plannedRepo();
    markTasks(repo, ALL_DONE);
    setState(repo, { implemented: true });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: implemented"]);
    return repo;
  };
  const REASON = (stage, n, round) => `the ${stage} stage was offered ${n} times in round ${round} and nothing changed between the offers: its agent returned without finishing. Read the agent's last message in the session, fix the cause (a permission it lacks, a runner that cannot serve it, a model that cannot follow the stage's instructions), then resume: kukulu_run_resume({ reason: "<what you fixed>" })`;
  const stalls = (repo) => (hasFile(repo, ".kukulu/feedback.jsonl") ? readFile(repo, ".kukulu/feedback.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.category === "stage-stalled") : []);
  const counters = (repo) => JSON.parse(readFile(repo, ".kukulu/metrics/counters.json"));
  {
    const repo = reviewRepo();
    await withServer(repo, async ({ call }) => {
      const first = await call("kukulu_next");
      const head = git(repo, ["rev-parse", "HEAD"]);
      const second = await call("kukulu_next");
      eq(first.stage + "|" + second.stage + "|" + subject(repo) + "|" + stateOf(repo).offer.count, "review|review|chore: stage review|2", "two offers of a review with nothing between them answer");
      ok(git(repo, ["rev-parse", "HEAD"]) !== head, "...the second as a commit of its own");
      const third = await call("kukulu_next");
      eq(third.stage + "|" + third.reason, `halt|${REASON("review", 3, 0)}`, "the third halts with the text");
      eq(third.agent + "|" + third.prompt, "null|null", "...shaped as nextDecision's own halts are");
      eq(counters(repo).stageReoffers + "|" + stalls(repo).length, "1|1", "...counts stageReoffers and writes one stage-stalled feedback entry");
      eq(stateOf(repo).halted, REASON("review", 3, 0), "...and state.halted is the reason");
      eq(subject(repo), "chore: stage end", "...in the chore: stage end commit");
      ok(!(await call("kukulu_run_resume", { reason: "fixed it" })).error && !("offer" in stateOf(repo)), "kukulu_run_resume clears state.offer with the halt");
      const again = await call("kukulu_next");
      eq(again.stage + "|" + stateOf(repo).offer.count, "review|1", "...and the next call offers the stage");
    });
  }
  {
    // Before the plan there is no docs/kukulu.json to name a base branch, so a plan-stage halt resumes in a repository with no local main.
    const repo = specRepo();
    git(repo, ["branch", "-m", "trunk"]);
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      await call("kukulu_next");
      const third = await call("kukulu_next");
      eq(third.stage + "|" + third.reason, `halt|${REASON("plan", 3, 0)}`, "(setup) the plan stage offered three times halts, on a branch that is not main");
      const resumed = await call("kukulu_run_resume", { reason: "fixed it" });
      eq(resumed.error + "|" + resumed.resumed + "|" + stateOf(repo).halted, "undefined|true|null", "kukulu_run_resume lifts a plan-stage halt with no docs/kukulu.json and no local main");
      eq((await call("kukulu_next")).stage, "plan", "...and the next call offers the plan stage again");
    });
  }
  {
    const repo = plannedRepo();
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      await call("kukulu_next");
      eq(stateOf(repo).offer.count, 2, "(setup) two offers of the implement stage");
      markTasks(repo, { "P0-01": "x" });
      await call("kukulu_next");
      eq(stateOf(repo).offer.count, 1, "a task finished between offers starts the count again");
      await call("kukulu_next");
      setState(repo, { round: 1 });
      const r = await call("kukulu_next");
      eq(r.stage + "|" + stateOf(repo).offer.count + "|" + stateOf(repo).offer.round, "implement|1|1", "a new round starts the count again");
    });
  }
  {
    const probe = mkFakeProbe();
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "warm" } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    const repo = plannedRepo();
    const env = { KUKULU_CONFIG: cfgPath, KUKULU_RUNNER_PROBE: probe.script };
    await withServer(repo, ({ call }) => call("kukulu_agents_sync"), { env });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      await call("kukulu_next");
      const calls = probe.calls().length;
      const third = await call("kukulu_next");
      eq(third.stage + "|" + probe.calls().length, `halt|${calls}`, "the halt comes before the probe: the fake probe's call log is the same before and after the halting call");
    }, { env });
  }
  {
    const tasks = [
      { id: "P0-01", title: "Task P0-01", goal: "do it", files: "`package.json`" },
      { id: "P1-01", title: "Task P1-01", goal: "do it", files: "`src/api/a.txt`", stream: "api" },
      { id: "P1-02", title: "Task P1-02", goal: "do it", files: "`src/ui/a.txt`", stream: "ui" },
    ];
    const repo = plannedRepo({ tasks });
    markTasks(repo, { "P0-01": "x" });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: serial task done"]);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq((n.streams ?? []).length + "|" + stateOf(repo).offer.count, "2|1", "a wave counts as one offer");
    });
  }
  {
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"] } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    const repo = plannedRepo();
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.restartRequired + "|" + ("offer" in stateOf(repo)), "true|false", "a restartRequired result is not counted");
    }, { env: { KUKULU_CONFIG: cfgPath } });
  }
  {
    const repo = plannedRepo();
    markTasks(repo, ALL_DONE);
    setState(repo, { implemented: true, reviewed: true, verdict: "APPROVED", summarized: true });
    await withServer(repo, async ({ call }) => {
      for (let i = 0; i < 4; i++) {
        const n = await call("kukulu_next");
        if (n.stage !== "done") throw new Error(`expected done, got ${n.stage}`);
      }
      eq(("offer" in stateOf(repo)) + "|" + ("halted" in stateOf(repo) && stateOf(repo).halted), "false|false", "done results are not counted, however many");
    });
    const halted = plannedRepo();
    setState(halted, { halted: "stopped by hand" });
    await withServer(halted, async ({ call }) => {
      for (let i = 0; i < 4; i++) await call("kukulu_next");
      eq("offer" in stateOf(halted), false, "halt results are not counted");
    });
  }
}

// ---------------------------------------------------------------- a plan with no constraint rules is refused (P3-08)

{
  // the harness's plan already has a "## Decisions" section holding "- none": a test swaps that line or appends another section
  const planWith = (config, { line = "- none", tail = "" } = {}) => {
    const repo = specRepo();
    writeFile(repo, "docs/PLAN.md", planDoc(DEFAULT_TASKS).replace("- none", line) + tail);
    writeFile(repo, "docs/PROGRESS.md", progressDoc(DEFAULT_TASKS));
    writeFile(repo, "docs/kukulu.json", JSON.stringify({ verify: ["true"], ...config }));
    writeFile(repo, "CLAUDE.md", "# rules\n");
    return repo;
  };
  const TEXT = 'docs/kukulu.json has no constraint rules, so kukulu_verify would check nothing mechanically. Write at least one rule from the principles in SPEC section 3. If none of them can be a line pattern, add a line starting "No constraints:" with the reason under ## Decisions in docs/PLAN.md';
  const refused = async (repo, label) => {
    const head = git(repo, ["rev-parse", "HEAD"]);
    await withServer(repo, async ({ rpc }) => {
      const e = (await rpc("tools/call", { name: "kukulu_plan_commit", arguments: {} })).result;
      const problem = (e.structuredContent?.problems ?? []).find((p) => p.check === "constraints");
      eq(Boolean(e.isError) + "|" + problem?.message + "|" + git(repo, ["rev-parse", "HEAD"]), `true|${TEXT}|${head}`, label);
    });
  };
  const accepted = async (repo, label) => {
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_plan_commit");
      ok(!r.error && Boolean(r.commit), label + (r.error ? `: ${r.error}` : ""));
    });
  };
  await refused(planWith({}), "a config with no constraints key is refused with the text, and nothing is committed");
  await refused(planWith({ constraints: [] }), "an empty constraints array is refused");
  await accepted(planWith({}, { line: "No constraints: this is a documentation-only flight" }), "a No constraints: line under Decisions is accepted");
  await accepted(planWith({}, { line: "- No constraints: this is a documentation-only flight" }), "a bulleted - No constraints: line is accepted");
  await refused(planWith({}, { line: "No constraints:   " }), "No constraints: with nothing after the colon is refused");
  await refused(planWith({}, { tail: "\n## Notes\n\nNo constraints: not here\n" }), "the line outside the Decisions section does not count");
  await accepted(planWith({ constraints: [ONE_RULE] }), "one rule and no line is accepted");
}

// ---------------------------------------------------------------- pre-0.6.0 layout and recorded flights (RN-06)

{
  // The 0.5.0 flight archive is recorded evidence. Its hashes are computed at
  // the start of the test, so the test never needs re-pinning, and the tools
  // must leave every byte of a copy of it alone.
  const FLIGHT = "docs/flights/v0-5-0";
  const NAMES = ["HANDOFF.md", "PLAN.md", "PROGRESS.md", "REVIEW.md", "SPEC.md", "SUMMARY.md", "feedback.jsonl", "foundry.json", "state.json"];
  const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const before = Object.fromEntries(NAMES.map((name) => [name, sha(path.join(ROOT, FLIGHT, name))]));
  eq(fs.readdirSync(path.join(ROOT, FLIGHT)).sort().join(","), [...NAMES].sort().join(","), "docs/flights/v0-5-0 holds exactly the nine recorded files");

  // A project that archived that flight under the old config name is still understood.
  const repo = specRepo();
  fs.mkdirSync(path.join(repo, FLIGHT), { recursive: true });
  for (const name of NAMES) fs.copyFileSync(path.join(ROOT, FLIGHT, name), path.join(repo, FLIGHT, name));
  fs.copyFileSync(path.join(ROOT, FLIGHT, "SPEC.md"), path.join(repo, "docs", "SPEC.md"));
  writeFile(repo, ".kukulu/state.json", JSON.stringify({ ...JSON.parse(readFile(repo, `${FLIGHT}/state.json`)), summarized: false, archived: { slug: "v0-5-0", dir: FLIGHT, at: "2026-10-07T20:54:01.917Z" } }));
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: archive flight v0-5-0"]);
  await withServer(repo, async ({ call }) => {
    const st = await call("kukulu_status");
    eq(st.state.archived.slug, "v0-5-0", "status reads the archive record of a flight archived before 0.6.0");
    const n = await call("kukulu_next");
    eq(n.stage, "done", "kukulu_next recognizes the archived flight");
    like(n.reason, /flight v0-5-0 is archived in docs\/flights\/v0-5-0/, "...and names it");
  });
  eq(NAMES.filter((name) => sha(path.join(repo, FLIGHT, name)) !== before[name]).join(","), "", "the tools leave every archived file byte-identical");
}

/** A project on the pre-0.6.0 layout, built from a planned repo. */
const OLD_LAYOUT = /pre-0\.6\.0 Foundry layout, which 0\.7\.0 no longer reads/;

{
  const repo = plannedRepo();
  setState(repo, { round: 0 });
  useLegacyLayout(repo);
  fs.rmSync(path.join(repo, "docs/foundry.json"));
  git(repo, ["commit", "-qam", "chore: only the state directory"]);
  await withServer(repo, async ({ call }) => {
    const e = await call("kukulu_status");
    isError(e, OLD_LAYOUT, "a project with only .foundry/ is refused with the 0.7.0 layout message");
    isError(await call("kukulu_status"), /docs\/kukulu\.json/, "...which names docs/kukulu.json");
  });
}

{
  const repo = plannedRepo();
  setState(repo, { round: 0 });
  useLegacyLayout(repo);
  fs.rmSync(path.join(repo, ".foundry"), { recursive: true });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: only the config"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), OLD_LAYOUT, "a project with only docs/foundry.json is refused the same way");
  });
}

{
  const repo = useLegacyLayout(plannedRepo());
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), OLD_LAYOUT, "every tool refuses the old layout: kukulu_status");
    isError(await call("kukulu_next"), OLD_LAYOUT, "...kukulu_next");
    isError(await call("kukulu_verify"), OLD_LAYOUT, "...kukulu_verify");
  });
}

{
  const repo = plannedRepo();
  writeFile(repo, "docs/foundry.json", "{}");
  setState(repo, { round: 0 });
  writeFile(repo, ".foundry/state.json", "{}");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_status"), /both the pre-0\.6\.0 layout .* and the current one .* exist/, "a project with both layouts is refused, since either would hide the other");
    isError(await call("kukulu_next"), /Keep the one you use and remove the other/, "...for every tool, with what to do");
  });
}

// -------------------------------------------------------------- the stage timeline (D-01)

{
  // clean-room mode: start plan, end plan, start implement, in the chain and in state.timeline
  const repo = cleanroomRepo();
  const log = path.join(repo, ".kukulu", "cleanroom", "log.jsonl");
  const stageEntries = () => readEntries(log).filter((e) => e.kind === "stage");
  const timeline = () => JSON.parse(readFile(repo, ".kukulu/state.json")).timeline;
  const events = (list) => list.map((r) => `${r.event ?? r.data.event} ${r.stage ?? r.data.stage}`).join(", ");
  await withServer(repo, async ({ call }) => {
    logCall(repo);
    const first = await call("kukulu_next");
    eq(first.stage, "plan", "the first kukulu_next of a clean-room flight is the plan stage");
    eq(subject(repo), "chore: stage plan", "the timeline commit lands as chore: stage plan");
    addPlan(repo);
    logCall(repo);
    const second = await call("kukulu_next");
    eq(second.stage, "implement", "after the plan the stage is implement");
    eq(subject(repo), "chore: stage implement", "...committed as chore: stage implement");
    const head = git(repo, ["rev-parse", "HEAD"]);
    logCall(repo);
    await call("kukulu_next");
    // The call is the same stage's second offer (P3-05): it writes no timeline record but commits the offer count.
    eq(git(repo, ["rev-list", "--count", `${head}..HEAD`]) + "|" + subject(repo), "1|chore: stage implement", "a third call in the same stage writes no timeline record, only the offer count in a commit of its own");
    eq(events(timeline()), "start plan, end plan, start implement", "three kukulu_next calls give start, end and start in order in state.timeline");
    eq(events(stageEntries()), "start plan, end plan, start implement", "...and in the chain");
    const starts = stageEntries().filter((e) => e.data.event === "start");
    ok(starts.every((e) => typeof e.data.agent === "string" && typeof e.data.model === "string"), "...with agent and model on each start");
    ok(stageEntries().every((e) => e.role === "controller" && e.stage === e.data.stage && Number.isInteger(e.data.round)), "...the controller's, with the stage and round");
    eq(git(repo, ["status", "--porcelain"]), "", "the tree holds nothing after the commits, the hooks' own appends to the log included");
    const status = await call("kukulu_status");
    eq(JSON.stringify(status.timeline), JSON.stringify(timeline()), "kukulu_status reports the timeline");
    ok(Number.isInteger(status.stageSeconds.plan) && Number.isInteger(status.stageSeconds.implement), "...and whole seconds for each stage");
  });
}

{
  // general mode: the timeline in state, nothing in a chain
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "a planned general-mode flight is at implement");
    const state = JSON.parse(readFile(repo, ".kukulu/state.json"));
    eq(state.timeline.map((r) => `${r.event} ${r.stage}`).join(", "), "start implement", "general mode writes the timeline");
    ok(!hasFile(repo, ".kukulu/cleanroom/log.jsonl"), "...and no chain");
    eq(subject(repo), "chore: stage implement", "...committed the same way");
  });
}

{
  // a halt closes the open stage, once
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_next");
    await call("kukulu_run_halt", { reason: "operator stop" });
    const h = await call("kukulu_next");
    eq(h.stage, "halt", "after kukulu_run_halt the stage is halt");
    const timeline = JSON.parse(readFile(repo, ".kukulu/state.json")).timeline;
    eq(timeline.map((r) => `${r.event} ${r.stage}`).join(", "), "start implement, end implement", "a halt closes the open stage with one end");
    eq(subject(repo), "chore: stage end", "...committed as chore: stage end");
    const head = git(repo, ["rev-parse", "HEAD"]);
    await call("kukulu_next");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "a second halt result writes nothing more");
    const status = await call("kukulu_status");
    eq(Object.keys(status.stageSeconds).join(), "implement", "kukulu_status counts the closed span in whole seconds");
  });
}

// -------------------------------------------------------------- base health before planning (E-02)

{
  const RULE = { id: "no-todo", description: "no TODO in src/", paths: ["src/"], pattern: "\\bTODO\\b", shouldMatch: ["// TODO fix"], shouldNotMatch: ["// done"] };
  const archivedRepo = (rule, file, verify = ["true"]) => {
    const repo = specRepo("# Spec 2\n");
    writeFile(repo, "docs/flights/x/SPEC.md", "# Spec 1\n");
    writeFile(repo, "docs/flights/x/kukulu.json", JSON.stringify({ verify, constraints: rule ? [rule] : [] }) + "\n");
    if (file) writeFile(repo, file.path, file.text);
    setState(repo, { archived: { slug: "x", dir: "docs/flights/x", at: "2026-01-01T00:00:00Z" } });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: archived"]);
    return repo;
  };
  const SENTENCE = /The base fails 1 constraint\(s\) carried from flight x: no-todo \(src\/a\.js:2\); decide in the plan whether a task restores them or the spec changed them\.$/;
  {
    const repo = archivedRepo(RULE, { path: "src/a.js", text: "const a = 1;\n// TODO later\n" });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "plan", "an archived flight with a constraint the base breaks still gives the plan stage");
      like(n.prompt, SENTENCE, "...the prompt ends with the base-health sentence");
      like(n.prompt, /^Run the K\u016bkulu plan stage/, "...after the usual prompt");
      like(n.reason, /^no plan on disk \(.*\); base health: 1 failing$/, "...and the reason names the count");
    });
  }
  {
    const repo = archivedRepo(RULE, { path: "src/a.js", text: "const a = 1;\n" });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      like(n.reason, /^no plan on disk \([^;]*\)$/, "a clean base gives today's reason");
      ok(!/base fails/.test(n.prompt), "...and today's prompt");
    });
  }
  await withServer(specRepo(), async ({ call }) => {
    const n = await call("kukulu_next");
    ok(!/base fails|base health/.test(n.prompt + n.reason), "no archive gives today's prompt");
  });
  {
    // a scan runs no command: the archived verify would fail if it ran, and the call still returns plan
    const marker = path.join(mkDir("kukulu-bh-"), "ran");
    const repo = archivedRepo(RULE, { path: "src/a.js", text: "const a = 1;\n// TODO later\n" }, [`touch ${marker}; false`]);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "plan", "a base-health scan runs no command: the archived verify is [false] and the call returns plan");
      ok(!fs.existsSync(marker), "...and the verify command never ran");
    });
  }
  {
    const repo = archivedRepo({ ...RULE, shouldMatch: ["nothing matches this"] }, null);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      like(n.prompt, /no-todo \(its fixture fails\)/, "a rule whose own fixture fails is named as such");
    });
  }
  {
    const repo = archivedRepo(RULE, { path: "src/a.js", text: "// TODO\n" });
    writeFile(repo, "docs/flights/x/kukulu.json", "{not json");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "break the archive"]);
    await withServer(repo, async ({ call }) => {
      ok(!/base fails/.test((await call("kukulu_next")).prompt), "an unreadable archived config gives today's prompt");
    });
  }
}

// ---------------------------------------------------------------- an owner-action halt during review (F-03)

{
  const repo = plannedRepo();
  git(repo, ["checkout", "-q", "-b", "build/x"]);
  markTasks(repo, ALL_DONE);
  setState(repo, { implemented: true, reviewed: false, halted: "owner action needed: P0-02: supply the corpus" });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: run halted"]);
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_next")).stage, "halt", "(setup) the owner-action halt stops the flight");
    const r = await call("kukulu_run_resume", { reason: "the corpus is in place" });
    ok(!r.error, "...and resumes" + (r.error ? `: ${r.error}` : ""));
    eq((await call("kukulu_next")).stage, "review", "a halt made during the review stage resumes into review");
  });
}

// ---------------------------------------------------------------- the Agent call's description (F-01)

{
  const K = "K\u016bkulu";
  const T = (id, files, extra = {}) => ({ id, title: `Task ${id}`, goal: `do ${id}`, files: files.map((f) => `\`${f}\``).join(", "), ...extra });
  const seen = [];
  await withServer(specRepo(), async ({ call }) => { seen.push(["plan", await call("kukulu_next")]); });
  await withServer(plannedRepo(), async ({ call }) => { seen.push(["implement", await call("kukulu_next")]); });
  const reviewRepo = plannedRepo();
  markTasks(reviewRepo, ALL_DONE);
  setState(reviewRepo, { implemented: true });
  await withServer(reviewRepo, async ({ call }) => {
    seen.push(["review", await call("kukulu_next")]);
    setState(reviewRepo, { reviewed: true, verdict: "APPROVED" });
    seen.push(["summarize", await call("kukulu_next")]);
  });
  ok(seen.every(([name, n]) => n.stage === name && n.description === `${K} ${name}` && n.description.length <= 60), `every spawnable stage carries a description: ${K} <stage> at round 0`);
  const fix = plannedRepo();
  setState(fix, { round: 1 });
  await withServer(fix, async ({ call }) => {
    eq((await call("kukulu_next")).description, `${K} implement round 1`, `...and ${K} implement round 1 after a fix round`);
  });
  const done = plannedRepo();
  markTasks(done, ALL_DONE);
  setState(done, { implemented: true, reviewed: true, verdict: "APPROVED", summarized: true });
  await withServer(done, async ({ call }) => {
    const n = await call("kukulu_next");
    ok(n.stage === "done" && !("description" in n), "done and halt carry no description (done)");
  });
  await withServer(mkDir(), async ({ call }) => {
    const n = await call("kukulu_next");
    ok(n.stage === "halt" && !("description" in n), "...and halt");
  });
  const wave = plannedRepo({ tasks: [T("P0-01", ["package.json"]), T("P0-02", ["docs/"]), T("P1-01", ["src/api/a.txt"], { stream: "api" }), T("P1-02", ["src/ui/a.txt"], { stream: "ui" })] });
  markTasks(wave, { "P0-01": "x", "P0-02": "x" });
  git(wave, ["add", "-A"]);
  git(wave, ["commit", "-qm", "chore: serial tasks done"]);
  await withServer(wave, async ({ call }) => {
    const n = await call("kukulu_next");
    eq((n.streams ?? []).map((x) => x.description).join("|"), `${K} stream api|${K} stream ui`, `each streams entry carries ${K} stream <name>`);
  });
}

// ---------------------------------------------------------------- every policy default in status (D-01)

{
  const repo = specRepo();
  await withServer(repo, async ({ call }) => {
    const p = (await call("kukulu_status")).policies;
    eq(Object.keys(p).sort().join(",") + "|" + p.finalize, "archive,feedback,finalize,holdUnclassified,mergeMethod,metrics,pr,push,signing,syncBase|ready", "kukulu_status.policies before a run lists every policy default");
  });
}

// ---------------------------------------------------------------- the MCP limit and mutation.targeted in status (B-02)

{
  await withServer(plannedRepo({ config: { verify: ["true"] } }), async ({ call }) => {
    const st = await call("kukulu_status");
    ok(Number.isInteger(st.mcpTimeoutMs) && st.mcpTimeoutMs >= 3600000, "kukulu_status reports mcpTimeoutMs from the plugin's .mcp.json");
  });
  const config = { verify: [{ cmd: "true", timeoutMs: 1000 }], mutation: { targeted: { unit: { cmd: "true {filter}", timeoutMs: 1500000 } } } };
  await withServer(plannedRepo({ config }), async ({ call }) => {
    eq((await call("kukulu_status")).longestCommandTimeoutMs, 1500000, "longestCommandTimeoutMs counts mutation.targeted");
  });
}

// ---------------------------------------------------------------- the metrics directory (P0-03)

{
  const repo = plannedRepo();
  writeFile(repo, ".kukulu/metrics/usage.jsonl", "{\"old\":1}\n");
  await withServer(repo, async ({ call }) => {
    await call("kukulu_next");
    ok(readFile(repo, ".git/info/exclude").split("\n").includes(".kukulu/metrics/"), "kukulu_next excludes .kukulu/metrics/");
    ok(!hasFile(repo, ".kukulu/metrics/usage.jsonl"), "the first timeline record of a flight empties .kukulu/metrics/");
    writeFile(repo, ".kukulu/metrics/usage.jsonl", "{\"new\":1}\n");
    await call("kukulu_next");
    ok(hasFile(repo, ".kukulu/metrics/usage.jsonl"), "a later kukulu_next leaves .kukulu/metrics/ alone");
    eq(git(repo, ["status", "--porcelain"]).includes("metrics"), false, "...and git status never shows it");
  });
}

// ---------------------------------------------------------------- runner activation (P1-03)

{
  const warm = async (runner = {}, { tasks, config, sync = true } = {}) => {
    const probe = mkFakeProbe();
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "warm", ...runner } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    const repo = plannedRepo({ ...(tasks ? { tasks } : {}), ...(config ? { config } : {}) });
    const env = { KUKULU_CONFIG: cfgPath, KUKULU_RUNNER_PROBE: probe.script };
    // the generated agent files must exist before the server under test starts, or the routed model needs a restart
    if (sync) await withServer(repo, ({ call }) => call("kukulu_agents_sync"), { env });
    return { repo, probe, env };
  };
  const T = (id, files, extra = {}) => ({ id, title: `Task ${id}`, goal: `do ${id}`, files: files.map((f) => `\`${f}\``).join(", "), ...extra });
  const timelineOf = (repo) => JSON.parse(readFile(repo, ".kukulu/state.json")).timeline;
  const events = (tl) => tl.map((r) => (r.event === "activate" ? "activate" : `${r.event} ${r.stage}`)).join(", ");

  {
    const { repo, probe, env } = await warm();
    setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "implement", "the warm role's stage is implement");
      eq(JSON.stringify(n.activation), JSON.stringify({ runner: "spark", served: "qwen38-27b", reported: "qwen38-27b", ms: 1500 }), "an ok activation returns activation with runner, served, reported and ms");
      const tl = timelineOf(repo);
      eq(events(tl), "start plan, end plan, activate, start implement", "the timeline holds end, activate, start in that order");
      const [end, act] = tl.slice(1, 3);
      ok(Date.parse(end.at) <= Date.parse(act.at), "...and the end's at is not later than the activate's");
      eq(JSON.stringify(act, ["event", "stage", "round", "runner", "served", "reported", "ms", "ok"]), JSON.stringify({ event: "activate", stage: "implement", round: 0, runner: "spark", served: "qwen38-27b", reported: "qwen38-27b", ms: 1500, ok: true }), "...the activate record names the runner, served id and wait");
      eq(JSON.stringify(probe.calls()[0]), JSON.stringify(["--endpoint", "http://h:1", "--warm", "qwen38-27b", "--timeout-ms", "1800000"]), "the probe is called with --endpoint, --warm <served>, --timeout-ms and no token flag");
      eq(subject(repo), "chore: stage implement", "the commit subject is chore: stage implement");
      await call("kukulu_next");
      eq(events(timelineOf(repo)), "start plan, end plan, activate, start implement, activate", "the probe runs again for the same stage and round and writes the activate record alone");
      eq(probe.calls().length, 2, "...so the probe was called twice");
      const st = await call("kukulu_status");
      eq(st.activateSeconds.spark, 3, "activateSeconds sums ok records per runner (1500 ms twice is 3 s)");
    }, { env });
  }
  for (const [activate, label] of [["shape", "a shape runner is warmed before its stage as a warm one is"], ["warm", "a warm runner behaves as on 0.9.0"]]) {
    const { repo, probe, env } = await warm({ activate });
    setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(probe.calls().filter((c) => c.includes("--warm")).length + "|" + probe.calls()[0][2] + "|" + probe.calls()[0][3] + "|" + events(timelineOf(repo)) + "|" + (n.activation?.served ?? null), "1|--warm|qwen38-27b|start plan, end plan, activate, start implement|qwen38-27b", label);
    }, { env });
  }
  // the shape check (P2-03)
  const shapeCalls = (probe) => probe.calls().filter((c) => c.includes("--shape")).length;
  const openPlan = (repo) => setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
  const feedbackOf = (repo) => (hasFile(repo, ".kukulu/feedback.jsonl") ? readFile(repo, ".kukulu/feedback.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  {
    const { repo, probe, env } = await warm({ activate: "shape" });
    openPlan(repo);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      const rec = timelineOf(repo).find((r) => r.event === "activate");
      eq(Object.keys(rec.shape).join(",") + "|" + rec.shape.ok + "|" + rec.shape.toolUse + "|" + rec.shape.delivered + "|" + rec.shape.ms + "|" + rec.shape.checkedAgainst, "ok,toolUse,delivered,ms,checkedAgainst|true|true|true|800|Claude Code 2.1.332", "an accepted, delivered shape is recorded on the activate record");
      eq(JSON.stringify(n.activation.shape), JSON.stringify(rec.shape), "...and on the result's activation");
      eq(rec.ms, 1500, "the record's ms stays the warm wait");
      eq(shapeCalls(probe), 1, "(setup) one shape probe so far");
      const st = await call("kukulu_status");
      eq(st.activateSeconds.spark, 2, "activateSeconds includes shape.ms (1500 + 800 ms)");
      await call("kukulu_next");
      eq(shapeCalls(probe), 1, "the next stage on the same runner and id runs no second shape probe");
    }, { env });
    const other = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "shape", servedAs: { "spark/qwen38-27b": "another-id" } } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    markTasks(repo, { "P0-01": "x" });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      eq(shapeCalls(probe), 2, "a different served id runs one");
    }, { env: { ...env, KUKULU_CONFIG: other } });
  }
  {
    const { repo, probe, env } = await warm({ activate: "shape" });
    probe.shapeAnswers([{ ok: true, status: 200, ms: 800, reported: "qwen38-27b", toolUse: false, delivered: null, stop: "end_turn", checkedAgainst: "Claude Code 2.1.332", covers: ["roles"] }]);
    openPlan(repo);
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    const notes = feedbackOf(repo).filter((e) => e.category === "runner-shape");
    eq(notes.length + "|" + notes[0]?.message, "1|runner spark accepted the harness's request shape for qwen38-27b but its reply held no tool call (stop: end_turn). A stage needs tool calls; run the smoke test in docs/local-runners.md before a long flight.", "toolUse false writes one runner-shape feedback entry with the text");
  }
  {
    const { repo, probe, env } = await warm({ activate: "shape" });
    probe.shapeAnswers([{ ok: true, status: 200, ms: 800, reported: "qwen38-27b", toolUse: null, delivered: null, stop: "max_tokens", checkedAgainst: "Claude Code 2.1.332", covers: ["roles"] }]);
    openPlan(repo);
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    eq(feedbackOf(repo).filter((e) => e.category === "runner-shape").length, 0, "toolUse null writes none");
  }
  {
    const { repo, probe, env } = await warm({ activate: "warm" });
    openPlan(repo);
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    eq(shapeCalls(probe) + "|" + ("shape" in timelineOf(repo).find((r) => r.event === "activate")), "0|false", "a warm runner never runs the shape probe");
  }
  {
    const tasks = [T("P0-01", ["package.json"]), T("P0-02", ["docs/"]), T("P1-01", ["src/api/a.txt"], { stream: "api" }), T("P1-02", ["src/ui/a.txt"], { stream: "ui" })];
    const { repo, probe, env } = await warm({ activate: "shape" }, { tasks });
    markTasks(repo, { "P0-01": "x", "P0-02": "x" });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: serial tasks done"]);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq((n.streams ?? []).length + "|" + shapeCalls(probe), "2|1", "a wave checks once");
    }, { env });
  }
  // the two halts of the shape check (P2-04)
  {
    const TOKEN = "SHAPE-TOKEN-MARKER-4c7e";
    const counts = (repo) => JSON.parse(readFile(repo, ".kukulu/metrics/counters.json"));
    const REJECT = "HTTP 400: Unable to generate parser for this template. Jinja Exception: System message must be at the beginning.";
    {
      const { repo, probe, env } = await warm({ activate: "shape", tokenEnv: "SPARK_TOKEN" });
      probe.shapeAnswers([{ ok: false, status: 400, ms: 31, error: REJECT }, { ok: true, status: 200, ms: 800, reported: "qwen38-27b", toolUse: true, delivered: true, stop: "tool_use", checkedAgainst: "Claude Code 2.1.332", covers: ["roles"] }]);
      openPlan(repo);
      await withServer(repo, async ({ call }) => {
        const n = await call("kukulu_next");
        eq(n.stage + "|" + n.reason, `halt|runner spark answered a one-token request for qwen38-27b but rejected a request shaped like the harness's (${REJECT}). No stage can run on it as it is served now. See "When the runner rejects the harness's requests" in docs/local-runners.md, fix the runner, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, "a rejected shape halts with the text");
        const rec = timelineOf(repo).find((r) => r.event === "activate");
        eq(rec.ok + "|" + JSON.stringify(rec.shape), 'false|{"ok":false,"ms":31}', "...writes an activate record with ok false and shape { ok: false, ms }");
        eq(counts(repo).activateFailures, 1, "...and counts activateFailures");
        eq((await call("kukulu_status")).activateSeconds.spark ?? 0, 0, "a failed shape adds nothing to activateSeconds");
        ok(!(readFile(repo, ".kukulu/state.json") + JSON.stringify(n) + (hasFile(repo, ".kukulu/feedback.jsonl") ? readFile(repo, ".kukulu/feedback.jsonl") : "")).includes(TOKEN), "neither halt's reason, record or feedback holds the token's value (rejected)");
        eq((await call("kukulu_run_resume", { reason: "template fixed" })).resumed, true, "(setup) the halt is resumed");
        const again = await call("kukulu_next");
        eq(again.stage + "|" + shapeCalls(probe), "implement|2", "kukulu_run_resume clears it and the shape probe runs again");
      }, { env: { ...env, SPARK_TOKEN: TOKEN } });
    }
    {
      const { repo, probe, env } = await warm({ activate: "shape", tokenEnv: "SPARK_TOKEN" });
      probe.shapeAnswers([{ ok: true, status: 200, ms: 900, reported: "qwen38-27b", toolUse: true, delivered: false, stop: "tool_use", checkedAgainst: "Claude Code 2.1.332", covers: ["roles"] }, { ok: true, status: 200, ms: 800, reported: "qwen38-27b", toolUse: true, delivered: true, stop: "tool_use", checkedAgainst: "Claude Code 2.1.332", covers: ["roles"] }]);
      openPlan(repo);
      await withServer(repo, async ({ call }) => {
        const n = await call("kukulu_next");
        eq(n.stage + "|" + n.reason, `halt|runner spark accepted a request shaped like the harness's for qwen38-27b, but the reply did not carry the code sent in a system message after the first user message: the runner's chat template drops such messages. A stage on it would lose the harness's later instructions without an error. See "When the runner drops a later system message" in docs/local-runners.md, fix the template, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, "an accepted, undelivered shape halts with the text");
        const rec = timelineOf(repo).find((r) => r.event === "activate");
        eq(rec.ok + "|" + rec.shape.delivered + "|" + rec.shape.toolUse, "false|false|true", "...and its record carries delivered false");
        eq(counts(repo).activateFailures, 1, "...counting activateFailures");
        ok(!(readFile(repo, ".kukulu/state.json") + JSON.stringify(n)).includes(TOKEN), "neither halt's reason, record or feedback holds the token's value (undelivered)");
        await call("kukulu_run_resume", { reason: "template fixed" });
        const again = await call("kukulu_next");
        eq(again.stage + "|" + shapeCalls(probe), "implement|2", "...and after a resume the shape probe runs again");
      }, { env: { ...env, SPARK_TOKEN: TOKEN } });
    }
  }
  {
    const { repo, probe, env } = await warm({ tokenEnv: "SPARK_TOKEN" });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      eq(probe.calls()[0].slice(-2).join(" "), "--token-env SPARK_TOKEN", "tokenEnv adds --token-env <NAME>, never a value");
    }, { env: { ...env, SPARK_TOKEN: "do-not-pass-me" } });
    ok(!JSON.stringify(probe.calls()).includes("do-not-pass-me"), "...and the token's value is in no argument");
  }
  {
    const repo = plannedRepo();
    const base = "2026-01-01T00:00:";
    setState(repo, { timeline: [
      { event: "start", stage: "implement", round: 0, at: `${base}00.000Z` },
      { event: "activate", stage: "implement", round: 0, runner: "spark", served: "s", reported: "s", ms: 5000, ok: true, at: `${base}02.000Z` },
      { event: "end", stage: "implement", round: 0, at: `${base}10.000Z` },
      { event: "activate", stage: "review", round: 0, runner: "spark", served: "s", reported: "s", ms: 2000, ok: true, at: `${base}12.000Z` },
      { event: "activate", stage: "review", round: 0, runner: "spark", served: "s", reported: null, ms: 9000, ok: false, at: `${base}13.000Z` },
    ] });
    await withServer(repo, async ({ call }) => {
      const st = await call("kukulu_status");
      eq(st.stageSeconds.implement, 10, "stageSeconds is unchanged by an activate record");
      eq(JSON.stringify(st.activateSeconds), '{"spark":7}', "activateSeconds counts ok records only");
    });
    await withServer(plannedRepo(), async ({ call }) => {
      eq(JSON.stringify((await call("kukulu_status")).activateSeconds), "{}", "activateSeconds is {} with no activate record");
    });
  }
  {
    const { repo, probe, env } = await warm({ activate: "none" });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      ok(n.activation === undefined && probe.calls().length === 0, "activate none runs no probe");
    }, { env });
  }
  {
    const probe = mkFakeProbe();
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "warm" } } });
    await withServer(plannedRepo(), async ({ call }) => {
      const n = await call("kukulu_next");
      ok(n.activation === undefined && probe.calls().length === 0, "a role on the anthropic runner runs no probe");
    }, { env: { KUKULU_CONFIG: cfgPath, KUKULU_RUNNER_PROBE: probe.script } });
  }
  {
    const { repo, probe, env } = await warm({}, { sync: false });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      ok(n.restartRequired === true && n.activation === undefined && probe.calls().length === 0, "restartRequired runs no probe");
    }, { env });
  }
  {
    const tasks = [T("P0-01", ["package.json"]), T("P0-02", ["docs/"]), T("P1-01", ["src/api/a.txt"], { stream: "api" }), T("P1-02", ["src/ui/a.txt"], { stream: "ui" })];
    const { repo, probe, env } = await warm({}, { tasks });
    markTasks(repo, { "P0-01": "x", "P0-02": "x" });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: serial tasks done"]);
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      ok((n.streams ?? []).length === 2 && probe.calls().length === 1, "a wave runs one probe");
    }, { env });
  }
  {
    const { repo, probe, env } = await warm();
    markTasks(repo, ALL_DONE);
    setState(repo, { implemented: true, reviewed: true, verdict: "APPROVED", summarized: true });
    await withServer(repo, async ({ call }) => {
      eq((await call("kukulu_next")).stage, "done", "a finished flight is done");
    }, { env });
    await withServer(mkDir(), async ({ call }) => {
      eq((await call("kukulu_next")).stage, "halt", "...and a project with no spec halts");
    }, { env });
    eq(probe.calls().length, 0, "done and halt run no probe");
  }
  {
    const { repo, probe, env } = await warm();
    setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    const bad = { ok: false, status: 503, ms: 40, error: "HTTP 503: loading" };
    probe.answers([bad, { ok: true, status: 200, ms: 3, served: ["alpha", "beta"] }, bad, bad, bad, bad]);
    const counters = () => JSON.parse(readFile(repo, ".kukulu/metrics/counters.json"));
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      const reason = 'runner spark did not serve qwen38-27b within 1800000 ms (HTTP 503: loading). It serves: alpha, beta. Fix the runner or the routing, then resume: kukulu_run_resume({ reason: "<what you fixed>" })';
      eq(n.stage + "|" + n.reason, `halt|${reason}`, "a failed activation halts with the reason naming the runner, the served id, the wait and the error");
      ok(n.agent === null && n.prompt === null && !("description" in n) && !("streams" in n), "...shaped as nextDecision's own halts are");
      eq(JSON.stringify(n.activation), JSON.stringify({ runner: "spark", served: "qwen38-27b", reported: null, ms: 40, error: "HTTP 503: loading" }), "...with activation carrying the error");
      like(n.reason, /It serves: alpha, beta\./, "the reason lists what the runner serves");
      eq(JSON.stringify(probe.calls()[1]), JSON.stringify(["--endpoint", "http://h:1", "--models", "--timeout-ms", "10000"]), "the follow-up probe is --models with the capped timeout");
      const tl = timelineOf(repo);
      eq(events(tl), "start plan, end plan, activate", "the timeline ends the open span and holds the activate record");
      eq(tl.at(-1).ok + "|" + tl.at(-1).reported + "|" + tl.at(-1).stage, "false|null|implement", "...with ok false");
      eq(JSON.parse(readFile(repo, ".kukulu/state.json")).halted, reason, "state.halted is the reason");
      eq(subject(repo), "chore: stage end", "...and the commit is chore: stage end");
      eq(counters().activateFailures, 1, "activateFailures is 1");
      const again = await call("kukulu_next");
      eq(again.stage + "|" + probe.calls().length, "halt|2", "the next kukulu_next returns the halt without probing");
      const resumed = await call("kukulu_run_resume", { reason: "restarted the runner" });
      eq(resumed.resumed, true, "kukulu_run_resume clears the halt");
      const third = await call("kukulu_next");
      eq(third.stage + "|" + probe.calls().length, "halt|4", "...and the next call probes again");
      eq(counters().activateFailures, 2, "activateFailures is 2");
      like(third.reason, /It serves: nothing it would list\./, "the reason says so when the runner lists nothing it would list");
    }, { env });
  }
  // drift notes and the real probe (P1-05)
  const drift = (repo) => (hasFile(repo, ".kukulu/feedback.jsonl") ? readFile(repo, ".kukulu/feedback.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.category === "runner-drift") : []);
  {
    const { repo, probe, env } = await warm();
    probe.answers([{ ok: true, status: 200, ms: 10, reported: "some-other-model" }]);
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      const d = drift(repo);
      eq(d.length + "|" + d[0].stage + "|" + d[0].source, "1|controller|auto", "a reported id that differs from the served id logs one runner-drift entry");
      eq(d[0].message, "runner spark answered as some-other-model when asked for qwen38-27b (stage implement, round 0); the chain keeps both", "...with the message naming both");
      const files = git(repo, ["show", "--name-only", "--format=%s", "HEAD"]).split("\n");
      ok(files[0] === "chore: stage implement" && files.includes(".kukulu/feedback.jsonl") && files.includes(".kukulu/state.json"), "the drift entry is in the same commit as the timeline");
    }, { env });
  }
  {
    const { repo, probe, env } = await warm();
    probe.answers([{ ok: true, status: 200, ms: 10, reported: "Spark/Qwen38-27b" }]);
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      eq(drift(repo).length, 0, "no drift entry when the reported id equals the served id once normalized");
    }, { env });
  }
  {
    const { repo, probe, env } = await warm();
    probe.answers([{ ok: true, status: 200, ms: 10, reported: null }]);
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    const cfgPath = env.KUKULU_CONFIG;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    cfg.runners.spark.servedAs = { "spark/qwen38-27b": "renamed" };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      const d = drift(repo);
      eq(d.length + "|" + d[0]?.message, "1|the implementer was served as qwen38-27b at an earlier activation and is renamed now (runner spark); the routing changed mid-flight", "a role whose served id changed logs one runner-drift entry");
    }, { env });
  }
  {
    const { repo, probe, env } = await warm({}, { config: { verify: ["true"], policies: { feedback: false } } });
    probe.answers([{ ok: true, status: 200, ms: 10, reported: "other" }]);
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    const cfgPath = env.KUKULU_CONFIG;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    cfg.runners.spark.servedAs = { "spark/qwen38-27b": "renamed" };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    await withServer(repo, async ({ call }) => { await call("kukulu_next"); }, { env });
    eq(drift(repo).length, 0, "policies.feedback false logs neither drift entry");
  }
  {
    const { createServer } = await import("node:http");
    const seen = [];
    const runner = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => { seen.push({ method: req.method, url: req.url, body }); res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ model: "qwen38-27b" })); });
    });
    await new Promise((r) => runner.listen(0, "127.0.0.1", r));
    try {
      const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: `http://127.0.0.1:${runner.address().port}`, locality: "local", match: ["spark/"], activate: "warm" } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
      const repo = plannedRepo();
      const env = { KUKULU_CONFIG: cfgPath };
      await withServer(repo, ({ call }) => call("kukulu_agents_sync"), { env });
      await withServer(repo, async ({ call }) => {
        const n = await call("kukulu_next");
        eq(n.activation.reported + "|" + n.activation.runner, "qwen38-27b|spark", "the real probe answers through kukulu_next");
        eq(seen.length + "|" + seen[0].method + "|" + seen[0].url + "|" + JSON.parse(seen[0].body).model, "1|POST|/v1/messages|qwen38-27b", "...the runner saw one POST /v1/messages for the served id");
      }, { env });
    } finally {
      runner.closeAllConnections?.();
      await new Promise((r) => runner.close(r));
    }
  }
  {
    const { repo, probe, env } = await warm();
    fs.writeFileSync(path.join(probe.dir, "silent.mjs"), "process.exit(1);\n");
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      like(n.reason, /\(the probe printed no result \(exit 1\)\)\. It serves: nothing it would list\./, "a probe that prints nothing is a failure, not a crash");
    }, { env: { ...env, KUKULU_RUNNER_PROBE: path.join(probe.dir, "silent.mjs") } });
  }
  {
    const { repo, probe, env } = await warm();
    probe.answers([{ ok: false, status: null, ms: 5, error: "ECONNREFUSED: nope" }]);
    fs.mkdirSync(path.join(repo, ".kukulu", "metrics", "counters.json"), { recursive: true });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      ok(n.stage === "halt" && /^the activateFailures counter was not recorded: /.test(n.countersNote), "a counters file that cannot be written is a countersNote, and the halt stands");
    }, { env });
  }
}

// ---------------------------------------------------------------- counters in kukulu_status and reopen (P2-01)

{
  const repo = plannedRepo({ config: { verify: ["true"] } });
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_status")).counters, null, "kukulu_status.counters is null before anything is counted");
    await call("kukulu_verify");
    eq(JSON.stringify((await call("kukulu_status")).counters), JSON.stringify({ verifyRuns: 1, verifyFailures: 0, guardReblocks: null, tasksReopened: 0, activateFailures: 0, mutantsRun: 0, mutantsSurvived: 0, repeatRefusals: 0, stageReoffers: 0 }), "kukulu_status reports the counters");
    await call("kukulu_run_start");
    eq(git(repo, ["status", "--porcelain"]).includes("metrics"), false, "the counters file is not in git status after kukulu_run_start");
  });
  const blocked = plannedRepo();
  git(blocked, ["checkout", "-q", "-b", "build/2026-11-14"]);
  markTasks(blocked, { "P0-01": "!", "P0-02": "x", "P0-03": "x" });
  setState(blocked, { round: 0, implemented: true });
  git(blocked, ["add", "-A"]);
  git(blocked, ["commit", "-qm", "chore: blocked"]);
  await withServer(blocked, async ({ call }) => {
    const r = await call("kukulu_task_reopen", { id: "P0-01", reason: "fixed" });
    ok(!r.countersNote, "kukulu_task_reopen succeeds");
    eq((await call("kukulu_status")).counters.tasksReopened, 1, "kukulu_task_reopen counts tasksReopened");
  });
}

// ---------------------------------------------------------------- guardReblocks on halt (P2-02)

{
  const lockWith = (repo, total) => writeFile(repo, ".kukulu/implement.lock", total === undefined ? "4\n" : JSON.stringify({ count: 0, total, armedAt: "x", round: 0, cap: 60 }) + "\n");
  const counter = (repo) => JSON.parse(readFile(repo, ".kukulu/metrics/counters.json")).guardReblocks;
  const repo = plannedRepo();
  git(repo, ["checkout", "-q", "-b", "build/2026-11-14"]);
  writeFile(repo, ".gitignore", ".kukulu/implement.lock\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: ignore lock"]);
  await withServer(repo, async ({ call }) => {
    lockWith(repo, 4);
    await call("kukulu_run_halt", { reason: "first stop" });
    eq(counter(repo), 4, "kukulu_run_halt adds the lock's total to guardReblocks");
    lockWith(repo, 3);
    await call("kukulu_run_halt", { reason: "second stop" });
    eq(counter(repo), 7, "two runs' totals add up");
  });
  const legacy = plannedRepo();
  git(legacy, ["checkout", "-q", "-b", "build/2026-11-14"]);
  writeFile(legacy, ".gitignore", ".kukulu/implement.lock\n");
  git(legacy, ["add", "-A"]);
  git(legacy, ["commit", "-qm", "chore: ignore lock"]);
  await withServer(legacy, async ({ call }) => {
    lockWith(legacy, undefined);
    await call("kukulu_run_halt", { reason: "legacy stop" });
    ok(!hasFile(legacy, ".kukulu/metrics/counters.json") || JSON.parse(readFile(legacy, ".kukulu/metrics/counters.json")).guardReblocks === null, "a legacy lock leaves guardReblocks null");
  });
}

// ---------------------------------------------------------------- METRICS.json when a flight ends or halts (P2-08)

{
  const done = (config) => {
    const repo = plannedRepo(config ? { config } : {});
    markTasks(repo, ALL_DONE);
    setState(repo, { implemented: true, reviewed: true, verdict: "APPROVED", summarized: true, rounds: [{ round: 1, fixTasks: 0, verdict: "APPROVED" }], timeline: [{ event: "start", stage: "summarize", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: done"]);
    return repo;
  };
  const metricsOf = (repo) => JSON.parse(readFile(repo, "docs/METRICS.json"));
  const files = (repo) => git(repo, ["show", "--name-only", "--format=%s", "HEAD"]).split("\n");
  {
    const repo = done();
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "done", "a finished flight is done");
      const f = files(repo);
      ok(f[0] === "chore: stage end" && f.includes("docs/METRICS.json"), "a done with an open span writes docs/METRICS.json in the chore: stage end commit");
      const m = metricsOf(repo);
      eq(m.v + "|" + m.outcome.verdict + "|" + m.outcome.approvedAtRound + "|" + m.tasks.done, "1|APPROVED|1|3", "...which parses, and holds the state's outcome and the task counts");
      ok(m.wall.stageSeconds !== null && "summarize" in m.wall.stageSeconds, "...with the timeline records just written");
      const head = git(repo, ["rev-parse", "HEAD"]);
      await call("kukulu_next");
      eq(git(repo, ["rev-parse", "HEAD"]), head, "a done that writes no timeline record writes no file and moves no HEAD");
    });
  }
  {
    const repo = done({ policies: { metrics: false } });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      ok(!hasFile(repo, "docs/METRICS.json") && subject(repo) === "chore: stage end", "policies.metrics false writes no file (the timeline is still recorded)");
    });
  }
  {
    const repo = done();
    fs.mkdirSync(path.join(repo, "docs", "METRICS.json"));
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      ok(n.stage === "done" && /^METRICS\.json was not written: /.test(n.metricsNote), "a METRICS.json that cannot be written is a metricsNote and the decision stands");
      eq(JSON.parse(readFile(repo, ".kukulu/state.json")).timeline.at(-1).event, "end", "...and the timeline is recorded");
      like(readFile(repo, ".kukulu/feedback.jsonl"), /"category":"metrics"/, "...with one metrics feedback entry");
    });
  }
  {
    const repo = plannedRepo();
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      await call("kukulu_run_halt", { reason: "first stop" });
      const n = await call("kukulu_next");
      eq(n.stage, "halt", "a halted flight halts");
      eq(metricsOf(repo).outcome.halted, "first stop", "a halt writes docs/METRICS.json too, with outcome.halted");
      await call("kukulu_run_resume", { reason: "fixed" });
      await call("kukulu_next");
      await call("kukulu_run_halt", { reason: "second stop" });
      await call("kukulu_next");
      eq(metricsOf(repo).outcome.halted, "second stop", "a resumed flight overwrites the file");
    });
  }
  {
    const probe = mkFakeProbe();
    probe.answers([{ ok: false, status: 503, ms: 40, error: "HTTP 503: loading" }]);
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "warm" } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    const repo = plannedRepo();
    const env = { KUKULU_CONFIG: cfgPath, KUKULU_RUNNER_PROBE: probe.script };
    await withServer(repo, ({ call }) => call("kukulu_agents_sync"), { env });
    setState(repo, { timeline: [{ event: "start", stage: "plan", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "halt", "a failed activation halts");
      const m = metricsOf(repo);
      eq(m.friction.activateFailures + "|" + (m.outcome.halted ?? "").slice(0, 20), "1|runner spark did not", "a halt from a failed activation writes it, with friction.activateFailures 1");
    }, { env });
  }
  {
    const probe = mkFakeProbe();
    probe.answers([{ ok: false, status: 503, ms: 40, error: "HTTP 503: loading" }]);
    const cfgPath = writeGlobalConfig(mkDir(), { runners: { spark: { endpoint: "http://h:1", locality: "local", match: ["spark/"], activate: "warm" } }, roles: { implementer: { model: "spark/qwen38-27b" } } });
    const repo = plannedRepo();
    const env = { KUKULU_CONFIG: cfgPath, KUKULU_RUNNER_PROBE: probe.script };
    await withServer(repo, ({ call }) => call("kukulu_agents_sync"), { env });
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage, "halt", "the first timeline record is a failed activation");
      const c = hasFile(repo, ".kukulu/metrics/counters.json") ? JSON.parse(readFile(repo, ".kukulu/metrics/counters.json")) : null;
      eq(c?.activateFailures + "|" + (await call("kukulu_status")).counters?.activateFailures, "1|1", "a failed activation on a flight's first timeline record counts activateFailures 1");
      eq(metricsOf(repo).friction.activateFailures, 1, "...and its METRICS.json has friction.activateFailures 1");
    }, { env });
  }
  {
    // kukulu_flight_archive moves docs/METRICS.json
    const repo = plannedRepo({ config: { flight: "w1-share" } });
    git(repo, ["checkout", "-q", "-b", "build/2026-11-14"]);
    markTasks(repo, ALL_DONE);
    writeFile(repo, "docs/HANDOFF.md", "# handoff\n");
    writeFile(repo, "docs/REVIEW.md", "# Review\nRound: 1\n**Verdict**: APPROVED\n");
    writeFile(repo, "docs/SUMMARY.md", "# summary\n");
    writeFile(repo, "docs/METRICS.json", "{}\n");
    setState(repo, { round: 0, implemented: true, reviewed: true, verdict: "APPROVED", summarized: true });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: build summary"]);
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_flight_archive", {});
      ok(!r.error && hasFile(repo, "docs/flights/w1-share/METRICS.json") && !hasFile(repo, "docs/METRICS.json"), "kukulu_flight_archive moves docs/METRICS.json");
    });
  }
}

finish();
