// The review and summarize stages: kukulu_review_submit and
// kukulu_summary_commit. This is where a judgment call becomes queued work,
// so the tool is strict about what a finding must carry before it counts.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  finish, ok, eq, like, isError, ROOT,
  mkDir, plannedRepo, withServer, readFile, writeFile, subject, hasFile,
  markTasks, setState, git, mkBareRemote, mkFakeGhBin, mkFakeGpg, useFakeSigner,
  headingSpacingProblems, planDoc, progressDoc, DEFAULT_TASKS,
} from "./harness.mjs";

const TODAY = new Date().toISOString().slice(0, 10);
const ALL_DONE = { "P0-01": "x", "P0-02": "x", "P0-03": "x" };

/**
 * A repo parked exactly where the reviewer picks it up, `round` fix rounds
 * already queued (so this review is stamped `round + 1`, matching what
 * kukulu_status would call `reviewRound`).
 */
function reviewableRepo({ config, verdict = "CHANGES REQUESTED", states = ALL_DONE, round = 0 } = {}) {
  const repo = plannedRepo({ config });
  git(repo, ["checkout", "-q", "-b", `build/${TODAY}`]);
  markTasks(repo, states);
  setState(repo, { round, implemented: true });
  writeFile(repo, "docs/REVIEW.md", `# Review\nRound: ${round + 1}\n**Verdict**: ${verdict}\n`);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", `chore: round ${round} implemented`]);
  return repo;
}

const FIX = {
  title: "Fix hello",
  goal: "hello must actually greet",
  files: ["hello.txt"],
  constraints: "no new dependencies",
  tests: "test/hello.test.js",
  outOfScope: "the rest of phase 0",
  verification: "npm test",
  dependsOn: [],
  source: "review",
};

// ---------------------------------------------------------------- refusals

{
  const repo = plannedRepo();
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_review_submit", { verdict: "APPROVED" }), /docs\/REVIEW\.md does not exist/, "a verdict needs a written review");
    writeFile(repo, "docs/REVIEW.md", "# Review\n**Verdict**: APPROVED\n");
    isError(await call("kukulu_review_submit", { verdict: "APPROVED" }), /no implementation handoff recorded/, "there is nothing to review before a handoff");
    isError(await call("kukulu_review_submit", { verdict: "LGTM" }), /verdict must be APPROVED or CHANGES REQUESTED/, "a freeform verdict is rejected");
    isError(await call("kukulu_review_submit", {}), /verdict must be APPROVED or CHANGES REQUESTED/, "a missing verdict is rejected");
  });
}

{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    isError(
      await call("kukulu_review_submit", { verdict: "APPROVED", tasks: [FIX] }),
      /an APPROVED verdict cannot carry fix tasks/,
      "approval and fix tasks are mutually exclusive",
    );
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED" }),
      /requires at least one fix task or unblock/,
      "changes requested must say what changes",
    );
    for (const field of ["title", "goal", "files", "tests"]) {
      const broken = { ...FIX, [field]: Array.isArray(FIX[field]) ? [] : "" };
      isError(
        await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [broken] }),
        new RegExp(`missing '${field}'`),
        `a fix task without ${field} is rejected`,
      );
    }
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", unblock: [{ id: "P9-99" }] }),
      /cannot unblock P9-99: not in PROGRESS\.md/,
      "an unknown id cannot be unblocked",
    );
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", unblock: [{ id: "P0-01" }] }),
      /cannot unblock P0-01: it is 'done'/,
      "a finished task cannot be unblocked",
    );
    eq(subject(repo), "chore: round 0 implemented", "no refusal left a commit behind");
    eq(git(repo, ["status", "--porcelain"]), "", "no refusal left the tree dirty");
  });
}

// ---------------------------------------------------------------- the Round: line (F-10, F-11)

{
  const repo = reviewableRepo();
  writeFile(repo, "docs/REVIEW.md", "# Review\nRound: 0\n**Verdict**: APPROVED\n");
  await withServer(repo, async ({ call }) => {
    isError(
      await call("kukulu_review_submit", { verdict: "APPROVED" }),
      /'Round:' line is '0'; this review must be stamped 'Round: 1'/,
      "a review stamped with the current round, not the next one, is refused",
    );
  });
}

{
  const repo = reviewableRepo();
  writeFile(repo, "docs/REVIEW.md", "# Review\n**Verdict**: APPROVED\n");
  await withServer(repo, async ({ call }) => {
    isError(
      await call("kukulu_review_submit", { verdict: "APPROVED" }),
      /'Round:' line is missing; this review must be stamped 'Round: 1'/,
      "a review with no Round: line at all names the expected value",
    );
  });
}

{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [{ ...FIX, dependsOn: ["R1-03"] }, FIX] }),
      /depends on 'R1-03', which is neither an existing task[\s\S]*\(R1-01, R1-02\)/,
      "a dependsOn one past the end of this submission is refused",
    );
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [{ ...FIX, dependsOn: ["R2-01"] }] }),
      /depends on 'R2-01', which is neither an existing task/,
      "a dependsOn naming a future round's id is refused",
    );
  });
}

// ---------------------------------------------------------------- fix-task source and the mutation-round cap

{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    const { source: _omitted, ...noSource } = FIX;
    isError(await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [noSource] }), /fix task 'Fix hello' needs a source: "review", "mutation" or "blocked"/, "a fix task without source is refused naming the legal values");
    isError(await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [{ ...FIX, source: "hunch" }] }), /needs a source: "review", "mutation" or "blocked"/, "...with another source is refused");
  });
}

{
  const repo = reviewableRepo({ round: 2 });
  const files = ["docs/REVIEW.md", "docs/PLAN.md", "docs/PROGRESS.md", ".kukulu/state.json"];
  const before = files.map((f) => readFile(repo, f));
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(
      await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [{ ...FIX, source: "mutation" }] }),
      /round 3 is past review\.mutationFixRounds=2: a surviving mutant is advisory now\. Put it under `## Notes` in REVIEW\.md/,
      "a mutation task past mutationFixRounds is refused",
    );
    files.forEach((f, i) => eq(readFile(repo, f), before[i], `...${f} is byte-identical`));
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...and HEAD did not move");
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.fixTasks.join(","), "R3-01", "a review task past mutationFixRounds is accepted");
  });
}

{
  const repo = reviewableRepo({ config: { review: { mutationFixRounds: 1 } }, round: 1 });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [{ ...FIX, source: "mutation" }] }), /round 2 is past review\.mutationFixRounds=1/, "the cap is the configured value, not a constant");
  });
}

{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX, { ...FIX, title: "b", source: "mutation" }, { ...FIX, title: "c", source: "mutation" }, { ...FIX, title: "d", source: "blocked" }] });
    const rounds = JSON.parse(readFile(repo, ".kukulu/state.json")).rounds;
    eq(JSON.stringify(rounds[0].sources), JSON.stringify({ review: 1, mutation: 2, blocked: 1 }), "state.rounds records sources counts");
  });
}

{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    await call("kukulu_review_submit", { verdict: "APPROVED" });
    eq(JSON.stringify(JSON.parse(readFile(repo, ".kukulu/state.json")).rounds[0].sources), JSON.stringify({ review: 0, mutation: 0, blocked: 0 }), "an APPROVED round records zero sources");
  });
}

for (const [bad, re, label] of [
  [{ mutationFixRounds: 0 }, /review\.mutationFixRounds must be a positive integer/, "review.mutationFixRounds must be a positive integer"],
  [{ mutationFixRounds: 1.5 }, /must be a positive integer/, "...a fraction is refused"],
  [{ other: 1 }, /review has an unknown key 'other'/, "review has an unknown key"],
  [[], /'review' must be an object/, "review must be an object"],
]) {
  const repo = reviewableRepo({ config: { review: bad } });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] }), re, label);
  });
}

// ---------------------------------------------------------------- changes requested

// F-03: the returned counts come from PROGRESS.md as the call left it.
{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", {
      verdict: "CHANGES REQUESTED",
      tasks: [FIX, { ...FIX, title: "Second fix" }, { ...FIX, title: "Third fix" }],
    });
    eq(r.counts.todo, 3, "three fix tasks against an all-done plan return todo 3, not the pre-append 0");
    eq(r.counts.open, 3, "...and open 3");
    eq(r.counts.total, 6, "...and a total that includes them");
    const s = await call("kukulu_status");
    eq(JSON.stringify(s.counts), JSON.stringify(r.counts), "the submit's counts match what kukulu_status reads straight afterwards");
  });
}

// A PLAN.md and PROGRESS.md in the 0.6 spacing (no blank line after a heading) still parse and take a review round.
{
  const repo = reviewableRepo();
  const plan = planDoc(DEFAULT_TASKS, { legacy: true });
  const progress = progressDoc(DEFAULT_TASKS.map((t) => ({ ...t, state: "x" })), { legacy: true });
  writeFile(repo, "docs/PLAN.md", plan);
  writeFile(repo, "docs/PROGRESS.md", progress);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: 0.6 spacing"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.fixTasks.join(","), "R1-01", "a PLAN.md in the 0.6 spacing still parses: the review round is accepted");
    like(readFile(repo, "docs/PLAN.md"), /### R1-01: Fix hello\n\n\*\*Goal:\*\*/, "...and the fix task is appended in the new spacing");
    await call("kukulu_run_start");
    const n = await call("kukulu_task_next");
    eq(n.id, "R1-01", "...and the fix task is selected next");
    like(n.text, /\*\*Goal:\*\*/, "...with its block found");
  });
}

{
  const repo = reviewableRepo({ states: { "P0-01": "x", "P0-02": "!", "P0-03": "-" } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", {
      verdict: "CHANGES REQUESTED",
      tasks: [FIX, { ...FIX, title: "Second fix", files: ["a.txt", "b.txt"], dependsOn: ["R1-01"] }],
      unblock: [{ id: "P0-02", reason: "the API does exist; see SPEC §6" }],
    });
    eq(r.round, 1, "changes requested opens the next round");
    eq(r.fixTasks.join(","), "R1-01,R1-02", "fix tasks are numbered and zero-padded");
    eq(r.unblocked.join(","), "P0-02", "unblocked tasks are reported");
    eq(r.reopenedDependents.join(","), "P0-03", "the task skipped because of it is reopened with it (cleanflate F-05)");
    eq(r.halted, null, "a round inside the cap does not halt the flight");
    // F-03: the returned counts describe PROGRESS.md as this call left it —
    // two new fix tasks, one unblocked task and its reopened dependent — not
    // as it was before.
    eq(r.counts.todo, 4, "the returned counts include the unblocked task, its dependent and both new fix tasks");
    eq(r.counts.open, 4, "...as open");
    eq(r.counts.skipped, 0, "...and nothing is left skipped");
    eq(r.counts.blocked, 0, "...and the unblocked task is no longer blocked");
    eq(r.counts.total, 5, "...and total includes the new tasks");
    eq(subject(repo), "review: round 1", "the round is one commit");
    eq(git(repo, ["status", "--porcelain"]), "", "review_submit leaves a clean tree");

    const plan = readFile(repo, "docs/PLAN.md");
    like(plan, /## Review fixes \(round 1\)\n\n### R1-01: Fix hello/, "PLAN.md gains a review-fixes section");
    like(plan, /\*\*Goal:\*\* hello must actually greet/, "the fix task keeps the plan's task format");
    like(plan, /\*\*Files touched:\*\* a\.txt, b\.txt/, "a file list is rendered as prose the implementer can read");
    like(plan, /### R1-02[\s\S]*\*\*Depends on:\*\* R1-01/, "dependencies between fix tasks survive");
    like(plan, /### R1-01[\s\S]*\*\*Depends on:\*\* none/, "a fix task with no dependencies says none");

    const prog = readFile(repo, "docs/PROGRESS.md");
    like(prog, /- \[ \] P0-02 Impossible task\n- \[ \] P0-03[^\n]*\n- \[ \] R1-01 Fix hello\n- \[ \] R1-02 Second fix\n\n## Log/, "fix tasks are appended to Tasks, above the Log");
    like(prog, /### P0-02 — unblocked \(round 1\)\n\nthe API does exist; see SPEC §6/, "the unblock reason is logged");
    like(prog, /### P0-03 — unblocked \(round 1\)\n\nreopened: it was skipped because of P0-02, which is open again/, "the dependent's reopening is logged with its cause");
    eq(headingSpacingProblems(plan).concat(headingSpacingProblems(prog)).join("; "), "", "PLAN.md and PROGRESS.md are MD022-clean after a CHANGES REQUESTED submit");

    const s = await call("kukulu_status");
    eq(s.counts.open, 4, "the unblocked task, its dependent and both fixes are open");
    eq(s.reviewRoundsInPlan, 1, "status counts the review sections in PLAN.md");
    eq(s.state.verdict, "CHANGES REQUESTED", "the verdict is persisted");

    // The round-trip that matters: what the reviewer wrote, the implementer reads.
    const n = await call("kukulu_next");
    eq(n.stage, "implement", "changes requested sends the flight back to implement");
    eq(n.round, 1, "the implementer is told which round it is on");
    await call("kukulu_run_start");
    const first = await call("kukulu_task_next");
    eq(first.id, "P0-02", "the unblocked task is picked up again");
    await call("kukulu_task_block", { id: "P0-02", reason: "still blocked / same error / needs a spec change" });
    const fix = await call("kukulu_task_next");
    eq(fix.skipped.map((x) => x.id).join(","), "P0-03", "a reopened dependent whose blocker blocks again is skipped again");
    eq(fix.id, "R1-01", "the fix task is next");
    like(fix.text, /hello must actually greet/, "the fix task's text is readable from PLAN.md");
    eq(fix.files, "hello.txt", "the fix task's files parse back out");
  });
}

// An unblock on its own is a legitimate round: no new tasks, one reopened.
{
  const repo = reviewableRepo({ states: { "P0-01": "x", "P0-02": "!", "P0-03": "-" } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", unblock: ["P0-03"] });
    eq(r.fixTasks.length, 0, "a round can be an unblock with no new tasks");
    eq(r.unblocked.join(","), "P0-03", "a bare string id is accepted");
    like(readFile(repo, "docs/PROGRESS.md"), /### P0-03 — unblocked \(round 1\)\n\nunblocked by reviewer/, "a bare id gets a default reason");
    ok(!/## Review fixes/.test(readFile(repo, "docs/PLAN.md")), "no empty review section is added to PLAN.md");
  });
}

// Ten findings in one round: the ids stay sortable.
{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    const tasks = Array.from({ length: 10 }, (_, i) => ({ ...FIX, title: `Fix ${i + 1}` }));
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks });
    eq(r.fixTasks[0], "R1-01", "the first of ten is R1-01");
    eq(r.fixTasks[9], "R1-10", "the tenth is R1-10");
  });
}

// ---------------------------------------------------------------- convergence (F-13, F-15)

/** `n` fix tasks, distinct titles, otherwise shaped like FIX. */
const manyTasks = (n) => Array.from({ length: n }, (_, i) => ({ ...FIX, title: `Fix ${i + 1}` }));

/**
 * Drive a sequence of CHANGES REQUESTED rounds on `repo`, one call per entry
 * in `counts` (the number of fix tasks that round). Stands in for a whole
 * implement/review cycle between rounds: review_submit itself only requires
 * `implemented: true` and a matching `Round:` line, not real task work.
 */
async function driveRounds(call, repo, counts) {
  let last;
  for (const [i, n] of counts.entries()) {
    const round = i + 1;
    writeFile(repo, "docs/REVIEW.md", `# Review\nRound: ${round}\n**Verdict**: CHANGES REQUESTED\n`);
    setState(repo, { implemented: true });
    last = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: manyTasks(n) });
  }
  return last;
}

{
  const repo = reviewableRepo({ config: { maxRounds: 3 } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, [15, 3, 2, 1]);
    eq(r.halted, null, "findings shrinking every round never halts, even across four rounds with a maxRounds of 3");
    eq(r.round, 4, "the round still counts up normally");
    ok(!hasFile(repo, ".kukulu/feedback.jsonl"), "a round that never halts logs no feedback entry");
  });
}

{
  const repo = reviewableRepo({ config: { maxRounds: 2 } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, [4, 4, 4]);
    like(r.halted, /non-converging/, "three rounds that never shrink halt on the third");
    like(r.halted, /reaching maxRounds=2/, "the message names the exceeded cap");
    like(r.halted, /the 3rd non-converging round|the 2nd non-converging round/, "the message uses a correct ordinal");
    like(r.halted, /kukulu_flight_options\(\{ maxRounds: 3, resume: true \}\)/, "...and names the call that resumes the flight");
    ok(!r.halted.includes("edit .kukulu/state.json"), "...and no longer tells the operator to edit state by hand");
    eq(JSON.stringify(JSON.parse(readFile(repo, ".kukulu/state.json")).haltCap), JSON.stringify({ cap: "maxRounds", round: 3, nonConverging: 2 }), "...and state.haltCap records the cap");
    like(r.halted, /findings per round: 4 → 4 → 4/, "the message shows the trail of counts");
    const n = await call("kukulu_next");
    eq(n.stage, "halt", "the flight now halts");
    eq(n.reason, r.halted, "the halt reason is the one review_submit recorded");

    like(subject(repo), /^review: round 3/, "the feedback entry lands in the same commit as the round's own review: commit");
    const changed = git(repo, ["show", "--stat", "--format=", "HEAD"]);
    like(changed, /\.kukulu\/feedback\.jsonl/, "...the commit touches the feedback file");
    const lines = readFile(repo, ".kukulu/feedback.jsonl").trim().split("\n");
    eq(lines.length, 1, "exactly one feedback entry for the one round that halted");
    const entry = JSON.parse(lines[0]);
    eq(entry.stage, "review", "logged from the review stage");
    eq(entry.category, "round-cap", "tagged as a round-cap halt");
    eq(entry.source, "auto", "recorded as an auto entry");
    eq(entry.message, r.halted, "the message matches the halt reason verbatim");
  });
}

{
  const repo = reviewableRepo({ config: { maxRounds: 100, maxRoundsHard: 2 } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, [10, 5, 2]);
    like(r.halted, /hard cap maxRoundsHard=2/, "the hard cap fires on round 3 even while every round is converging, since maxRounds=100 would never trip");
    like(r.halted, /kukulu_flight_options\(\{ maxRoundsHard: 3, resume: true \}\)/, "the hard-cap halt names its resume call");
    eq(JSON.stringify(JSON.parse(readFile(repo, ".kukulu/state.json")).haltCap), JSON.stringify({ cap: "maxRoundsHard", round: 3 }), "...and records haltCap");
    const entry = JSON.parse(readFile(repo, ".kukulu/feedback.jsonl").trim());
    eq(entry.category, "round-cap", "the hard-cap halt is logged the same way as a non-converging one");
  });
}

{
  // The hard cap halts a review that asks for more work; an approving review above it simply ends the flight (P1-04).
  const repo = reviewableRepo({ config: { maxRounds: 100, maxRoundsHard: 2 }, round: 2, verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "APPROVED" });
    ok(!r.error && !r.halted, "an APPROVED review above maxRoundsHard succeeds and sets no halt");
    eq(r.round, 3, "...as round maxRoundsHard + 1");
    eq(JSON.parse(readFile(repo, ".kukulu/state.json")).halted ?? null, null, "...and state carries no halted");
  });
}

{
  const repo = reviewableRepo({ config: { maxRounds: 100, maxRoundsHard: 2 }, round: 2 });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    like(r.halted, /exceeds the hard cap maxRoundsHard=2/, "a CHANGES REQUESTED review above maxRoundsHard halts with the hard-cap message");
  });
}

{
  const repo = reviewableRepo({ config: { maxRounds: 2, policies: { feedback: false } } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, [4, 4, 4]);
    like(r.halted, /non-converging/, "the halt itself is unaffected by policies.feedback");
    ok(!hasFile(repo, ".kukulu/feedback.jsonl"), "...but policies.feedback: false suppresses the auto entry");
  });
}

{
  const repo = reviewableRepo();
  await withServer(repo, async ({ call }) => {
    const r1 = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: manyTasks(2) });
    eq(r1.halted, null, "round 1 is always allowed; there is nothing to compare it against yet");
    let s = await call("kukulu_status");
    eq(s.state.rounds.length, 1, "state.rounds records the submission");
    eq(s.state.rounds[0].fixTasks, 2, "...with its fix-task count");
    eq(s.state.rounds[0].verdict, "CHANGES REQUESTED", "...and its verdict");
    eq(s.state.rounds[0].nonConverging, false, "round 1 is never marked non-converging");
    ok(s.state.rounds[0].at, "...and a timestamp");

    writeFile(repo, "docs/REVIEW.md", "# Review\nRound: 2\n**Verdict**: APPROVED\n");
    setState(repo, { implemented: true });
    await call("kukulu_review_submit", { verdict: "APPROVED" });
    s = await call("kukulu_status");
    eq(s.state.rounds.length, 2, "an approval is recorded in the history too");
    eq(s.state.rounds[1].verdict, "APPROVED", "...with its own verdict");
    eq(s.state.rounds[1].fixTasks, 0, "...and no fix tasks, since an approval can carry none");
  });
}

// ---------------------------------------------------------------- approval

{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_summary_commit"), /docs\/SUMMARY\.md does not exist/, "a summary must be written before it is committed");
    writeFile(repo, "docs/SUMMARY.md", "# summary\n");
    isError(await call("kukulu_summary_commit"), /only be committed after an APPROVED review/, "a summary cannot outrun the review");

    const r = await call("kukulu_review_submit", { verdict: "APPROVED" });
    eq(r.verdict, "APPROVED", "the approval is recorded");
    eq(r.round, 1, "an approval reports the round it was stamped with, like a change request (cleanflate F-21)");
    eq(r.fixRounds, 0, "...and separately, that no fix round was opened");
    eq(subject(repo), "review: round 1 approved", "approval is its own commit");

    const n = await call("kukulu_next");
    eq(n.stage, "summarize", "approval hands off to the summarizer");

    const sum = await call("kukulu_summary_commit");
    eq(sum.reviews, 1, "the summary reports how many reviews it took");
    eq(sum.fixRounds, 0, "...and how many fix rounds");
    eq(subject(repo), "chore: build summary", "the summary is committed");
    like(sum.branch, /^build\//, "the summary reports the branch a human has to merge");
    eq(git(repo, ["status", "--porcelain"]), "", "the flight ends with a clean tree");

    eq((await call("kukulu_next")).stage, "done", "and the flight is done");
  });
}

// A lowercase verdict from a model is still a verdict.
{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_review_submit", { verdict: " approved " })).verdict, "APPROVED", "the verdict is normalised before it is trusted");
  });
}

// ---------------------------------------------------------------- pushing (F-18)

{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  git(repo, ["remote", "add", "origin", mkBareRemote()]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "APPROVED" });
    eq(r.push, "pushed", "an APPROVED review pushes the branch");
    eq(git(repo, ["rev-parse", `origin/build/${TODAY}`]), git(repo, ["rev-parse", "HEAD"]), "the remote branch head matches the local head");

    writeFile(repo, "docs/SUMMARY.md", "# summary\n");
    const sum = await call("kukulu_summary_commit");
    eq(sum.push, "pushed", "the summary commit pushes too");
    eq(git(repo, ["rev-parse", `origin/build/${TODAY}`]), git(repo, ["rev-parse", "HEAD"]), "...and the remote catches up again");
  });
}

{
  const repo = reviewableRepo();
  git(repo, ["remote", "add", "origin", mkBareRemote()]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.push, "pushed", "a CHANGES REQUESTED review pushes the branch too");
    eq(git(repo, ["rev-parse", `origin/build/${TODAY}`]), git(repo, ["rev-parse", "HEAD"]), "the remote branch head matches the local head");
  });
}

{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    eq((await call("kukulu_review_submit", { verdict: "APPROVED" })).push, "skipped: no origin remote", "without a remote, review_submit says so");
  });
}

{
  // reviewableRepo bypasses kukulu_run_start, which is what would normally
  // copy docs/kukulu.json's policies into state; set state directly to
  // simulate what a real run_start earlier in the round would have recorded.
  const repo = reviewableRepo({ config: { policies: { push: false } } });
  setState(repo, { policies: { signing: "auto", push: false, pr: "draft" } });
  git(repo, ["remote", "add", "origin", mkBareRemote()]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.push, "skipped: policy", "push: false skips review_submit's push even with a remote present");

    writeFile(repo, "docs/SUMMARY.md", "# summary\n");
    setState(repo, { verdict: "APPROVED" }); // shortcut past the fix round, for summary_commit's own push check
    const sum = await call("kukulu_summary_commit");
    eq(sum.push, "skipped: policy", "and summary_commit's push, too");
  });
}

// ---------------------------------------------------------------- kukulu_mutate (F-04)
//
// The reviewer's mutation check: one exact find/replace, the file's own
// verify commands, an unconditional restore, and no commit.

const ADD_SRC = "export const add = (a, b) => a + b;\nexport const unused = () => 1;\n";
const ADD_TEST = 'import { add } from "../src/add.mjs";\nif (add(2, 3) !== 5) { console.error("add is broken"); process.exit(1); }\n';

/** A committed project whose verify command really tests src/add.mjs. */
function mutationRepo({ config = {} } = {}) {
  const repo = plannedRepo({ config: { verify: ["node test/add.test.mjs"], ...config } });
  writeFile(repo, "src/add.mjs", ADD_SRC);
  writeFile(repo, "src/special/thing.mjs", "export const thing = 1;\n");
  writeFile(repo, "test/add.test.mjs", ADD_TEST);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "add the fixture sources"]);
  // A real flight keeps its state file out of the tree; the mutant counts write state.review there. The feedback file stays committable.
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), ".kukulu/state.json\n");
  return repo;
}

const untouched = (repo, head) => {
  eq(git(repo, ["status", "--porcelain"]), "", "the tree is clean afterwards");
  eq(git(repo, ["rev-parse", "HEAD"]), head, "no commit was made");
  ok(!hasFile(repo, ".kukulu/mutation.json"), "no sentinel is left behind");
};

{
  const repo = mutationRepo();
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(r.killed, true, "mutating the tested line is killed");
    like(r.verdict, /^killed/, "the verdict says so");
    eq(r.file, "src/add.mjs", "the repo-relative file is echoed");
    eq(r.results.length, 1, "the one verify command ran");
    eq(r.results[0].ok, false, "...and failed against the mutation");
    eq(r.recoveredMutation, null, "nothing needed recovering");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "the file is byte-identical to what was committed");
    untouched(repo, head);

    const s = await call("kukulu_mutate", { file: "src/add.mjs", find: "() => 1", replace: "() => 2" });
    eq(s.killed, false, "mutating a line no test covers survives");
    like(s.verdict, /^survived/, "the verdict says the mechanic is untested");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "the file is restored after a surviving mutation too");
    untouched(repo, head);

    const v = await call("kukulu_verify");
    eq(v.ok, true, "and the real tree still verifies clean afterwards");
  });
}

// Constraints are part of the check: a mutant only a rule catches is a kill.
{
  const NO_SUB = { id: "no-subtraction", pattern: "a - b", paths: ["src/"], shouldMatch: ["a - b"], shouldNotMatch: ["a + b"] };
  const repo = mutationRepo({ config: { verify: ["true"], constraints: [NO_SUB] } });
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", confirmKill: true });
    eq(r.killed, true, "a mutant only a constraint catches is killed by that rule");
    like(r.verdict, /killed: constraint no-subtraction caught the mutation/, "a mutant a constraint catches is killed as before, with a verdict naming the rule");
    eq(r.constraints.ok, false, "...and constraints.ok is false");
    eq(JSON.stringify(r.constraints), '{"ok":false,"total":1,"failing":["no-subtraction"]}', "...with the failing rule's id in failing, as a summary (no per-rule results)");
    eq(r.confirm, undefined, "confirmKill does not re-run anything for a constraint-only kill");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "the mutated file is restored after a constraint kill");
    untouched(repo, head);
    const s = await call("kukulu_mutate", { file: "src/add.mjs", find: "() => 1", replace: "() => 2" });
    eq(s.killed, false, "a mutant nothing catches survives");
    eq(s.constraints.ok, true, "...with constraints.ok true");
    eq(JSON.stringify(s.constraints), '{"ok":true,"total":1,"failing":[]}', "a mutant no constraint catches returns the summary with ok true and failing [] (total is the number of rules, no per-rule results)");
    const v = await call("kukulu_verify");
    ok(Array.isArray(v.constraints.results) && v.constraints.results.length === 1, "kukulu_verify still returns the full list");
    untouched(repo, head);
  });
}

// A timed-out command still restores the file.
{
  const repo = mutationRepo({ config: { verify: [{ cmd: "exec sleep 5", timeoutMs: 300 }] } });
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a * b" });
    eq(r.results[0].timedOut, true, "the command timed out");
    eq(r.killed, true, "a timeout counts as the mutation being noticed");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "the file is restored after a timeout");
    untouched(repo, head);
  });
}

// Residue (2026-09-30 cleanflate F-10, F-14): a killed mutant's suite may
// rewrite a tracked file or leave a new untracked one; mutate undoes both,
// and never touches what was already dirty or untracked before it ran.
{
  const repo = mutationRepo({ config: { verify: ["echo seed >> tests/regressions.txt; echo seed > tests/new.regressions; node test/add.test.mjs"] } });
  writeFile(repo, "tests/regressions.txt", "# seeds\n");
  writeFile(repo, "notes.md", "tracked note\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "regressions file"]);
  writeFile(repo, "notes.md", "a reviewer's uncommitted edit\n");
  writeFile(repo, "scratch.txt", "already untracked\n");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(r.killed, true, "the mutant is killed");
    eq(JSON.stringify(r.restored), JSON.stringify(["tests/regressions.txt"]), "the tracked file the suite rewrote is reported restored");
    eq(JSON.stringify(r.removed), JSON.stringify(["tests/new.regressions"]), "the untracked file the suite created is reported removed");
    eq(readFile(repo, "tests/regressions.txt"), "# seeds\n", "the tracked file is back to HEAD");
    ok(!hasFile(repo, "tests/new.regressions"), "the new untracked file is gone");
    eq(readFile(repo, "notes.md"), "a reviewer's uncommitted edit\n", "a tracked file that was already dirty is left alone");
    eq(readFile(repo, "scratch.txt"), "already untracked\n", "a file that was already untracked is left alone");
  });
}

// restoredChanges names what kind of change each restored path had (D-03).
for (const [cmd, want, label] of [
  ["chmod +x tests/regressions.txt", "mode", "a chmod residue is classified as mode"],
  ["echo more >> tests/regressions.txt", "content", "an edit residue is classified as content"],
  ["rm tests/regressions.txt", "deleted", "a deletion residue is classified as deleted"],
]) {
  const repo = mutationRepo({ config: { verify: [`${cmd}; node test/add.test.mjs`] } });
  writeFile(repo, "tests/regressions.txt", "# seeds\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "regressions file"]);
  const mode = git(repo, ["ls-files", "-s", "tests/regressions.txt"]).split(" ")[0];
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(JSON.stringify(r.restoredChanges), JSON.stringify([{ path: "tests/regressions.txt", change: want }]), label);
    eq(readFile(repo, "tests/regressions.txt"), "# seeds\n", "...and the file is back to HEAD's content");
    eq(git(repo, ["status", "--porcelain"]), "", "...and its mode is HEAD's too (the tree is clean)");
    eq(mode, "100644", "...a regular file");
  });
}

// A rename is two paths, not one record: with rename detection on, the residue is still classified per path (0.7.2 REVIEW note).
{
  const repo = mutationRepo({ config: { verify: ["git mv tests/old-seeds.txt tests/new-seeds.txt; node test/add.test.mjs"] } });
  writeFile(repo, "tests/old-seeds.txt", "# seeds\nmore seeds so the rename is above the similarity threshold\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "seeds file"]);
  git(repo, ["config", "--local", "diff.renames", "true"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    ok(!r.error, "a mutation whose command renames a tracked file runs" + (r.error ? `: ${r.error}` : ""));
    eq(JSON.stringify(r.restoredChanges), JSON.stringify([{ path: "tests/new-seeds.txt", change: "content" }, { path: "tests/old-seeds.txt", change: "deleted" }]), "a renamed residue is classified as content under rename detection: both paths, deleted and content");
    eq(readFile(repo, "tests/old-seeds.txt"), "# seeds\nmore seeds so the rename is above the similarity threshold\n", "...and the original is back");
    eq(git(repo, ["status", "--porcelain"]), "", "...with a clean tree");
  });
}

// A per-call timeout only ever shortens the configured one (cleanflate F-06).
{
  const repo = mutationRepo({ config: { verify: [{ cmd: "sleep 30", timeoutMs: 600000 }] } });
  await withServer(repo, async ({ call }) => {
    const t0 = Date.now();
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a * b", timeoutMs: 400 });
    ok(Date.now() - t0 < 15_000, "timeoutMs cuts a hanging mutant short");
    eq(r.results[0].timedOut, true, "...reported as a timeout");
    eq(r.results[0].timeoutMs, 400, "...with the shortened timeout");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "...and the file is restored");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a * b", timeoutMs: 0 }), /timeoutMs must be a positive integer/, "a non-positive timeoutMs is refused");
  });
}
{
  const repo = mutationRepo({ config: { verify: [{ cmd: "node test/add.test.mjs", timeoutMs: 1000 }] } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", timeoutMs: 999999 });
    eq(r.results[0].timeoutMs, 1000, "timeoutMs never raises a configured timeout");
  });
}

// Every refusal leaves the file exactly as it was.
{
  const repo = mutationRepo();
  writeFile(repo, "untracked.mjs", "export const x = 1;\n");
  writeFile(repo, "src/twice.mjs", "const a = 1;\nconst b = 1;\n");
  git(repo, ["add", "src/twice.mjs"]);
  git(repo, ["commit", "-qm", "twice"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "no such text", replace: "x" }), /does not appear in src\/add\.mjs/, "find matching zero times is refused");
    isError(await call("kukulu_mutate", { file: "src/twice.mjs", find: " = 1;", replace: " = 2;" }), /appears 2 times[\s\S]*more surrounding context/, "find matching twice is refused, asking for more context");
    isError(await call("kukulu_mutate", { file: "untracked.mjs", find: "1", replace: "2" }), /not tracked/, "an untracked file is refused");
    isError(await call("kukulu_mutate", { file: "../outside.txt", find: "a", replace: "b" }), /outside the project/, "a path outside the repo is refused");
    isError(await call("kukulu_mutate", { file: "/etc/hosts", find: "a", replace: "b" }), /outside the project/, "an absolute path outside the repo is refused");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", commands: ["rm -rf /"] }), /unknown: "rm -rf \/"[\s\S]*Legal: "node test\/add\.test\.mjs"/, "a command that is not configured is refused, listing the legal ones");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "", replace: "x" }), /find is required/, "an empty find is refused");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a + b" }), /identical/, "a no-op mutation is refused");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b" }), /replace is required/, "a missing replace is refused");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "no refusal touched the file");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "no refusal committed anything");
    ok(!hasFile(repo, ".kukulu/mutation.json"), "no refusal left a sentinel");
  });
}

// A file with a pre-existing uncommitted edit survives exactly as it was.
{
  const repo = mutationRepo();
  const edited = ADD_SRC + "// a reviewer's own note\n";
  writeFile(repo, "src/add.mjs", edited);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" }), /has uncommitted changes/, "a file with uncommitted edits is refused");
    eq(readFile(repo, "src/add.mjs"), edited, "...and the pre-existing edit is untouched");
  });
}

// Mutation testing is a review-stage tool, not something to run mid-implement.
{
  const repo = mutationRepo();
  writeFile(repo, ".kukulu/implement.lock", "0\n");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" }), /implementation run is in progress/, "a present implement lock refuses");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "...and leaves the file alone");
  });
}

// extraVerify selection mirrors kukulu_verify: the suites a file's own change would trigger.
{
  const repo = mutationRepo({ config: { verify: ["true"], extraVerify: { "src/special/": ["false"] } } });
  await withServer(repo, async ({ call }) => {
    const special = await call("kukulu_mutate", { file: "src/special/thing.mjs", find: "= 1", replace: "= 2" });
    eq(special.results.map((r) => r.command).join("|"), "true|false", "a file under an extraVerify prefix runs verify plus that prefix's commands");
    eq(special.killed, true, "...and the failing extra command kills the mutation");
    const plain = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(plain.results.map((r) => r.command).join("|"), "true", "a file elsewhere runs only verify");
    eq(plain.killed, false, "...so this mutation survives");

    const only = await call("kukulu_mutate", { file: "src/special/thing.mjs", find: "= 1", replace: "= 2", commands: ["false"] });
    eq(only.results.map((r) => r.command).join("|"), "false", "an explicit commands list runs only those");
  });
}

// Crash recovery: a sentinel left by a mutate that never restored is repaired by the next call.
{
  const repo = mutationRepo();
  const head = git(repo, ["rev-parse", "HEAD"]);
  writeFile(repo, "src/add.mjs", ADD_SRC.replace("a + b", "a - b"));
  writeFile(repo, ".kukulu/mutation.json", JSON.stringify({ file: "src/add.mjs", at: new Date().toISOString(), original: "0".repeat(40) }) + "\n");
  await withServer(repo, async ({ call }) => {
    const v = await call("kukulu_verify");
    eq(v.recoveredMutation, "src/add.mjs", "verify names the file it restored");
    eq(v.ok, true, "and verifies the restored tree, not the mutated one");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "the file is back to HEAD");
    ok(!hasFile(repo, ".kukulu/mutation.json"), "the sentinel is gone");
    eq(git(repo, ["status", "--porcelain"]), "", "recovery leaves the tree clean, so a later kukulu_task_done is not refused");
    eq(subject(repo), "chore: pipeline friction (review)", "the only commit is the recovery's own feedback entry");
    eq(git(repo, ["rev-parse", "HEAD~1"]), head, "...directly on top of the previous HEAD");
  });
}

{
  const repo = reviewableRepo();
  writeFile(repo, "hello.txt", "hello\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "hello"]);
  writeFile(repo, "hello.txt", "goodbye\n");
  writeFile(repo, ".kukulu/mutation.json", JSON.stringify({ file: "hello.txt", at: new Date().toISOString(), original: "0".repeat(40) }) + "\n");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.recoveredMutation, "hello.txt", "review_submit also recovers a crashed mutation and says so");
    eq(readFile(repo, "hello.txt"), "hello\n", "the file under review is restored");
  });
}

{
  const repo = mutationRepo();
  writeFile(repo, ".kukulu/mutation.json", "{not json");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_verify"), /unreadable[\s\S]*git checkout HEAD -- <file>/, "an unreadable sentinel is loud, and says how to recover by hand");
  });
}

{
  const repo = reviewableRepo({ config: { maxRounds: 3 } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, [4, 4, 4, 4]);
    like(r.halted, /the 3rd non-converging round/, "a soft cap reached on the third non-converging round reads 3rd, not 3th");
  });
}

{
  // mutant (a): {filter} substituted without its single quotes
  const repo = mutationRepo({ config: { mutation: { targeted: { unit: { cmd: "printf '%s\\n' {filter}" } } } } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", targeted: "unit", filter: "tests\\Unit\\FooTest" });
    like(r.results[0].stdoutTail, /tests\\Unit\\FooTest/, "a targeted filter is passed as one single-quoted word (backslashes arrive verbatim)");
  });
}

{
  // A list reaches the command as separate quoted words, in order (D-02).
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kukulu-filter-")), "args.txt");
  const repo = mutationRepo({ config: { mutation: { targeted: { unit: { cmd: `printf '%s\\n' {filter} > ${out}` } } } } });
  await withServer(repo, async ({ call }) => {
    const base = { file: "src/add.mjs", find: "a + b", replace: "a - b", targeted: "unit" };
    await call("kukulu_mutate", { ...base, filter: ["tests/A.php", "tests/B.php"] });
    eq(fs.readFileSync(out, "utf8"), "tests/A.php\ntests/B.php\n", "a two-entry filter reaches the command as two quoted words");
    const shape = /filter must be a string or a list of 1 to 10 strings, each 1 to 200 characters from letters, digits and _ \. : \/ -; got /;
    isError(await call("kukulu_mutate", { ...base, filter: [] }), shape, "an empty filter list refuses");
    isError(await call("kukulu_mutate", { ...base, filter: Array.from({ length: 11 }, (_, i) => `t${i}`) }), shape, "an 11-entry filter list refuses");
    isError(await call("kukulu_mutate", { ...base, filter: ["ok", 5] }), shape, "a non-string filter entry refuses");
    isError(await call("kukulu_mutate", { ...base, filter: ["ok", "a;b"] }), /filter must be 1 to 200 characters.*got "a;b"/, "an invalid filter entry refuses naming it");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "...and the file is unchanged");
  });
}

{
  // mutant (c): the 11th-13th ordinal special case
  const repo = reviewableRepo({ config: { maxRounds: 11, maxRoundsHard: 100 } });
  await withServer(repo, async ({ call }) => {
    const r = await driveRounds(call, repo, Array(12).fill(4));
    like(r.halted, /the 11th non-converging round/, "an 11th non-converging round reads 11th");
    ok(!String(r.halted).includes("11st"), "...not 11st");
  });
}

// ---------------------------------------------------------------- failedCommands and confirmKill

{
  const repo = mutationRepo();
  await withServer(repo, async ({ call }) => {
    const base = { file: "src/add.mjs", find: "a + b", replace: "a - b" };
    let r = await call("kukulu_mutate", base);
    eq(r.failedCommands.join("|"), "node test/add.test.mjs", "failedCommands names what failed");
    ok(r.confirm === undefined, "...and nothing is re-run without confirmKill");
    r = await call("kukulu_mutate", { ...base, confirmKill: true });
    eq(r.killed, true, "a confirmed kill stands");
    ok(r.confirm.length === 1 && r.confirm.every((c) => c.ok), "...with every confirm re-run ok");
    r = await call("kukulu_mutate", { ...base, find: "() => 1", replace: "() => 2", confirmKill: true });
    eq(r.killed, false, "a survivor stays a survivor");
    ok(r.confirm === undefined && r.failedCommands.length === 0, "confirmKill on a survivor re-runs nothing");
    isError(await call("kukulu_mutate", { ...base, confirmKill: "yes" }), /confirmKill must be a boolean/, "a non-boolean confirmKill is refused");
  });
}

{
  const repo = mutationRepo({ config: { verify: ["false"] } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", confirmKill: true });
    eq(r.killed, false, "a kill by a command that always fails is not a kill");
    eq(r.inconclusive, true, "...it is inconclusive");
    like(r.verdict, /^inconclusive: false also fails without the mutation/, "...and the verdict names the command");
  });
}

// ---------------------------------------------------------------- targeted mutation commands

{
  const repo = mutationRepo({ config: { verify: ["false"], mutation: { targeted: { unit: { cmd: "echo FILTER={filter}" } } } } });
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    const base = { file: "src/add.mjs", find: "a + b", replace: "a - b" };
    const r = await call("kukulu_mutate", { ...base, targeted: "unit", filter: "tests/Unit/FooTest.php" });
    eq(r.killed, false, "a targeted command runs instead of verify (verify's false never ran)");
    like(r.results[0].stdoutTail, /FILTER=tests\/Unit\/FooTest\.php/, "...and its stdout carries the substituted filter");
    for (const [args, re, label] of [
      [{ targeted: "unit" }, /targeted and filter must be passed together/, "targeted without filter"],
      [{ filter: "x" }, /targeted and filter must be passed together/, "filter without targeted"],
      [{ targeted: "unit", filter: "x", commands: ["false"] }, /cannot be combined with commands/, "targeted with commands"],
      [{ targeted: "nope", filter: "x" }, /unknown targeted command "nope".*unit/, "an unknown name"],
      [{ targeted: "unit", filter: "a;rm -rf x" }, /filter must be 1 to 200 characters/, "a shell-metacharacter filter"],
    ]) {
      isError(await call("kukulu_mutate", { ...base, ...args }), re, `targeted: ${label} is refused`);
      eq(readFile(repo, "src/add.mjs"), ADD_SRC, "...and the file is unchanged");
    }
    untouched(repo, head);
  });
}

{
  const repo = mutationRepo();
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", targeted: "unit", filter: "x" }), /No targeted commands are configured/, "targeted with nothing configured says so");
  });
}

for (const [mutation, re, label] of [
  [{ targeted: { php: { cmd: "phpunit" } } }, /mutation\.targeted\.php\.cmd must contain \{filter\} exactly once/, "{filter} absent"],
  [{ targeted: { php: { cmd: "phpunit {filter} {filter}" } } }, /exactly once/, "{filter} twice"],
  [{ other: {} }, /mutation has an unknown key 'other'/, "an unknown key under mutation"],
  [{ targeted: { php: { cmd: "x {filter}", extra: 1 } } }, /mutation\.targeted\.php has an unknown key 'extra'/, "an unknown key in an entry"],
  [{ targeted: { php: { cmd: "x {filter}", timeoutMs: 1.5 } } }, /mutation\.targeted\.php\.timeoutMs must be a positive integer/, "a non-integer timeoutMs"],
]) {
  const repo = mutationRepo({ config: { mutation } });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" }), re, `mutation config refuses ${label}`);
  });
}

// ---------------------------------------------------------------- flight_archive (S-07)

const ARCHIVE_FILES = ["docs/PLAN.md", "docs/PROGRESS.md", "docs/HANDOFF.md", "docs/REVIEW.md", "docs/SUMMARY.md", "docs/kukulu.json", ".kukulu/state.json", ".kukulu/feedback.jsonl"];

/** A summarized flight on a build branch, every artifact committed. */
function summarizedRepo({ config = { flight: "w1-share" }, state = {} } = {}) {
  const repo = plannedRepo({ config });
  git(repo, ["checkout", "-q", "-b", `build/${TODAY}`]);
  markTasks(repo, ALL_DONE);
  writeFile(repo, "docs/HANDOFF.md", "# handoff\n");
  writeFile(repo, "docs/REVIEW.md", "# Review\nRound: 1\n**Verdict**: APPROVED\n");
  writeFile(repo, "docs/SUMMARY.md", "# summary\n");
  writeFile(repo, ".kukulu/feedback.jsonl", '{"at":"x","stage":"implement","round":0,"category":"other","message":"m","source":"agent"}\n');
  setState(repo, { round: 0, implemented: true, reviewed: true, verdict: "APPROVED", summarized: true, ...state });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: build summary"]);
  return repo;
}

const snapshot = (repo) => Object.fromEntries(ARCHIVE_FILES.map((f) => [f, hasFile(repo, f) ? readFile(repo, f) : null]));

{
  const repo = summarizedRepo({ config: {} });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_archive"), /pass slug, or set "flight" in docs\/kukulu\.json/, "archive refuses with no slug and no flight key");
    isError(await call("kukulu_flight_archive", { slug: "Bad_Slug" }), /slug must match/, "...and a malformed slug");
    ok(hasFile(repo, "docs/PLAN.md") && !hasFile(repo, "docs/flights"), "...and nothing moved");
  });
}

{
  const repo = summarizedRepo({ state: { summarized: false } });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_archive"), /not summarized yet/, "archive refuses before the summary");
    writeFile(repo, ".kukulu/implement.lock", "0\n");
    setState(repo, { summarized: true });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "state"]);
    isError(await call("kukulu_flight_archive"), /implement\.lock exists/, "...and while the lock is armed");
    fs.rmSync(path.join(repo, ".kukulu/implement.lock"));
    writeFile(repo, "docs/PLAN.md", readFile(repo, "docs/PLAN.md") + "edit\n");
    isError(await call("kukulu_flight_archive"), /working tree is not clean/, "...and with a modified tracked file");
    git(repo, ["checkout", "--", "docs/PLAN.md"]);
    writeFile(repo, "docs/flights/w1-share/x.txt", "x");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "occupied"]);
    isError(await call("kukulu_flight_archive"), /^docs\/flights\/w1-share already exists; choose another slug, or remove the old archive$/, "the archive-time refusal names the taken directory and says to choose another slug");
    ok(hasFile(repo, "docs/PLAN.md"), "...nothing moved in any refusal");
  });
}

{
  const repo = summarizedRepo({ state: { signingOverride: true } });
  const before = snapshot(repo);
  git(repo, ["remote", "add", "origin", mkBareRemote()]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_flight_archive");
    eq(r.dir, "docs/flights/w1-share", "archive moves the flight: the directory");
    eq(r.moved.length, 8, "...all eight files are moved");
    for (const f of ARCHIVE_FILES) eq(readFile(repo, `docs/flights/w1-share/${path.basename(f)}`), before[f], `...${f} arrived byte-identical`);
    eq(subject(repo), "chore: archive flight w1-share", "...in one commit");
    ok(!hasFile(repo, "docs/PLAN.md") && !hasFile(repo, "docs/kukulu.json"), "...docs/PLAN.md and kukulu.json are gone");
    eq(readFile(repo, "docs/SPEC.md"), readFile(repo, "docs/flights/w1-share/SPEC.md"), "...and docs/SPEC.md stays, with an identical copy");
    const st = JSON.parse(readFile(repo, ".kukulu/state.json"));
    eq(st.archived.slug, "w1-share", "...the fresh state records the archive");
    ok(st.summarized === false && st.round === 0 && st.verdict === null && st.rounds.length === 0, "...and is otherwise the default state");
    eq(st.signingOverride, true, "signingOverride is carried over");
    eq(git(repo, ["status", "--porcelain"]), "", "...the tree is clean");
    eq(r.push, "pushed", "push follows policy");
    eq(git(repo, ["rev-parse", `origin/build/${TODAY}`]), git(repo, ["rev-parse", "HEAD"]), "...and the remote has the archive commit");
  });
}

{
  const repo = summarizedRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_flight_archive", { slug: "other" });
    eq(r.dir, "docs/flights/other", "a slug argument wins over flight");
    like(subject(repo), /archive flight other/, "...and names the commit");
  });
}

{
  const repo = summarizedRepo();
  git(repo, ["rm", "-q", "--cached", "docs/HANDOFF.md"]);
  git(repo, ["commit", "-qm", "untrack handoff"]);
  setState(repo, { preexistingUntracked: ["docs/HANDOFF.md"] });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "state"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_flight_archive");
    ok(!r.error && hasFile(repo, "docs/flights/w1-share/HANDOFF.md") && !hasFile(repo, "docs/HANDOFF.md"), "a pre-existing untracked artifact is moved with mv");
    eq(git(repo, ["status", "--porcelain"]), "", "...and the tree ends clean");
  });
}

{
  // a failed archive commit restores everything
  const repo = summarizedRepo();
  const hook = path.join(repo, ".git", "hooks", "commit-msg");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\nif head -n1 "$1" | grep -q '^chore: archive'; then echo rejected >&2; exit 1; fi\n`);
  fs.chmodSync(hook, 0o755);
  const before = snapshot(repo);
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_flight_archive"), /commit failed/, "a failed archive commit is an error");
    const after = snapshot(repo);
    ok(ARCHIVE_FILES.every((f) => after[f] === before[f]), "...and every source is back, byte-identical");
    ok(!hasFile(repo, "docs/flights/w1-share"), "...the archive directory does not exist");
    eq(git(repo, ["diff", "--cached", "--name-only"]), "", "...nothing is staged");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...and HEAD did not move");
  });
}

for (const [archive, want] of [[undefined, true], [true, true], [false, false]]) {
  const repo = reviewableRepo({ verdict: "APPROVED", config: archive === undefined ? {} : { policies: { archive } } });
  await withServer(repo, async ({ call }) => {
    await call("kukulu_review_submit", { verdict: "APPROVED" });
    const r = await call("kukulu_summary_commit", { content: "# s\n" });
    eq(r.archive, want, `summary_commit returns archive: ${want}`);
  });
}

// ---------------------------------------------------------------- pr_finalize (S-14)

// Recorded gh output lives in test/fixtures/gh/, never inline.
const ghFixture = (name) => fs.readFileSync(path.join(ROOT, "test", "fixtures", "gh", name), "utf8");
const DRAFT_PR = ghFixture("pr-draft.json");

/** A summarized build branch with a bare origin and a fake gh holding a draft PR. `signed` signs every commit on it. */
function finalizeRepo({ signed = false, policies = {}, summarized = true } = {}) {
  // These tests exercise auto-merge unless they say otherwise; `policies: null` writes no policies block at all, so the default applies.
  const repo = plannedRepo({ config: { policies: policies === null ? undefined : { finalize: "auto", ...policies } } });
  git(repo, ["checkout", "-q", "-b", "build/x"]);
  if (signed) useFakeSigner(repo, mkFakeGpg());
  writeFile(repo, "docs/SUMMARY.md", "# summary\n");
  writeFile(repo, "hello.txt", "hi\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "P0-01: hello"]);
  setState(repo, { summarized, verdict: "APPROVED" });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: build summary"]);
  git(repo, ["remote", "add", "origin", mkBareRemote()]);
  const ghDir = mkFakeGhBin();
  writeFile(ghDir, "pr.json", DRAFT_PR);
  return { repo, ghDir, opts: { env: { PATH: `${ghDir}:${process.env.PATH}` } } };
}

const ghCalls = (ghDir) => readFile(ghDir, "calls.log").split("\n").filter(Boolean);

{
  const { repo, opts } = finalizeRepo({ summarized: false });
  const before = readFile(repo, ".kukulu/state.json");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false }), /summary is not committed yet/, "finalize is refused before the summary is committed");
    setState(repo, { summarized: true });
    isError(await call("kukulu_pr_finalize", {}), /breaking is required on the first call/, "the first call without breaking is refused");
    isError(await call("kukulu_pr_finalize", { breaking: "no" }), /breaking must be a boolean/, "a non-boolean breaking is refused");
    eq(JSON.parse(readFile(repo, ".kukulu/state.json")).breaking, undefined, "...and state records no breaking");
    ok(before.length > 0, "...state existed");
  }, opts);
}

{
  const { repo, opts } = finalizeRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    ok(r.awaitingSigning && r.awaitingSigning.unsigned >= 1, "an unsigned commit keeps the PR draft: awaitingSigning counts it");
    eq(r.ready, false, "...ready is false");
    eq(r.merge, "skipped: awaiting signing", "...and merge is skipped");
    like(r.next, /kukulu_pr_finalize\(\{ resign: true \}\)/, "...next names the resign call");
    like(r.next, /git rebase -f --rebase-merges --gpg-sign/, "...and the by-hand rebase");
    const st = JSON.parse(readFile(repo, ".kukulu/state.json"));
    ok(st.awaitingSigning && st.breaking === false, "...state records awaitingSigning and breaking");
    const signing = readFile(repo, ".kukulu/feedback.jsonl").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.category === "signing");
    eq(signing.length, 1, "...exactly one signing feedback entry");
    eq(readFile(repo, "docs/SUMMARY.md").split("## Awaiting signing").length - 1, 1, "...SUMMARY.md has the awaiting section once");
    const n = await call("kukulu_next");
    eq(n.stage, "done", "kukulu_next is done");
    like(n.reason, /^awaiting signing:/, "...with an awaiting signing reason");
    const since = st.awaitingSigning.since;
    await call("kukulu_pr_finalize", { breaking: false });
    const again = JSON.parse(readFile(repo, ".kukulu/state.json"));
    eq(again.awaitingSigning.since, since, "a second call keeps since");
    eq(readFile(repo, ".kukulu/feedback.jsonl").trim().split("\n").length, 1, "...and adds no feedback entry");
    eq(readFile(repo, "docs/SUMMARY.md").split("## Awaiting signing").length - 1, 1, "...nor a second section");
    eq(ghCalls(opts.env.PATH.split(":")[0]).filter((c) => c.startsWith("pr ready") || c.startsWith("pr merge")).length, 0, "gh never marked it ready or merged");
  }, opts);
}

// A merged or closed pull request on the branch is not this flight's (P4-10, C-10).
for (const [state, fixture] of [["merged", "pr-merged.json"], ["closed", "pr-closed.json"]]) {
  const { repo, ghDir, opts } = finalizeRepo({ policies: { pr: "draft" } });
  writeFile(ghDir, "pr.json", ghFixture(fixture));
  const head = git(repo, ["rev-parse", "HEAD"]);
  const stateBefore = readFile(repo, ".kukulu/state.json");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false }), new RegExp(`^the pull request for build/x is ${state}, so it is not this flight's\\. Call kukulu_run_finish to open a new draft, or push the branch under a new name$`), `kukulu_pr_finalize refuses ${state === "merged" ? "a merged pull request with the text" : "...and a closed one"}`);
  }, opts);
  eq(git(repo, ["rev-parse", "HEAD"]) + "|" + (readFile(repo, ".kukulu/state.json") === stateBefore), head + "|true", "...with HEAD unmoved and state unchanged");
  eq(git(repo, ["ls-remote", "origin"]), "", "...and nothing pushed");
  eq(ghCalls(ghDir).filter((c) => c.startsWith("pr ready") || c.startsWith("pr merge")).length, 0, "...and gh never marked it ready or merged");
}

{
  const { repo, ghDir, opts } = finalizeRepo({ signed: true, policies: { pr: "none" } });
  writeFile(ghDir, "pr.json", ghFixture("pr-merged.json"));
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    ok(!r.isError, "with policies.pr none it does not look at the pull request");
    eq(fs.existsSync(path.join(ghDir, "calls.log")) ? ghCalls(ghDir).filter((c) => c.startsWith("pr view")).length : 0, 0, "...and runs no gh pr view");
  }, opts);
}

{
  const { repo, opts } = finalizeRepo({ signed: true, policies: { pr: "draft" } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    eq(r.unsigned, 0, "an open pull request finalizes as before");
  }, opts);
}

for (const [label, args, policies, expect, mergeFails] of [
  ["no policies block", { breaking: false }, null, { calls: ["pr ready"], merge: "skipped: policy", ready: true }],
  ["auto, not breaking", { breaking: false }, {}, { calls: ["pr ready", "pr merge --auto --merge --subject Widget thing (#1)"], merge: "enabled", ready: true }],
  ["squash", { breaking: false }, { mergeMethod: "squash" }, { calls: ["pr ready", "pr merge --auto --squash --subject Widget thing (#1)"], merge: "enabled", ready: true }],
  ["breaking", { breaking: true }, {}, { calls: ["pr ready"], merge: "skipped: breaking", ready: true }],
  ["finalize ready", { breaking: false }, { finalize: "ready" }, { calls: ["pr ready"], merge: "skipped: policy", ready: true }],
  ["finalize draft", { breaking: false }, { finalize: "draft" }, { calls: [], merge: "skipped: policy", ready: false }],
  ["merge unavailable", { breaking: false }, {}, { calls: ["pr ready", "pr merge --auto --merge --subject Widget thing (#1)"], merge: 'unavailable: auto-merge is not allowed; set policies.finalize to "ready" to stop asking', ready: true }, ghFixture("merge-not-allowed.txt")],
]) {
  const { repo, ghDir, opts } = finalizeRepo({ signed: true, policies });
  if (label === "no policies block") ok(policies === null, "kukulu_pr_finalize with no policies block marks the PR ready and runs no gh pr merge");
  if (mergeFails) writeFile(ghDir, "merge-fails", mergeFails);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", args);
    eq(r.unsigned, 0, `all signed, ${label}: no unsigned commits`);
    eq(r.merge, expect.merge, `...merge is ${expect.merge}`);
    if (mergeFails) like(r.merge, /^unavailable: .*; set policies\.finalize to "ready" to stop asking$/, "an unavailable auto-merge says to set policies.finalize to ready");
    eq(r.ready, expect.ready, `...ready is ${expect.ready}`);
    const calls = ghCalls(ghDir).filter((c) => c.startsWith("pr ready") || c.startsWith("pr merge"));
    eq(calls.join("|"), expect.calls.join("|"), "...and the gh calls are exactly those");
    ok(calls.every((c) => !c.startsWith("pr merge") || c.includes("--auto")), "...no merge without --auto");
  }, opts);
}

// ---------------------------------------------------------------- the CHANGELOG decides breaking (C-03)

const changelog = (...entries) => `# Changelog\n\n${entries.join("\n")}`;
const BREAKING_ENTRY = "## [0.2.0] - 2026-01-01\n\n### Changed\n\n- x\n\n### Breaking changes\n\n- y\n";
const PLAIN_ENTRY = "## [0.2.0] - 2026-01-01\n\n### Changed\n\n- x\n";

async function finalizeWithChangelog(text, args) {
  const { repo, opts } = finalizeRepo({ signed: true });
  if (text !== null) {
    writeFile(repo, "CHANGELOG.md", text);
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "docs: changelog"]);
  }
  let out;
  await withServer(repo, async ({ call }) => {
    const headBefore = git(repo, ["rev-parse", "HEAD"]);
    const stateBefore = readFile(repo, ".kukulu/state.json");
    const summaryBefore = readFile(repo, "docs/SUMMARY.md");
    out = { repo, res: await call("kukulu_pr_finalize", args), unchanged: () => git(repo, ["rev-parse", "HEAD"]) === headBefore && readFile(repo, ".kukulu/state.json") === stateBefore && readFile(repo, "docs/SUMMARY.md") === summaryBefore };
  }, opts);
  return out;
}

{
  const { res } = await finalizeWithChangelog(changelog(BREAKING_ENTRY, "## [0.1.0] - 2025-01-01\n\n### Added\n\n- z\n"), {});
  eq(res.breaking + "|" + res.merge + "|" + res.breakingSource, "true|skipped: breaking|changelog", "a CHANGELOG entry with Breaking changes is breaking");
}
{
  const { res } = await finalizeWithChangelog(changelog(PLAIN_ENTRY, "## [0.1.0]\n\n### Breaking changes\n\n- old\n"), {});
  eq(res.breaking + "|" + res.merge + "|" + res.breakingSource, "false|enabled|changelog", "an entry without it is not breaking");
}
{
  const { repo, opts } = finalizeRepo({ signed: true });
  writeFile(repo, "CHANGELOG.md", changelog(PLAIN_ENTRY));
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "docs: changelog"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  const state = readFile(repo, ".kukulu/state.json");
  const summary = readFile(repo, "docs/SUMMARY.md");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: true }), /^breaking: true disagrees with CHANGELOG\.md's newest entry \(## \[0\.2\.0\] - 2026-01-01\), which has no a "### Breaking changes" section; the CHANGELOG decides\. Call kukulu_pr_finalize again without breaking, and record the disagreement in SUMMARY\.md's Breaking call as a note\.$/, "a disagreeing breaking refuses");
    ok(git(repo, ["rev-parse", "HEAD"]) === head && readFile(repo, ".kukulu/state.json") === state && readFile(repo, "docs/SUMMARY.md") === summary, "...and writes nothing");
  }, opts);
}
eq((await finalizeWithChangelog(changelog(BREAKING_ENTRY), { breaking: true })).res.breakingSource, "changelog", "an agreeing breaking passes");
{
  const { repo, opts } = finalizeRepo({ signed: true });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", {}), /breaking is required on the first call/, "no CHANGELOG and no breaking gives the existing refusal");
  }, opts);
}
eq((await finalizeWithChangelog(changelog("## [Unreleased]\n\n### Breaking changes\n\n- y\n\n" + PLAIN_ENTRY), {})).res.breaking, true, "[Unreleased] counts as the newest entry when it is first");

// Entries headed without brackets are read too (P4-11, C-11).
for (const [label, heading] of [["## 0.1.0", "## 0.1.0"], ["## v0.1.0", "## v0.1.0"], ["## [0.1.0]", "## [0.1.0]"], ["## Unreleased", "## Unreleased"]]) {
  const { res } = await finalizeWithChangelog(changelog(`${heading}\n\n### Changed\n\n- x\n\n### Breaking changes\n\n- y\n`), {});
  eq(res.breaking + "|" + res.breakingSource, "true|changelog", `a changelog headed ${label} gives a verdict with {}${heading === "## [0.1.0]" ? ", as before" : ""}`);
}
{
  const { res } = await finalizeWithChangelog(changelog("## Unreleased\n\n### Breaking changes\n\n- y\n\n## 0.1.0\n\n### Added\n\n- z\n"), {});
  eq(res.breaking, true, "## Unreleased is read as the newest entry when it is first");
}
{
  const unreadable = changelog("Some notes\n\n## Notes\n\n- nothing numbered\n");
  const { repo, opts } = finalizeRepo({ signed: true });
  writeFile(repo, "CHANGELOG.md", unreadable);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "docs: changelog"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", {}), /^CHANGELOG\.md has no entry heading kukulu_pr_finalize can read \(## \[x\.y\.z\] or ## x\.y\.z\), so it cannot decide whether this flight is breaking\. Call kukulu_pr_finalize again with breaking: true or false, from SUMMARY\.md's Breaking call$/, "a changelog with no entry heading and no breaking is refused with the text");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...writing nothing");
    const r = await call("kukulu_pr_finalize", { breaking: false });
    eq(r.breaking + "|" + r.breakingSource, "false|caller", "the same changelog with breaking: false finalizes");
  }, opts);
}

// ---------------------------------------------------------------- finalize waits only when signatures are expected (B-03)

for (const [label, policies, stateExtra, wantSignatures, wantAwait] of [
  ["finalize does not wait under signing off", { signing: "off" }, {}, "not required: policies.signing is off", false],
  ["finalize does not wait under auto with no signing configured", { signing: "auto" }, { signing: "none" }, "not required: signing is not configured", false],
  ["finalize does not wait under the sandbox record", { signing: "auto" }, { signing: "off (sandbox: commits inside the boundary are unsigned; the signed checkpoints vouch for them)" }, "not required: commits made inside the sandbox are unsigned; the signed checkpoints vouch for them", false],
  ["finalize still waits under auto after a fallback", { signing: "auto" }, { signing: "off (commit signing failed: x)" }, "required", true],
  ["finalize still waits under required", { signing: "required" }, {}, "required", true],
]) {
  const { repo, opts } = finalizeRepo({ policies });
  setState(repo, stateExtra);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "chore: state"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    eq(r.signatures, wantSignatures, `${label}: signatures is ${wantSignatures}`);
    if (wantAwait) {
      ok(Boolean(r.awaitingSigning), "...awaiting signing is recorded");
      eq(r.merge, "skipped: awaiting signing", "...and merge is skipped");
    } else {
      eq(r.awaitingSigning, null, "...awaitingSigning is null");
      ok(r.unsigned > 0, "...the unsigned commits are still counted");
      eq(r.ready, true, "...and the PR is marked ready");
    }
  }, opts);
}

{
  const { repo, opts } = finalizeRepo({ policies: { signing: "auto" } });
  writeFile(repo, "docs/flights/x/state.json", JSON.stringify({ summarized: true, signing: "none" }) + "\n");
  setState(repo, { summarized: false, archived: { slug: "x", dir: "docs/flights/x" } });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: post-archive state"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    eq(r.signatures + "|" + r.awaitingSigning, "not required: signing is not configured|null", "finalize reads signing from the archived state");
  }, opts);
}

{
  const calls = async (policies, extra) => {
    const { repo, ghDir, opts } = finalizeRepo({ signed: true, policies });
    if (extra) extra(ghDir);
    let r;
    await withServer(repo, async ({ call }) => {
      r = await call("kukulu_pr_finalize", { breaking: false });
    }, opts);
    return { r, merges: ghCalls(ghDir).filter((c) => c.startsWith("pr merge")) };
  };
  eq((await calls({})).merges.join("|"), "pr merge --auto --merge --subject Widget thing (#1)", "finalize passes the PR title as the merge subject");
  eq((await calls({ mergeMethod: "squash" })).merges.join("|"), "pr merge --auto --squash --subject Widget thing (#1)", "...for squash too");
  eq((await calls({ mergeMethod: "rebase" })).merges.join("|"), "pr merge --auto --rebase", "...and no subject for rebase");
  const failed = await calls({}, (ghDir) => writeFile(ghDir, "view-title-fails", ghFixture("view-title-refused.txt")));
  eq(failed.r.merge, "enabled (default subject: title lookup refused)", "a failed title lookup merges with the default subject: merge says so");
  eq(failed.merges.join("|"), "pr merge --auto --merge", "...and passes no --subject");
}

for (const [verify, want] of [["err", 0], ["bad", 2]]) {
  const { repo, opts } = finalizeRepo({ signed: true });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    if (want === 0) eq(r.unsigned, 0, "E counts as signed");
    else ok(r.unsigned >= want, "B does not: every signed commit counts as unsigned");
  }, { env: { ...opts.env, FAKE_GPG_VERIFY: verify } });
}

{
  // mutant (d): the all-signed branch clearing the signing override
  const { repo, opts } = finalizeRepo({ signed: true });
  const gpg = mkFakeGpg();
  setState(repo, { signingOverride: true, signing: "off (probe failed: x)" });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: override recorded"]);
  git(repo, ["config", "--local", "commit.gpgsign", "false"]);
  const env = { ...opts.env, GIT_CONFIG_GLOBAL: fakeSignerGlobal(gpg) };
  await withServer(repo, async ({ call }) => {
    await call("kukulu_pr_finalize", { breaking: false });
    const cfgv = spawnSync("git", ["config", "--local", "--get", "commit.gpgsign"], { cwd: repo, encoding: "utf8" });
    eq(cfgv.stdout.trim(), "", "a manual re-sign then finalize clears the override: local commit.gpgsign is unset");
    const st = JSON.parse(readFile(repo, ".kukulu/state.json"));
    eq(st.signing, "on", "...state.signing is 'on'");
    eq(st.signingOverride, undefined, "...and signingOverride is gone");
  }, { env });
}

/** Global git config holding a working fake signer, so the server (and nothing else) sees signing on. */
function fakeSignerGlobal(gpg) {
  const file = path.join(path.dirname(gpg), "gitconfig");
  fs.writeFileSync(file, `[commit]\n\tgpgsign = true\n[gpg]\n\tformat = openpgp\n\tprogram = ${gpg}\n[user]\n\tsigningkey = 0123456789ABCDEF\n`);
  return file;
}

/** An unsigned build/x branch with a --no-ff merge in it, summarized, awaiting signing. */
function resignRepo({ extraState = {} } = {}) {
  const f = finalizeRepo({ signed: false });
  const { repo } = f;
  git(repo, ["config", "--local", "commit.gpgsign", "false"]);
  git(repo, ["checkout", "-q", "-b", "side"]);
  writeFile(repo, "side.txt", "s\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "P0-02: side"]);
  git(repo, ["checkout", "-q", "build/x"]);
  writeFile(repo, "main.txt", "m\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "P0-03: main"]);
  git(repo, ["merge", "-q", "--no-ff", "-m", "merge side", "side"]);
  setState(repo, { awaitingSigning: { unsigned: 3, first: "abc1234", since: "2026-01-01T00:00:00Z" }, signingOverride: true, signing: "off (probe failed: x)", breaking: false, ...extraState });
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: awaiting signing"]);
  git(repo, ["push", "-q", "-u", "origin", "build/x"]);
  return f;
}

{
  // In clean-room mode a re-sign leaves the operator's instruction in the chain, in a commit the rebase then signs.
  const { repo, opts } = resignRepo({ extraState: { cleanroom: { genesis: "g" } } });
  const gpg = mkFakeGpg();
  const globalCfg = fakeSignerGlobal(gpg);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false, resign: true });
    eq(r.resigned, true, "(the clean-room re-sign succeeds)");
    const entries = readFile(repo, ".kukulu/cleanroom/log.jsonl").trim().split("\n").map((l) => JSON.parse(l));
    const human = entries.find((e) => e.kind === "human");
    eq(human.data.via + "|" + human.role + "|" + human.target, 'kukulu_pr_finalize|operator|{"breaking":false,"resign":true}', "kukulu_pr_finalize({ resign: true }) appends a human entry");
    eq(git(repo, ["log", "--format=%s", "-n", "20"]).split("\n").includes("chore: clean-room record"), true, "...in its own commit");
  }, { env: { ...opts.env, GIT_CONFIG_GLOBAL: globalCfg } });
}

{
  // resign re-signs the branch and finalizes
  const { repo, ghDir, opts } = resignRepo();
  const gpg = mkFakeGpg();
  const globalCfg = fakeSignerGlobal(gpg);
  const mb = git(repo, ["merge-base", "main", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false, resign: true });
    eq(r.resigned, true, "resign re-signs the branch and finalizes");
    const log = git(repo, ["-c", `gpg.program=${gpg}`, "log", "--format=%G?", `${mb}..HEAD`]).split("\n").filter(Boolean);
    ok(log.length > 0 && log.every((x) => x !== "N" && x !== "B"), "...every commit since the merge base is signed");
    const merges = git(repo, ["log", "--merges", "--format=%P", `${mb}..HEAD`]).split("\n").filter(Boolean);
    ok(merges.length === 1 && merges[0].split(" ").length === 2, "...the merge commit still has two parents");
    eq(spawnSync("git", ["config", "--local", "commit.gpgsign"], { cwd: repo, encoding: "utf8" }).stdout.trim(), "", "...the local commit.gpgsign override is unset");
    const st = JSON.parse(readFile(repo, ".kukulu/state.json"));
    ok(st.signing === "on" && st.awaitingSigning === undefined && st.signingOverride === undefined, "...state is signing on, with no awaiting or override");
    eq(git(repo, ["rev-parse", "origin/build/x"]), git(repo, ["rev-parse", "HEAD"]), "...origin's branch equals local HEAD");
    ok(ghCalls(ghDir).some((c) => c.startsWith("pr ready")), "...and the pull request was marked ready");
  }, { env: { ...opts.env, GIT_CONFIG_GLOBAL: globalCfg } });
}

{
  const { repo, opts } = resignRepo();
  const gpg = mkFakeGpg();
  const env = { ...opts.env, GIT_CONFIG_GLOBAL: fakeSignerGlobal(gpg) };
  const head = git(repo, ["rev-parse", "HEAD"]);
  const localCfg = () => spawnSync("git", ["config", "--local", "commit.gpgsign"], { cwd: repo, encoding: "utf8" }).stdout.trim();
  await withServer(repo, async ({ call }) => {
    writeFile(repo, "dirty.txt", "x");
    isError(await call("kukulu_pr_finalize", { breaking: false, resign: true }), /working tree is not clean/, "resign refuses a dirty tree");
    fs.rmSync(path.join(repo, "dirty.txt"));
    isError(await call("kukulu_pr_finalize", { breaking: false, resign: "yes" }), /resign must be a boolean/, "...and a non-boolean resign");
    git(repo, ["checkout", "-q", "-B", "main"]);
    isError(await call("kukulu_pr_finalize", { breaking: false, resign: true }), /on the base branch/, "...and the base branch");
    git(repo, ["checkout", "-q", "build/x"]);
    eq(git(repo, ["rev-parse", "HEAD"]), head, "refusals leave HEAD unchanged");
    eq(localCfg(), "false", "...and the local config unchanged");
  }, { env });
}

{
  // a failing probe puts the override back
  const { repo, opts } = resignRepo();
  const gpg = mkFakeGpg();
  const globalCfg = fakeSignerGlobal(gpg);
  git(repo, ["config", "--local", "gpg.program", "/nonexistent-signing-agent"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false, resign: true }), /signing probe failed/, "a failing probe refuses resign");
    eq(git(repo, ["config", "--local", "commit.gpgsign"]), "false", "...and puts the local override back");
  }, { env: { ...opts.env, GIT_CONFIG_GLOBAL: globalCfg } });
}

{
  // a failing rebase is aborted
  const { repo, opts } = resignRepo();
  const gpg = mkFakeGpg({ failAfter: 1 });
  const globalCfg = fakeSignerGlobal(gpg);
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false, resign: true }), /re-signing failed/, "a failing rebase refuses resign");
    ok(!hasFile(repo, ".git/rebase-merge") && !hasFile(repo, ".git/rebase-apply"), "...the rebase is aborted");
    eq(git(repo, ["rev-parse", "HEAD~1"]) + "|" + subject(repo), `${head}|chore: flight metrics`, "...HEAD is the original plus the metrics commit written before the rebase (P2-09)");
    eq(git(repo, ["config", "--local", "commit.gpgsign"]), "false", "...and the override is back");
  }, { env: { ...opts.env, GIT_CONFIG_GLOBAL: globalCfg } });
}

{
  // after an archive
  const repo = summarizedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_archive");
    const r = await call("kukulu_pr_finalize", { breaking: false });
    ok(r.awaitingSigning, "after an archive, finalize reads the archived summarized state");
    like(readFile(repo, "docs/flights/w1-share/SUMMARY.md"), /## Awaiting signing/, "...and appends the awaiting section to the archived SUMMARY.md");
  });
}

{
  // A flight archived before 0.6.0 holds foundry.json, not kukulu.json; finalize
  // still reads it. The archived config names a base branch that does not exist,
  // so a finalize that really loaded it refuses; one that fell back to the
  // defaults would not.
  const repo = summarizedRepo();
  await withServer(repo, async ({ call }) => {
    await call("kukulu_flight_archive");
  });
  const archived = JSON.parse(readFile(repo, "docs/flights/w1-share/kukulu.json"));
  writeFile(repo, "docs/flights/w1-share/kukulu.json", JSON.stringify({ ...archived, baseBranch: "no-such-base" }, null, 2) + "\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: archived config names a missing base"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false }), /merge base with baseBranch 'no-such-base'/, "finalize reads the archived kukulu.json");
  });
  git(repo, ["mv", "docs/flights/w1-share/kukulu.json", "docs/flights/w1-share/foundry.json"]);
  git(repo, ["commit", "-qm", "chore: pre-0.6.0 archive"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_pr_finalize", { breaking: false }), /merge base with baseBranch 'no-such-base'/, "kukulu_pr_finalize reads an archive's foundry.json when it has no kukulu.json");
  });
  // The same archive naming a base branch that exists: finalize uses it and is not refused.
  const oldCfg = JSON.parse(readFile(repo, "docs/flights/w1-share/foundry.json"));
  git(repo, ["branch", "alt-base"]);
  writeFile(repo, "docs/flights/w1-share/foundry.json", JSON.stringify({ ...oldCfg, baseBranch: "alt-base" }, null, 2) + "\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "chore: archived config names an existing base"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_pr_finalize", { breaking: false });
    ok(!r.error, "...and a foundry.json naming an existing base branch is used, not refused for a missing merge base");
  });
}

// ---------------------------------------------------------------- summary from content

{
  const repo = reviewableRepo({ verdict: "APPROVED" });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_summary_commit", { content: "# Summary\n" }), /only be committed after an APPROVED review/, "content is refused before APPROVED, and nothing is written");
    ok(!hasFile(repo, "docs/SUMMARY.md"), "...no SUMMARY.md exists afterwards");
    await call("kukulu_review_submit", { verdict: "APPROVED" });
    isError(await call("kukulu_summary_commit", { content: "  \n" }), /content is empty/, "empty content is refused");
    isError(await call("kukulu_summary_commit", { content: "x".repeat(1024 * 1024) }), /bytes or more/, "content of 1 MiB or more is refused");
    isError(await call("kukulu_summary_commit", { content: 42 }), /content must be a string/, "non-string content is refused");
    ok(!hasFile(repo, "docs/SUMMARY.md"), "...none of them wrote a file");
    const r = await call("kukulu_summary_commit", { content: "# Summary\nAll done." });
    eq(subject(repo), "chore: build summary", "summary_commit writes SUMMARY.md from content and commits it");
    eq(git(repo, ["show", "HEAD:docs/SUMMARY.md"]), "# Summary\nAll done.", "...with exactly that text");
    eq(readFile(repo, "docs/SUMMARY.md"), "# Summary\nAll done.\n", "...plus a final newline on disk");
    eq(r.reviews, 1, "the return shape is unchanged");
  });
}

// ---------------------------------------------------------------- rollback

{
  // review_submit rolls back when its commit fails (project-d F-04)
  const repo = reviewableRepo({ config: { policies: { signing: "required" } } });
  git(repo, ["config", "--local", "commit.gpgsign", "true"]);
  git(repo, ["config", "--local", "gpg.format", "openpgp"]);
  git(repo, ["config", "--local", "gpg.program", "/nonexistent-signing-agent"]);
  const before = {};
  for (const f of ["docs/PLAN.md", "docs/PROGRESS.md", ".kukulu/state.json", "docs/REVIEW.md"]) before[f] = readFile(repo, f);
  const head = git(repo, ["rev-parse", "HEAD"]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] }), /could not be signed/, "review_submit rolls back when its commit fails: the call is an error");
    for (const f of ["docs/PLAN.md", "docs/PROGRESS.md", ".kukulu/state.json", "docs/REVIEW.md"]) eq(readFile(repo, f), before[f], `...${f} is byte-identical afterwards`);
    eq(git(repo, ["diff", "--cached", "--name-only"]), "", "...nothing is staged");
    eq(git(repo, ["rev-parse", "HEAD"]), head, "...and HEAD did not move");
    git(repo, ["config", "commit.gpgsign", "false"]);
    const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
    eq(r.verdict, "CHANGES REQUESTED", "the same submission then succeeds");
    eq(readFile(repo, "docs/PLAN.md").split("## Review fixes (round 1)").length - 1, 1, "...PLAN.md holds the fix section exactly once");
    eq(readFile(repo, "docs/PROGRESS.md").split("R1-01").length - 1, 1, "...and PROGRESS.md names R1-01 exactly once");
  });
}

// ---------------------------------------------------------------- kukulu_release (E-01)

const RELEASE_ENTRY = "## [1.2.3] - 2026-10-26\n\n### Added\n\n- the thing\n\n### Fixed\n\n- the other thing\n";
const releaseChangelog = (entry = RELEASE_ENTRY) => `# Changelog\n\n${entry === null ? "## [Unreleased]\n\n- not released yet\n" : `${entry}\n## [1.2.2] - 2026-01-01\n\n- old\n`}`;

/** A merged, archived flight: the archive commit lives on build/x, which origin's main merged; local main is one merge commit behind, and the fake gh knows the PR is MERGED. */
function releaseRepo({ changelog = releaseChangelog(), prState = "MERGED", archived = true, signed = false } = {}) {
  const repo = plannedRepo();
  if (signed) useFakeSigner(repo, mkFakeGpg());
  const remote = mkBareRemote();
  git(repo, ["remote", "add", "origin", remote]);
  git(repo, ["push", "-q", "origin", "main"]);
  git(repo, ["checkout", "-q", "-b", "build/x"]);
  writeFile(repo, "docs/flights/x/PROGRESS.md", "# Progress\n\nBranch: build/x\nStarted: 2026-10-20T00:00:00.000Z\n");
  writeFile(repo, "docs/flights/x/state.json", JSON.stringify({ signing: signed ? "on" : "none" }) + "\n");
  if (archived) setState(repo, { archived: { slug: "x", dir: "docs/flights/x", at: "2026-10-26T00:00:00.000Z" } });
  writeFile(repo, "CHANGELOG.md", changelog);
  git(repo, ["add", "-A"]);
  if (archived) git(repo, ["add", "-f", ".kukulu/state.json"]);
  git(repo, ["commit", "-qm", "chore: archive flight x"]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["merge", "-q", "--no-ff", "build/x", "-m", "Merge pull request #7 from build/x"]);
  const merge = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["push", "-q", "origin", "main"]);
  git(repo, ["reset", "-q", "--hard", "HEAD~1"]);
  git(repo, ["update-ref", "-d", "refs/remotes/origin/main"]);
  const ghDir = mkFakeGhBin();
  writeFile(ghDir, "pr-view.json", JSON.stringify({ state: prState, mergeCommit: { oid: merge }, number: 7, url: "https://github.invalid/pull/7" }) + "\n");
  return { repo, remote, merge, ghDir, opts: { env: { PATH: `${ghDir}:${process.env.PATH}` } } };
}
const remoteTag = (remote, tag) => spawnSync("git", ["-C", remote, "rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`], { encoding: "utf8" }).stdout.trim();

{
  const { repo, remote, merge, ghDir, opts } = releaseRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error, "kukulu_release runs on a merged, archived flight" + (r.error ? `: ${r.error}` : ""));
    eq(r.tag + "|" + r.sha + "|" + r.draft + "|" + r.release, `v1.2.3|${merge}|true|https://github.invalid/releases/tag/v1.2.3`, "kukulu_release makes a draft release on the merged PR's commit");
    like(readFile(ghDir, "calls.log"), /^release create v1\.2\.3 --verify-tag --title v1\.2\.3 --notes-file \S+ --draft$/m, "...with the documented gh arguments");
    eq(remoteTag(remote, "v1.2.3"), merge, "...the tag is on origin at the merge commit");
    eq(git(repo, ["rev-parse", "main"]), merge, "a base behind the merge commit is fast-forwarded");
    eq(JSON.stringify(r.flight) + "|" + r.fastForward + "|" + r.localState, `${JSON.stringify({ slug: "x", dir: "docs/flights/x", from: "origin/main" })}|done|stale: local main names no archived flight; origin/main names x`, "a local base behind origin releases the flight origin archived last, and localState is stale");
    eq(git(repo, ["cat-file", "-t", "v1.2.3"]), "tag", "...and the tag is annotated when nothing asks for a signature");
    eq(readFile(ghDir, "release-notes.txt"), `### Added\n\n- the thing\n\n### Fixed\n\n- the other thing\n\nSee [CHANGELOG.md](${remote}/blob/v1.2.3/CHANGELOG.md) for the full list.\n`, "the notes file holds the CHANGELOG entry body and the See line");
    const tagBefore = git(repo, ["rev-parse", "v1.2.3"]);
    fs.rmSync(path.join(ghDir, "release.json"), { force: true });
    const again = await call("kukulu_release");
    ok(!again.error, "a second call works" + (again.error ? `: ${again.error}` : ""));
    eq(git(repo, ["rev-parse", "v1.2.3"]) + "|" + remoteTag(remote, "v1.2.3"), `${tagBefore}|${merge}`, "a second call creates only the release: the tag is untouched");
    eq(readFile(ghDir, "calls.log").split("\n").filter((l) => l.startsWith("release create")).length, 2, "...and only the release was asked of gh again");
    isError(await call("kukulu_release"), /the tag v1\.2\.3 already exists \(at [0-9a-f]{7}\); bump CHANGELOG\.md's newest entry before releasing/, "once a release exists, a third call refuses");
  }, opts);
}

{
  const { repo, ghDir, opts } = releaseRepo();
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release", { publish: true });
    eq(r.draft, false, "publish: true says draft false");
    ok(!/--draft/.test(readFile(ghDir, "calls.log")), "publish omits --draft");
    isError(await call("kukulu_release", { publish: "yes" }), /publish must be a boolean/, "a non-boolean publish is refused");
  }, opts);
}

{
  const { repo, remote, opts } = releaseRepo({ archived: false });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), /^origin\/main has no archived flight; merge the flight's pull request \(it carries the archive\) and call kukulu_release again$/, "origin with no archived flight refuses");
    eq(remoteTag(remote, "v1.2.3"), "", "...and nothing is tagged");
  }, opts);
}

{
  const { repo, remote, opts } = releaseRepo({ prState: "OPEN" });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), /^the flight's PR \(https:\/\/github\.invalid\/pull\/7\) is OPEN; kukulu_release runs after a human merges it$/, "an unmerged PR refuses");
    eq(remoteTag(remote, "v1.2.3") + git(repo, ["tag", "--list"]), "", "...with no tag anywhere");
  }, opts);
}

{
  const { repo, remote, merge, opts } = releaseRepo({ changelog: releaseChangelog(null) });
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), new RegExp(`^CHANGELOG\\.md at ${merge.slice(0, 7)} \\(the merge of flight x's PR #7\\) has no numbered entry; add ## \\[x\\.y\\.z\\] before releasing$`), "no numbered CHANGELOG entry names the merge, the flight and its PR");
    eq(remoteTag(remote, "v1.2.3"), "", "...and no tag is pushed");
  }, opts);
}

{
  const { repo, remote, ghDir, opts } = releaseRepo();
  git(repo, ["tag", "v1.2.3", "HEAD"]);
  git(repo, ["push", "-q", "origin", "v1.2.3"]);
  const before = remoteTag(remote, "v1.2.3");
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), /the tag v1\.2\.3 already exists \(at [0-9a-f]{7}\); bump CHANGELOG\.md's newest entry before releasing/, "an existing tag refuses");
    eq(remoteTag(remote, "v1.2.3"), before, "...with no tag pushed over it");
    ok(!/release create/.test(fs.existsSync(path.join(ghDir, "calls.log")) ? readFile(ghDir, "calls.log") : ""), "...and no release created");
  }, opts);
}

{
  const { repo, remote, merge, ghDir, opts } = releaseRepo();
  writeFile(ghDir, "release-fails", ghFixture("release-validation-failed.txt"));
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), /^the tag v1\.2\.3 was pushed; create the release by hand with gh release create v1\.2\.3 --verify-tag, or call kukulu_release again: HTTP 422: validation failed$/, "a failing gh release create leaves the pushed tag and says so");
    eq(remoteTag(remote, "v1.2.3"), merge, "...the tag stays on origin");
    fs.rmSync(path.join(ghDir, "release-fails"));
    const r = await call("kukulu_release");
    ok(!r.error && r.sha === merge, "...and a second call creates the release" + (r.error ? `: ${r.error}` : ""));
  }, opts);
}

{
  const { repo, merge, opts } = releaseRepo();
  writeFile(repo, "docs/PLAN.md", readFile(repo, "docs/PLAN.md") + "\nedit\n");
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error && r.sha === merge && r.fastForward === "skipped: the tree has tracked changes", "a dirty tracked tree no longer refuses: the release is made and the fast-forward is skipped" + (r.error ? `: ${r.error}` : ""));
  }, opts);
}

{
  const { repo, remote, merge, opts } = releaseRepo();
  git(repo, ["checkout", "-q", "build/x"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error && r.sha === merge && remoteTag(remote, "v1.2.3") === merge, "kukulu_release from the build branch releases" + (r.error ? `: ${r.error}` : ""));
    eq(r.fastForward, "skipped: main is not checked out", "...with fastForward skipped");
  }, opts);
}

{
  const { repo, remote, opts } = releaseRepo();
  git(repo, ["remote", "set-url", "origin", path.join(remote, "missing-directory")]);
  await withServer(repo, async ({ call }) => {
    isError(await call("kukulu_release"), /^git fetch origin failed: .*; kukulu_release reads the merged flight from origin\/main, so it needs the remote$/, "a fetch failure refuses and nothing is tagged");
    eq(git(repo, ["tag", "--list"]) + spawnSync("git", ["-C", remote, "tag", "--list"], { encoding: "utf8" }).stdout.trim(), "", "...no local or remote tag afterwards");
  }, opts);
}

{
  const { repo, merge, opts } = releaseRepo();
  writeFile(repo, "local-only.txt", "x\n");
  git(repo, ["add", "local-only.txt"]);
  git(repo, ["commit", "-qm", "local commit origin lacks"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error && r.sha === merge && /^failed: /.test(r.fastForward), "a fast-forward that fails is reported, not ignored, and the release was still made" + (r.error ? `: ${r.error}` : ""));
  }, opts);
}

{
  const { repo, merge, opts } = releaseRepo({ signed: true });
  git(repo, ["config", "--local", "tag.gpgsign", "true"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error, "a signed tag is made when tag.gpgsign is true" + (r.error ? `: ${r.error}` : ""));
    like(git(repo, ["cat-file", "-p", "v1.2.3"]), /-----BEGIN PGP SIGNATURE-----/, "...git cat-file shows a signature");
    eq(git(repo, ["rev-parse", "v1.2.3^{commit}"]), merge, "...on the merge commit");
  }, opts);
}

{
  const { repo, merge, opts } = releaseRepo({ signed: true });
  const isolated = { env: { ...opts.env, GIT_CONFIG_GLOBAL: path.join(mkDir("kukulu-rel-gc-"), "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" } };
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error, "a tag is signed when origin's archived state.json records signing on" + (r.error ? `: ${r.error}` : ""));
    like(git(repo, ["cat-file", "-p", "v1.2.3"]), /-----BEGIN PGP SIGNATURE-----/, "...git cat-file shows a signature although tag.gpgsign is unset");
    eq(git(repo, ["rev-parse", "v1.2.3^{commit}"]), merge, "...on the merge commit");
  }, isolated);
}

{
  const { repo, opts } = releaseRepo();
  git(repo, ["fetch", "-q", "origin"]);
  git(repo, ["merge", "-q", "--ff-only", "origin/main"]);
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_release");
    ok(!r.error, "kukulu_release runs on a base that already equals origin" + (r.error ? `: ${r.error}` : ""));
    eq(r.localState, "current", "localState is current when the local base names the same flight as origin");
    eq(r.fastForward, "up to date", "fastForward is up to date when the checked-out base already equals origin");
  }, opts);
}

// ---------------------------------------------------------------- METRICS.json at finalize (P2-09)

{
  const metricsCommits = (repo) => git(repo, ["log", "--format=%H", "--grep=^chore: flight metrics$"]).split("\n").filter(Boolean);
  const onlyPath = (repo, sha) => git(repo, ["show", "--name-only", "--format=", sha]);

  // a non-archived flight gets docs/METRICS.json, committed alone before the push
  {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready" } });
    setState(repo, { timeline: [{ event: "start", stage: "summarize", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: open summarize span"]);
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_pr_finalize", { breaking: false });
      ok(!r.metricsNote, "kukulu_pr_finalize with metrics on has no metricsNote");
      const [sha] = metricsCommits(repo);
      eq(onlyPath(repo, sha), "docs/METRICS.json", "a non-archived flight gets docs/METRICS.json, committed alone as chore: flight metrics");
      eq(git(repo, ["ls-remote", "origin", "refs/heads/build/x"]).split("\t")[0], git(repo, ["rev-parse", "HEAD"]), "the pushed head...");
      ok(spawnSync("git", ["merge-base", "--is-ancestor", sha, "HEAD"], { cwd: repo }).status === 0, "...contains the metrics commit (it is committed before the push)");
      const m = JSON.parse(readFile(repo, "docs/METRICS.json"));
      eq(m.roles.summarizer.usage + "|" + m.roles.summarizer.requests + "|" + m.totals.missing.includes("summarizer"), "null|null|true", "the summarizer is missing, not zero");
      ok(Date.now() - Date.parse(m.wall.endedAt) < 120000 && m.wall.endedAt > "2026-01-02", "wall.endedAt is the time of the call while the summarize span is open");
      ok(!/\b[0-9a-f]{40}\b/.test(readFile(repo, "docs/METRICS.json")), "the file holds no 40-hex string");
      eq(subject(repo) + "|" + git(repo, ["log", "-1", "--format=%s", "HEAD~1"]), "chore: flight metrics|chore: finalize flight", "...and it follows the finalize commit, ahead of the push");
    }, opts);
  }

  // an archived flight's file goes into its directory
  {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready" } });
    await withServer(repo, async ({ call }) => {
      ok(!(await call("kukulu_flight_archive", { slug: "w1" })).error, "the flight archives");
      await call("kukulu_pr_finalize", { breaking: false });
      const [sha] = metricsCommits(repo);
      ok(hasFile(repo, "docs/flights/w1/METRICS.json") && !hasFile(repo, "docs/METRICS.json"), "kukulu_pr_finalize writes METRICS.json in the archived flight's directory");
      eq(onlyPath(repo, sha), "docs/flights/w1/METRICS.json", "...committed alone as chore: flight metrics");
    }, opts);
  }

  // tree.commits counts the commit that carries the file (P4-07)
  {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready" } });
    const countAt = (rev) => Number(git(repo, ["rev-list", "--count", `${git(repo, ["merge-base", "main", rev])}..${rev}`]));
    await withServer(repo, async ({ call }) => {
      await call("kukulu_pr_finalize", { breaking: false });
      const [sha] = metricsCommits(repo);
      eq(JSON.parse(readFile(repo, "docs/METRICS.json")).tree.commits, countAt(sha), "after kukulu_pr_finalize the committed file's tree.commits equals git's count at the metrics commit");
      const live = await call("kukulu_metrics");
      eq(live.tree.commits, countAt("HEAD"), "kukulu_metrics reports the count as it is");
    }, opts);
  }
  // policies.metrics false
  {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready", metrics: false } });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_pr_finalize", { breaking: false });
      ok(metricsCommits(repo).length === 0 && !hasFile(repo, "docs/METRICS.json"), "policies.metrics false writes and commits nothing");
    }, opts);
  }

  // a write failure is a note, and finalize completes
  {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready" } });
    fs.mkdirSync(path.join(repo, "docs", "METRICS.json"));
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_pr_finalize", { breaking: false });
      ok(/^METRICS\.json was not written: /.test(r.metricsNote) && r.merge === "skipped: policy" && subject(repo) === "chore: finalize flight", "a write failure is a metricsNote and finalize completes");
    }, opts);
  }

  // resign rewrites the file before the rebase, so the rebase signs it
  {
    const { repo, opts } = resignRepo();
    const gpg = mkFakeGpg();
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_pr_finalize", { breaking: false, resign: true });
      eq(r.resigned, true, "resign succeeds with metrics on");
      const shas = metricsCommits(repo);
      eq(shas.length, 1, "resign rewrites the file before the rebase (one metrics commit)");
      const sig = git(repo, ["-c", `gpg.program=${gpg}`, "log", "-1", "--format=%G?", shas[0]]);
      ok(sig !== "N" && sig !== "B", "...and the metrics commit is signed afterwards");
    }, { env: { ...opts.env, GIT_CONFIG_GLOBAL: fakeSignerGlobal(gpg) } });
  }
}

// ---------------------------------------------------------------- mutant counters (P1-06)

{
  const repo = mutationRepo();
  const stateOf = () => JSON.parse(readFile(repo, ".kukulu/state.json"));
  await withServer(repo, async ({ call }) => {
    const killed = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(killed.killed, true, "(setup) the first mutant is killed");
    let c = (await call("kukulu_status")).counters;
    eq(c.mutantsRun + "|" + c.mutantsSurvived, "1|0", "a killed mutant counts mutantsRun 1 and mutantsSurvived 0");
    const survived = await call("kukulu_mutate", { file: "src/add.mjs", find: "() => 1", replace: "() => 2" });
    eq(survived.killed, false, "(setup) the second mutant survives");
    c = (await call("kukulu_status")).counters;
    eq(c.mutantsRun + "|" + c.mutantsSurvived, "2|1", "a survived mutant counts both");
    eq(JSON.stringify(stateOf().review), JSON.stringify({ round: 1, mutantsRun: 2, mutantsSurvived: 1 }), "state.review names the review in progress and holds its counts");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "a second mutant after the first finds its file clean and restores only its own residue");
    eq(stateOf().review.mutantsRun, 2, "...and .kukulu/state.json still holds the count");
    isError(await call("kukulu_mutate", { file: "src/add.mjs", find: "no such text", replace: "x" }), /./, "a refused kukulu_mutate is an error");
    c = (await call("kukulu_status")).counters;
    eq(c.mutantsRun + "|" + c.mutantsSurvived + "|" + stateOf().review.mutantsRun, "2|1|2", "...and counts nothing");
  });
  setState(repo, { round: 2 });
  await withServer(repo, async ({ call }) => {
    await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    eq(JSON.stringify(stateOf().review), JSON.stringify({ round: 3, mutantsRun: 1, mutantsSurvived: 0 }), "state.review of another round is replaced by fresh counts for the review in progress (round + 1)");
  });
}
{
  const repo = mutationRepo({ config: { verify: ["false"] } });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b", confirmKill: true });
    eq(r.inconclusive, true, "(setup) a command that fails without the mutation is inconclusive");
    const c = (await call("kukulu_status")).counters;
    eq(c.mutantsRun + "|" + c.mutantsSurvived, "1|0", "an inconclusive result counts a run and no survivor");
  });
}
{
  const repo = mutationRepo();
  fs.mkdirSync(path.join(repo, ".kukulu", "metrics", "counters.json"), { recursive: true });
  await withServer(repo, async ({ call }) => {
    const r = await call("kukulu_mutate", { file: "src/add.mjs", find: "a + b", replace: "a - b" });
    like(r.countersNote, /mutantsRun counter was not recorded/, "a counters file that cannot be written is a countersNote");
    eq(r.killed + "|" + /^killed/.test(r.verdict), "true|true", "...and the result is otherwise the same");
    eq(readFile(repo, "src/add.mjs"), ADD_SRC, "...with the file restored");
  });
}

// ---------------------------------------------------------------- a submission that hides survivors (P1-07)

{
  const survivorRepo = ({ round = 0, verdict = "CHANGES REQUESTED", review = { round: round + 1, mutantsRun: 4, mutantsSurvived: 2 } } = {}) => {
    const repo = reviewableRepo({ round, verdict });
    setState(repo, { review });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: mutants counted"]);
    return repo;
  };
  const stateOf = (repo) => JSON.parse(readFile(repo, ".kukulu/state.json"));
  const MUTANT = { ...FIX, title: "Kill the survivor", source: "mutation" };
  const TEXT = '2 mutant(s) survived in this review and no fix task has source "mutation". A task written because a mutant survived has source "mutation", whatever else you also found by reading. Correct the sources and resubmit; if none of your tasks comes from a survivor, resubmit with survivorsReviewed: true';

  {
    const repo = survivorRepo();
    const before = ["docs/REVIEW.md", "docs/PLAN.md", "docs/PROGRESS.md"].map((f) => readFile(repo, f)).join("\0");
    const head = git(repo, ["rev-parse", "HEAD"]);
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
      eq(r.error, TEXT, "survivors and no mutation task are refused with the text");
      eq(["docs/REVIEW.md", "docs/PLAN.md", "docs/PROGRESS.md"].map((f) => readFile(repo, f)).join("\0") + "|" + git(repo, ["rev-parse", "HEAD"]), before + "|" + head, "...with REVIEW.md, PLAN.md, PROGRESS.md and HEAD unchanged");
      eq(stateOf(repo).review.mutantsSurvived, 2, "...and state.review kept");
      const ok1 = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX, MUTANT] });
      ok(!ok1.error, "the same submission is accepted with one mutation task");
      eq("review" in stateOf(repo), false, "state.review is reset after a CHANGES REQUESTED submission");
    });
  }
  {
    const repo = survivorRepo();
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX], survivorsReviewed: true });
      ok(!r.error, "...and with survivorsReviewed: true" + (r.error ? `: ${r.error}` : ""));
    });
  }
  {
    const repo = survivorRepo({ round: 2 });
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX] });
      ok(!r.error, "no refusal past mutationFixRounds" + (r.error ? `: ${r.error}` : ""));
    });
  }
  {
    const repo = survivorRepo({ verdict: "APPROVED" });
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "APPROVED" });
      ok(!r.error, "no refusal with an APPROVED verdict" + (r.error ? `: ${r.error}` : ""));
      eq("review" in stateOf(repo), false, "state.review is reset after an APPROVED one");
    });
  }
  {
    const repo = survivorRepo();
    const before = ["docs/REVIEW.md", "docs/PLAN.md", "docs/PROGRESS.md"].map((f) => readFile(repo, f)).join("\0");
    const head = git(repo, ["rev-parse", "HEAD"]);
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX], survivorsReviewed: false });
      eq(r.error, TEXT, "survivorsReviewed: false with survivors and no mutation task is refused with the text");
      eq(["docs/REVIEW.md", "docs/PLAN.md", "docs/PROGRESS.md"].map((f) => readFile(repo, f)).join("\0") + "|" + git(repo, ["rev-parse", "HEAD"]), before + "|" + head, "...and nothing is written");
    });
  }
  {
    const repo = survivorRepo();
    const head = git(repo, ["rev-parse", "HEAD"]);
    await withServer(repo, async ({ call }) => {
      const r = await call("kukulu_review_submit", { verdict: "CHANGES REQUESTED", tasks: [FIX], survivorsReviewed: "yes" });
      eq(r.error, "survivorsReviewed must be a boolean", "survivorsReviewed: \"yes\" is refused as not a boolean");
      eq(git(repo, ["rev-parse", "HEAD"]), head, "...before anything is written");
    });
  }
}

// ---------------------------------------------------------------- the archived metrics after the summarizer (P1-08)

{
  const metricsCommits = (repo) => git(repo, ["log", "--format=%H", "--grep=^chore: flight metrics$"]).split("\n").filter(Boolean);
  const SUMMARIZER = { v: 1, harness: "claude-code", session: "s-s", agent: "kukulu-summarizer", role: "summarizer", stage: "summarize", round: 0, models: { "m-s": { requests: 1, input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } }, first: "2026-01-01T00:00:10.000Z", last: "2026-01-01T00:00:20.000Z", activeMs: 1000, toolCalls: 1, toolErrors: 0, apiErrors: 0, cost: 0.5 };
  const open = (policies) => {
    const { repo, opts } = finalizeRepo({ signed: true, policies: { finalize: "ready", ...policies } });
    setState(repo, { timeline: [{ event: "start", stage: "summarize", round: 0, at: "2026-01-01T00:00:00.000Z" }] });
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-qm", "chore: open summarize span"]);
    return { repo, opts };
  };
  const addSummarizer = (repo) => {
    fs.mkdirSync(path.join(repo, ".kukulu", "metrics"), { recursive: true });
    fs.appendFileSync(path.join(repo, ".kukulu", "metrics", "usage.jsonl"), `${JSON.stringify(SUMMARIZER)}\n`);
  };
  const archivedState = (repo) => JSON.parse(readFile(repo, "docs/flights/w1/state.json"));

  {
    const { repo, opts } = open({});
    await withServer(repo, async ({ call }) => {
      ok(!(await call("kukulu_flight_archive", { slug: "w1" })).error, "(setup) the flight archives");
      await call("kukulu_pr_finalize", { breaking: false });
      eq(JSON.parse(readFile(repo, "docs/flights/w1/METRICS.json")).totals.missing.includes("summarizer"), true, "(setup) finalize wrote the file without the summarizer");
      addSummarizer(repo);
      const head = git(repo, ["rev-parse", "HEAD"]);
      const n = await call("kukulu_next");
      eq(n.stage + "|" + n.metricsNote, "done|undefined", "kukulu_next after the summarizer returns done");
      const m = JSON.parse(readFile(repo, "docs/flights/w1/METRICS.json"));
      eq(m.roles.summarizer.requests + "|" + m.totals.missing.includes("summarizer"), "1|false", "the archived METRICS.json has a summarizer usage and totals.missing without summarizer");
      const last = archivedState(repo).timeline.at(-1);
      eq(last.event + "|" + last.stage, "end|summarize", "the archived state's summarize span is closed");
      eq(git(repo, ["rev-list", "--count", `${head}..HEAD`]) + "|" + subject(repo), "1|chore: flight metrics", "HEAD moved by one commit, chore: flight metrics");
      const after = git(repo, ["rev-parse", "HEAD"]);
      const again = await call("kukulu_next");
      eq(again.stage + "|" + git(repo, ["rev-parse", "HEAD"]), `done|${after}`, "a second kukulu_next moves nothing");
    }, opts);
  }
  {
    // An archive that is already on the base branch (a merged flight, or one archived by an older version) is left alone.
    const { repo, opts } = open({});
    await withServer(repo, async ({ call }) => {
      ok(!(await call("kukulu_flight_archive", { slug: "w1" })).error, "(setup) the flight archives on its build branch");
    }, opts);
    git(repo, ["checkout", "-q", "main"]);
    git(repo, ["merge", "-q", "--ff-only", "build/x"]);
    addSummarizer(repo);
    const head = git(repo, ["rev-parse", "HEAD"]);
    const state = readFile(repo, "docs/flights/w1/state.json");
    const metrics = hasFile(repo, "docs/flights/w1/METRICS.json") ? readFile(repo, "docs/flights/w1/METRICS.json") : null;
    await withServer(repo, async ({ call }) => {
      const n = await call("kukulu_next");
      eq(n.stage + "|" + n.metricsNote, "done|undefined", "kukulu_next on the base branch, with the archive merged, returns done with no note");
      eq(git(repo, ["rev-parse", "HEAD"]) + "|" + git(repo, ["status", "--porcelain", "--", "docs"]), `${head}|`, "...and commits nothing to the base branch");
      eq(readFile(repo, "docs/flights/w1/state.json") === state, true, "...with the archived state byte-identical, its summarize span still open");
      eq(hasFile(repo, "docs/flights/w1/METRICS.json") ? readFile(repo, "docs/flights/w1/METRICS.json") : null, metrics, "...and the archived METRICS.json not rewritten from this machine's usage");
    }, opts);
  }
  {
    const { repo, opts } = open({ metrics: false });
    await withServer(repo, async ({ call }) => {
      await call("kukulu_flight_archive", { slug: "w1" });
      addSummarizer(repo);
      await call("kukulu_next");
      eq(archivedState(repo).timeline.at(-1).event + "|" + hasFile(repo, "docs/flights/w1/METRICS.json"), "end|false", "with policies.metrics false the span is closed and no METRICS.json is written");
    }, opts);
  }
  {
    const { repo, opts } = open({});
    await withServer(repo, async ({ call }) => {
      await call("kukulu_flight_archive", { slug: "w1" });
      fs.mkdirSync(path.join(repo, "docs", "flights", "w1", "METRICS.json"));
      const head = git(repo, ["rev-parse", "HEAD"]);
      const before = readFile(repo, "docs/flights/w1/state.json");
      const n = await call("kukulu_next");
      ok(n.stage === "done" && /METRICS\.json is a directory/.test(n.metricsNote ?? ""), "a directory where METRICS.json belongs gives metricsNote and still done");
      eq(git(repo, ["rev-parse", "HEAD"]) + "|" + (readFile(repo, "docs/flights/w1/state.json") === before), `${head}|true`, "...with HEAD unmoved and the archived state byte-identical");
    }, opts);
  }
  {
    const { repo, opts } = open({});
    await withServer(repo, async ({ call }) => {
      await call("kukulu_flight_archive", { slug: "w1" });
    }, opts);
    const archivedAt = JSON.parse(readFile(repo, ".kukulu/state.json")).archived.at;
    await withServer(repo, async ({ call }) => {
      await call("kukulu_next");
      eq(archivedState(repo).timeline.at(-1).at, archivedAt, "an archive made before this process started is closed at archived.at");
    }, opts);
  }
  {
    const { repo, opts } = open({});
    await withServer(repo, async ({ call }) => {
      await call("kukulu_flight_archive", { slug: "w1" });
      await call("kukulu_pr_finalize", { breaking: false });
      addSummarizer(repo);
      await call("kukulu_next");
      const countAt = Number(git(repo, ["rev-list", "--count", `${git(repo, ["merge-base", "main", "HEAD"])}..HEAD`]));
      eq(JSON.parse(readFile(repo, "docs/flights/w1/METRICS.json")).tree.commits, countAt, "after the rewrite that follows the summarizer it equals git's count at HEAD");
    }, opts);
  }

}

finish();
