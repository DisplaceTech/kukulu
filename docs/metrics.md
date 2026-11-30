# Usage metrics

This page covers the usage record (what one agent's use of models looks like once a harness adapter has read its transcript), where it is recorded, the counters, the `METRICS.json` built from it, and comparing two flights. The record has one schema and one adapter per harness; Claude Code's adapter is the only one shipped.

## The usage record

```json
{
  "v": 1,
  "harness": "claude-code",
  "session": "<session id>",
  "agent": "kukulu-implementer",
  "role": "implementer",
  "stage": "implement",
  "round": 1,
  "models": { "<model the endpoint reported>": { "requests": 41, "input": 812345, "output": 20991, "cacheRead": 700112, "cacheWrite": 9120 } },
  "first": "2026-11-14T03:11:15.916Z",
  "last": "2026-11-14T04:02:40.101Z",
  "activeMs": 1432876,
  "toolMs": 612345,
  "longestToolMs": 88000,
  "toolCalls": 388,
  "toolErrors": 7,
  "apiErrors": 0,
  "cost": 4.812345
}
```

| Field | Type | Meaning | `null` when |
|---|---|---|---|
| `v` | integer | Schema version, always 1 | never |
| `harness` | string | The harness that produced the transcript | never |
| `session` | string | The harness's session id | the hook input has none |
| `agent` | string | The agent type | the record is the controller's |
| `role` | string | `planner`, `implementer`, `reviewer`, `summarizer` or `controller` | never |
| `stage` | string | The pipeline stage at the time of the hook | no state is on disk |
| `round` | integer | The number of fix rounds finished when the open stage began, so the first review is round 0 | no stage is open, or no state is on disk |
| `models` | object | Per model the endpoint reported: `requests`, `input`, `output`, `cacheRead`, `cacheWrite` | never (may be empty) |
| `first`, `last` | string | Timestamps of the first and last counted request | no request was counted |
| `activeMs` | integer | Time waiting on a model, excluding tool execution | the transcript has no timestamps |
| `toolMs` | integer | Time waiting on tool calls, overlapping calls counted once | no tool call has both its use and its result in the transcript |
| `longestToolMs` | integer | The longest single tool wait | the same |
| `toolCalls` | integer | Tool uses | the format cannot say |
| `toolErrors` | integer | Tool results flagged as errors | the format cannot say |
| `apiErrors` | integer | Rows the transcript flags as API errors | the format has no such flag |
| `cost` | number | Sum of the cost the harness reported, in dollars | any counted row lacks one (current Claude Code transcripts never carry one; `buildMetrics` then prices the record, see [Cost](#cost)) |

A transcript that cannot be read yields an error record with only `v`, `harness`, `session`, `agent`, `role` and `error`. `validateUsageRecord` in `mcp/metrics.mjs` checks both shapes.

## How Claude Code's adapter counts

An `assistant` row with `message.usage` is a request, and each `requestId` counts once, by its first row. The row's `message.model` names the `models` entry (`unknown` when absent), and its token counts add to that entry. A row the transcript flags as an API error is counted in `apiErrors` and, when it carries usage, as a request under its own model name. A `models` entry with no tokens at all (input, output, cache read and cache write all 0) is a request the runner refused: the record keeps it, but `roles.<role>.requests` and `roles.<role>.reported` leave it out, while `apiErrors` still counts the error.

`toolMs` and `longestToolMs` come from the tool calls: a call runs from the timestamp of the row that holds its `tool_use` item to the timestamp of the first later row holding the `tool_result` item with that call's id. A call with no result row, or with a row that has no parseable timestamp, is skipped. `toolMs` is the length of the union of the intervals, so calls that overlap count once, and `longestToolMs` is the longest single interval; both are `null` when no call has both rows. A wait includes any time the harness took asking for permission, and the adapter cannot tell that from the tool's own running time. A record written by 0.9.0 has neither key, and is read with both `null`.

`activeMs` is the time waiting on a model. The conversation rows are the `user` and `assistant` rows that have a timestamp, in file order. For each counted request, the time is the timestamp of the request's last conversation row minus the timestamp of the conversation row just before its first row. That includes prefill, decode and the network, and excludes tool execution. A request with no conversation row before it adds nothing, and `activeMs` is `null` when no request was timed.

`toolCalls` counts `tool_use` items, `toolErrors` counts `tool_result` items with `is_error` true, and `cost` is the sum of the counted rows' reported cost when every counted row has one. `stage` and `round` both come from the open span of `.kukulu/state.json`'s timeline at the time of the hook (its last record when that is a `start`), so a review that requested changes keeps its own round and not the next one's; with no open span both are `null`.

## Where usage is recorded

In general mode, every role agent's usage record is appended as one line to `.kukulu/metrics/usage.jsonl` when the agent stops. The directory is excluded per clone (in `.git/info/exclude`; the logger adds the line itself when it first creates the directory, as `kukulu_run_start` and `kukulu_next` do, and a linked worktree's own `.git` file leads it to the common exclude file) and never committed, and it is emptied when the next flight's first stage starts. The hook is silent without `docs/kukulu.json` and inside the sandbox. After the flight is archived (`docs/kukulu.json` has moved, and `.kukulu/state.json` has an `archived` object), the hook still appends a record when its role is one of the four role agents (the summarizer stops after the archive) or when its session is already in `usage.jsonl` (the controller's last stops), so a later, unrelated session's `Stop` stays out of an archived flight's file; the record's `stage` and `round` then come from the timeline in the archive's own `state.json`.

Clean-room mode writes the chain's `usage` entry only, and never `usage.jsonl`. `kukulu_metrics` reads the two modes from different places: a general-mode flight from `usage.jsonl`, and a clean-room flight only from the signed chain (`usage.source` is `chain`), even when a `usage.jsonl` is present. `usage.chainHead` is the hash of the chain's last entry, so anyone holding the attestation bundle can recompute the per-role sums from its log and check them against the metrics. After an archive the chain is read from the archived flight's `cleanroom/log.jsonl`.

## The controller's record

The logger also runs on `Stop`. A `Stop` record has `role: "controller"` and `agent: null`, and counts the session's own transcript with every sidechain row dropped, so it never holds a subagent's requests. Each `Stop` appends the cumulative record, and a reader keeps the last one per session. In clean-room mode the record goes into the chain as a `usage` entry with entry role `session`, which the per-role recount does not count.

## Cost

A cost in these metrics is an estimate at API list prices from logged token usage. It is not an invoice: it ignores batch, fast-mode and partner pricing and subscription plans, and it carries the date of the rate table that priced it (`rates.asOf`).

Claude Code transcripts no longer carry a per-row cost, so a record usually arrives with `cost: null`. `buildMetrics` then prices the record from its `models` with `RATES` in `mcp/metrics.mjs`: Anthropic's first-party list prices in dollars per million tokens, as of `RATES_AS_OF` (an ⚠️ ASSUMPTION to refresh when prices change). Per model, `input`, `output` and `cacheRead` are priced at their own rates and `cacheWrite` at twice the input rate, the 1-hour TTL every recorded Claude Code session wrote with. A model is matched by its exact id, ignoring case, a `[…]` suffix and a `-YYYYMMDD` date. A model with tokens and no rate (a local model, or an id the table does not list) makes that record unpriced, while a model with no tokens at all (an API-error row) costs nothing.

A role is priced only on the `anthropic` runner, so a local runner that serves a model under a `claude-*` name is never priced. The controller has no routed runner and is priced from its model names alone.

## Known limits

- Requests the controller makes after its last `Stop` are not counted.
- A controller record covers its whole session, including anything the session did before the flight.
- Tokens of other subagents a stage spawns are not counted.
- `outputPerActiveSecond` is output over the time waiting on a model, which includes prefill and the network; it is not decode speed.
- In clean-room mode the summarizer's record and the controller's last stops are not in the chain: the summarizer seals it, so its attestation and the archive come before it stops, and an entry for its own usage would fall after the last signed checkpoint and outside the bundle. Its role stays in `totals.missing`.
- `cost` is `null` for local runners and for any model the rate table does not list. A priced cost is an estimate at list prices: it ignores batch, fast-mode and partner pricing, Haiku 5.5's above-100K tier and subscription billing, and prices every cache write at the 1-hour TTL.
- With `activate: "none"` a model load hides inside a stage's first request and inflates `activeMs`.
- A session ended by the headless ceiling (the harness stops a headless stage ten minutes after the controller's last turn unless `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` is `0`; see [local-runners.md](./local-runners.md#headless-flights)) leaves no usage record for the stage it cut off, so that stage's role is in `totals.missing`.
- A flight that neither ends nor halts has no `METRICS.json`, because the file is written when `kukulu_next` returns `done` or `halt` and by `kukulu_pr_finalize`. `kukulu_metrics` still answers for it, from what is on disk at the time of the call.
- A short reply is not proof of a tool call, and a thinking model's reasoning tokens are counted as output: on 2026-11-27 a 32-token reply from one served model was all reasoning, with the warm probe still returning 200.

## Counters

`.kukulu/metrics/counters.json` is one JSON line of counters the server keeps beside the usage records. It is excluded per clone like the rest of the directory and emptied with it, and `kukulu_status` reports it as `counters` (`null` before anything is counted).

| Counter | Counts |
|---|---|
| `verifyRuns` | `kukulu_verify` calls that ran their commands |
| `verifyFailures` | those whose command results included a failure (a skipped command or a failing constraint alone is not one) |
| `guardReblocks` | The implement guard's cumulative re-blocks: the lock's `total`, added when a run finishes or halts. `null` for a flight whose runs never reported one (a legacy bare-number lock has no `total`) |
| `tasksReopened` | `kukulu_task_reopen` calls |
| `mutantsRun` | `kukulu_mutate` calls that ran their commands (a refused call counts nothing) |
| `mutantsSurvived` | those whose mutant no command or constraint killed (an inconclusive result is a run and no survivor) |
| `stageReoffers` | times `kukulu_next` halted the flight because it was about to offer a stage a third time in one round with nothing done between the offers |
| `repeatRefusals` | refusals of a fifth or later identical call in a row of `kukulu_agents_sync` or `kukulu_config_show`, counted while a plan is on disk |
| `activateFailures` | times a runner failed to serve its model and the flight halted |

A counters file that cannot be written is a `countersNote` on the tool's result and never changes the result's `ok`, a refusal or a commit.

## Where the harness list comes from

`state.harness` is filled from the `clientInfo` the harness sends in the MCP `initialize` request (its `name` and `version`), added by `kukulu_run_start` and by `kukulu_next`'s timeline write. A client that sends none is recorded as `unknown`. The list is never used in a condition.

## METRICS.json

`buildMetrics` in `mcp/metrics.mjs` turns plain data into one object. It reads no file and no clock, and a missing input is a `null` field, never a zero: a role with no usage record has `usage: null` and `null` token fields, and `totals` sums only the roles that have records. It holds counts, timestamps and content hashes, never a commit hash. The table gives every field by its dotted path (`<role>`, `<stage>`, `<runner>` and `<category>` stand for the keys of a map) and where it comes from.

Counted usage records are the valid, non-error ones. The controller keeps only the last record of each session. In both modes (the chain and `usage.jsonl`) a later role-agent record with the same `session`, `agent` and `first` supersedes an earlier one, because an agent that stops again reports its whole transcript again; from 0.9.1 the attestation bundle's manifest follows the same rule (its `usageRule` is `last-stop`), so a clean-room flight's metrics and its bundle agree.

| Field | Derived from |
|---|---|
| `v` | `METRICS_VERSION` |
| `plugin`, `flight` | the plugin's `package.json` version; `flight` in `docs/kukulu.json` |
| `spec.title`, `spec.sha256` | the first heading of `docs/SPEC.md` and the SHA-256 of that file |
| `harness[].name`, `harness[].version` | `state.harness`, else `[{ name: "unknown", version: null }]` |
| `rates.asOf` | the date of the rate table that priced any cost in the file (`RATES_AS_OF` in `mcp/metrics.mjs`); always present |
| `usage.source`, `usage.records`, `usage.superseded`, `usage.chainHead` | where the usage records were read from (`chain` or `usage.jsonl`), how many were summed after the rules below, how many role-agent records a later stop of the same agent replaced (the controller's earlier records are not counted in it), and the chain's head hash; `null` without usage input |
| `usage.unread.unparsed` | the lines of `usage.jsonl` that are not JSON; `null` when the source is the chain |
| `usage.unread.error` | the records in the error form (a transcript that could not be read) |
| `usage.unread.invalid` | the records that are not in the error form and fail the record schema |
| `usage.unread.unattributed` | the chain's `usage` entries whose role is neither a role agent's nor the controller's; `null` for `usage.jsonl` |
| `mode`, `enforcement` | the genesis entry's `mode` (default `clean-room`) and `enforcement` (default `hook` for a genesis written before 0.8.0); `general` and `null` without a genesis |
| `outcome.verdict`, `outcome.halted` | `state.verdict`, `state.halted` |
| `outcome.reviews` | the length of `state.rounds` |
| `outcome.fixRounds` | `state.round` |
| `outcome.approvedAtRound` | the `round` of the first entry of `state.rounds` whose verdict is `APPROVED`, else `null` |
| `outcome.caps.maxRounds`, `outcome.caps.maxRoundsHard` | `maxRounds` and `maxRoundsHard` of `docs/kukulu.json` |
| `wall.startedAt`, `wall.endedAt` | the first and the last record of `state.timeline` (`endedAt` is the time of the call while a span is open) |
| `wall.seconds` | `wall.endedAt` minus `wall.startedAt`, in whole seconds |
| `wall.stageSeconds.<stage>` | the timeline's spans (a `start` closed by the next `end`) summed per stage; an `activate` record is not a span |
| `wall.activateSeconds.<runner>` | the `ms` of the timeline's successful `activate` records, plus the `shape.ms` of the shape probe when the record has one, summed per runner, in whole seconds |
| `wall.idleSeconds` | `wall.seconds` minus the stage seconds and the activate seconds |
| `rounds[].round`, `rounds[].findings`, `rounds[].sources`, `rounds[].verdict`, `rounds[].nonConverging` | the matching entry of `state.rounds` (`findings` is its `fixTasks`, `sources` its object of finding sources) |
| `rounds[].implementSeconds`, `rounds[].reviewSeconds` | the `implement` and `review` spans of the timeline round before it (review round N reviews the build of round N - 1); `null` when there is none |
| `roles.<role>.model`, `roles.<role>.runner`, `roles.<role>.locality`, `roles.<role>.family` | the resolved routing of the role (`null` for the controller and without routing) |
| `roles.<role>.usage` | `null` for a role with no usage record (the role is also in `totals.missing`), and absent from an entry that has records |
| `roles.<role>.reported` | the sorted model names the role's records show the endpoint reported, leaving out a `models` entry with no tokens (a request the runner refused) |
| `roles.<role>.requests`, `roles.<role>.input`, `roles.<role>.output`, `roles.<role>.cacheRead`, `roles.<role>.cacheWrite` | the sums of the role's records' `models`, leaving out an entry with no tokens (a request the runner refused, still counted in `apiErrors`) |
| `roles.<role>.activeSeconds` | the sum of the records' non-null `activeMs`, in whole seconds |
| `roles.<role>.outputPerActiveSecond` | `output` over the active seconds, rounded to one decimal; `null` without active time |
| `roles.<role>.toolSeconds` | the sum of the records' non-null `toolMs`, in whole seconds; `null` when every record's is `null`, as it is for a record written by 0.9.0 |
| `roles.<role>.longestToolSeconds` | the largest of the records' non-null `longestToolMs`, in whole seconds; `null` likewise |
| `roles.<role>.stageSeconds` | the sum of the role's own stage spans of the timeline in every round (planner `plan`, implementer `implement`, reviewer `review`, summarizer `summarize`; an open span counts up to now); `null` without a timeline or a span of that stage, and for the controller |
| `roles.<role>.otherSeconds` | `stageSeconds` minus `activeSeconds` minus `toolSeconds`; `null` when any of the three is `null`, and for the controller; never clamped, so a negative number says the sums disagree |
| `roles.<role>.toolCalls`, `roles.<role>.toolErrors`, `roles.<role>.apiErrors` | sums of the records' non-null values; `null` when every record's is `null` |
| `roles.<role>.cost` | the sum, rounded to six decimals, of each record's reported `cost`, or of its [list-price cost](#cost) when it reported none; only for a role on the `anthropic` runner, or the controller; `null` when any record has neither |
| `roles.<role>.costSource` | `reported` when every record carried its own cost, `rates` when every one was priced from the rate table, `mixed` otherwise; `null` with `cost` |
| `totals.requests`, `totals.input`, `totals.cacheRead`, `totals.cacheWrite`, `totals.output` | sums over the roles that have records; `null` when none has |
| `totals.cost` | the sum of `cost` over the roles that have records, rounded to six decimals; `null` when none has, or when one of them has no `cost` |
| `totals.missing` | the roles with no usage record, in the order planner, implementer, reviewer, summarizer, controller |
| `tasks.total`, `tasks.done`, `tasks.blocked`, `tasks.skipped` | the task counts of `docs/PROGRESS.md` |
| `tasks.reopened` | the `tasksReopened` counter |
| `friction.feedback.<category>` | the entries of `.kukulu/feedback.jsonl` counted by `category`, always with `restart` and `runner-drift` |
| `friction.guardReblocks`, `friction.verifyRuns`, `friction.verifyFailures`, `friction.mutantsRun`, `friction.mutantsSurvived`, `friction.activateFailures`, `friction.stageReoffers`, `friction.repeatRefusals` | the counters of `.kukulu/metrics/counters.json`; `null` without the file |
| `tree.commits` | the number of commits since the merge base; a committed `METRICS.json` counts the commit that carries it, so it equals what git shows once the file is committed (`kukulu_metrics`, which commits nothing, reports the count as it is) |
| `tree.filesChanged`, `tree.insertions`, `tree.deletions` | the `git diff --shortstat` line against the merge base (an omitted part is 0); all four `tree` fields are `null` without a merge base |

## Reading the metrics

`kukulu_metrics` returns the object described above, computed at the moment of the call from what is on disk; it writes nothing. After `kukulu_flight_archive` it reads the archived flight (its state, configuration, feedback, task counts and spec) until the next flight's first stage starts, and the live `.kukulu/metrics/` for the usage records.

## When METRICS.json is written

`kukulu_next` writes `docs/METRICS.json` when it returns `done` or `halt`, that call wrote at least one record to the timeline (the open stage's `end`), and `policies.metrics` is true (the default). It is built after the state is saved, so it includes those records, and it joins the `chore: stage end` commit. A `done` that writes no record writes no file, except the one that follows an archived flight's summarizer (below). A resumed flight overwrites the file at its next end or halt. A file that cannot be written is a `metricsNote` on the result and a `metrics` feedback entry; the decision and the timeline are unaffected. `kukulu_flight_archive` moves the file into the flight's directory.

`kukulu_pr_finalize` also commits the file, alone, as `chore: flight metrics` before it pushes (into `docs/flights/<slug>/` for an archived flight), so it reaches the pull request. The summarizer has not stopped when that runs, so the committed file has no summarizer record and `totals.missing` names it. The `kukulu_next` call that follows the summarizer, on an archived flight whose archived timeline still has an open `summarize` span, closes that span in the archived `state.json` (at the time of the call, or at `archived.at` when the archive was made before this server process started) and, when `policies.metrics` is true, rewrites the archive's `METRICS.json`, so the committed file includes the summarizer; both go in one `chore: flight metrics` commit and the branch is pushed again, so the pull request gets one commit after `kukulu_pr_finalize`. A second call finds the span closed and writes nothing. A failure restores both files and is a `metricsNote` on the result; the decision stays `done`. In clean-room mode the log has stopped at the archive, so the summarizer stays missing.

Reading a role's time: `activeSeconds` is the wait on the model, `toolSeconds` the wait on tool calls (a permission prompt is inside it, because the transcript cannot tell the two apart), `stageSeconds` the span the stage was open, and `otherSeconds` what is left of it (the agent's own overhead, hand-offs, and anything no record covers). A `longestToolSeconds` far above the longest command in the project usually means the agent waited for a human.

## Comparing two flights

`node scripts/compare-flights.mjs <a> <b> [--json]` prints two flights' metrics side by side. `<a>` and `<b>` are each a `METRICS.json` file or a directory holding one. It reads and prints and never writes a file. The text starts with one line per flight (slug, harness names and versions, plugin version, mode and the first twelve characters of the spec hash), then five sections: Outcome, Wall time, Rounds, Roles and Friction, one row per line with the value of A, the value of B and the difference (B minus A, with its sign). `--json` prints the same data as one object, `compareMetrics` of `mcp/metrics.mjs`.

- A value the flight does not have prints `n/a`. A role's rows `stage seconds`, `tool wait`, `longest tool wait` and `other` follow its `outputPerActiveSecond`; a `METRICS.json` written by 0.9.0 lacks the four fields and prints `not recorded` in them, while a file that has them with `null` prints `n/a`.
- A role with no usage record prints `not recorded` in its usage rows (its model, runner and family keep their values), and has no difference.
- A total that leaves a role out prints `<value> partial (<roles> not recorded)`, so two flights are never compared on totals that silently differ in coverage.
- When the two spec hashes differ, or either is missing, the line `the two flights were built from different specs; the comparison below is not like for like` follows the two header lines.
- A role's rows run `model`, `runner`, `family`, `requests`, `input`, `cache read`, `cache write`, `output`, `activeSeconds`, `outputPerActiveSecond`, the four time rows, `tool calls`, `toolErrors`, `API errors` and `cost`, and the totals rows run `totals requests`, `totals input`, `totals cache read`, `totals cache write`, `totals output` and `totals cost`; a file written by 0.9.0 has no cache totals and shows `not recorded` in those two cells. A harness that caches reports most of its prompt as cache reads and writes, so `input` alone is not a flight's prompt size.
- Directly above the `Roles` section the comparison prints `cost: an estimate at API list prices from logged token usage (A: rates of <date>, B: rates of <date>)`, with `not recorded` for a file without `rates` and `; the two flights were priced with different rate tables` appended when both dates are present and differ.
- After the header lines, a flight whose reviewer ran on the same model as its implementer gets `<A|B>: the reviewer ran on the same model as the implementer (<model>)`; nothing is printed when the models differ or either is unknown.
- After the header lines (and the different-specs line), a flight with unread usage entries gets `<A|B>: <n> usage entries could not be read; its token and cost totals are a floor` (the sum of `usage.unread`'s `unparsed`, `error` and `invalid` counts; `unattributed` is not counted), and a file with no `usage.unread` (written before 0.9.1) gets `<A|B>: usage entries that could not be read: not recorded`. A flight with none gets no line.

`--trees <dir-a> <dir-b>` adds a sixth section, `Trees`, for the two flights' result trees. Each tree is walked in sorted order, skipping directories named `.git`, `node_modules` and `target`, and a file is read when its extension is one of the similarity languages (the same map as `kukulu_similarity` uses by default) and it holds no NUL byte. The section lists the number of files and lines per tree with the difference, then one row per similarity metric (`scorePair` with its own default parameters) to four decimals. With `--json` the object gains `trees: { a: { files, lines }, b: { files, lines }, similarity: { <metric>: <score> } }`.

Exit status is 0, or 2 for a usage error: not exactly two flights, an unknown option, a path that does not exist, a directory without `METRICS.json`, a file that is not JSON, a file whose `v` is not 1, a `--trees` path that is not a directory, or a tree with no file of a known source extension.
