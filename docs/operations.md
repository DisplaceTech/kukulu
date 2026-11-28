# Operations

How to run a flight, resume one, and unstick one. Everything Kūkulu knows is on disk and committed, so there is no hidden state: when something looks wrong, `kukulu_status` shows all of it.

## Running a flight

```bash
cd myproject
claude
> /kukulu:go-flight
```

When a role runs on a runner with `activate: "warm"`, `kukulu_next` returns only after the runner answers its one-token request, which can take as long as the model's load, and the controller prints `runner <name>: <served> ready in <seconds> s` (with `(reports <id>)` when the runner answered as another model).

The controller is model-invocable, so asking for it by name also works; the slash command is the documented shortcut. It prints the stage it is entering, delegates, and repeats. Each stage is one `Agent` call that either blocks until the stage finishes or returns at once and delivers its result later as a completion notification. The controller treats both the same way and never polls in between. When it stops, it prints the final stage, the number of reviews and fix rounds, the branch, and the path to `docs/SUMMARY.md` if one exists.

### Flight options

Text after the command is the flight's options:

```text
> /kukulu:go-flight max review rounds 6
```

The review-loop bounds are the only options. "max review rounds N" (or "maximum review depth of N rounds", or any phrasing that plainly asks for at most N reviews) sets both `maxRounds` and `maxRoundsHard` to N. The controller applies the options with `kukulu_flight_options` as soon as `docs/kukulu.json` exists, that is, right after the plan stage. The tool commits them as `chore: flight options (…)`. The controller prints anything it cannot map as `ignored flight option: …` and carries on without asking.

### First flight in a project

On a project's first flight, every stage runs on the plugin's own `kukulu:<role>` agent, with the routed model passed as an alias. The generated `kukulu-<role>` agents land in a `.claude/agents` directory this session created, and Claude Code loads a new agents directory only in the next session. `kukulu_next` names the plugin agent outright, so this is quiet. One difference matters: plugin agents ignore `permissionMode`, so the first flight's stages run under your session's own permission mode. Start the session in `acceptEdits` mode, or a stage may be refused the `Write` tool and fall back to writing files with a shell heredoc. From the second flight on, the generated agents carry the routed `effort` and `permissionMode` themselves.

An implementer that hits a permission prompt sits there until the guard's cap trips, hours later, having done nothing. The generated `kukulu-<role>` agents carry `permissionMode: acceptEdits`, which covers file edits. What Claude Code's documentation says of a subagent's `permissionMode` (read 2026-11-27, [sub-agents](https://code.claude.com/docs/en/sub-agents), not tried here): in a session in `acceptEdits`, `auto` or `bypassPermissions` the session's mode applies and the agent file's is ignored.

MCP tool calls need one allow rule, since a subagent's permission mode does not cover them:

```json
{ "permissions": { "allow": ["mcp__plugin_kukulu_kukulu"] } }
```

`/kukulu:go-flight` calls `kukulu_agents_sync` before its loop, and `kukulu_agents_sync` writes this rule into the project's `.claude/settings.local.json` itself, merging it into whatever the file already holds, unless the rule is already covered there or in the committed `.claude/settings.json`. It never touches `~/.claude/settings.json`; put the rule there yourself if you want it to apply to every project instead of one. Its result's `permissions` field is `"added"`, `"present"`, or `"failed: <why>"`. A `settings.local.json` that fails to parse is reported, never overwritten. Without the rule, the first stage's first `kukulu_status` call is denied and the flight stalls silently.

## Checking on a run

From any Claude Code session in the project:

```text
> use kukulu_status
```

Or straight from a shell, without a session:

```bash
git log --oneline
cat docs/PROGRESS.md          # checkboxes and the per-task log
cat .kukulu/state.json       # round, verdict, halted
ls .kukulu/implement.lock    # present = a run is armed
```

The commit history is designed to be read on its own. Bookkeeping commits are prefixed (`chore:`, `progress:`, `review:`, `plan:`) and task commits start with their task id, so `git log --oneline` reads as a narrative of the run.

## Resuming

There is one command:

```text
> /kukulu:go-flight
```

`kukulu_next` re-reads disk and continues from wherever the flight stopped: mid-task, mid-round, or between stages. A task left `[~]` by a crashed run is handed back with `resumed: true`; a run that died before its handoff is detected by its leftover lock and sent back to the implementer to finish.

Resume after a compacted context, a closed laptop, a killed session, or a subagent that errored out. Resuming does not get a flight past a halt.

## Reopening a blocked task

A task blocks on something outside the flight's control, such as a download the sandbox could not reach or a missing credential. When that is fixed, put the task back with `kukulu_task_reopen` from any session in the project:

```text
> use kukulu_task_reopen with id P0-08 and reason "corpus file supplied at data/cantrbry.tar.gz"
```

Every task that was skipped because of it comes back too, transitively. A dependent that still waits on a different blocked task is skipped again. The next `kukulu_task_next` picks the reopened task up. If the run had already finished, the next `/kukulu:go-flight` hands out an implement stage for the same round. Inside a flight, the reviewer does the same thing through `kukulu_review_submit`'s `unblock`. Do not flip checkboxes in `docs/PROGRESS.md` by hand.

## Halts

Eleven things halt a flight on purpose.

**Owner action needed.** When the review finds nothing wrong and the only open item is a task blocked on something only you can do, the reviewer calls `kukulu_run_halt` with `owner action needed: <task id>: <what you must do>` instead of a verdict. Do what it says, then call `kukulu_run_resume({ reason })`; the next `kukulu_next` is the review stage again, and the reviewer unblocks the task with your answer.

**Round cap.** `kukulu_review_submit` writes a `halted` reason under either of two conditions: a review numbered above `maxRoundsHard` (default 6) requests changes, however well the rounds are going (an approving review above it ends the flight and halts nothing), or the number of *non-converging* rounds (rounds whose fix-task count did not shrink from the one before) reaches `maxRounds` (default 3). A flight whose findings go 15 → 3 → 2 → 1 never trips the soft cap, however many rounds that takes; one that goes 4 → 4 → 4 does, on the third round, because none of them improved on the last. `kukulu_status`'s `state.rounds` has the count for every round so far, and the halt message includes the trail.

```bash
# read the reviews first — docs/REVIEW.md is overwritten each round,
# but every round is in the history
git log --oneline --grep '^review:'
git show <sha>:docs/REVIEW.md
```

To continue anyway, make the call the halt message names: `kukulu_flight_options({ maxRounds: <k + 1>, resume: true })` for the soft cap, `kukulu_flight_options({ maxRoundsHard: <N>, resume: true })` for the hard one. It raises the bound in `docs/kukulu.json`, clears `halted` in `.kukulu/state.json` and commits both; it refuses if the bound would not lift the cap that fired, and it never clears any other halt. Then re-run the flight.

**Missing spec.** No `docs/SPEC.md` means there is nothing to build from. Write one; see [writing-specs.md](./writing-specs.md).

**An operator-level problem.** `kukulu_run_halt` records a reason when the implementer hits something no task-level retry fixes: a signing agent that died, a full disk, a `verify` command that cannot even run, a vanished base branch. Nothing is reset or cleaned up, so you can read the branch exactly as the run left it.

To continue once the problem is fixed, call `kukulu_run_resume({ reason: "<what you fixed>" })` (or tell `/kukulu:go-flight` `resume: <what you fixed>`). It clears the halt and commits `chore: run resumed`; it refuses while the tree is dirty or a stream worktree exists. A stream-merge halt is cleared the same way, after you merge or delete the stream's branch.

**A runner that does not serve its model.** When a role's runner has `activate: "warm"` and the one-token request `kukulu_next` sends before the stage does not succeed within `activateTimeoutMs`, the stage does not start. `kukulu_next` returns `halt` with `runner <name> did not serve <served id> within <N> ms (<error>). It serves: <ids>. Fix the runner or the routing, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, records the failed `activate` in the timeline and commits `chore: stage end`. Fix the runner (load the model, correct `servedAs`), then call `kukulu_run_resume`; the next `kukulu_next` probes again.

**A runner that rejects the harness's requests.** When a role's runner has `activate: "shape"` and, after it served the one-token request, rejects a request shaped like the harness's own (a chat template that refuses a system message after a user message, for one), the stage does not start. `kukulu_next` returns `halt` with `runner <name> answered a one-token request for <served id> but rejected a request shaped like the harness's (<error>). No stage can run on it as it is served now. See "When the runner rejects the harness's requests" in docs/local-runners.md, fix the runner, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, records the failed `activate` (with `shape: { ok: false, ms }`) and counts `activateFailures`. Fix the runner and call `kukulu_run_resume`; the next `kukulu_next` runs the shape check again.

**A runner that drops a later system message.** The same check halts a flight when the runner accepts the request but the reply does not carry the code sent in the system message that follows the first user message: the model's chat template dropped it, with no error, so a stage on it would lose the harness's later instructions silently. The halt reason says so and names "When the runner drops a later system message" in `docs/local-runners.md`; the record carries `shape.delivered: false`. Fix the template, then `kukulu_run_resume`; the shape check runs again.

**A stage whose agent keeps returning.** `kukulu_next` counts the offers of one stage in one round: offering the same stage and round again with `docs/PROGRESS.md` unchanged adds one (a stage with a parallel wave counts as one offer, and a `done`, a `halt` or a `restartRequired` result is never counted). The third such offer does not offer the stage and probes no runner: it halts the flight with `the <stage> stage was offered 3 times in round <round> and nothing changed between the offers: its agent returned without finishing. Read the agent's last message in the session, fix the cause (a permission it lacks, a runner that cannot serve it, a model that cannot follow the stage's instructions), then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, counts `stageReoffers`, writes one `stage-stalled` feedback entry and closes the open span, all in the `chore: stage end` commit. A task done or blocked, a plan written or a review submitted changes the file, the stage or the round, so the count starts again. Starting `/kukulu:go-flight` again after a crashed session counts as an offer, and the third in a row with nothing done halts. The limit is `STAGE_OFFER_LIMIT` in `mcp/server.mjs`: 3 offers (⚠️ ASSUMPTION), not configurable.

**A hold before the summary.** With `policies.holdUnclassified: true`, a clean-room flight whose review is approved is held before its summary while any `denied` entry of the chain has no verdict: `kukulu_next` returns `halt` with `held before summarize: <n> denied call(s) have no verdict (entries #<seq>, … and <k> more). Record each one, for example /kukulu:go-flight record verdict: #<seq>: false positive — <note>, then run /kukulu:go-flight again. Set policies.holdUnclassified to false to summarize without them` (at most twenty seqs are listed). The hold is not stored in `state.halted` and needs no `kukulu_run_resume`: recording the verdicts releases it on the next call, and an egress refusal is not a denial.

**A controller that loops.** The fifth identical call in a row of `kukulu_agents_sync` or `kukulu_config_show` (same tool, same arguments, no other tool call between, in one server process) is refused, and so is every one after it, with `<tool> has been called <n> times in a row with the same arguments, and repeating it changes nothing. If you are the flight controller: call kukulu_next for the next stage, or kukulu_run_halt({ reason: "<what failed>" }) if a stage failed.` With a plan on disk the first refusal also halts the flight: `state.halted` is `the flight controller called <tool> <n> times in a row without calling kukulu_next or kukulu_run_halt; the session was looping`, one `controller-loop` feedback entry is written, `chore: run halted` is committed, and the refusal ends with `The flight has been halted so that the next session starts from a clear state`. Every refusal while a plan is on disk adds one to the `repeatRefusals` counter. `kukulu_status`, `kukulu_verify` and every other tool are never refused for repetition. To continue, call `kukulu_run_resume({ reason })`; being another tool call, it also starts the count again. The limit is `REPEAT_LIMIT` in `mcp/server.mjs`: 5 identical calls (⚠️ ASSUMPTION), not configurable.

**A stream merge conflict.** When a parallel stream's branch conflicts on merge, `kukulu_stream_finish` aborts the merge, keeps the stream's branch and worktree, and halts with the conflicting paths in the reason. Kūkulu cannot guess a merge. See [Parallel streams](#parallel-streams) for the recovery.

## When something goes wrong

| Symptom | What it means | What to do |
|---|---|---|
| A headless session (`claude -p`) ends ten minutes after the controller's last turn, mid-flight | The harness stops a headless stage that long after the controller's last turn unless `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` is `0`, which means no cap ([headless mode](https://code.claude.com/docs/en/headless), read 2026-11-27) | `kukulu_agents_sync` puts `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` into `.claude/settings.local.json`'s `env` (recorded in `.claude/kukulu-permissions.json`; a value you set there is kept, and the result's `settings.env` says `kept: <value>`), and the sandbox sets it in the container. Whether a settings file's `env` reaches a running MCP server is not documented on the pages read, so `kukulu_config_show`'s `session.headlessCeiling` and its note say what this session has: if it is not `0`, export it and start again |
| `kukulu_next` halts with `the <stage> stage was offered 3 times in round <n> and nothing changed between the offers` | The stage's agent returned three times without a task done, a plan written or a review submitted | Read the agent's last message in the session, fix the cause it names (a permission, a runner, a model), then `kukulu_run_resume({ reason })` |
| `kukulu_pr_finalize` refuses with `the pull request for <branch> is merged` (or `closed`), `so it is not this flight's` | Two flights on one date reused one branch name (`build/<date>`), and the branch's pull request is the earlier flight's, already merged or closed. `kukulu_run_finish` took it for the flight's own before 0.9.1; it now opens a new draft instead | Call `kukulu_run_finish` again to open a new draft pull request, or push the branch under a new name |
| A session calls `kukulu_agents_sync` or `kukulu_config_show` again and again and is refused | A controller stuck in a loop: the fifth identical call in a row is refused and, with a plan on disk, halts the flight with `the flight controller called <tool> <n> times in a row without calling kukulu_next or kukulu_run_halt; the session was looping` | Read what the controller was trying to do, fix that, then `kukulu_run_resume({ reason })` and start the flight again |
| Controller stops immediately with `halt` | Read the `reason`: missing spec, or `halted` in state | Fix the named cause; for a halt other than a round cap, call `kukulu_run_resume`, then re-run |
| The controller session itself gets blocked from stopping | Should not happen after 0.3.0: the guard only considers a stop it can attribute to the implementer | Check that `hooks/hooks.json`'s `SubagentStop` matcher is intact and that no project override replaced it; otherwise, file a bug |
| Implementer stops with tasks open mid-task | The guard blocked and the agent still stopped, or the per-task stall cap tripped | Check `kukulu_status`'s `lockCounter` against the effective cap (`guardCap`, else `KUKULU_GUARD_CAP`, else 60); at the cap, something is wedged on one task: read its log and block it by hand |
| Every task blocks with the same error | The plan assumes something that is not there | Stop the flight. Fix `SPEC.md` and re-plan; do not let it grind through 40 blocked tasks |
| `kukulu_task_done` keeps refusing | The implementer is not committing with `<ID>:` as the subject, or is leaving files uncommitted | The commit template lives in `CLAUDE.md`; check the planner wrote one |
| `kukulu_verify` fails on a clean checkout | The commands in `docs/kukulu.json` are wrong | Fix them there. They came from `SPEC.md` §7, so fix that too |
| Run finishes but nothing was pushed | No `origin`, or the push failed | `push` in the handoff output says which; the branch is local and reviewable either way |
| No draft PR | `gh` is not installed or not authenticated | Optional by design; open one yourself |
| Reviewer approves work that is wrong | `CLAUDE.md` `## Constraints` are unverifiable | Tighten `SPEC.md` §3 so each rule is a grep, then re-plan |
| Controller prints `KUKULU: RESTART REQUIRED` and stops | The agents directory was populated for the first time in this project, and a changed role routes to a model the `Agent` tool cannot name directly | Expected, and rare after 0.3.0: only the first sync of a router-routed role hits this. Run `/kukulu:go-flight` again in a new session |
| `Agent` call fails with `Agent type 'kukulu-<role>' not found` | Same cause as above, hit mid-flight instead of at the start | Same fix: relaunch and re-run |
| Flight stops immediately with a routing config error | The global file, a profile, or `docs/kukulu.json`'s `roles`/`permissionMode` is malformed | Run `kukulu_config_show` to see what is wrong and where; fix it and re-run |
| `kukulu_run_start` refuses with a signing message | `policies.signing` is `"required"` and either signing is not configured or a real signed commit failed | Fix the signing agent, or set `policies.signing` to `"off"` in `docs/kukulu.json` |
| Flight halts with a reason naming a dead tool or agent | `kukulu_run_halt` was called | Read the reason, fix the problem, call `kukulu_run_resume({ reason })`, re-run |
| Flight halts with "non-converging" or "hard cap" in the reason | Review findings stopped shrinking for `maxRounds` rounds, or a review numbered above `maxRoundsHard` requested changes | Read `kukulu_status`'s `state.rounds` for the trail of counts; if the reviewer is still converging, raise `maxRounds`/`maxRoundsHard`; otherwise a human needs to look at why findings keep recurring |
| `kukulu_review_submit` refuses over the `Round:` line | `docs/REVIEW.md`'s `Round:` line is missing or does not equal `reviewRound` | The error names the expected value; `kukulu_status`'s `reviewRound` always has it too |
| `kukulu_next` keeps handing out the same stream | A stream's implementer stops before `kukulu_stream_finish` (the guard cap, a crash, a refused call) | Expected: `kukulu_run_start({ stream })` resumes its worktree. If it never makes progress, read that stream's task log; see [Parallel streams](#parallel-streams) to abandon it |
| A stream's tool call times out while another stream is verifying | Tool calls are handled one at a time, so it queued behind the other stream's longest command | See [Long tool calls](#long-tool-calls) and [Parallel streams](#parallel-streams) |
| A wave ran serially though the plan declared streams | Its partition was invalid, its `parallel.setup` failed, or `parallel.maxStreams` is `1` | Read `kukulu_status`'s `waves[].reason` and `.kukulu/feedback.jsonl` for a `stream-partition`, `stream-setup` or `stream-exclusive` entry. That is a planning defect to fix in the next plan; the flight is not stuck |
| A verify or mutate command ran away (an infinite loop, endless output) | Before 0.4.0 this could hang the reviewer for the whole timeout, leave test processes spinning, or disconnect the MCP server | Nothing, now: the command's whole process group is killed at its timeout or at 64 MiB of output, and the result says `timedOut` or `outputLimitExceeded`. A reviewer who suspects a hanging mutant passes `timeoutMs` to `kukulu_mutate` |
| A step takes longer than the ten-minute limit on a foreground Bash call | Full benchmarks and heavy suites | Make it a `verify`/`extraVerify` command with its own `timeoutMs`, so it runs through `kukulu_verify`; see [Long tool calls](#long-tool-calls) |
| A project hook denies a `git commit` whose message only mentions a forbidden word | The hook scans the whole Bash command line, including the quoted message | The implement skill commits with `git commit -F .kukulu-scratch/commit-<ID>.txt`; Kūkulu's own bookkeeping commits never pass through Bash |
| A subagent's first `kukulu_status` call is denied | The MCP allow rule is missing, or `kukulu_agents_sync` reported `permissions: "failed: ..."` | Run `kukulu_config_show` and check `permissionRule`; if a sync failed, the message names the broken `settings.local.json`. Fix its JSON and re-run |

## Long tool calls

`kukulu_plan_commit` refuses a plan whose `docs/kukulu.json` has no constraint rules unless `## Decisions` in `docs/PLAN.md` has a line starting `No constraints:` with the reason none of the rules can be a line pattern (a plan already committed is never re-checked). `kukulu_plan_commit({ dryRun: true })` self-tests every rule's fixtures and scans the working tree without committing, so a plan's rules are known to pass before the first `kukulu_verify`.

A `kukulu_verify` or mutate call can run for much longer than a normal tool call. Claude Code aborts a stdio tool call that sends no response and no progress for its idle timeout, set by `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT` (default 1800000 ms, 30 minutes).

The plugin sets a per-server `timeout` of 24 hours on the `kukulu` entry of its `.mcp.json`. A per-server `timeout` is that server's wall clock and a floor under the idle timeout. Claude Code honors it from version 2.1.162, the first release whose changelog names the field, and ignores a value below 1000 ms; the plugin was last checked on 2.1.325. The value must stay below Claude Code's default wall clock of about 28 hours, so the plugin's limit is the one that applies. The config loader refuses any `commandTimeoutMs` or command `timeoutMs` (`verify`, `extraVerify`, `parallel.setup`, `mutation.targeted`) at or above that limit, and `kukulu_status` reports it as `mcpTimeoutMs`.

With an older Claude Code that ignores the field, set `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT` in the `env` of your `settings.json` to a value above `kukulu_status`'s `longestCommandTimeoutMs`.

A call queued behind a running one still waits: the server handles one tool call at a time, so a parallel stream's bookkeeping call waits for the other stream's verify to finish (see [Parallel streams](#parallel-streams)).

## Clearing a wedged run by hand

All of the run's state is in files you can edit.

```bash
# stand the guard down (safe: the next run_start re-arms it)
rm -f .kukulu/implement.lock

# put a blocked task (and what it skipped) back: use kukulu_task_reopen,
# not an editor — see "Reopening a blocked task" above

# mark a task blocked yourself, if a model cannot
$EDITOR docs/PROGRESS.md      # change [~] to [!], add a log entry under ## Log
git commit -am "progress: P3-07 blocked by hand"

# abandon a round and go back to review
$EDITOR .kukulu/state.json   # implemented: true, reviewed: false
```

Do not hand-edit `docs/PROGRESS.md` casually while a run is armed: the guard counts its checkboxes, and the MCP rewrites it from its own parse. Edit it between stages, not during one.

## Running flight after flight

A repository usually runs more than one flight. Three things make the second one start cleanly.

**Name the flight.** Set `"flight"` in `docs/kukulu.json` to a slug (`^[a-z0-9][a-z0-9-]{0,39}$`), or pass `flight=<slug>` to `/kukulu:go-flight` and the planner writes it for you. The slug names the flight's archive directory.

**Archive it.** `kukulu_flight_archive` moves a summarized flight into `docs/flights/<slug>/`: `PLAN.md`, `PROGRESS.md`, `HANDOFF.md`, `REVIEW.md`, `SUMMARY.md`, `kukulu.json`, `.kukulu/state.json` and `.kukulu/feedback.jsonl`, each one that exists. It copies `docs/SPEC.md` there but leaves the live spec where it is, writes a fresh `.kukulu/state.json` recording the archive, and commits everything as `chore: archive flight <slug>`. It refuses unless the flight is summarized, no run is armed, the working tree is clean and the destination is free. If its commit fails, it puts every file back. By default (`policies.archive` is `true`, an owner decision after two release flights that needed it) the summarizer calls it after `kukulu_summary_commit`. Set `policies.archive` to `false` to keep a finished flight in place, and call it yourself when you want it. In clean-room mode it also moves `.kukulu/cleanroom/log.jsonl` (and `similarity.json`, when present) into `docs/flights/<slug>/cleanroom/`, so the next flight's genesis starts at entry 1.

**Edit the spec.** After an archive, `kukulu_next` reports `done` ("flight `<slug>` is archived in `docs/flights/<slug>`") for as long as `docs/SPEC.md` is byte-identical to the archived copy. Edit it for the next flight and `kukulu_next` returns `plan` again.

`CLAUDE.md` outlives a flight. The planner creates it under 150 lines, but for the next flight it adds or replaces one `## Flight <slug> notes` section and leaves other flights' sections alone, merging only flight-agnostic facts into the shared sections. `/kukulu:pull-feedback` reads `docs/flights/*/feedback.jsonl` as well as the live log, so friction from archived flights is not lost. When a flight halts on a round cap, the halt message names the call that lifts it: `kukulu_flight_options({ …, resume: true })` (see [Halts](#halts)).

## The installed version

The plugin a flight runs is the installed one, read from Claude Code's plugin cache, not the checkout you may have open. `kukulu_status` reports its version, and `METRICS.json`'s `plugin` records the version that ran the flight, so a flight's own file says which behavior it had. Updating is a command of Claude Code's: `claude plugin update <plugin>@<marketplace>` in your shell, for this plugin `claude plugin update kukulu@displacetech` ([discover-plugins](https://code.claude.com/docs/en/discover-plugins), read 2026-11-27; the page says there is no command that updates every plugin at once). The server makes no network request and checks nothing here: nothing tells a running flight that a newer plugin exists.

One real case, with no project named: four flights ran on 0.8.1 twelve days after 0.9.0 was released, so none of 0.9.0's behavior applied to them. Look at `kukulu_status`'s version before a long flight.

## Reviewing an archived flight

After an archive `kukulu_next` reports `done` until `docs/SPEC.md` changes, so there is no stage to run a review again. For a second opinion on a finished tree, delegate to the `kukulu-reviewer` agent in an ordinary session with this prompt, replacing `<slug>`:

```text
Review the work in this repository against the archived flight docs/flights/<slug>/.
Read docs/flights/<slug>/SPEC.md and docs/flights/<slug>/PLAN.md as the flight's own
spec and plan, and review the tree as it stands against them. Write your findings to
docs/flights/<slug>/REVIEW-independent.md. Do not call kukulu_review_submit.
```

This changes no state and is not part of the flight's record: the file is a note beside the archive, `kukulu_review_submit` is never called, and no verdict, round or timeline entry is written. Commit the file yourself if you want to keep it. A tool for this would be a new one with its own state, and none exists.

## Signing

`policies.signing` decides what Kūkulu does about commit signing:

- `"auto"` (the default) signs when signing works and falls back when it does not. At `kukulu_run_start` it makes a real signed object to prove the agent answers. Later, every commit Kūkulu makes runs with no terminal prompt and a 30-second bound; if one fails to sign, the commit is retried once unsigned, local `commit.gpgsign` is set to `false`, and `state.signing` (`off (commit signing failed: …)`) and `state.signingOverride: true` record it, together with one `signing` feedback entry. Only a failed signing sets `signingOverride`, never `"off"`.
- `"off"` never signs and records `off`.
- `"required"` refuses to start without working signing, and a commit that cannot be signed throws and leaves the tree as it found it (every file the tool wrote is restored, nothing stays staged), so the same call can be made again once the agent is back.

A commit that fails for a reason git does not word as signing is checked with a signed and an unsigned probe on the empty tree, so an SSH signer's own error still counts as a signing failure.

Under `"required"`, `kukulu_next` also probes the signer when it returns the `plan` stage, so a broken signer is reported before the planner works rather than when its commit fails; `/kukulu:go-flight` prints that reason and stops.

When a fallback has set `state.signingOverride`, the next `kukulu_run_start` lifts the local `commit.gpgsign false` it wrote and probes the operator's own setting again, on a fresh run and on an already-started branch (where it commits the outcome as `chore: signing re-probed`); a repo-local `false` without `signingOverride` is the operator's choice and is never touched.

**Inside the sandbox.** Commits made inside the container cannot be signed by your agent, because no signing socket is passed in, on purpose. Under `KUKULU_SANDBOX`, `kukulu_run_start` refuses `policies.signing: "required"` (nothing is written), and under `auto` records `state.signing` as `off (sandbox: commits inside the boundary are unsigned; the signed checkpoints vouch for them)` without probing and without touching `commit.gpgsign`. Finalize reads that record like `none` and does not wait. The commits the server makes outside the container are signed as usual, and in the bundle the verifier reports unsigned commits that carry a stage trailer as one note instead of one gap each (see [cleanroom.md](./cleanroom.md)).

At the end of a flight, `kukulu_pr_finalize` looks at the commits themselves, never at `state.signing`, to count them, but it holds the PR for signatures only when the policy expects them: `required`, or `auto` when signing was configured at run start (`state.signing` is not `none`, including after a fallback). Under `off`, or `auto` with signing never configured, it reports the counts, records no `awaitingSigning`, proceeds per `policies.finalize`, and says `signatures: "not required: …"`. `kukulu_run_start` and every stage prompt say up front which case applies (`signingNote`). Every commit since the merge base with `baseBranch` is checked with `git log --format='%H %G?'`. `N` (none) and `B` (bad) are unsigned; anything else, `E` included, counts as signed, because a machine without your public key still holds a signed commit.

- **All signed.** The draft PR is marked ready and, per `policies.finalize`, optionally set to auto-merge. `"ready"` (the default) only marks it ready, for you to merge; `"auto"` does both unless the flight is `breaking`; `"draft"` leaves it alone. `policies.mergeMethod` (`"merge"`, `"squash"` or `"rebase"`) is the method passed to `gh pr merge --auto`. If auto-merge cannot be enabled the PR is left ready and the result says `unavailable: <why>`.
- **Any unsigned commit.** The PR stays a draft. `state.awaitingSigning` records the count, the oldest unsigned sha and when it began; one `signing` feedback entry is logged; an `## Awaiting signing` section is appended to `SUMMARY.md`; the commit is `chore: awaiting signing`; and `kukulu_next` reports `done` with "awaiting signing: …" until it is resolved. The steps are, verbatim from the tool's `next` text: unlock the signing agent, then tell the flight controller to finalize with re-signing, `kukulu_pr_finalize({ resign: true })`; or by hand, `git rebase -f --rebase-merges --gpg-sign <merge-base>`, then `git push --force-with-lease`, then `kukulu_pr_finalize({})`.

The controller calls `kukulu_pr_finalize({ resign: true })` only when you tell go-flight "signing is unlocked, finish it"; no agent ever passes `resign` on its own. A flight that finalizes cleanly leaves `chore: finalize flight` behind it, and re-enables the operator's own signing setting if a fallback had switched it off.

## Running in the sandbox

A policy with `"enforcement": "container+proxy"` is run with `node scripts/sandbox.mjs run` (see [sandbox.md](./sandbox.md)). Two things differ from an ordinary flight. **Egress:** the container has no network of its own; the only way out is the proxy, which allows the roles' runner endpoints always and `sandbox.egress` and the `allow.urls` hosts until lockdown, and refuses everything else, a literal IP included. Every decision is an `egress` entry in the log, and the gate refuses to start a stage if the log shows an allowed connection the policy does not name. If the model router cannot reach its runner, check the proxy's `egress` entries before the network. **Signing:** see [Signing](#signing); commits made inside the container are unsigned by design, and the signed checkpoints vouch for them.

## Configuration

`docs/kukulu.json`, written by the planner, read by the MCP:

A command in `verify`, `extraVerify` or `parallel.setup` that needs a plugin script reads the plugin's root from `$KUKULU_PLUGIN_ROOT`, which the server sets for every command it runs (see the environment-variable table below).

```json
{
  "verify": ["npm run typecheck", "npm run lint", "npm test -- --run"],
  "extraVerify": { "src/core/": ["npm run test:invariants"] },
  "build": ["npm run build"],
  "baseBranch": "main",
  "branchPrefix": "build/",
  "maxRounds": 3,
  "maxRoundsHard": 6,
  "commandTimeoutMs": 600000,
  "guardCap": 60,
  "policies": { "signing": "auto", "push": true, "pr": "draft", "archive": true, "finalize": "ready", "mergeMethod": "merge" },
  "flight": "w1-share",
  "mutation": { "targeted": { "unit": { "cmd": "npm test -- {filter}" } } }
}
```

| Key | Default | Effect |
|---|---|---|
| `verify` | `[]` | Commands run after every task. At least one is required. Each entry is a string, or `{ cmd, timeoutMs, exclusive, from }`: `from` names a task id (such as `P1-03`) and keeps the command inactive until that task is in progress or done; `timeoutMs` overrides `commandTimeoutMs` for that one command (and is refused at or above the plugin's MCP limit), and `exclusive: true` marks a command that starts a port-, container- or directory-keyed environment (wp-env, docker compose) so it only ever runs from the main checkout, never a parallel stream's worktree. |
| `extraVerify` | `{}` | Path prefix → extra commands (same entries as `verify`, including `from`), run when a task touches that prefix |
| `build` | `[]` | Recorded for the plan's use; the MCP does not run it |
| `baseBranch` | `main` | Branch runs start from, and the merge-base reported as `base` |
| `branchPrefix` | `build/` | Prefix for run branches (`build/2026-09-18`, `-2`, …) |
| `maxRounds` | `3` | Non-converging review rounds allowed before the flight halts; a round whose fix-task count did not shrink from the last one counts against this. Settable per flight with `/kukulu:go-flight max review rounds N` |
| `maxRoundsHard` | `6` | Absolute review-round ceiling, regardless of convergence: a review numbered above it that requests changes halts the flight; an approving review ends it |
| `commandTimeoutMs` | `600000` | Per-command timeout for `kukulu_verify`, `kukulu_mutate` and `parallel.setup`; a timeout kills the command's whole process group. A value (or any command's `timeoutMs`, `mutation.targeted` included) at or above the plugin's MCP limit is refused when the config loads; see [Long tool calls](#long-tool-calls) |
| `guardCap` | `60` | Re-blocks since the last task state change before the implement guard gives up; carried into `.kukulu/implement.lock` at `kukulu_run_start` and wins over `KUKULU_GUARD_CAP` |
| `policies.signing` | `"auto"` | `"off"` disables commit signing for the run; `"required"` refuses to start unless a real signed commit succeeds; `"auto"` uses signing when it works and falls back to off, recording why, when it does not; this includes any later commit whose signing fails or exceeds 30 seconds, which is retried once unsigned and recorded in `state.signing` and `state.signingOverride` (under `"required"` that commit refuses instead) |
| `policies.push` | `true` | `false` skips every push `kukulu_run_start`, `kukulu_run_finish`, `kukulu_review_submit` and `kukulu_summary_commit` would otherwise make |
| `policies.pr` | `"draft"` | `"none"` skips draft-PR creation in `kukulu_run_finish` even when `gh` is available |
| `policies.archive` | `true` | An owner decision (two release flights needed it), not an ⚠️ ASSUMPTION. `true` makes the summarizer call `kukulu_flight_archive` after the summary, moving the finished flight into `docs/flights/<flight>/` so the repository can run another; `false` keeps the finished flight in place |
| `policies.finalize` | `"ready"` | What `kukulu_pr_finalize` does to a fully signed flight's draft pull request: `"ready"` only marks it ready; `"auto"` marks it ready and, unless the flight is breaking, enables auto-merge; `"draft"` leaves it alone |
| `policies.syncBase` | `true` | `kukulu_run_start` on an existing build branch and a serial `kukulu_task_next` merge the local base branch into the build branch when it has commits the branch lacks (`git merge --no-ff`, committed as `chore: merge <base> into <branch>`; nothing is fetched). A conflict aborts the merge and refuses, naming the files, and never halts; a tracked tree with uncommitted changes skips the sync and says so in `baseSynced`. `false` keeps the 0.7.0 behavior of never merging the base. Streams never sync |
| `policies.metrics` | `true` | A flight that reaches `done` or `halt` through `kukulu_next` leaves `docs/METRICS.json` (the metrics object of [metrics.md](./metrics.md)) in the `chore: stage end` commit. `false` writes none. A boolean; also settable in the global file and in a profile |
| `policies.holdUnclassified` | `false` | `true` makes `kukulu_next` hold a clean-room flight before its summary while any denied call has no verdict (see [Halts](#halts) and [cleanroom.md](./cleanroom.md#recording-what-you-did)); it is an owner choice, not an ⚠️ ASSUMPTION. `false` summarizes with unclassified denials, which the attestation then counts. General mode is never held. Like every policy it can be set in the global file and in a profile |
| `permissions.mode` | absent | Only in the global file (`~/.config/kukulu/config.json`), never in `docs/kukulu.json`, which refuses a `permissions` key: the planner writes that file, and an agent must not grant its own permissions. One of `"default"`, `"acceptEdits"` or `"dontAsk"`: the permission mode a flight asks Claude Code for. `auto` and `bypassPermissions` are refused, because Claude Code does not apply them from a project's local settings: start the session with `--permission-mode` yourself. Absent means none is set |
| `permissions.allow` | `[]` | Only in the global file. An array of permission rule strings the flight is allowed without asking. A bare `Bash` rule (`Bash`, `Bash(*)`, `Bash(:*)`, `Bash(**)`) is refused: name the commands the flight needs, for example `Bash(npm test *)` |
| `profiles.<name>.permissions` | absent | Only in the global file. The same object; it replaces the global `permissions` key by key when the profile is active (a profile that sets `allow` only keeps the global `mode`), and allow lists are never merged entry by entry |
| `policies.mergeMethod` | `"merge"` | The method `kukulu_pr_finalize` passes to `gh pr merge --auto`: `"merge"`, `"squash"` or `"rebase"`. Kūkulu never merges without `--auto` |
| `prTitle` | derived | A string of 1 to 120 characters on one line: the title of the draft PR `kukulu_run_finish` opens (and the merge commit's subject). Absent, the title is `<flight>: <spec title>` (the first top-level heading of `docs/SPEC.md` without a trailing "Specification"), the spec title alone without a `flight`, or `Build: <branch>` without a heading; no round suffix |
| `flight` | absent | A slug (`^[a-z0-9][a-z0-9-]{0,39}$`) naming this flight; the default `slug` for `kukulu_flight_archive` |
| `policies.feedback` | `true` | `false` disables `kukulu_feedback_log` (it returns `{ logged: false }` without writing) and every internal auto-log point |
| `parallel.maxStreams` | `3` | The most streams of one wave handed to implementers at once; `1` runs every wave serially, silently |
| `parallel.setup` | `[]` | Commands (same entries as `verify`) run once in each newly created stream worktree, before its implementer starts, such as the dependency install a fresh checkout needs (`npm ci`, `composer install`) |
| `mutation.targeted` | `{}` | Name → `{ cmd, timeoutMs }`: a test command with exactly one `{filter}` slot that `kukulu_mutate` can run instead of the whole verify set, e.g. `{ "php": { "cmd": "vendor/bin/phpunit --filter {filter}" } }`. The reviewer passes `targeted` and `filter`; the filter is limited to letters, digits and `_ . : / -` and is substituted as one single-quoted word. `timeoutMs` defaults to `commandTimeoutMs` and is refused at or above the plugin's MCP limit ; a `cargo test` command must put `{filter}` after a standalone `--` (`cargo test --workspace -- {filter}`), because `cargo test` takes one TESTNAME and libtest, behind `--`, takes several, and the config loader refuses `cargo test` with `{filter}` before `--` |
| `review.mutationFixRounds` | `2` | ⚠️ ASSUMPTION. The number of fix rounds that a surviving mutant alone may open. A fix task is submitted with a `source` of `review`, `mutation` or `blocked`; once the review's round is past this value, `kukulu_review_submit` refuses a `mutation` task, and the survivor is a note in REVIEW.md instead. A positive integer |
| `cleanroom` | absent | An object that configures clean-room mode (see [cleanroom.md](./cleanroom.md)): `policy`, `signingKey`, `similarity` and `idleGapHours`. Any other key is refused. The mode is on when the policy file exists; there is no flag |
| `cleanroom.policy` | `docs/cleanroom.json` | Repo-relative path of the policy file; absolute paths, `~` and `..` are refused |
| `cleanroom.signingKey` | `~/.config/kukulu/cleanroom/ed25519.pem` | Path of the Ed25519 private key that signs checkpoints; a leading `~` is the home directory. `KUKULU_CLEANROOM_KEY` wins over it |
| `cleanroom.idleGapHours` | `3` | ⚠️ ASSUMPTION. Hours between two consecutive log entries of one stage before the span is listed as an `idle` coverage gap in an attestation bundle (`coverage.gaps`). A positive number |
| `cleanroom.similarity` | absent | The controls and test pairs a contamination score is measured against (`kukulu_similarity`). Keys: `subject` (directories being measured), `pairs` (`{ id, role, left, right, group? }`; `group` is a slug (default `default`), and every group has exactly one `negative`, exactly one `positive` and at least one `test`, each test pair being positioned against its own group's controls, so one group serves one language pairing; with no group named the refusals read `cleanroom.similarity.pairs needs exactly one pair with role "negative" (found <n>)`, and with one they name the group; `left` and `right` are directories, or `subject`; the `positive` pair may also carry `control`, the directory of a control-positive flight's verified bundle, so the pair is a flight's result rather than a hand-made copy), `languages` (extension to one of `rust`, `c`, `cpp`, `go`, `python`, `javascript`, `typescript`, `java`, `php`; the common extensions by default), `ngram` (`[5, 10]`), `minIdentLen` (`6`), `commentNgram` (`5`), `identExclusions` (a file of identifiers to ignore), `near` (`0.25`, a number above 0 and below 0.5) and `separationMargin` (`0`, ⚠️ ASSUMPTION: controls count as separated when the positive score exceeds the negative by more than this). Any other key is refused |
| `constraints` | `[]` | `CLAUDE.md` rules expressed as data and checked by `kukulu_verify`; see [Constraints](#constraints) below |

Environment variables:

| Variable | Default | Effect |
|---|---|---|
| `KUKULU_PROJECT_DIR` | `cwd` | Project root the server operates on; set by `.mcp.json` |
| `KUKULU_GUARD_CAP` | `60` | Re-blocks since the last task state change before the guard gives up; `docs/kukulu.json`'s `guardCap` wins over this when set |
| `KUKULU_CONFIG` | `~/.config/kukulu/config.json` (or `$XDG_CONFIG_HOME/kukulu/config.json`) | Path to the global routing config |
| `KUKULU_CLEANROOM_KEY` | `cleanroom.signingKey` | Path of the checkpoint-signing key; wins over the config key |
| `KUKULU_CLEANROOM_LOG` | `.kukulu/cleanroom/log.jsonl` | Where the clean-room hash chain is written; for tests and the guard's self-test only |
| `KUKULU_PLUGIN_ROOT` | the running plugin's root | Set by the server in the environment of every command it runs for a project (`verify`, `extraVerify`, `build`, `parallel.setup`, mutation commands), also behind the sandbox. Write `node "$KUKULU_PLUGIN_ROOT/scripts/cleanroom-guard.mjs" --self-test docs/cleanroom.json`, not a path under the plugin cache: that path carries the plugin's version, and a container mounts only the running version, so a versioned path fails there |
| `KUKULU_PROFILE` | the global file's own `"profile"` key, if any | Which profile in the global file to apply; wins over the file's own choice |
| `KUKULU_SANDBOX` | unset | The sandbox's container name (`kukulu-<project id>`); set by `scripts/sandbox.mjs` on the server it runs outside the container, never by hand. `kukulu_status` reports it as `sandbox` |
| `KUKULU_SANDBOX_ENGINE` | unset | `docker` or `podman`: the engine the sandbox uses; set by `scripts/sandbox.mjs`, never by hand |
| `KUKULU_SANDBOX_HOOKS_PATH` | unset | The empty directory git's hooks are redirected to for the server's own git calls while the sandbox runs; set by `scripts/sandbox.mjs`, never by hand |
| `KUKULU_RUNNER_PROBE` | `scripts/runner-probe.mjs` under the plugin root | The script `kukulu_next` runs to warm a runner; for tests only, so a suite can answer without a runner |
| `KUKULU_CONTROLLER_SOCKET` | unset | Inside the sandbox, the Unix socket the MCP relay connects to; set by `scripts/sandbox.mjs`, never by hand |
| `KUKULU_LOG_SOCKET` | unset | Inside the sandbox, the Unix socket the two clean-room hooks send log entries to; set by `scripts/sandbox.mjs`, never by hand |

**Policy layers.** Every key of `policies` may also be set in the global file (`~/.config/kukulu/config.json`) and in each profile, so an operator can set `finalize` once for every project. Per key, the layers are: the built-in default, then the global file's `policies`, then the active profile's `profiles.<name>.policies` (the profile `KUKULU_PROFILE` or the file's own `"profile"` selects), then the project's `docs/kukulu.json` `policies`; the last one that sets the key wins. `kukulu_config_show` reports the winner of each key in `policySources` as `default`, `global`, `profile:<name>` or `project`, and `kukulu_next`'s `Run policies:` sentence names the source of `finalize`. A bad value is refused with the file's own path (and the profile's name) in the message. A profile may hold only `policies`. For example, a global file that merges nothing automatically on every machine:

```json
{ "policies": { "finalize": "ready" }, "profiles": { "solo": { "policies": { "finalize": "auto" } } } }
```

Flights archived before 0.6.0 keep their configuration file under its old name, and finalizing one still reads it; an archive is a record and is never rewritten.

## Calibrating

The defaults above came from timing one real flight (a 76-task plan, four review rounds, on the `sonnet`/`fable` split). Knowing where they came from helps when a plan of very different size or shape needs different numbers:

| Stage | Tasks / findings | Wall clock | Subagent tokens |
|---|---|---|---|
| plan (fable) | 76 planned | 41 min | 315k |
| implement round 0 (sonnet) | 76 | 8h 51m | 431k* |
| review round 1 (fable) | 15 findings | 20 min | 264k |
| implement round 1 (sonnet) | 15 | 2h 13m | 845k |
| review round 2 (fable) | 3 findings | 12 min | 304k |
| implement round 2 (sonnet) | 3 | 27 min | — |
| review round 3 (fable) | 2 findings | ~10 min | — |
| implement round 3 (sonnet) | 2 | 16 min | — |

\* Under-reported relative to the tool-use count: the run was resumed once mid-round after a signing-agent stall (see `policies.signing`), and the figure likely covers only the second segment.

What each default came from:

- **`guardCap: 60`.** The implementer ends its turn several times per task (after each verify, after each commit); this flight averaged roughly six re-blocks per completed task. Sixty is ten tasks' worth of blocking with no progress: well past normal noise, and low enough to catch a wedged task quickly. Counting since the last task state change, instead of over the whole run, lets one small number work for a 3-task plan and a 300-task one alike.
- **`commandTimeoutMs: 600000` (10 minutes).** The default suits ordinary typecheck/lint/unit-test commands. This flight's browser- and container-driven tasks (`wp-env`, Playwright) needed 15 minutes; give those specific commands their own `{ cmd, timeoutMs }` (see per-command timeouts, above) instead of raising the default for everything.
- **`maxRounds: 3` / `maxRoundsHard: 6`.** This flight's findings shrank every round (15 → 3 → 2), so it would never have tripped the soft cap at any reasonable `maxRounds`. The hard cap is for a flight that never converges at all; six rounds leaves room past three non-converging ones without letting a broken loop run forever.

## Constraints

A `## Constraints` line in `CLAUDE.md` is prose. A reviewer has to remember to check it by hand, three review rounds running, and can still miss a shape a hand-written grep never covered. `docs/kukulu.json`'s `constraints` array turns a mechanically checkable constraint into data, with proof that its own check works:

```json
{
  "constraints": [
    {
      "id": "no-hardcoded-tick-rate",
      "description": "The tick rate is config.TICK_RATE, never a literal.",
      "paths": ["src/"],
      "exclude": ["src/config/"],
      "pattern": "(tickRate|TICK_RATE)['\"]?\\s*(=|:|=>)\\s*[0-9]",
      "shouldMatch": ["const tickRate = 60;", "TICK_RATE: 60,", "'tickRate' => 60,"],
      "shouldNotMatch": ["const tickRate = config.TICK_RATE;"]
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique name; the fix task for a violation names it |
| `description` | no | For a human reading `docs/kukulu.json` |
| `paths` | yes | Path prefixes to scan (matches `git ls-files`'s pathspec) |
| `exclude` | no | Path prefixes to skip within `paths` |
| `pattern` | yes | A JS `RegExp` source, checked line by line, so no multi-line patterns |
| `flags` | no | `RegExp` flags, e.g. `"i"` |
| `shouldMatch` | yes, ≥ 1 | Lines the pattern must catch |
| `shouldNotMatch` | yes, ≥ 1 | Lines it must not |
| `from` | no | A task id such as `P1-03`. The rule stays inactive (reported `inactive: "until P1-03"`, no scan) while that task is todo, blocked or skipped, and applies once it is in progress or done, or once no task is open. Its fixtures are self-tested either way. Use it for a rule that only becomes true when a task has run |

`kukulu_verify` runs constraints before any shell command, always against the whole repo regardless of the `files` argument. First it self-tests every rule against its own `shouldMatch`/`shouldNotMatch` fixtures. A fixture that disagrees fails the rule outright, with `fixture` in the result naming which line, and no file is scanned for that rule. Then it scans every file under `paths` minus `exclude` that is tracked, or untracked but not ignored (`git ls-files --cached --others --exclude-standard`), and reports each hit as `{ file, line, text }`. A new file the implementer has not committed yet is scanned, so a regression cannot slip past a verify run made before its commit; a gitignored file, or one that was already untracked when the run started (`preexistingUntracked`), never is. `kukulu_run_finish` runs the same scan over the whole tree at handoff and reports it as `constraints: { ok, failing }` (and in its ready line), without refusing the handoff, so the reviewer starts from it. A malformed rule (missing `id`/`paths`/`pattern`, no fixtures, an unparseable `pattern`, a duplicate `id`) refuses the whole call, naming the offending rule.

`templates/constraints.example.json` has three worked rules, each with fixtures covering the shapes an implementer might reach for: a forbidden import, a hard-coded tunable in three different syntactic shapes, and a call forbidden outside the module that owns it. The plan-build skill requires every mechanically-checkable `CLAUDE.md` constraint to have a matching entry here; the review-build skill treats a rule that missed a real violation as a defect in the rule as well as the code, and the fix task closes the blind spot by adding the missed shape to `shouldMatch`.

## Routing

[docs/routing.md](./routing.md) covers which model runs each role and where that choice comes from. The short version for unattended use: `/kukulu:go-flight` calls `kukulu_agents_sync` before its loop. Claude Code hot-reloads a routing change to an already-populated `.claude/agents/` directory within seconds, so most edits need no restart: until the change is picked up, `kukulu_next` falls back to the plugin's own agent with the resolved model. Only a project's first sync, and only for a role routed to a model the `Agent` tool cannot name directly, prints `KUKULU: RESTART REQUIRED` and stops. A plain re-run picks up where it left off. To make a headless launcher handle that restart itself:

```bash
out=$(claude -p "/kukulu:go-flight")
printf '%s\n' "$out"
case "$out" in
  *"KUKULU: RESTART REQUIRED"*) claude -p "/kukulu:go-flight" ;;
esac
```

A runner in the global file may also carry `activate`, `activateTimeoutMs`, `servedAs` and `tokenEnv`. `activate` defaults to `"none"`; `activateTimeoutMs` defaults to 1800000 ms (30 minutes, ⚠️ ASSUMPTION) and must be below the plugin's MCP tool-call limit of 24 hours; see [routing.md](./routing.md#runners) for what each does.

Inside a sandbox the entry script waits for the launcher's `ready` file before it starts the harness. `GENESIS_WAIT_MS` is that wait: 60000 ms (one minute, ⚠️ ASSUMPTION), exported by `scripts/sandbox-entry.mjs` and not configurable; when it passes with no `ready`, the container exits 1 and starts nothing (see [sandbox.md](./sandbox.md)).

`kukulu_config_show` prints the merged config and the source of every value; run it whenever the resolved model for a role is not what you expected.

## Parallel streams

A plan may split independent tasks into streams that run on separate implementers at the same time, each in its own git worktree, and merge back as they finish; [architecture.md](./architecture.md#parallel-workstreams) explains how and why. This section covers what the operator has to handle.

**Config** (`docs/kukulu.json`; see [Configuration](#configuration)). `parallel.maxStreams` caps how many streams of one wave run at once (default 3; `1` turns parallelism off, silently). `parallel.setup` lists commands run once in each new worktree before its implementer starts. A fresh checkout has none of the installed dependencies `verify` needs, so this is where `npm ci` or `composer install` goes. A command entry marked `"exclusive": true` starts something keyed to the directory or a port it runs from (wp-env, docker compose, a dev server) and only ever runs from the main checkout; any task that triggers one is kept out of waves, and an exclusive command in `verify` itself makes every wave serial.

**The tool-call timeout.** The server handles one tool call at a time, so while one stream's `kukulu_verify` runs a long suite, a sibling stream's `kukulu_task_done` waits behind it, for up to that suite's timeout. The MCP tool-call limit must therefore exceed the longest command timeout plus headroom, or the waiting call fails on the client side; the plugin sets it (see [Long tool calls](#long-tool-calls)). `kukulu_status` reports `longestCommandTimeoutMs` (across `verify`, `extraVerify` and `parallel.setup`) to compare against. Verification is serialized on purpose: suites often share ports, containers or databases, and most of a stream's wall clock is model time, not test time.

**A wave that ran serially.** This is not a fault. An invalid partition, a failed `parallel.setup`, or an exclusive command each degrade the wave to serial and log one feedback entry (`stream-partition`, `stream-setup` or `stream-exclusive`) in `.kukulu/feedback.jsonl`. Pull it back with `/kukulu:pull-feedback`: it is material for the next plan.

**A stream that stopped early.** The next `kukulu_next` hands it out again; `kukulu_run_start({ stream })` resumes its worktree and `kukulu_task_next` resumes its in-progress task. Look at what is in flight with:

```bash
git worktree list
ls .kukulu/worktrees/
# per-wave, per-stream open counts:
#   kukulu_status -> waves
```

**Recovering from a `stream-merge` halt.** The halt reason names the stream, its branch and the conflicting paths. From the main checkout, on the build branch:

```bash
git merge --no-ff <build-branch>--<stream>     # resolve the conflicts, then commit
git worktree remove --force .kukulu/worktrees/<stream>
git branch -d <build-branch>--<stream>
# then call kukulu_run_resume({ reason: "merged stream <stream> by hand" }), which commits chore: run resumed
```

Then re-run the flight; the stream's tasks are already done, so it goes on to the next wave or the handoff.

**Abandoning a stream** you cannot recover: block its open tasks by hand (see [Clearing a wedged run](#clearing-a-wedged-run-by-hand)), then `git worktree remove --force .kukulu/worktrees/<stream>` and `git branch -D <build-branch>--<stream>`. Nothing is lost that was not already committed to the stream branch, which you can still inspect until you delete it.

## What the flight leaves behind

A `build/<date>` branch containing:

- one commit per task, titled `<ID>: <title>`
- interleaved `progress:` commits recording each state change with its sha
- for a plan with parallel streams, one `merge stream <s> (wave <n>)` commit per stream, and `chore: wave <n> runs serially` for any wave that could not run in parallel
- `review: round N` commits, one per round, each carrying that round's `REVIEW.md` and the fix tasks it queued
- `docs/HANDOFF.md`, `docs/REVIEW.md` and `docs/SUMMARY.md` at the tip, and `docs/METRICS.json` (or `docs/flights/<slug>/METRICS.json`) when the flight ended or halted and `policies.metrics` is not `false`; `kukulu_pr_finalize` commits it as `chore: flight metrics` before it pushes, and for an archived flight the `kukulu_next` call after the summarizer commits it again as a second `chore: flight metrics` (with the closed summarize span) so the file includes the summarizer
- on your machine only, never committed, `.kukulu-scratch/` (the implementer's commit messages, `commit-<ID>.txt`, which `git commit -F` reads)
- on your machine only, never committed, `.claude/kukulu-permissions.json`, the record of the permission rules and `defaultMode` the last `kukulu_agents_sync` wrote into `.claude/settings.local.json`, so a later sync removes only what it wrote
- on your machine only, never committed, `.kukulu/metrics/` (the usage records and counters; see [metrics.md](./metrics.md))
- a draft PR, if `gh` was available and `policies.pr` is not `"none"`
- `chore: finalize flight` or `chore: awaiting signing`, from `kukulu_pr_finalize`, and `chore: archive flight <slug>` when the flight was archived

When there is an `origin`, every one of those commits is pushed as it lands: `kukulu_run_finish`, `kukulu_review_submit` and `kukulu_summary_commit` all push (unless `policies.push` is `false`). `kukulu_run_start` also pushes the base branch itself before the first build branch is cut, so the base branch on the remote carries the planner's commits too and a PR's diff is the build, not the plan.

Read `SUMMARY.md` first. It is written for someone who was not there: what was built, what was decided and by whom, which assumptions are still guesses, which spec issues need your edit, and what you still have to check by hand.

Then look at the pull request. Kūkulu never merges synchronously: it never runs `gh pr merge` without `--auto`. With the default `policies.finalize: "ready"`, `kukulu_pr_finalize` only marks the PR ready and the merge is yours. With `"auto"` it asks GitHub to merge a signed, non-breaking flight's PR once CI is green; GitHub does the merge, not Kūkulu. A breaking flight, or one with an unsigned commit, is always yours to merge.
