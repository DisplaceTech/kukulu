# MCP tool reference

Twenty-seven tools, served over stdio by `mcp/server.mjs` with no dependencies. The server is launched by Claude Code from [`.mcp.json`](../.mcp.json) with `KUKULU_PROJECT_DIR` set to the project root; every path below is relative to that root.

Three of them are read-only: `kukulu_status`, `kukulu_config_show` and `kukulu_metrics` (which no stage agent and no skill calls); `kukulu_next` answers from disk, but it may first run the runner probe for a warm runner, and it writes the stage timeline, the wave record and, on done and halt, `docs/METRICS.json`. The flight controller may call those three and four more. `kukulu_agents_sync` writes only the generated agent files, the MCP allow rule and a `.git/info/exclude` line, never a task or a verdict. It may call `kukulu_run_halt` itself when it cannot even spawn a stage, so the next flight sees a clean halt instead of retrying blindly. `kukulu_flight_options` applies the operator's own go-flight options to the review-loop bounds (and, with `resume`, lifts a round-cap halt). `kukulu_pr_finalize` is allowed for the human-initiated re-sign only (`resign: true`, when the operator says signing is unlocked), and `kukulu_release` only when the operator asks to release a merged flight. Everything else changes project state and belongs to a stage agent. (`kukulu_mutate` changes a source file only for the length of one call and always restores it, and a stream's tools work in that stream's own worktree.)

`kukulu_next`, `kukulu_status`, `kukulu_config_show` and `kukulu_agents_sync` all resolve the merged routing config (see [routing.md](./routing.md)) as part of answering, so a malformed global config, profile or project override is a refusal from any of the four. This is deliberate: a flight must not run with a half-understood routing config.

Every commit a tool makes runs with no terminal prompt and a 30-second bound, so a signing agent that wants a pinentry cannot hang the server. Under `policies.signing: "auto"` a commit that fails to sign is retried once unsigned, and `state.signing` and `state.signingOverride` record that signing was turned off for the run; under `"required"` the tool refuses instead.

In clean-room mode every commit a tool makes ends with two trailers, added by the commit helper (not a git hook, so `--no-verify` cannot skip them), after a blank line: `Kukulu-Stage: <stage>` (`plan`, `implement`, `fix` in a review-fix round, `review`, `summarize` or `controller`) and `Kukulu-Task: <id>` (the task a `kukulu_task_done`, `kukulu_task_block` or `kukulu_task_reopen` names, else the first in-progress task, else `-`). They survive the unsigned retry. General mode adds none.

`node mcp/server.mjs --genesis` is not a tool and starts no JSON-RPC loop: it writes the flight's clean-room genesis entry from the command line, with the decision and the entry `kukulu_next` would make, prints one JSON line and exits. The four outputs: `{ "ok": true, "genesis": "<hash>", "written": false }` when the state already has a genesis (exit 0); `{ "ok": true, "genesis": "<hash>", "written": true }` when it wrote one and committed it as `chore: clean-room genesis` (exit 0); `{ "ok": true, "genesis": null, "written": false, "reason": "<why none is due>" }` when no genesis is due, for example with no policy file, no `docs/SPEC.md`, a mode break, a halted flight or an archived one (exit 0); `{ "ok": false, "error": "<message>" }` on a refusal such as a routing or boundary failure, writing nothing (exit 1). `scripts/sandbox.mjs run` is its caller.

A tool that writes and then fails to commit leaves the tree as it found it: every file it wrote is restored byte for byte and nothing stays staged, so the same call can be made again.

A tool that refuses returns a normal MCP result with `isError: true` and a plain-English message. It is not a transport error: the model is expected to read it, fix what it did, and try again.

---

## `kukulu_status`

Everything the pipeline knows from disk. It is read-only and safe to call at any time, and a stage that has just been spawned with no context should call it first.

**Arguments:** none.

**Returns:**

| Field | Meaning |
|---|---|
| `root` | Absolute project root the server is operating on |
| `specPresent` … `configPresent` | Which pipeline documents exist |
| `lockPresent` | Whether an implementation run is armed |
| `lockCounter` | The implement guard's re-block counter, read from the lock (either format); `null` when there is no lock |
| `git` | `{ inRepo, branch, head, base, dirty, hasOrigin }`; `base` is the merge-base with `baseBranch` |
| `state` | `{ round, implemented, reviewed, verdict, summarized, halted, preexistingUntracked, policies, signing }` from `.kukulu/state.json` |
| `round` | Fix rounds already queued (0 = initial build) |
| `reviewRound` | Always `round + 1`: the number the *next* review must stamp on `docs/REVIEW.md`'s `Round:` line |
| `preexistingUntracked` | Paths that were already untracked before the current run started. Every dirty-tree check ignores them |
| `policies`, `signing` | The run's resolved policies (defaults, global file, profile and project, as `kukulu_config_show` resolves them) and signing outcome, as the last `kukulu_run_start` recorded them; before any run starts they hold the defaults, so `kukulu_config_show`'s `policies` is the resolved set at any time. See [operations.md](./operations.md#configuration) |
| `longestCommandTimeoutMs` | The longest timeout of any `verify`, `extraVerify`, `parallel.setup` or `mutation.targeted` command (`null` with none). Tool calls are handled one at a time, so a parallel stream's bookkeeping call can wait behind another stream's longest verify; the plugin's limit (`.mcp.json`'s `timeout`, 24 hours) must exceed this plus headroom. See [operations.md](./operations.md#long-tool-calls) |
| `mcpTimeoutMs` | The plugin's MCP tool-call limit: the `timeout` of `.mcp.json`'s `kukulu` entry, `null` when it sets none. A command timeout at or above it is refused when the config loads |
| `feedbackCount` | Number of entries in `.kukulu/feedback.jsonl` so far, so a human watching a transcript can see friction accumulate without opening the file |
| `review` | `{ mutationFixRounds }`: the resolved `review.mutationFixRounds` (default in `docs/operations.md`), so the reviewer, who has no `kukulu_config_show`, can read it |
| `reviewRoundsInPlan` | How many `## Review fixes (round N)` sections `PLAN.md` carries |
| `branch`, `started` | The `Branch:` and `Started:` headers in `PROGRESS.md` |
| `counts` | `{ todo, inProgress, done, blocked, skipped, total, open }`; `open = todo + inProgress` |
| `blocked`, `skipped` | Task ids in those states |
| `waves` | The plan's parallel waves, numbered from 1: `[{ index, streams: [{ stream, tasks, open }], valid, reason }]`. A wave is a maximal run of consecutive tasks that all carry a `{stream: <slug>}` tag on their `PROGRESS.md` line; `valid` is false, with a `reason`, when its partition cannot be proven safe (see [architecture.md](./architecture.md#parallel-workstreams)). `[]` for a plan with no streams |
| `artifacts` | Where each of `docs/`'s `SPEC.md`, `PLAN.md`, `PROGRESS.md`, `HANDOFF.md`, `REVIEW.md`, `SUMMARY.md` and `kukulu.json` stands: `"absent"`, `"untracked"` (on disk, not in git), `"modified"` (tracked, with uncommitted changes) or `"tracked"` |
| `strayArtifacts` | The artifacts that are `"untracked"` while `PLAN.md` is `"absent"`: what an interrupted plan run leaves behind. `[]` otherwise |
| `timeline`, `stageSeconds` | The stage timeline records and, for each stage, the sum of its spans' lengths in whole seconds (an open span counted up to now); `activate` records are not spans and never count as stage time |
| `activateSeconds` | Per runner, the sum of the `ms` (plus any `shape.ms`) of the timeline's successful `activate` records, in whole seconds; `{}` with none |
| `cleanroom` | `null` without a policy file; else `{ policy, policyHash, mode, genesis, pinnedPolicyHash, chain: { entries, tip, lastCheckpoint }, denied, hooksLive, keyFingerprint, lockdown }`. `policy` is repo-relative and `policyHash` is the file's current SHA-256; `mode` is `clean-room` or `general`; `genesis` and `pinnedPolicyHash` are the values recorded in state, else `null`; `chain` counts the log's entries and names the newest hash and the seq of the newest checkpoint; `denied` counts `denied` entries; `hooksLive` is true when an `allowed` entry follows the newest `gate` (or the genesis, when there is no gate); `keyFingerprint` is `null` while there is no key; `lockdown` is whether the lockdown task is done. See [cleanroom.md](./cleanroom.md) |
| `sandbox` | The container name when the server runs behind the sandbox's controller socket (`KUKULU_SANDBOX`), else `null`. Inside the sandbox the server process only relays its stdio to that socket; see `scripts/sandbox.mjs` |
| `lastReviewCommit` | Short sha of the newest `review:` commit between `baseBranch` and `HEAD`; `null` when there is none |
| `prChecks` | The pull request's CI checks, computed by this tool only (`kukulu_next` never calls `gh`); a `gh` without `pr checks --json` (2.45.0) is answered through `gh api` on the head commit's check runs and statuses, and the object then also carries `via: "gh api"`: `null` when there is no `origin` remote, `gh` is unavailable, or the branch has no pull request; otherwise `{ state, failing }`, where `state` is `fail` (any check FAILURE, ERROR, CANCELLED, TIMED_OUT, ACTION_REQUIRED or STARTUP_FAILURE), else `pending` (any PENDING, QUEUED, IN_PROGRESS, WAITING, REQUESTED or EXPECTED), else `pass`, or `none` for an empty list, and `failing` is `[{ name, link }]`. Every `gh` call (`gh --version`, `gh pr view`, `gh pr checks`) runs with a 30 000 ms timeout; a `gh --version` that times out reads as no `gh` (`null`), and an error, a timeout or output that is not JSON gives `unknown: <why>` |
| `reviewVerdictInFile` | The verdict parsed out of `REVIEW.md`, if one exists |
| `agentsGenerated` | Role names whose `.claude/agents/kukulu-<role>.md` currently exists |
| `harness` | The harnesses that drove the flight, `[{ name, version }]` in first-seen order, from each client's MCP `initialize` request (`{ name: "unknown", version: null }` for a client that sent none); `[]` before the first state write that records one |
| `commits` | `git rev-list --count <merge-base>..HEAD` against the base branch, or `null` outside a repository or without a merge base; the summary's merge line takes it as it is |
| `counters` | The contents of `.kukulu/metrics/counters.json` (`verifyRuns`, `verifyFailures`, `guardReblocks`, `tasksReopened`, `activateFailures`, `mutantsRun`, `mutantsSurvived`, `repeatRefusals`, `stageReoffers`), or `null` when nothing has been counted yet |
| `agentsGeneratedThisSession` | Role names this MCP server process itself wrote. Diagnostic only, for understanding why `kukulu_next` reported `agentFallback` |

**Refuses when:** `PROGRESS.md` exists but has no `## Tasks` section, `kukulu.json` is not valid JSON, or the merged routing config is malformed (see [routing.md](./routing.md)). All three are corruption, not absence, and guessing past them would produce wrong answers.

---

## `kukulu_next`

The stage machine. Its answer is a pure function of disk state; it never sees a subagent's report. It writes in three cases only: it records the stage timeline (see below), it records, once, that a parallel wave must run serially (see `streams` below), and in a project with a clean-room policy file it writes the flight's genesis (see below).

**Arguments:** none.

**Plan-stage signing probe.** When the stage is `plan` and `policies.signing` is `"required"` (read from `docs/kukulu.json`, else the archived `kukulu.json`) with `commit.gpgsign` true, it makes a signed and an unsigned commit of the empty tree (dangling objects only; no ref, config or state is touched). If the signed one fails, the stage stays `plan` and the `reason` becomes `policies.signing is 'required' and the signing probe failed: <line>. Fix the signing agent before planning, or set policies.signing to 'auto' or 'off'.`; the flight controller prints it and stops without starting the planner.

**Base health.** When the stage is `plan`, a flight is archived and `docs/kukulu.json` does not exist yet, it reads the archived flight's `kukulu.json`, runs its `constraints` over the tracked tree (the fixture self-test and the scan; no `verify` or other command ever runs) and, when any rule fails, adds one sentence to the end of the prompt: `The base fails <n> constraint(s) carried from flight <slug>: <id> (<file>:<line>), …; decide in the plan whether a task restores them or the spec changed them.` The reason gains `; base health: <n> failing`. Nothing is refused, and an unreadable archive gives today's prompt.

**Stage timeline.** After it has decided, it records when each stage starts and ends (SPEC D-01), in every mode, in `state.timeline` as `{ event: "start" | "end", stage, round, at }`. The open span is the last record when it is a `start`. A result for another stage or round closes it and opens a new one; `done` and `halt` close it; the same stage and round again writes nothing. In clean-room mode each record is also a `stage` entry in the chain (`data: { event, stage, round }`, and on a `start` the `agent` and `model`). When anything was written it commits `.kukulu/state.json` and the log as `chore: stage <stage>` (`chore: stage end` for a close alone), on whatever branch the server is on. The timeline is bookkeeping: when that commit cannot be made without switching the run's signing off, the files are put back, the decision is returned unchanged with a `timelineNote`, and the next call records the same transition.

**Returns:** `{ stage, agent, agentFallback, fallbackAgent, restartRequired, model, agentModel, agentModelExact, round, reviewRound, reason, description?, gate, prompt, streams?, timelineNote? }`.

- `description`: the `Agent` tool's required short label, present for `plan`, `implement`, `review` and `summarize` (never for `done` or `halt`): `Kūkulu <stage>` at round 0 and `Kūkulu <stage> round <n>` from round 1 on, and each `streams[]` entry carries its own, `Kūkulu stream <name>`. go-flight passes it to `Agent` verbatim.

- `stage`: `plan` · `implement` · `review` · `summarize` · `done` · `halt`
- `gate`: `null` in general mode. In clean-room mode, `{ ok, checked: ["mode", "policy", "guard", "self-test", "lockdown", "chain", "liveness", "routing"] }` (then `"boundary"` under `container+proxy`, then `"packages"` when `deny.packages` has an entry): the gate runs on every call once the flight has its genesis, before the decision table, and `kukulu_run_start`, `kukulu_task_next`, `kukulu_review_submit` and `kukulu_summary_commit` run it before any write. **mode**: the policy file exists and the flight was not recorded as general. **policy**: its SHA-256 equals the one recorded at genesis. **guard**: the SHA-256 of `scripts/cleanroom-guard.mjs`, `scripts/cleanroom-log.mjs`, `hooks/hooks.json` and `mcp/cleanroom.mjs` under the plugin root equal the recorded ones (a flight whose genesis recorded no `cleanroomHash`, started on 0.7.0, skips the last comparison and the passing entry carries `unpinned: ["mcp/cleanroom.mjs"]`), and `hooks.json` still registers the guard on `PreToolUse` and the logger on `PostToolUse`, `UserPromptSubmit`, `SubagentStop` and `Stop`. **self-test**: `node scripts/cleanroom-guard.mjs --self-test <policy>` exits 0 within 60 s. **lockdown**: once `lockdown.after` is `[x]`, a `WebFetch` of `allow.urls[0]` is denied. **chain**: every hash recomputes, the first entry is the recorded genesis, and the newest checkpoint verifies with the signing key. **liveness**: when a `gate` entry already exists, at least one `allowed` entry has been logged after the newest one; otherwise "no tool call has been logged since the last gate; the clean-room hooks are not running in this session. Start a new session." (the first gate needs none). **routing**: every role's model and runner equal the ones genesis recorded (skipped when genesis has no `roles`), then the policy's `runners.allow`, `runners.locality` and `roles.distinct` hold (see [cleanroom.md](./cleanroom.md)); the reason names the role. **boundary** (only under `enforcement` `container+proxy`): this server is behind the sandbox, the container is running with the pinned image, network `none`, only the allowed writable mounts and every required read-only mount, all as genesis recorded, and no allowed `egress` entry names a host the policy does not (see [cleanroom.md](./cleanroom.md)). **packages** (only when `deny.packages` has an entry): no tracked lockfile names a denied package, and under `container+proxy` the sandbox's cargo cache holds none (see [cleanroom.md](./cleanroom.md)). A pass appends `{ kind: "gate", data: { checks, ok: true } }`; a failure appends `{ kind: "gate", data: { failed, reason } }` first (the one write before a refusal), then `kukulu_next` returns `halt` with "clean-room gate failed: <check>: <reason>" and each tool throws that text. The gate commits nothing; the next checkpoint commits the log.
- **Clean-room genesis and sticky mode.** When the file at `cleanroom.policy` exists, the first call, before the plan exists, validates the policy, refuses with `clean-room genesis refused: routing: <reason>` (before anything is written) when the resolved routing breaks `runners.allow`, `runners.locality` or `roles.distinct`, generates the signing key if it is absent, appends a `genesis` entry to `.kukulu/cleanroom/log.jsonl` (its `data` names `mode`, `policyHash`, `guardHash`, `loggerHash`, `hooksHash`, `cleanroomHash`, `pluginVersion`, `keyFingerprint`, `baseBranch`, `head`, `roles` (each role's model, runner, endpoint, locality, identity and family), `distinct`, `enforcement` and, under `container+proxy`, `boundary` (the engine, image, network and mounts)), records `state.cleanroom = { genesis, policyHash, guardHash, loggerHash, hooksHash, cleanroomHash }`, and commits state and log as `chore: clean-room genesis`. The genesis (and the gate that follows it) is written only once the call has passed the halted, awaiting-signing and archived-done returns: a halted run with no genesis writes none, and after `kukulu_flight_archive` no genesis is written until `docs/SPEC.md` changes, so a finished branch is never re-armed. A project without a policy writes no log. The mode is sticky: a policy that appears after the flight started in general mode (recorded by `kukulu_run_start`), a policy first seen after the plan exists, or a policy removed after genesis makes the stage `halt` with "clean-room coverage is broken: the mode changed after genesis (…); archive this flight with kukulu_flight_archive and start another". That halt is computed on every call, never stored, and `kukulu_run_resume` refuses it.
- `agent`: the subagent to spawn. This is the generated `kukulu-<role>` name when it can be trusted to spawn (`agentFallback` is false), else the plugin's own `kukulu:planner` / `kukulu:implementer` / `kukulu:reviewer` / `kukulu:summarizer`; `null` for `done`, `halt`, and whenever `restartRequired` is true. On a project's first flight, when this session created the agents directory, that means the plugin agent from the start, not a generated name that fails with "not found" and is retried
- `agentFallback`: true when the generated agent file cannot yet be trusted to spawn in this session: it is absent, or this server process created the `.claude/agents` directory itself (see [routing.md](./routing.md) for why that one case needs a restart and a routing *change* to an existing directory does not)
- `fallbackAgent`: the plugin's own `kukulu:<role>` name, always present for a stage that has a role, so a controller can retry with it if spawning a generated `agent` still fails with "not found"
- `restartRequired`: true only when `agentFallback` is true and the resolved model is one the `Agent` tool cannot name (a non-Anthropic model, or a `claude-*` id of a family Kūkulu does not know); `false` for `done` and `halt`
- `model`: the resolved model string for that role from the routing config (see [routing.md](./routing.md)); `null` for `done` and `halt`. Display only: it may be a full `claude-*` id, which the `Agent` tool's `model` parameter rejects
- `agentModel`: what to pass as the `Agent` tool's `model` when `agentFallback` is true: a family alias (`opus`, `sonnet`, `haiku`, `fable`), or `null` to pass none (`inherit`, and `done`/`halt`). A full `claude-<family>-…` id maps to its family alias
- `agentModelExact`: false when `agentModel` was mapped down from a full id, since an alias means the latest of that family, which may not be the version pinned in routing. Always true otherwise
- `reviewRound`: always `round + 1`. The review stage's prompt states it, and `kukulu_review_submit` refuses a `Round:` line that disagrees with it; see [architecture.md](./architecture.md#review-rounds)
- `reason`: one sentence, written for a human reading the transcript. A `done` reason counts reviews and fix rounds separately: "flight complete after 2 reviews (1 fix round); …". After [`kukulu_flight_archive`](#kukulu_flight_archive) it is `done` with the reason "flight <slug> is archived in <dir>; edit docs/SPEC.md for the next flight, then run /kukulu:go-flight", until `docs/SPEC.md` differs from the archived copy; then the stage is `plan` again. While `kukulu_pr_finalize` has recorded `state.awaitingSigning` the stage is `done` with the reason "awaiting signing: <n> unsigned commit(s), oldest <sha>." followed by the steps to take
- **Harness.** The `clientInfo` of the MCP `initialize` request is kept for the process; the timeline write adds it to `state.harness` when that name and version are not listed yet. A call that writes nothing else writes nothing for this (see `kukulu_run_start`, which records it too).
- **The prompt names its skill file.** The `prompt` of each stage (and of each stream entry) opens with the stage's first sentence and then `Your instructions are the <skill> skill, which is already in your context. If it is not, read the file <plugin root>/skills/<skill>/SKILL.md with the Read tool; it is a file to read, not a command to run.`, where `<skill>` is `plan-build`, `implement` (also for a stream), `review-build` or `summarize` and `<plugin root>` is the absolute path of the running plugin, which is also where it is mounted inside the sandbox.
- **The scratch directory.** Like `.kukulu/metrics/`, `.kukulu-scratch/` (where the implementer writes its commit message) is added once to `.git/info/exclude` by this call, so it is never staged or reported as untracked.
- **The hold before the summary.** With `policies.holdUnclassified` true, a clean-room flight at the point where the summarize stage would be offered (approved, not summarized) is held, as a `halt`, while a `denied` entry has no verdict; see [operations.md](./operations.md#halts). Nothing is stored in `state.halted`: the next call decides again from the chain.
- **The offer count.** When the result is a stage with an agent (not `done`, not `halt`, not `restartRequired`), the call records in `state.offer` the stage, the round, the SHA-256 of `docs/PROGRESS.md` (or `-` when it is absent) and a count: one more than before when all three are the same as the last offer, else one. A count below three is saved in the commit the call already makes, or in a `chore: stage <name>` commit of its own when it writes no timeline record. The third offer is not made and no runner is probed: the call returns a `halt` (`the <stage> stage was offered 3 times in round <round> and nothing changed between the offers: its agent returned without finishing. Read the agent's last message in the session, fix the cause (a permission it lacks, a runner that cannot serve it, a model that cannot follow the stage's instructions), then resume: kukulu_run_resume({ reason: "<what you fixed>" })`), sets `state.halted`, counts `stageReoffers` (a failure is `countersNote`), writes one `stage-stalled` feedback entry and closes the open span, all in the `chore: stage end` commit.
- **Runner activation.** Before it returns a `plan`, `implement`, `review` or `summarize` result (and only when `restartRequired` is false), `kukulu_next` looks at the role's runner. When the runner has `activate: "warm"` or `"shape"`, it runs `scripts/runner-probe.mjs --warm <served id>` through `spawnSync` and waits for the answer, so the call can take as long as the model's load (up to the runner's `activateTimeoutMs`). The probe runs on every such call, a wave's once, for the implementer. With `"shape"`, and only when the timeline holds no `activate` record for this runner and served id whose `shape.ok` is true and `shape.delivered` is not false, it then runs the probe once more with `--shape <served id>`, which sends a request shaped like the harness's own; an accepted reply that delivered its code (or showed no tool call) adds `shape: { ok, toolUse, delivered, ms, checkedAgainst }` to the `activate` record and to `activation`, and a reply with no tool call (`toolUse: false`) adds one `runner-shape` feedback entry, never a halt. The record's own `ms` stays the warm wait, and the shape wait is added to the runner's `activateSeconds`. A shape probe the runner rejects (`ok: false`), or an accepted one whose reply did not carry the code (`delivered: false`), halts the flight before the stage like a failed warm probe does: the `activate` record has `ok: false` and the shape result, `activateFailures` counts it, and `kukulu_run_resume` clears it; the reasons are in [operations.md](./operations.md#halts). Nothing of the shape reaches the chain. On success the result gains `activation: { runner, served, reported, ms }` and the timeline gains `{ event: "activate", stage, round, runner, served, reported, ms, ok: true, at }` between the `end` of the span that closed and the `start` of the one that opens (alone when the stage and round are unchanged), committed as `chore: stage <stage>`. A probe that fails halts the flight before the stage: `kukulu_next` runs the probe once more with `--models` (capped at 10 000 ms) and returns `stage: "halt"` with the reason `runner <name> did not serve <served> within <N> ms (<error>). It serves: <ids, or "nothing it would list">. Fix the runner or the routing, then resume: kukulu_run_resume({ reason: "<what you fixed>" })` and `activation: { runner, served, reported: null, ms, error }`. The timeline gets the `end` of the open span and an `activate` record with `ok: false`, `state.halted` is the reason (no `haltCap`, so `kukulu_run_resume` clears it), the commit is `chore: stage end`, and the `activateFailures` counter goes up (a counters file that cannot be written is a `countersNote` on the result, and the halt stands). The next `kukulu_next` returns the halt without probing. Two notes are never a halt: when `reported` is not the model that was asked for (compared after normalizing), or when an earlier successful activation of the same stage used another served id, one `runner-drift` feedback entry (`stage: "controller"`, `source: "auto"`, when `policies.feedback` is true) is appended inside the timeline's commit. In clean-room mode the `start` chain entry carries `data.activate: { runner, served, reported, ms }`. The runner's token is read by the probe from the environment variable `tokenEnv` names; the server never reads it.
- **METRICS.json.** When the result is `done` or `halt`, this call wrote at least one timeline record and `policies.metrics` is true, the metrics object is written to `docs/METRICS.json` in the same `chore: stage end` commit, built after the state is saved so it includes those records. A `done` that writes no record writes no file and makes no commit. A failure to write the file never changes the decision or the timeline: the result carries `metricsNote: "METRICS.json was not written: <why>"`, and one `metrics` feedback entry joins the commit when `policies.feedback` is true.
- **The archived flight's metrics.** When the result is `done` because the flight is archived and its spec has not changed, and the archived `state.json`'s timeline still ends in an open span (the summarizer's, which was open when the archive was made), and the archive is still ahead of the base branch (a commit in `<baseBranch>..HEAD` touches its `state.json`), the call closes that span with an `end` record and, when `policies.metrics` is true, rewrites the archive's `METRICS.json`, so the file includes the summarizer. Both files go in one `chore: flight metrics` commit, then the branch is pushed per `policies.push`. A failure restores both files and is a `metricsNote` on the result (no feedback entry, because after an archive the feedback file is the next flight's). A second call finds the span closed and writes nothing. An archive that is already on the base branch, a merged flight's or one made by an older version, is left as it is: its usage file and routing are gone, so a rebuild would replace its numbers with this machine's.
- **Metrics directory.** Every call adds `.kukulu/metrics/` to `.git/info/exclude` (a failure is ignored), and at a flight's first timeline record empties that directory of files, so it holds one flight's usage (see [metrics.md](./metrics.md)).
- `prompt`: the text to hand the subagent verbatim. In clean-room mode the implement, stream, review and summarize prompts end with one more sentence: "This flight is in clean-room mode: every tool call is checked against docs/cleanroom.json and logged; a denied call is never worked around — note it in the task's log and continue another way." The implement, review and summarize prompts each end with a sentence stating this run's policies (see `kukulu_run_start`)
- `streams`: present only on an `implement` result that is a parallel wave: `[{ stream, agent, agentFallback, fallbackAgent, agentModel, agentModelExact, prompt }]`, one entry per stream to run concurrently. The controller spawns one implementer per entry, all at once, passes each entry's `prompt` verbatim, and waits for all of them before calling `kukulu_next` again. The list holds, in order: streams already in flight (a worktree exists; an unfinished one is handed out again, and a finished one is offered so it gets merged), then streams with open tasks in plan order, capped at `parallel.maxStreams`; the rest go out on a later call. It is absent when the flight is serial here: no streams, `maxStreams` of `1`, or a wave that runs serially. When `streams` is present, ignore the top-level `prompt`, which is the ordinary serial one.

  A wave whose partition is invalid (see [architecture.md](./architecture.md#parallel-workstreams)) runs serially. Once a build branch exists, `kukulu_next` records that in `state.serialWaves` with one `stream-partition` feedback entry (`stage: "plan"`, a bad partition being a planning defect), committed as `chore: wave <n> runs serially`; it is never a halt. Before a run has started, nothing is written to the base branch. An exclusive `verify` command makes every wave serial and is logged once per flight, as `stream-exclusive`.

The full decision order is in [architecture.md](./architecture.md#the-stage-machine).

---

## `kukulu_plan_commit`

Validate the plan as a whole and commit it. The planner calls it last, in place of `git add` and `git commit`.

**Arguments:** `{ renumber? }`, a boolean. `renumber: true` is for a planner that split a task and gave the new half a temporary suffix such as `P1-02a`: it renumbers every phase's `P` ids to `P<n>-01, P<n>-02, …` in document order, and rewrites each changed id everywhere it appears (all of `PLAN.md` and `PROGRESS.md` as whole words in one pass, never chained, plus the `"from"` values in `docs/kukulu.json`, plus the ids inside `CLAUDE.md`'s `## Flight <slug> notes` section, where `<slug>` is the config's `flight`; that section runs to the next level-2 heading, and every other part of `CLAUDE.md` is history and stays byte-identical), then validates the rewritten texts and commits. `R` ids are never renumbered. It is refused once a run has started (a `Started:` stamp in `PROGRESS.md`, or any task that is not `[ ]`), and when problems remain after the rewrite it writes nothing. Without `renumber`, a suffixed id is a `heading` problem whose message suggests it.

**`dryRun`.** `kukulu_plan_commit({ dryRun: true })` (optional boolean; anything else is refused with `dryRun must be a boolean`) runs every check a real call runs on the files as they are on disk (or, with `renumber: true`, on the renumbered text held in memory), then runs the candidate config's constraints: each rule's fixture self-test and a scan of the working tree, with `from` read from the candidate `PROGRESS.md`. It runs no `verify` command and writes nothing: no file, no commit, no state, no counter, no feedback entry. It returns `{ dryRun: true, ok, problems, constraints, tasks, phases, waves }` (and `renumbered`, the id map it would apply, with `renumber`). `problems` holds the real call's problems and, per failing rule, `{ check: "constraint", id, message }` (the fixture failure, or the first hit as `<file>:<line>: <text>`); `renumber` on a plan a run has touched is a problem with `check: "renumber"`, never a refusal; `constraints` is `{ ok, total, failing }`, or `null` when the config is not valid or `cfgFrom` refuses it; a rule waiting on its `from` task is self-tested and not scanned; `ok` is true when `problems` is empty.

**Does:** reads `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/kukulu.json` and `CLAUDE.md`, checks them together, and, only when nothing is wrong, commits them as `plan: derive build plan from SPEC` (through the same commit helper as every other tool, so an unsignable commit falls back to unsigned under `policies.signing: "auto"`). It writes nothing but that commit.

The checks, by the name each problem carries in `check`:

| `check` | Problem |
|---|---|
| `files` | `PLAN.md`, `PROGRESS.md` or `kukulu.json` is missing |
| `heading` | A line like a task heading (`## P0-02 …`, `### P0-02 - Title`) that is not exactly `### <ID>: <title>` |
| `duplicate` | An id with two headings |
| `sequence` | Within a phase, `P` ids are not `P<n>-01, P<n>-02, …` in document order with no gap (`R` ids are exempt) |
| `depends` | A **Depends on** id with no heading, or whose heading comes later (a task depending on itself counts) |
| `cycle` | A dependency cycle, reported once |
| `progress` | `PROGRESS.md`'s task ids differ from `PLAN.md`'s as a set or in order |
| `streams` | A malformed `**Stream:**` value, or any parallel wave judged invalid (`wave <n>: <reason>`) |
| `config` | `docs/kukulu.json` is not valid JSON or fails the same validation `cfg()` applies |
| `constraints` | `docs/kukulu.json` has no `constraints` key or an empty array, and `## Decisions` of `PLAN.md` has no line (optionally after a hyphen bullet) starting `No constraints:` followed by a reason: `kukulu_verify` would check nothing mechanically. Only `kukulu_plan_commit` checks this; a plan already committed is never re-checked |
| `flight` | `docs/flights/<flight>/` already exists, so `kukulu_flight_archive` would refuse at the end of the flight; the message suggests `<flight>-<version digits of SPEC's Version: line>` or `<flight>-2` |
| `from` | A `from` (on a constraint, `verify` or `extraVerify` entry) names an id with no heading |
| `branch` | The current branch is neither the config's `baseBranch` nor a `branchPrefix*` branch: `on '<branch>', but docs/kukulu.json baseBranch is '<base>'; set baseBranch to '<branch>' (the branch the plan is committed on) or switch to it`. Skipped outside a git repository; a detached HEAD counts as `HEAD` |
| `claude` | `CLAUDE.md` does not exist at the repository root |

**Returns:** `{ commit, notes, tasks, phases: [{ phase, tasks }], waves: [{ index, streams, valid }], renumbered }`. `notes` is a list of advice that never blocks the commit: one entry when the config's `flight` slug ends in `-spec` or `-specification`, naming the slug without the suffix; and, when ids were renumbered, one entry saying `CLAUDE.md has no "## Flight <slug> notes" section; ids there were not renumbered` or `docs/kukulu.json has no flight slug; ids in CLAUDE.md were not renumbered`. `commit` is `null` when everything is already committed; `renumbered` is the `{ old: new }` map of ids `renumber: true` changed, `{}` otherwise.

**Refuses when:** any check fails. Every problem is listed in one reply: the message's first line counts them, then each gets one numbered line (`1. [heading] …`). The same list rides on the error reply as `structuredContent.problems`, `[{ check, id?, message }]`. Nothing is committed.

---

## `kukulu_run_start`

Begin or resume an implementation run. Idempotent: calling it on a run already in progress returns `{ alreadyStarted: true }` and changes nothing.

It also adds `.kukulu-scratch/` to `.git/info/exclude` (once), where the implementer writes its commit message.

**Arguments:** `{ stream? }`. With `stream`, the call also sets up that stream of the current parallel wave (see [Stream mode](#stream-mode) below).

**Does:**

1. Records every currently untracked path as `preexistingUntracked` in `.kukulu/state.json`, so the run never treats a file that was already there as its own. Skipped on an idempotent resume, so the list is fixed at the start of each round, not re-scanned mid-run.
2. Resolves `kukulu.json`'s `policies` (`signing`, `push`, `pr`) and records them in state. Unless this is an idempotent resume, it then probes signing: `off` disables `commit.gpgsign` locally; `auto`/`required` with signing configured actually attempt a signed object (`git commit-tree -S`, not a dry run) and record `"on"` on success; `auto` falls back to disabling signing locally on failure, recording why; `required` refuses instead of falling back. When `state.signingOverride` is set (an earlier `auto` fallback), it first lifts the local `commit.gpgsign false` and probes the operator's own setting again, also on an already-started branch, where the outcome is committed as `chore: signing re-probed`. See [operations.md](./operations.md#configuration).
3. When creating a new build branch (not resuming one), first pushes `baseBranch` to `origin` through the shared push helper, which honours `policies.push`. The planner's commits then reach the remote before the build branch diverges, and a later PR's diff is the build, not the plan. A failed or skipped base push is reported, never fatal.
4. In clean-room mode generates the signing key (`cleanroom.signingKey`, or `KUKULU_CLEANROOM_KEY`) if it is absent, as a PEM Ed25519 private key with mode 0600 and a `.pub` beside it; without a policy it records `state.cleanroom = { mode: "general" }` in the state it commits, which the sticky-mode check reads.
5. Creates `build/<date>` from `baseBranch` (or `build/<date>-2`, `-3`, … if that name is taken), or reuses the current `branchPrefix*` branch. When it reuses one and `policies.syncBase` is true (the default), it first merges the local `baseBranch` into it if the base has commits the branch lacks (nothing is fetched): `git merge --no-ff`, committed as `chore: merge <base> into <branch>`, and the result gains `baseSynced: { commits, merge }`. A tracked tree with uncommitted changes skips the merge (`baseSynced: { commits, merge: null, skipped }`). A conflict aborts the merge and refuses with `<base> has <n> commits this branch lacks and they conflict in <files>; resolve the merge by hand on <branch>, commit it, then call kukulu_run_start again, or set policies.syncBase to false`, leaving HEAD and the tree as they were. A call with `stream` never syncs.
6. Adds `.kukulu/implement.lock` to `.gitignore` if it is not already there.
7. Arms the guard hook by writing the lock as JSON: `{ count: 0, total: 0, armedAt, round, cap }`, with `cap` from `kukulu.json`'s `guardCap`. `count` is the re-block counter the guard resets whenever work moves; `total` is the guard's cumulative count, which is never reset and is read as `guardReblocks` when the run ends.
8. Fills in `Branch:` and `Started:` in `PROGRESS.md` if they are placeholders.
9. Commits as `chore: start implementation run`, or `chore: start review-fix round N`.

Records the harness's `initialize` name and version in `state.harness`, and adds `.kukulu/metrics/` to `.git/info/exclude` (on a run already started too), before it records what is untracked.

**Returns:** `{ alreadyStarted, branch, commit, counts, round, policies, signing, signingNote?, basePush }`. `signingNote` is present unless signing is `"on"`: for `"off"` and `"none"` it says commits are unsigned and `kukulu_pr_finalize` will not wait for signatures; after a fallback it says finalize will wait, and how to resume signing. `kukulu_next` appends the same note to every stage prompt's `Run policies` sentence, which reads `Run policies: signing=<s>, push=<on|off>, pr=<p>, finalize=<f> (<source>).`, `<source>` being the layer that set `finalize` (`default`, `global`, `profile:<name>` or `project`). `signing` is `"on"`, `"off"`, `"none"` (not configured), `"off (probe failed: <reason>)"`, `"off (commit signing failed: <reason>)"` (a later commit could not be signed and `auto` turned signing off), or, behind the sandbox under `auto`, `"off (sandbox: commits inside the boundary are unsigned; the signed checkpoints vouch for them)"` (with a `signingNote` saying finalize will not wait; behind the sandbox `policies.signing: "required"` is refused before any write). `basePush` is present only when a new build branch was created: `"pushed"`, `"skipped: policy"`, `"skipped: no origin remote"`, or `"failed: <git's first line>"`.

**Refuses when:** any of `SPEC.md`, `PLAN.md`, `PROGRESS.md` or `kukulu.json` is missing; the directory is not a git repository; `policies` is malformed; `policies.signing` is `"required"` and signing is not configured or the probe fails; a *tracked* file has uncommitted changes on the base branch (an untracked one never blocks a start; see above); or the current branch is neither the base branch nor a `branchPrefix*` branch. That refusal names both ways out: set `baseBranch` to the current branch in `docs/kukulu.json` and re-run `kukulu_plan_commit`, or `git switch -c <branchPrefix><date>` from it.

### Stream mode

`kukulu_run_start({ stream })` first does the ordinary start above (a no-op when the run is already going), then:

1. Refuses unless `stream` is one of the current wave's streams with open tasks (or already has a worktree). The current wave is the one holding the first open task, when that task is streamed. The refusal lists the legal streams.
2. Creates `.kukulu/worktrees/<stream>` on a new branch `<build-branch>--<stream>` cut from the build branch's HEAD, and runs `parallel.setup` in it, because a fresh checkout has none of the installed dependencies `verify` needs. The worktree lives inside the project, so the implementer's ordinary edit permission covers it.
3. Records, in `state.streams[<stream>]`, the worktree's untracked paths as they stand after setup, so dependency directories setup leaves behind are never mistaken for a task's uncommitted changes.
4. Returns the ordinary result plus `{ stream, wave, cwd, streamBranch, created, setup }`. `cwd` is the absolute worktree path: all of the stream's reading, editing and committing happens there. `branch` remains the *build* branch. Calling it again returns the same `cwd` with `created: false` and does not re-run setup.

If a setup command fails, the worktree (and a branch this call created) is removed, the wave is recorded in `state.serialWaves` with a `stream-setup` feedback entry, both committed as `chore: wave <n> runs serially`, and the call refuses saying so. A broken setup degrades the wave to serial; it never halts the flight.

Every other stream-scoped tool works the same way: `PROGRESS.md`, `PLAN.md` and `state.json` are read and written only in the main checkout, and the progress commits land on the build branch, never a stream branch. Stream implementers never edit `docs/PROGRESS.md`, `docs/HANDOFF.md` or anything under `.kukulu/`.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `run-start`) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

**Inside the sandbox.** Behind the sandbox (`KUKULU_SANDBOX` set), a call with `stream` refuses before any write: `parallel streams are not supported inside the sandbox (.kukulu/ is read-only there); run a serial plan, or set parallel.maxStreams to 1`. Every git command the server runs also ignores the repository's hooks there.

---

## `kukulu_task_next`

Select the next task. Implementers choose what to work on only through this tool.

**Arguments:** `{ stream? }`. With `stream`, only that stream's tasks in the current wave are considered, and the result also carries `stream`; a stream with nothing left returns `{ done: true, stream, … }`, the cue to call [`kukulu_stream_finish`](#kukulu_stream_finish).

Without `stream`, when the next open task belongs to a wave that runs in parallel and no stream worktree exists yet, the call returns `{ done: true, paused: true, wave, streams, counts, skipped, message }`. A serial implementer has done everything it can before the wave, and `message` tells it to stop without writing a handoff or calling `kukulu_run_finish`. The call also flags `.kukulu/implement.lock` with `paused: <wave>`, which the guard hook honours (any task state change clears it). While stream worktrees exist (streams running, or finished and unmerged), a stream-less call refuses instead: merge each back with `kukulu_stream_finish` first.

**Does:** first, without `stream` and in a plan with no streams, merges the local base branch into the build branch exactly as `kukulu_run_start` does under `policies.syncBase` (every result then carries `baseSynced`; a conflict refuses naming `kukulu_task_next`). Then picks the first `[~]` task (a resume), else the first `[ ]`. Before handing it over, it checks the task's `**Depends on:**` list; if any dependency is `[!]` or `[-]`, the task is marked `[-]`, logged as `SKIPPED: depends on <id>`, and the search continues. Skips cascade transitively and are committed together as `progress: skip <ids>`. The selected task is marked `[~]` on disk before it is returned.

**Returns, when work remains:**

| Field | Meaning |
|---|---|
| `done` | `false` |
| `id`, `title` | Task identity |
| `text` | The task's full `### <ID>: <title>` block from `PLAN.md` |
| `files` | The `**Files touched:**` line, for `kukulu_verify` |
| `dependsOn` | Dependency ids |
| `dependencyLogs` | Those dependencies' log entries from `PROGRESS.md`, the only context carried between tasks |
| `taskLog` | The task's own log entries, in the same shape (`null` for a fresh task). An unblock or reopen reason (`unblocked (round N)`, `REOPENED: …`) arrives here verbatim, and overrides `PLAN.md` where the two disagree |
| `skipped` | Tasks skipped on the way to this one |
| `counts` | Task counts after the selection |
| `resumed` | `true` if the task was already `[~]` (a previous attempt died mid-task) |

**Returns, when nothing remains:** `{ done: true, counts, skipped }`.

**Refuses when:** `PROGRESS.md` or `PLAN.md` is missing, or a task in `PROGRESS.md` has no matching `### <ID>: <title>` heading in `PLAN.md`.

---

## `kukulu_task_done`

Mark a task complete and write its log entry.

**Arguments:** `{ id, log, stream? }`. `log` is the entry body, kept under ~15 lines: tests added, interpretation choices, config keys introduced, anything the reviewer or a later task must know. With `stream`, the HEAD commit and clean-tree checks run in that stream's worktree, and the task must belong to the stream; the progress commit still goes on the build branch. A stream implementer has no `HANDOFF.md`, so its interpretation choices belong here.

**Does:** marks the task `[x]`, appends `### <ID> — <sha>` plus the log body under `## Log`, commits `PROGRESS.md` as `progress: <ID> done`, and resets the implement guard's re-block counter to zero.

**Returns:** `{ id, taskCommit, progressCommit, counts, guardReset: true }`.

**Refuses when:** the id is unknown; the task is not `[~]` (nobody selected it); HEAD's commit subject does not start with `<ID>:`; or anything other than `docs/PROGRESS.md` is uncommitted (a path already recorded as `preexistingUntracked` at `kukulu_run_start` never counts). The last two checks matter most: a task is done when there is a commit, not when a model says so. It also refuses when the `log` would break an active constraint that covers `docs/PROGRESS.md`, naming the constraint and the offending line (`log would break constraint <id> (<description>) in docs/PROGRESS.md at "<excerpt>"; rewrite it without that text and call <tool> again`); a constraint whose fixtures fail, or that still waits on its `from` task, is not enforced. Nothing is written or reset first.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_task_done`) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_task_block`

Give up on a task without ending the run.

**Arguments:** `{ id, reason, stream? }`. The reason should read `what you tried / what fails / what you think the fix is`. With `stream`, the reset and clean happen in that stream's worktree only, leaving alone the main checkout, which holds every other stream's uncommitted bookkeeping.

**Does:** `git reset --hard HEAD` and `git clean -fd`, excluding every path recorded as `preexistingUntracked` (the lock survives too, being gitignored). It deletes only what the attempt itself left behind, never a file that predates the run. Marks the task `[!]`, logs `BLOCKED: <reason>`, commits as `progress: <ID> blocked`, and resets the implement guard's re-block counter to zero.

**Returns:** `{ id, progressCommit, counts }`.

**Refuses when:** the id is unknown, or either argument is missing. It also refuses when the `reason` would break an active constraint that covers `docs/PROGRESS.md`, naming the constraint and the offending line (`reason would break constraint <id> (<description>) in docs/PROGRESS.md at "<excerpt>"; rewrite it without that text and call <tool> again`); a constraint whose fixtures fail, or that still waits on its `from` task, is not enforced. Nothing is written or reset first.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_task_block`; its hard reset keeps the hooks' uncommitted log entries) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_task_reopen`

Reopen a blocked or skipped task once whatever stopped it is resolved: an operator supplied a file the sandbox could not download, say, or a flaky service came back. It is for an operator, or a session the operator directs. It is not in the flight controller's allowed tools; inside a flight, the reviewer's `unblock` does the same job.

**Arguments:** `{ id, reason }`. `reason` says what changed so the task can now succeed.

**Does:** sets the task back to `[ ]` and logs `REOPENED: <reason>` under a `### <ID> — reopened` entry. Then it reopens every skipped `[-]` task that depends on it, directly or through another task reopened here, each with a log entry naming its cause. It commits `PROGRESS.md` as `progress: reopen <ID>`, or `progress: reopen <ID> (+N dependents)` when there were any, and resets the guard's re-block counter. A reopened dependent that still has a *different* blocked dependency is skipped again by the next `kukulu_task_next`, so reopening generously is safe. After a finished run (`implemented: true`), the open tasks make `kukulu_next` hand out an implement stage for the same round again.

**Returns:** `{ id, reopenedDependents, commit, counts, countersNote? }`. The call adds one to the `tasksReopened` counter after its commit; `countersNote` is present only when the counters file could not be written, and changes nothing else.

**Refuses when:** either argument is missing; the id is unknown; the task is neither blocked nor skipped; the flight is already summarized; or a stream worktree still exists. It also refuses when the `reason` would break an active constraint that covers `docs/PROGRESS.md`, naming the constraint and the offending line (`reason would break constraint <id> (<description>) in docs/PROGRESS.md at "<excerpt>"; rewrite it without that text and call <tool> again`); a constraint whose fixtures fail, or that still waits on its `from` task, is not enforced. Nothing is written or reset first.

---

## `kukulu_verify`

Run the project's verification commands through the server rather than the model's Bash tool, so an unattended run does not stop at a permission prompt.

**Arguments:** `{ files?: string[], stream? }`, where `files` is the task's touched files. A whitespace- or comma-delimited string is accepted too. With `stream`, every command and the constraint scan run in that stream's worktree, and the call refuses if the selected commands include an `exclusive` one (a command that only ever runs from the main checkout: validation keeps the tasks that trigger one out of waves, so reaching this is a bug to report).

**Does:** first it self-tests every rule in `docs/kukulu.json`'s `constraints` against the rule's own `shouldMatch`/`shouldNotMatch` fixtures. Only a rule that passes then scans for real hits: every file under its `paths` minus `exclude` that is tracked or untracked-but-not-ignored, skipping files that were already untracked when the run started (a new file not yet committed is scanned; see [operations.md](./operations.md#constraints)). This scan ignores `files` and always covers the whole repo. Then it runs every command in `verify`, and for each `extraVerify` prefix that any touched file starts with, appends its commands (skipping duplicates by command text). Each command runs in a shell from the project root with its own timeout: `commandTimeoutMs` (default 10 minutes) unless the command was given as `{ cmd, timeoutMs }` in `docs/kukulu.json`, which overrides it for that command alone.

Every command gets `KUKULU_PLUGIN_ROOT` in its environment, the running plugin's root, so a check can name a plugin script (`node "$KUKULU_PLUGIN_ROOT/scripts/cleanroom-guard.mjs" --self-test docs/cleanroom.json`) without the plugin's version in the path; behind the sandbox it is passed as `-e KUKULU_PLUGIN_ROOT=<root>` on the `exec` line.

Every command (here, in `kukulu_mutate` and in `parallel.setup`) runs under `mcp/run-command.mjs`, in its own process group. A timeout kills the whole tree, not just the shell, so a test binary spinning under `make test` does not survive it. A command that writes more than 64 MiB of output in total is killed. Once the shell has exited, a leftover child still holding its output open gets two seconds before its group is killed. None of these can hang the server or take it down.

**Returns:** `{ ok, constraints: { ok, results: [{ id, ok, fixture, hits, inactive? }] }, results: [{ command, ok, exitCode, timedOut, timeoutMs, stdoutTail, stderrTail }] }`, where a rule with an unreached `from` carries `inactive: "until <id>"` and a command with one appears as exactly `{ cmd, skipped: "inactive until <id>" }` (neither is ever a failure), plus `recoveredMutation` (a path) when it first had to restore a file a crashed [`kukulu_mutate`](#kukulu_mutate) left edited. The tails are the last 60 lines of each stream, and never more than 4000 characters; `timeoutMs` is whichever timeout that command actually ran with. A result may also carry `truncated: true` (a tail was cut), `outputLimitExceeded: true` (killed for writing too much; `ok` is false) and `orphansKilled: true` (a leftover child was killed after the shell exited; `ok` follows the shell's own exit status). For a constraint result: `fixture` is `null` when the rule's own self-test passed, else a message naming the disagreeing fixture line (and `hits` is then always empty, since a rule that fails its own test does not scan); `hits` is `{ file, line, text }` for each real match. A listed path whose real path lies outside the project, whether the path itself is a symlink or it is reached through a symlinked directory, is never read; the rule's result then carries `skipped: [<path>]` and the path appears in no hit, because the scan runs outside the sandbox and must not be a way to read host files. A symlink that resolves inside the project is scanned as before. Top-level `ok` is true only when every constraint and every command passed. Each call that gets as far as running its commands adds one to `verifyRuns`, and one to `verifyFailures` when a command result is not ok (a skipped command, or a failing constraint alone, is not a failure); `countersNote` is present only when the counters file could not be written, and changes nothing else.

**Refuses when:** `kukulu.json` is missing or has no `verify` commands; any `verify`/`extraVerify`/`build` entry is malformed (neither a string nor `{ cmd, timeoutMs }`, missing `cmd`, or `timeoutMs` not a positive integer); or any `constraints` entry is malformed (missing `id`, `paths`, `pattern`, `shouldMatch` or `shouldNotMatch`, an unparseable `pattern`, or a duplicate `id`).

**Inside the sandbox.** When the server runs behind the sandbox's controller (`KUKULU_SANDBOX` is set), each `verify` and `extraVerify` command runs through `<engine> exec -w <cwd> <container> timeout -k 5 <seconds> sh -c <command>` instead of on the host, so the project's own commands run inside the boundary. The result's `command` is still the command as written. The clean-room guard self-test is not one of them: it runs on the host.

---

## `kukulu_mutate`

Mutation-test one file: prove that a test fails without the mechanic it covers. The reviewer uses it instead of hand-editing source and restoring it with `git checkout`. The auto-mode classifier refuses that in-tree edit for a reviewer told not to fix code, and a scratch copy cannot replace it for suites bound to the repo root (wp-env).

**Arguments:** `{ file, find, replace, commands?, timeoutMs?, targeted?, filter?, confirmKill? }`.

- `file`: a repo-relative path to a tracked text file with no uncommitted changes
- `find`: the exact text to replace; it must appear in the file exactly once (the refusal says how many times it did and asks for more context)
- `replace`: the mutated text; `""` deletes the match
- `commands`: optional. Run only these commands, each spelled exactly as in `docs/kukulu.json`'s `verify` or `extraVerify`
- `targeted`, `filter`: optional, together. Run the named `mutation.targeted` command from `docs/kukulu.json` instead of the file's verify commands, with `{filter}` replaced by `filter` as one single-quoted shell word, or, when `filter` is a list of 1 to 10 strings, by each entry single-quoted and joined with spaces, in the order given. Each entry is 1 to 200 characters from letters, digits and `_ . : / -`. Refused, before the file is touched, when only one of the two is passed, when combined with `commands`, for an unknown name (the message lists the configured names), or for a filter with any other character
- `confirmKill`: optional boolean (anything else is refused). When the mutant is killed, each failed command is re-run once on the restored, unmutated tree. If every re-run passes the kill stands (a kill by a constraint alone stands without a `confirm`); if any fails again the result is `killed: false`, `inconclusive: true` and a verdict of `inconclusive: <cmd> also fails without the mutation`
- `timeoutMs`: optional. Cap every command's timeout for this call. It only ever shortens a configured timeout, never raises one; it is for a mutant you suspect makes a test hang

**Does:** writes `.kukulu/mutation.json` (a sentinel naming the file), applies the one replacement, runs the commands, and then, whatever happened (a timeout included), restores the file from `HEAD` and deletes the sentinel. Commands default to what `kukulu_verify` would run for that file: every `verify` command plus the `extraVerify` commands whose prefix the file falls under. After applying the mutation and before the commands it runs the active `docs/kukulu.json` constraints over the mutated tree (a rule with an unreached `from` stays inactive), so a mutant that only a constraint catches is a kill. It commits nothing, and the sentinel is excluded through `.git/info/exclude`, never `.gitignore`, so the tree under review stays clean.

It also undoes whatever else the commands changed, such as a test framework's regression seeds. Every tracked file that was clean before the call and differs from `HEAD` afterwards is restored, and every untracked file that is new is removed. A file that was already dirty or untracked before the call is never touched, and nor is an ignored file. Crash recovery restores only the mutated file: by the time it runs, a new untracked file may be the reviewer's own.

**Counts:** a call that ran its commands adds one to the `mutantsRun` counter and, when its mutant survived (not killed and not inconclusive), one to `mutantsSurvived`, and records both for the review in progress in `state.review` (`{ round, mutantsRun, mutantsSurvived }`, `round` being the state's `round` plus one) in `.kukulu/state.json`, uncommitted. A refused call counts nothing, and a counter or state that cannot be written is a `countersNote` on the result and changes nothing else.

If the restore did not take, it says so (naming the file and the command to run by hand), leaves the sentinel, and auto-logs a `mutation-restore` feedback entry under the usual `policies.feedback` guard.

**Crash recovery:** if the server died between mutating and restoring, the sentinel is still there. `kukulu_mutate`, `kukulu_verify` and `kukulu_review_submit` each restore the file from it before doing anything else, report the path as `recoveredMutation`, and log a `mutation-recovered` feedback entry, committed on its own as `chore: pipeline friction (review)` so the tree is never left dirty. An unreadable sentinel is a refusal that tells you how to recover by hand.

**Returns:** `{ file, killed, verdict, failedCommands, results, constraints, restored, restoredChanges, removed, recoveredMutation }`, plus `confirm` (the re-run results, present only when `confirmKill` re-ran something) and `inconclusive: true` when a re-run failed again. `failedCommands` lists the command text of every failed result. `restored` and `removed` list the residue paths it put back or deleted; `restoredChanges` is `[{ path, change }]` in the same order as `restored`, where `change` is `"mode"` (same content, other permission bits), `"deleted"` or `"content"`. `constraints` is a summary, `{ ok, total, failing }` (`total` the number of rules, `failing` the ids of those that are not ok), of the scan run on the mutated tree; `kukulu_verify` has the full list. A rule with hits counts as a kill, a rule whose own fixture fails is listed in `failing` but is not one. `killed` is true when at least one command failed or a constraint has hits, meaning the tests or a rule noticed; a timeout counts as a failure, and a command skipped as inactive until a `from` task never does. `verdict` is `"killed: the tests caught the mutation"`, `"killed: constraint <id> caught the mutation"` (the first such id, when no command failed), or `"survived: no command failed — the mechanic is untested"`; a survivor is a category-3 review finding. `results` has the same per-command shape as `kukulu_verify`. Run `kukulu_verify` first: on a tree that already fails, every mutation looks killed.

**Refuses when:** an implementation run is in progress (`.kukulu/implement.lock` exists), since this is a review-stage tool; `file` is outside the project, missing, a symlink, untracked, binary, or has uncommitted changes; `find` is empty, or matches zero or several times, or equals `replace`; `timeoutMs` is not a positive integer; `commands` names something that is not a configured `verify`/`extraVerify` command (the message lists the legal ones); or the config has no `verify` commands.

**Inside the sandbox.** Behind the sandbox (`KUKULU_SANDBOX` set), the verify commands run through `<engine> exec` in the container, as for `kukulu_verify`; the file is still mutated and restored on the host, where the server runs.

---

## `kukulu_stream_finish`

Finish one stream of a parallel wave: merge its branch back into the build branch and clean up. A stream's implementer calls it when `kukulu_task_next({ stream })` reports `done`.

**Arguments:** `{ stream }`.

**Does:**

1. Lands any pending `PROGRESS.md` / `state.json` / feedback changes in the main checkout as `progress: sync before merging stream <s>`, so the merge starts from a clean tracked tree.
2. Runs `git merge --no-ff -m "merge stream <s> (wave <n>)"` of `<build-branch>--<stream>` in the main checkout. Nobody else works there during a wave, and the server handles one call at a time, so this cannot race another stream.
3. Removes the worktree (`git worktree remove --force`: `parallel.setup` leaves ignored dependency directories behind, and steps above have already refused on uncommitted tracked work) and deletes the stream branch.

A stream whose tasks were all blocked or skipped still finishes: the merge is a no-op (`mergeCommit: null`) and the worktree is cleaned up. Its blocked tasks go to review like any others.

**On a merge conflict** (the partition check makes one unlikely, not impossible), Kūkulu runs `git merge --abort`, keeps the stream's branch and worktree, sets `halted` in `.kukulu/state.json` with a reason naming the stream, the conflicting paths and the manual steps, auto-logs a `stream-merge` feedback entry, and commits both together as `chore: run halted (stream <s> merge conflict)`. This is the one stream failure that halts, because Kūkulu cannot guess a merge. It returns `{ stream, merged: false, halted, conflicts }` and `kukulu_next` says `halt`.

**Returns:** `{ stream, merged: true, mergeCommit, remainingStreams }`. `remainingStreams` names the wave's other streams that still have open tasks or an unmerged worktree.

**Refuses when:** `stream` is not one of the current wave's streams (see [`kukulu_run_start`](#stream-mode)); it has no worktree; it still has open tasks (they are named); its worktree has uncommitted changes (they are listed); the main checkout is not on the build branch or has uncommitted tracked changes; or its branch is missing.

`kukulu_run_finish` refuses while any stream worktree exists, naming each.

---

## `kukulu_run_finish`

End an implementation run and hand off to review.

**Arguments:** none.

**Does:**

1. Commits `docs/HANDOFF.md` as `chore: handoff for review`.
2. Records the round as implemented in `.kukulu/state.json` and commits it as `chore: round N implemented`.
3. Pushes to `origin` if `policies.push` is true and there is one, and, if `policies.pr` is not `"none"` and `gh` is on `PATH`, opens a draft PR against `baseBranch` (`--base`, always) with `HANDOFF.md` as the body, or reports the existing open one. A merged or closed pull request on the branch (an earlier flight that used the same branch name) is not reused: with none open, a new draft is created. The new PR is titled `prTitle` from `docs/kukulu.json`, else `<flight>: <spec title>` (the first top-level heading of `docs/SPEC.md` without a trailing "Specification"; the heading alone when there is no `flight`), else `Build: <branch>`, cut to 120 characters, with no round suffix; an existing PR is never retitled.
4. Deletes the lock, standing the guard hook down.
5. Runs every constraint over the whole tree, as `kukulu_verify` does, and reports the result without refusing on it.

**Returns:** `{ branch, base, head, handoffCommit, stateCommit, push, pr, prTitle?, counts, round, constraints, countersNote?, readyLine }`. Just before the lock is removed, its `total` is added to the `guardReblocks` counter (a legacy bare-number lock has none and leaves the counter as it is); `countersNote` is present only when the counters file could not be written. `constraints` is `{ ok, failing: [<rule ids>] }`, and a rule whose `from` task has not started is inactive there too; when any rule fails, the ready line ends with `; constraints failing: <ids>`. `push` is `"pushed"`, `"skipped: no origin remote"`, `"skipped: policy"`, or `"failed: <git's message>"`. A failed push does not fail the handoff, because the branch can still be reviewed locally. `pr` is `null` when there was nothing to try, `"skipped: policy"` when `policies.pr` is `"none"`, a URL, or a `gh` failure message.

**Refuses when:** any task is still open; `HANDOFF.md` does not exist; or the tree is not clean after the handoff commit, again ignoring anything recorded as `preexistingUntracked`.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_run_finish`) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_run_halt`

Stop the flight for an operator-level reason the implementer cannot resolve itself: a signing agent that died mid-run, a full disk, a `verify` command that cannot even run, a base branch that vanished. `kukulu_task_block` is for a single task the implementer cannot finish; this tool is for a run that cannot continue at all.

**Arguments:** `{ reason }`: one sentence a human will read. The reviewer may also call it, for an owner-only block: when the only open item is a task whose blocker only the owner can clear, with `owner action needed: <task id>: <what the owner must do>`; a halt made during the review stage resumes into the review stage.

**Does:** records `reason` as `state.halted`, deletes the lock, and commits `.kukulu/state.json` and `docs/PROGRESS.md` together as `chore: run halted` if either changed. It never resets or cleans the working tree; the tree is left as it was when the run stopped.

**Returns:** `{ halted, branch, head, commit, dirty, next, countersNote? }`. Before the lock is removed its `total` is added to `guardReblocks`, as in `kukulu_run_finish`; when the counters file cannot be written, `countersNote` says so and the same line is appended as a `metrics` feedback entry inside the halt's commit. `next` is the instruction to call `kukulu_run_resume` once the cause is fixed. `dirty` is true when anything is left uncommitted, which after a halt is expected, not an error.

**Refuses when:** `reason` is missing. It also refuses when the `reason` would break an active constraint that covers `docs/PROGRESS.md`, naming the constraint and the offending line (`reason would break constraint <id> (<description>) in docs/PROGRESS.md at "<excerpt>"; rewrite it without that text and call <tool> again`); a constraint whose fixtures fail, or that still waits on its `from` task, is not enforced. Nothing is written or reset first.

The next `kukulu_next` call returns `{ stage: "halt", reason }` with the same reason. Once the cause is fixed, clear it with [`kukulu_run_resume`](#kukulu_run_resume); the `halt` reason from `kukulu_next` ends with that instruction. See [operations.md](./operations.md#halts).

---

## `kukulu_run_resume`

Clear a halt once whatever caused it is fixed, so nobody edits `.kukulu/state.json` by hand. A round-cap halt is not cleared here: it is lifted by [`kukulu_flight_options`](#kukulu_flight_options) with `resume: true`.

**Arguments:** `{ reason }`: what you fixed, a non-empty string.

**Does:** sets `state.halted` to `null` and deletes `state.haltStream` and `state.offer`, appends one feedback entry (`stage: "controller"`, `category: "resume"`, `source: "human"`; skipped when `policies.feedback` is false) naming the reason, and commits state and feedback together as `chore: run resumed`. If the commit fails, both files are put back exactly.

**Returns:** `{ resumed: true, previousHalt, commit }`.

**Refuses when** (in this order, before anything is written): `reason` is empty; the flight is not halted; the halt is a round-cap halt; the working tree is dirty apart from files untracked before the run started (the lines are listed); a stream worktree still exists (it is named); `docs/kukulu.json` exists and its `baseBranch` does not exist as a local branch (a halt before the plan has no config, so nothing is checked); or the halt came from merging a stream (`kukulu_stream_finish` records `state.haltStream`) and that stream's branch still exists unmerged into the build branch.

---

## `kukulu_flight_options`

Apply the operator's flight options to `docs/kukulu.json`. go-flight calls it when `/kukulu:go-flight` was given options such as "maximum review depth of 6 rounds", so the controller never hand-edits the config.

**Arguments:** `{ maxRounds?, maxRoundsHard?, resume? }`. The first two are positive integers, and at least one must be given; `resume` is a boolean. `maxRoundsHard` means: a review numbered above this that requests changes halts the flight; an approving review ends it. See [operations.md](./operations.md#configuration) for what each bounds.

**Does:** sets the given keys in `docs/kukulu.json`, leaving every other key as it was, and commits the file as `chore: flight options (maxRounds=6, maxRoundsHard=6)`. For each cap whose value changes it also appends `- <date>: <cap> set to <n> (was <old>) by the operator through kukulu_flight_options.` to `docs/PLAN.md`'s Decisions section (creating the section at the end when there is none; nothing is recorded without a PLAN.md) and commits PLAN.md with the config; this is the one server write to PLAN.md outside `kukulu_plan_commit`. Applying the same values twice commits nothing. A flight halted on a round cap stays halted unless `resume: true` is passed. Then, if the bound passed lifts the cap that fired (`maxRoundsHard >= the round`, or `maxRounds` above the non-converging count), the same commit also clears `halted` and `haltCap` in state, with the subject `chore: flight options (<k=v>, resume)`.

**Returns:** `{ before, after, commit }`, plus `resumed: true` after a resume. `before` and `after` are the effective bounds, defaults included.

**Refuses when:** neither key is given; a value is not a positive integer; `docs/kukulu.json` does not exist yet (before the plan stage); or, with `resume`, the flight is not halted, the halt is not a round-cap halt (a stream-merge or operator halt is never cleared this way), or the bound passed would not lift the cap that fired.

---

## `kukulu_cleanroom_record`

Put what the operator said, did or decided into the clean-room chain. It replaces the hand-kept intervention and denial-verdict files of earlier clean-room runs. For the flight controller only, on the operator's word: `/kukulu:go-flight` maps "record: <text>", "record intervention: <text>" and "record verdict: <text>" to it.

**Arguments:** `{ text, kind? }`. `kind` is `instruction` (the default), `intervention` (something done outside the pipeline: a file supplied, a fix made by hand, a tool installed) or `verdict` (a human classification of a denial). A verdict's text reads `#<seq>: prior-art attempt|false positive|offline test — <note>`, and `<seq>` must be a `denied` entry in the log.

**Does:** appends `{ kind: "human", stage: "controller", role: "operator", target: <text>, data: { kind } }` and commits the log as `chore: clean-room record`; a failed commit restores the log.

**Returns:** `{ recorded: true, seq, kind, commit }`.

**Refuses when:** the project has no clean-room flight past genesis; `text` is empty; `kind` is not one of the three; a verdict is malformed; or a verdict's seq is not a `denied` entry. It is not behind the gate, so an operator can record a verdict about the denial that halted the flight.

**Other human entries.** In clean-room mode `kukulu_flight_options`, `kukulu_run_resume` and `kukulu_pr_finalize({ resign: true })` each append a `human` entry (`data: { kind: "instruction", via: "<tool>" }`, `target` the call's arguments as JSON) in the commit they make, and the `UserPromptSubmit` hook appends one for every prompt typed into a session in the project.

---

## `kukulu_feedback_log`

Record one pipeline-friction entry: time lost to Kūkulu's own tooling rather than to the project it is building, such as a tool refusal, an ambiguous prompt, or a stall that needed a workaround. Any stage may call it, at the moment the friction happens rather than in end-of-stage prose, so the record survives a flight that halts, blocks, or is abandoned before it reaches `kukulu_summary_commit`.

**Arguments:** `{ stage, message, category? }`. `stage` is one of `plan` · `implement` · `review` · `summarize` · `controller`; `message` is one or two sentences; `category` is a short free-form label (e.g. `"tool-refusal"`, `"ambiguous-prompt"`, `"stall"`) and defaults to `"other"`.

**Does:** unless `policies.feedback` is `false`, appends one JSON line, `{ at, stage, round, category, message, source: "agent" }`, to `.kukulu/feedback.jsonl` (`at` is an ISO timestamp and `round` is filled in from `.kukulu/state.json`), and commits that file alone as `chore: pipeline friction (<stage>)`. Unlike every other write tool, it commits on every call instead of waiting for a later checkpoint. Friction is rare, so one small commit per entry adds little noise, and the file is never a *pending* uncommitted change by the time `kukulu_task_done` or `kukulu_run_finish` run their dirty-tree checks.

**Returns:** `{ logged: true, count, commit }` normally; `{ logged: false, reason: "disabled by policy" }` when `policies.feedback` is `false`. That case is never a refusal, so a model does not have to check whether logging is allowed before calling it.

**Refuses when:** `stage` is not one of the five legal values; `message` is missing or empty; `policies.feedback` is present but not a boolean.

Some events are logged automatically, without a model calling this tool: a `kukulu_run_halt`, a review round-cap halt, and a signing auto-fallback each fold a `source: "auto"` entry into the commit they are already making. See [operations.md](./operations.md#configuration) for `policies.feedback` and [architecture.md](./architecture.md) for the full list of what logs itself.

---

## `kukulu_review_submit`

Record a verdict. Call it exactly once per review. It is all-or-nothing: if its commit fails, every file it wrote is restored, nothing stays staged, and calling it again is safe.

**Arguments:**

```jsonc
{
  "verdict": "APPROVED" | "CHANGES REQUESTED",
  "tasks": [                       // CHANGES REQUESTED only
    {
      "title": "…",                // required
      "goal": "…",                 // required
      "files": ["src/a.ts"],       // required, non-empty
      "tests": "…",                // required — the test that would have caught this
      "constraints": "…",
      "outOfScope": "…",
      "verification": "…",
      "dependsOn": ["R1-01"],
      "source": "review"          // required: "review", "mutation" or "blocked"
    }
  ],
  "unblock": [                     // CHANGES REQUESTED only
    { "id": "P2-04", "reason": "the API does exist; see SPEC §6" }
  ],
  "survivorsReviewed": true        // optional boolean; see the survivor refusal below
}
```

`unblock` also accepts bare id strings, which get a default reason.

**Surviving mutants.** `kukulu_mutate` counts, in `state.review`, the mutants that survived the review in progress. When `CHANGES REQUESTED` is submitted for a review at or below `review.mutationFixRounds`, that count is above zero and no task has `source: "mutation"`, the call is refused before any write: `<n> mutant(s) survived in this review and no fix task has source "mutation". A task written because a mutant survived has source "mutation", whatever else you also found by reading. Correct the sources and resubmit; if none of your tasks comes from a survivor, resubmit with survivorsReviewed: true`. `survivorsReviewed` must be a boolean (`survivorsReviewed must be a boolean` otherwise) and is ignored in every other case; the server never relabels a source. A submission with either verdict removes `state.review`, in the commit it already makes.

**Does, for `APPROVED`:** records the verdict, appends an entry to `state.rounds` (with `sources: { review: 0, mutation: 0, blocked: 0 }`), commits `REVIEW.md` as `review: round N approved`, and pushes the branch per `policies.push`.

**Does, for `CHANGES REQUESTED`:** assigns `R<N>-<nn>` ids, appends `## Review fixes (round N)` to `PLAN.md` in task format, appends the checkbox lines to `PROGRESS.md` above `## Log`, resets unblocked tasks to `[ ]` with their reasons logged, along with every task skipped because of them (transitively, each logged with its cause), bumps the round, appends an entry to `state.rounds` (its `sources` counts the fix tasks by `source`), commits everything as `review: round N`, and pushes the branch per `policies.push`. It halts (writes a `halted` reason into `.kukulu/state.json`, which stops the next flight) when a review that requests changes is numbered above `maxRoundsHard`, or when the count of non-converging rounds so far reaches `maxRounds`. [architecture.md](./architecture.md#review-rounds) defines "non-converging".

**Returns:** `{ verdict, round, fixRounds, commit, push }` for an approval; `{ verdict, round, fixTasks, unblocked, reopenedDependents, commit, halted, counts, push }` for changes. `round` is always the number this review was stamped with (`N`), never the count of fix rounds; for an approval, `fixRounds` is that count. `push` is the same shape `kukulu_run_finish` returns. `counts` describes `PROGRESS.md` as this call left it, including the fix tasks it just queued. Either shape also carries `recoveredMutation` (a path) when the call first had to restore a file a crashed [`kukulu_mutate`](#kukulu_mutate) left edited.

**Refuses when:** the verdict is neither legal value; `REVIEW.md` does not exist; no implementation handoff has been recorded for this round; `REVIEW.md`'s `Round:` line is missing or does not equal `reviewRound`; an approval carries fix tasks or unblocks; changes are requested with neither; a fix task is missing `title`, `goal`, `files` or `tests`, or its `source` is not `review`, `mutation` or `blocked`; the round is past `review.mutationFixRounds` and a fix task has `source: "mutation"` (a surviving mutant is a note in `REVIEW.md` by then); a fix task's `dependsOn` names something that is neither an existing task nor one of this submission's own ids; or an unblock names a task that does not exist or is not blocked or skipped.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_review_submit`) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_summary_commit`

**Arguments:** `content` (optional string): the full text of `docs/SUMMARY.md`. This is the preferred form: the tool writes the file itself (adding a final newline), so the summarizer never needs `Write`. It must be non-empty and under 1 MiB. Without it the tool commits the file already on disk, as in 0.4.0.

**Does:** marks the flight complete, commits `docs/SUMMARY.md` as `chore: build summary`, and pushes the branch per `policies.push`.

**Returns:** `{ commit, branch, base, head, reviews, fixRounds, push, pr, archive }`. `archive` is `policies.archive`, so the summarizer reads the policy from the result: when it is true, call [`kukulu_flight_archive`](#kukulu_flight_archive) next. `reviews` is how many reviews the flight took and `fixRounds` how many fix rounds came between them; after an approval, reviews = fixRounds + 1. `pr` is the branch's pull request from `gh pr view`, as `{ url, state, draft, base }`, with `expectedBase` added when it does not target `baseBranch`. Otherwise it is `"none"`, `"skipped: policy"` or `"unknown: <why>"` (`gh` missing or failing). This is never a refusal.

**Refuses when:** the recorded verdict is not `APPROVED` (before anything is written); `content` is not a string, is empty after trimming, or is 1 MiB or more; or `content` is absent and `SUMMARY.md` does not exist.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_summary_commit`) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_similarity`

Score how close the built code is to the prior art the operator named, inside the server. The agents never receive prior-art text through this tool, only numbers, and the scorer is refused while an implementer run is armed, so no implement-stage call can trigger a read of the comparison corpus. For the summarizer, after `kukulu_summary_commit`, when `cleanroom.similarity` is configured.

**Arguments:** none.

**Does:** reads every file of every pair side (recursively, skipping `.git` and `node_modules`; `subject` is the `subject` list, `~` the home directory, a relative path the project), maps extensions through `languages` and counts unmapped or binary files as skipped, scores each pair with the lexical metrics (`ngram_jaccard@n` and `ngram_containment@n` for each `n`, `ident_jaccard`, `ident_match_rate_left`, `comment_jaccard`), positions each test pair between the negative and the positive control of its own `group` (a pair without one is in `default`) per metric, and computes the verdict. It writes `.kukulu/cleanroom/similarity.json` (`{ config, files: [{ pair, side, path, sha256, bytes, language }], rows, verdict, limits, at }`) and `docs/SIMILARITY.md` (the statement, one `- group <g>: negative <id>, positive <id>` line per group, one line per metric, the verdict, the raw scores, the limits; no timestamp, so the same inputs give the same bytes), and commits both as `chore: similarity scored`. In clean-room mode it first appends a `score` entry (`data: { reads, sha256 }`: the number of files read and the SHA-256 of `similarity.json`) and a checkpoint (event `kukulu_similarity`), and commits the log with them. `kukulu_flight_archive` moves `docs/SIMILARITY.md` and `similarity.json` with the other artifacts.

**Returns:** `{ verdict, rows, files, skipped, limits, commit }`. `files` counts the distinct files read and `skipped` the distinct files left unread; `similarity.json` lists a file once for every pair side it appears in. A row is `{ pair, group, role, metric, score, c, band }` (`group` is `default` for a pair that names none; the raw-scores table of `SIMILARITY.md` gains a `group` column only when a pair named one); `c` and `band` are `null` for the controls.

**Refuses when** (in this order, before any write): `cleanroom.similarity` is absent; the implement lock exists; the flight is not reviewed `APPROVED`; a pair directory is missing or empty, or no file in it has a mapped extension; a group lacks its one negative, its one positive or a test pair (`cleanroom.similarity.pairs group "<g>" needs exactly one pair with role "negative" (found <n>)`, likewise `positive` and `at least one pair with role "test"`; the config loader refuses these before any run); `identExclusions` names a file that does not exist; or, in clean-room mode, the gate fails. The positive pair's `control` adds two refusals, both before any file is read: `the positive pair's control bundle <dir> does not verify as a positive control: <first reason>` (the bundle's `verify.mjs <dir> --expect control-positive --json` must exit 0 with `ok` true; behind the sandbox the plugin's own `scripts/verify-attestation.mjs` runs instead, with the same arguments) and `the positive pair's left side <dir> is at <sha>, but the control bundle was made at <sha>; check out the control flight's result there` (`git rev-parse HEAD` of the left side, or of the project for `subject`, must equal the bundle's `repo.head`). A verified control is recorded on that pair in `similarity.json`'s `config.pairs` as `control: { manifest, head, fingerprint }`: the SHA-256 of `manifest.json`, the commit and the signer's fingerprint.

---

## `kukulu_attest`

Write the signed attestation bundle for a finished clean-room flight, check it with the verifier that ships inside it, and commit it only if that passes. For the summarizer, after `kukulu_summary_commit` (and after `kukulu_similarity`, so the score is in the bundle) and before `kukulu_flight_archive`.

**Arguments:** `{ evidence? }`. `evidence` is an array of repo-relative paths of extra files (conformance results, fuzz logs). Each must be a tracked regular file inside the repository, with no `..` segment, no `~` and not under `docs/attestation/`.

**Does:** writes `docs/attestation/` with `manifest.json`, `manifest.sig`, `log.jsonl` (the whole chain as it stands), `policy.json` (the current policy), `similarity.json` when `kukulu_similarity` ran, `SUMMARY.md`, `REVIEW.md`, `PROGRESS.md`, `kukulu.json`, `state.json`, `commits.txt`, `evidence/<path>` for every evidence file, `publisher.pub` and `verify.mjs`, a byte copy of `scripts/verify-attestation.mjs`. `commits.txt` has one line per commit in `<base>..HEAD`: the sha, the `%G?` signature code, the subject, the `Kukulu-Stage` trailer and the `Kukulu-Task` trailer, separated by the unit separator (U+001F); the trailers of a commit that has several are joined with a comma. The manifest is signed with the checkpoint key (an Ed25519 signature, in base64, over `manifest.json`'s exact bytes). It records the plugin hashes (`guardHash`, `loggerHash`, `hooksHash`, `cleanroomHash`) and `verifierHash`, the base and head, `enforcement` (the level, and under `container+proxy` the boundary and an egress summary), `packages` (every tracked lockfile's packages, each marked outside the claim), the genesis entry, `roles` (each role's model, runner, endpoint, locality, identity and family from genesis, plus the `reported` models and `usage` token sums recounted from the log's `usage` entries, with `assurance: "configuration"` (`"egress"` under `container+proxy`), or `null` for a flight that began on 0.7.x), the policy hashes seen in the checkpoints, the chain's first and tip hashes, every checkpoint with whether it verifies, the denials with the operator's verdicts, the calls by tool and stage, the human entries, a guard self-test run now, the coverage gaps with `coverage.knownLimits` (the list for the enforcement level) and `coverage.idleGapHours`, the similarity hash, and every file but `manifest.json`, `manifest.sig` and `verify.mjs` with its SHA-256 and size. It then runs `node docs/attestation/verify.mjs docs/attestation --key <fingerprint> --expect <the genesis's mode> --json`, so a control-positive flight's bundle passes its own check. Behind the sandbox it runs the plugin's own `scripts/verify-attestation.mjs` with the same arguments instead, because the bundle directory is one the box could write. Only when that passes does it append an `attest` entry (`data: { manifest: <sha256 of manifest.json> }`) and a checkpoint (event `kukulu_attest`) to the log and commit `docs/attestation/` and the log as `chore: attestation bundle`. The bundle's `log.jsonl` therefore ends before those two entries. The push follows `policies.push`. A second call replaces the bundle.

The manifest's per-role usage counts an agent that stopped more than once by its last stop, and says so in `usageRule: "last-stop"` right after `roles`; the verifier recounts with the rule the manifest names.

**Returns:** `{ dir, files, manifest, fingerprint, commit, verify, push }`. `files` lists every file in the bundle, `manifest` is the SHA-256 of `manifest.json`, `verify` is the verifier's own `--json` result (`{ ok, reasons, notes, checks }`), and `push` is `pushed`, `skipped: policy`, `skipped: no origin remote` or `failed: <first line>`.

**Refuses when** (in this order, before any write): the flight is not in clean-room mode; the summary is not committed; `evidence` is not an array of strings, or a path in it is absolute, has `..`, is missing, is untracked, resolves outside the repository or lies inside `docs/attestation/`; the working tree is dirty (apart from `preexistingUntracked` and the log); `SUMMARY.md`, `REVIEW.md`, `PROGRESS.md`, `kukulu.json` or `state.json` is missing; there is no merge base with `baseBranch`; the gate fails; the log does not verify; the guard self-test fails. A bundle the verifier rejects is removed and the call refused with the verifier's reasons, leaving the log with the gate's entry and nothing else new. A failed commit puts every file back.

**Clean-room mode.** The call is the only way a bundle is made; general mode refuses it.

---

## `kukulu_flight_archive`

Archive a summarized flight so the repository can run its next one.

**Arguments:** `{ slug? }`, lowercase letters, digits and `-`, at most 40 characters. It defaults to the `flight` key in `docs/kukulu.json`; with neither, the tool refuses.

**Does:** moves `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/REVIEW.md`, `docs/SUMMARY.md`, `docs/METRICS.json`, `docs/SIMILARITY.md`, `docs/kukulu.json`, `.kukulu/state.json` and `.kukulu/feedback.jsonl` (each one that exists) into `docs/flights/<slug>/` (`git mv` for a tracked file, a plain rename for an untracked one), moves `docs/attestation/` (when `kukulu_attest` made a bundle) to `docs/flights/<slug>/attestation/` with its layout kept, copies `docs/SPEC.md` there (the live spec stays), writes a fresh `.kukulu/state.json` that records `archived: { slug, dir, at }` and carries `signingOverride` over, commits everything as `chore: archive flight <slug>`, and pushes the branch per the push policy. If the commit fails, every file is put back and the empty archive directory removed.

After it, `kukulu_next` reports `done` until `docs/SPEC.md` is edited, then `plan`.

**Returns:** `{ slug, dir, moved, copied, commit, push }`. `moved` ends with `docs/attestation` when a bundle moved.

**Refuses when** (in this order, before anything moves): there is no slug; the slug is malformed; the flight is not summarized; the implement lock is armed; the working tree is dirty (apart from files that were untracked before the run started); or `docs/flights/<slug>/` already exists.

**Clean-room mode.** After genesis, this tool appends a signed `checkpoint` entry (event `kukulu_flight_archive`, written before the log (and `similarity.json`, when present) moves into `docs/flights/<slug>/cleanroom/`, so the next flight's genesis is entry 1) to `.kukulu/cleanroom/log.jsonl` before its final commit and commits the log with its own files; a failed commit restores the log byte for byte. General mode writes none. Uncommitted appends to the log never count as a dirty tree, because the hooks write to it after every tool call.

---

## `kukulu_pr_finalize`

End a flight: mark its draft pull request ready and, unless the flight is breaking, ask GitHub to merge it once its checks pass. Kūkulu never merges a pull request itself; the only `gh pr merge` it ever runs carries `--auto`.

**Arguments:** `{ breaking, resign? }`, booleans. `breaking` is required on the first call unless `CHANGELOG.md` decides it (see below); later calls reuse the remembered `state.breaking`. `resign` is human-initiated only: no agent passes it on its own (see below).

**Refuses a merged or closed pull request.** With `policies.pr` `"draft"`, an `origin` and `gh` on `PATH`, after the merge-base check and before any write or push, it asks `gh pr view --json url,state` once; when the branch's pull request is `MERGED` or `CLOSED` it refuses with `the pull request for <branch> is <merged|closed>, so it is not this flight's. Call kukulu_run_finish to open a new draft, or push the branch under a new name`. With an open pull request, none, or a `gh` failure it continues as before.

**Refuses when** (before anything is written): the summary is not committed (`state.summarized`, or, after an archive, the archived `state.json`); `breaking` is not a boolean or was never given; or there is no merge base with `baseBranch`. After an archive it reads `docs/flights/<slug>/kukulu.json` for the config.

**`resign: true`** is for an operator who has unlocked the signing agent after an awaiting-signing result. After the preconditions and before the signed check it: refuses a dirty tree (apart from files untracked before the run) or being on `baseBranch`; unsets the local `commit.gpgsign` override a fallback left behind, then proves signing with the `required` probe (on failure the override goes back and the probe's refusal is returned); runs `git rebase -f --rebase-merges --gpg-sign <merge-base>` (no prompts, bounded by `commandTimeoutMs`; on failure it aborts the rebase, restores the override and refuses with git's first lines); re-runs the signed check and refuses, naming the count and oldest sha, if anything is still unsigned (the rewritten branch is left as it is); force-pushes with `--force-with-lease` per the push policy, reported as `resignPush`; clears `awaitingSigning` and `signingOverride`, records `signing: "on"`, and carries on into the all-signed path below. The result has `resigned: true`.

**Breaking verdict.** When `CHANGELOG.md` exists and has an entry (the first line matching `/^## \[?(v?\d+\.\d+|Unreleased)/i`: `## [0.1.0]`, `## 0.1.0`, `## v0.1.0`, `## [Unreleased]` or `## Unreleased`), the verdict is whether that entry, up to the next level-two heading, has a `### Breaking changes` heading, and `breaking` is optional. A `breaking` that disagrees refuses before anything is written: `breaking: <value> disagrees with CHANGELOG.md's newest entry (<heading>), which <has|has no> a "### Breaking changes" section; the CHANGELOG decides. Call kukulu_pr_finalize again without breaking, and record the disagreement in SUMMARY.md's Breaking call as a note.` Without a CHANGELOG file `breaking` is required on the first call (`breaking is required on the first call: pass true or false`) and remembered after. With a `CHANGELOG.md` that has no entry heading it can read, and no `breaking` given or remembered, it refuses with `CHANGELOG.md has no entry heading kukulu_pr_finalize can read (## [x.y.z] or ## x.y.z), so it cannot decide whether this flight is breaking. Call kukulu_pr_finalize again with breaking: true or false, from SUMMARY.md's Breaking call`; the caller's `breaking` is then used. Every result carries `breakingSource`, `"changelog"` or `"caller"`.

**Signatures expected.** Finalize holds the PR for signatures only under `policies.signing: "required"`, or `"auto"` when `state.signing` (the archived state's, after `kukulu_flight_archive`) is not `"none"` and does not start with `off (sandbox:`. Otherwise the signed check still runs and its counts are reported, no `awaitingSigning` is recorded, the pull request proceeds per `policies.finalize`, and the result carries `signatures: "not required: policies.signing is off"` `"not required: signing is not configured"` or, for the sandbox record, `"not required: commits made inside the sandbox are unsigned; the signed checkpoints vouch for them"`; when expected, `signatures` is `"required"`, on the awaiting result too.

**Signed check.** It runs `git log --format='%H %G?' <merge-base>..HEAD`. A commit whose `%G?` is `N` (none) or `B` (bad) is unsigned; anything else, `E` (the signature cannot be checked here) included, is signed. It judges the commits themselves, never `state.signing`.

**Any unsigned commit.** The pull request stays a draft. It records `state.awaitingSigning = { unsigned, first, since }` (`since` is kept across calls), logs one `signing` feedback entry the first time, appends an `## Awaiting signing` section with the steps to the flight's `SUMMARY.md` (once), commits as `chore: awaiting signing`, and pushes per policy. `kukulu_next` then reports `done` with the reason `awaiting signing: …`. Returns `{ signed, unsigned, ready: false, merge: "skipped: awaiting signing", signatures, breaking, awaitingSigning, resigned: false, push, pr, next }`; `next` is the instruction to unlock the signing agent and finalize again.

**Flight metrics.** When the flight's `policies.metrics` is true, finalize builds the metrics object and commits it alone as `chore: flight metrics` before its first push, so the file reaches the pull request: `docs/flights/<slug>/METRICS.json` when the flight is the archived one, else `docs/METRICS.json`. With `resign: true` it is committed after the signing probe and the dirty-tree refusal and before the rebase, so the rebase signs it; otherwise it follows the `chore: finalize flight` commit (so a manual re-sign has already cleared the override) or leads the awaiting-signing path. Every call that reaches this point rewrites the file once, because the open summarize span moves `wall.endedAt`. The summarizer has not stopped when this runs, so `roles.summarizer.usage` is `null` and `totals.missing` names it. A failure to build, write or commit never changes the outcome: the result carries `metricsNote: "METRICS.json was not written: <why>"`, and no feedback entry is written, because after an archive `.kukulu/feedback.jsonl` belongs to the next flight.

**Merge subject.** For `policies.mergeMethod` `merge` or `squash` the auto-merge is requested with `--subject "<title> (#<number>)"`, both read from the pull request with `gh pr view --json title,number`; `rebase` makes no merge commit and gets none.

**All signed.** It records `breaking`, clears `awaitingSigning`, unsets the local `commit.gpgsign` and records `signing: "on"` if signing was switched off for the run, commits `chore: finalize flight` (taking the unsigned path if that commit itself came out unsigned), pushes, and then, when `policies.pr` is `draft` and the pull request exists, follows `policies.finalize` (default `"ready"`): `"ready"` runs only `gh pr ready`; `"auto"` runs `gh pr ready` and then `gh pr merge --auto --<policies.mergeMethod>` unless the flight is breaking; `"draft"` changes nothing. Returns `{ signed, unsigned, ready, merge, signatures, breaking, awaitingSigning: null, resigned: false, push, pr }` (`unsigned` is 0 unless signatures are not required). `ready` is true when the pull request ends up not a draft. `merge` is `"enabled"` (or `"enabled (default subject: <why>)"` when the PR's title could not be read and the merge commit keeps GitHub's default subject), `"skipped: breaking"`, `"skipped: policy"`, `"skipped: no pull request"`, or `"unavailable: <gh's first stderr line>; set policies.finalize to \"ready\" to stop asking"` (the pull request is left ready).

---

## `kukulu_release`

Release the flight that `origin/<base>` says was archived last, after a human has merged its pull request: tag the merge commit, push the tag, and create a GitHub release from the CHANGELOG entry. It fetches origin and reads the merged flight from `origin/<base>`, so it needs no checkout and works from any branch. For the flight controller, on the operator's request only.

**Arguments:** `publish?` (boolean, default `false`): create the release published instead of as a draft.

**Refuses when** (in this order, before the tag): `publish` is not a boolean; `git fetch origin` fails (`git fetch origin failed: <first line>; kukulu_release reads the merged flight from origin/<base>, so it needs the remote`); `origin/<base>:.kukulu/state.json` names no archived flight (`origin/<base> has no archived flight; merge the flight's pull request (it carries the archive) and call kukulu_release again`); the archived `PROGRESS.md` on `origin/<base>` has no `Branch:`; `gh pr view <branch> --json state,mergeCommit,number,url` (every `gh` call is bounded to 30 s, and a `gh` failure refuses with its first line) does not say `MERGED` (`the flight's PR (<url>) is <state>; kukulu_release runs after a human merges it`); `CHANGELOG.md` at the merge commit has no numbered newest entry (`CHANGELOG.md at <sha7> (the merge of flight <slug>'s PR #<n>) has no numbered entry; add ## [x.y.z] before releasing`); or the tag `v<x.y.z>` already exists locally or on origin (`the tag v<x.y.z> already exists (at <sha>); bump CHANGELOG.md's newest entry before releasing`), unless it points at the merge commit and `gh release view` finds no release, when the tag steps are skipped and only the release is created. A dirty tree or a checkout of another branch no longer refuses.

**Does:** `git tag -s|-a v<x.y.z> -m v<x.y.z> <sha>` (`-s` when `tag.gpgsign` is `true` or the archived flight's signing on `origin/<base>` was `"on"`; a failure refuses with git's first line and leaves no tag), `git push origin refs/tags/v<x.y.z>` (a failure deletes the local tag and refuses), and `gh release create v<x.y.z> --verify-tag --title v<x.y.z> --notes-file <file>` with `--draft` unless `publish` is true. The notes are the entry's body, a blank line, and `See [CHANGELOG.md](<repository URL>/blob/v<x.y.z>/CHANGELOG.md) for the full list.` A `gh release create` that fails after the push throws `the tag v<x.y.z> was pushed; create the release by hand with gh release create v<x.y.z> --verify-tag, or call kukulu_release again` with `gh`'s first line appended; a repeated call then creates only the missing release. Last, it fast-forwards the local base (`git merge --ff-only origin/<base>`) only when the base is checked out and has no tracked changes. It never merges anything.

**Returns:** `{ tag, sha, release, draft, flight, localState, fastForward }`: the tag, the merge commit, the URL `gh` printed and whether the release is a draft; `flight` is `{ slug, dir, from }` (`from` is `origin/<base>`); `localState` is `"current"` or `stale: local <base> names <old slug>; origin/<base> names <slug>` (`no archived flight` when the local state has none), judged before the fast-forward; `fastForward` is `"done"`, `"up to date"`, `"skipped: <base> is not checked out"`, `"skipped: the tree has tracked changes"` or `"failed: <first line>"`, and a failure never undoes the release.

---

## `kukulu_agents_sync`

The fifth identical call in a row of this tool and `kukulu_config_show` (the same tool and arguments, no other tool call between) is refused, and with a plan on disk it halts the flight; see [operations.md](./operations.md#halts).

Generate `.claude/agents/kukulu-<role>.md` for each of the four roles from the merged routing config. `/kukulu:go-flight` calls it once, before its loop; see [routing.md](./routing.md) for the full precedence.

A role on a runner with an `effort` key gets that level as the file's `effort:` line. For a role whose runner is a configured one (neither the built-in `anthropic` runner nor no runner), the file's `model` is the role's served id; for every other role it is the model string as resolved. `kukulu_next`'s `model`, the routing table's `model` column and the genesis `roles` keep the model string.

**Arguments:** none.

**Does:**

1. Resolves the routing config (plugin defaults < global file < profile < `docs/kukulu.json` `roles`), per role, per key.
2. Renders each role's agent file and writes it only when the rendered text differs from what is already on disk. The frontmatter is copied from the plugin's own `agents/<role>.md` (`description`, `tools`, `skills`, `color`), plus the resolved `model`, `effort` (only when the model is a known Anthropic alias or a `claude-*` id) and `permissionMode`.
3. Ensures the MCP allow rule (`{ "permissions": { "allow": ["mcp__plugin_kukulu_kukulu"] } }`) is covered by either `.claude/settings.json` or `.claude/settings.local.json`: read-merge-write on the local file, preserving every other key and allow entry, creating the file only if neither already covers it. A `settings.local.json` that exists but fails to parse is never overwritten. See [operations.md](./operations.md#running-a-flight) for why this rule matters.
4. In `.claude/settings.local.json`, with the same read-merge-write, ensures in `permissions.allow` the rule `Read(/<plugin root>/**)` (the plugin root is an absolute path, so the rule reads `Read(//…/**)`, Claude Code's form for one, and an agent may read its own skill file) and every rule of the resolved `permissions.allow` of the global config, and sets `permissions.defaultMode` to the resolved `permissions.mode` when one is configured and the file has no `defaultMode` or has one this tool wrote. What it writes is recorded in `.claude/kukulu-permissions.json` (`{ "allow": [...], "defaultMode": "<mode>" | null }`); on a later sync a recorded rule the config no longer produces is removed, a recorded `defaultMode` is removed when no mode is configured and the file still holds it, and an entry or a `defaultMode` the record does not hold, or a `defaultMode` the operator changed, is left alone. The config is resolved and validated first, so a sync that refuses writes nothing; the tool never writes `auto`, `bypassPermissions` or a rule allowing every Bash command. A settings file that is not valid JSON is never overwritten (`permissions` says `failed:` and `settings` is `null`). A session reads a settings file at its start where the harness does not reload it, so a change may need the next session.
5. In a git repository, ensures `.claude/agents/kukulu-*.md`, `.claude/settings.local.json` and `.claude/kukulu-permissions.json` are present in `.git/info/exclude`, not `.gitignore`: both describe one person's machine, not the project, and this way needs no commit. Outside a git repository, this step is skipped, not an error.

**Returns:** `{ dir, globalConfig, globalConfigPath, profile, profileSource, projectOverride, permissionMode, roles, effortDropped, changed, unchanged, permissions, settings, restartRequired, exclude, session, table }`.

- `roles`: `{ <role>: { agent, model, effort, runner, endpoint, locality, activate, served, activateTimeoutMs, source: { model, effort, runner } } }` for all four roles (`served` and `activateTimeoutMs` are `null` for the built-in runner and for no runner); `source.model` and `source.effort` are `default` | `global` | `profile:<name>` | `project`, and `source.runner` is `builtin` | `global` | `none` (see [routing.md](./routing.md#runners))
- `effortDropped`: `{ <role>: <effort> }` for any role whose configured effort was dropped because its model is not an Anthropic one
- `changed` / `unchanged`: role names written this call / left alone because their rendered content was already correct
- `permissions`: `"added"` | `"present"` | `"failed: <why>"`, from the MCP allow rule step above
- `settings`: `{ allowAdded, allowRemoved, defaultMode, env }`, the permission rules this call added and removed, `defaultMode` as the mode when this call wrote it, `"removed"` when it removed it and `"unchanged"` otherwise, and `env` (below); `null` when `.claude/settings.local.json` is not valid JSON; `env` is `"added"` when this call put `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` into the file's `env` (and recorded it in `.claude/kukulu-permissions.json`), `"present"` when the key already holds `"0"` and `"kept: <value>"` for any other value, which is the operator's and is never changed (nothing removes the key)
- `restartRequired`: true only when this call populated the `.claude/agents` directory for the *first* time in this project and at least one changed role's model is not one the `Agent` tool can name directly. Claude Code hot-reloads a change to an already-populated agents directory within seconds, so every other case, including every later routing edit, needs no restart; `kukulu_next` falls back to the plugin's own agent with the resolved model in the meantime. See [routing.md](./routing.md).
- `exclude`: `"added"` | `"present"` | `"skipped: not a git repository"`
- `table`: the same information as a ready-to-print Markdown table, `| role | agent | model | runner | served | activate | effort | source |`, with `–` as the runner of a model no runner matches, and as `served` and `activate` for the built-in runner and for no runner

`/kukulu:go-flight` checks `restartRequired` and stops with a fixed message rather than spawning a stage against a model it cannot reach; see [operations.md](./operations.md#routing).

**Refuses when:** the merged routing config is malformed: an unknown role or role key, an invalid `effort` or `permissionMode` value, an unknown top-level key in the global file, or a `KUKULU_PROFILE` (or the global file's own `"profile"` key) naming a profile that does not exist. Nothing is written on a refusal.

---

## `kukulu_config_show`

The fifth identical call in a row of this tool and `kukulu_agents_sync` (the same tool and arguments, no other tool call between) is refused, and with a plan on disk it halts the flight; see [operations.md](./operations.md#halts).

The merged routing config, read-only, with the source of every value.

**Arguments:** none.

**Returns:** `{ globalConfig, globalConfigPath, profile, profileSource, projectOverride, permissionMode, permissionModeSource, roles, runners, effortDropped, agentsGenerated, agentsStale, permissionRule, archive, policies, policySources, table }`. `policies` is the resolved policy block with every key, layered default < global file < active profile < project, and `policySources` says which layer won each key (`default`, `global`, `profile:<name>` or `project`); `archive` stays beside it. `roles[role]` has `runner`, `endpoint`, `locality`, `activate`, `served`, `activateTimeoutMs` and `source.runner` as in `kukulu_agents_sync`, and `runners` is the validated `runners` map of the global file (`{}` when absent). `archive` is the resolved `policies.archive` (default `true`).

A role on a runner that has an `effort` key reports that level as its `effort` with source `runner`, and its own configured effort stays in `effortDropped`. Each role's `activate` is `none`, `warm` or `shape` (a runner's `activate` of `"shape"` warms the model exactly as `"warm"` does), also in the `table`.

`policies` includes `holdUnclassified` (default `false`). `permissions` is the resolved `{ mode, allow, source: { mode, allow } }` of the global file's `permissions` block and the active profile's (`mode` is `null` and `allow` empty when neither sets one; each source is `default`, `global` or `profile:<name>`). A bad block is refused by every tool that resolves the routing config. `session` is `{ baseUrl, aliases: { sonnet, opus, haiku }, model, headlessCeiling, notes }` (`headlessCeiling` is the value of `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` in the server's environment, or `null`; when it is not `0`, `notes` ends with a note that a headless session is stopped ten minutes after the controller's last turn and that the variable is now in `.claude/settings.local.json` for the next session), read from the server's own environment: `baseUrl` is the host (and port) of `ANTHROPIC_BASE_URL`, `aliases` the three `ANTHROPIC_DEFAULT_<ALIAS>_MODEL` variables, `model` `ANTHROPIC_MODEL`, each `null` when unset; no token variable is read. `notes` holds one line for each that applies: unmapped aliases behind a base URL that is not `api.anthropic.com`, a role routed to the `anthropic` runner behind such a base URL, and a reviewer on the implementer's model. It never refuses or halts, and is `null` when `KUKULU_SANDBOX` is set (the server then cannot see the harness's environment). `kukulu_agents_sync` returns the same `session`.

`agentsGenerated` is the same field `kukulu_status` returns. `agentsStale` lists roles whose generated file exists but no longer matches what `kukulu_agents_sync` would write for the current config. `permissionRule` is `"present"` when either settings file already covers the MCP allow rule, else `"missing"`. This tool writes nothing, so both are reported, not fixed; only `kukulu_agents_sync` writes.

**Refuses when:** the same conditions as `kukulu_agents_sync`, with the same messages.

---

## `kukulu_metrics`

The flight's metrics object, computed now from what is on disk. It writes nothing and makes no commit.

`tree.commits` counts the commit that carries a committed `METRICS.json`; this read-only call, which commits nothing, reports the count as it is. Every cost in it is an estimate at API list prices from logged token usage, and `rates.asOf` carries the date of its rate table. `usage.unread` counts the usage entries that could not be read, by reason (`unparsed`, `error`, `invalid`, `unattributed`), so a total that is a floor can be told from one that is not. A role agent that stopped more than once is counted by its last stop in both modes (the same rule the attestation bundle's `usageRule` names), and `usage.superseded` says how many records a later stop replaced.

**Arguments:** none.

**Returns:** the object of [metrics.md](./metrics.md#metricsjson): `v`, `plugin`, `flight`, `spec`, `harness`, `usage`, `rates`, `mode`, `enforcement`, `outcome`, `wall`, `rounds`, `roles`, `totals`, `tasks`, `friction` and `tree`. Each field is documented there with its source. Each role's time is split into `activeSeconds` (model wait), `toolSeconds`, `longestToolSeconds`, `stageSeconds` and `otherSeconds`. A field the flight has no input for is `null`, never 0, and a role with no usage record is listed in `totals.missing`. In general mode the usage records are read from `.kukulu/metrics/usage.jsonl` (a line that does not parse is skipped). After `kukulu_flight_archive`, with no new flight started (no `docs/kukulu.json` and an empty live timeline), the state, config, feedback, task counts and spec are read from the archived flight's directory and the usage records from the live `.kukulu/metrics/`; once the next flight's first stage has started, the live flight is read again.

**Refuses when:** `kukulu_status` refuses (a `PROGRESS.md` with no `## Tasks` section, a `kukulu.json` that is not valid JSON, or a malformed routing config), with the same messages.

---

## Calling the server directly

It speaks newline-delimited JSON-RPC 2.0 on stdin/stdout, so it can be driven from a shell for debugging:

```bash
KUKULU_PROJECT_DIR=/path/to/project node mcp/server.mjs <<'EOF'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{}}}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"kukulu_status","arguments":{}}}
EOF
```

`test/harness.mjs` wraps the same transport, and every suite talks to the server through it.
