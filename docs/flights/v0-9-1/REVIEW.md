# Review: Kūkulu 0.9.1 (build/2026-11-28)

Round: 2

## Verdict

APPROVED

Round 1 queued three fix tasks (R1-01 to R1-03). All three are done, each in one commit that names its task and its tests, and each closes its finding:

- R1-01: `compareMetrics`'s `unreadSum` in `mcp/metrics.mjs` now sums only `unparsed`, `error` and `invalid`, as SPEC C-03 says. `docs/metrics.md` says the same. The CHANGELOG's C-03 line describes the floor line in general terms and is still accurate.
- R1-02: `test/attest.mjs` has a chain with three pairs of stops. Each pair differs in only one of `session`, the agent spelling and `data.first`, plus a pair that shares all three. Both `rolesUsage` copies are fed this chain, with the sums worked out by hand (7 and 5). No source changed, as the task said.
- R1-03: `test/review.mjs` refuses `survivorsReviewed: false` with the R-05 text and writes nothing. `test/cleanroom.mjs` checks the hold at twenty denials (no `and … more`) and at twenty-one (`and 1 more`).

The round-1 fix commits touch only `mcp/metrics.mjs`, `docs/metrics.md`, three test files, `docs/PROGRESS.md`, `docs/HANDOFF.md` and `.kukulu/state.json`. Nothing under `docs/SPEC.md`, `docs/plans/`, `docs/flights/`, `site/`, `docs/site/`, `agents/` or `hooks/` changed, and no ignore, editor or CI file changed.

`kukulu_verify` with no files is green on HEAD `7df3765`:

- all 46 constraints pass their fixture self-tests and have no hits;
- `npm run lint` and `pre-commit run --all-files` pass;
- `npm test` passes all sixteen suites, 5,799 assertions in total.

## Findings

None.

## Mutation sampling (round 2)

I re-ran every round-1 survivor, plus three mutants of the R1-01 fix itself. Every run passed `confirmKill`: the failing test passed again on the unmutated tree. Each failure tail names the test the fix task added.

| File | Mutant | Suite | Result | Caught by |
|---|---|---|---|---|
| `mcp/cleanroom.mjs` | last-stop key without `first` | attest | killed | "last-stop counts both stops of one agent whose first differs" |
| `mcp/cleanroom.mjs` | last-stop key without `session` | attest | killed | "...both stops of two sessions with the same agent and first" |
| `mcp/cleanroom.mjs` | last-stop key without `role` | attest | killed | "...both stops of kukulu-implementer and kukulu:implementer ..." |
| `scripts/verify-attestation.mjs` | last-stop key without `first` | attest | killed | the same `first` case, and both copies agree |
| `mcp/server.mjs` | `survivorsReviewed === undefined` | review | killed | "survivorsReviewed: false ... is refused with the text" |
| `mcp/server.mjs` | hold cut at 21 | cleanroom | killed | "twenty-one denials list twenty seqs and 1 more" |
| `scripts/compare-flights.mjs` | floor line at `> 1` | metrics | killed | "a flight with exactly one unread entry prints the floor line" |
| `mcp/metrics.mjs` | `unattributed` added back to the sum | metrics | killed | "a flight whose only unread entries are unattributed prints no floor line" |
| `mcp/metrics.mjs` | `invalid` dropped from the sum | metrics | killed | "a flight with exactly one unread entry prints the floor line" |
| `mcp/metrics.mjs` | `unparsed` dropped from the sum | metrics | killed | "the floor line is printed for a flight with unread entries" |

No mutant survived.

## Pull request checks

`kukulu_status` reports `prChecks` as `{ state: "pending", failing: [] }`. No check has failed. None had finished when I read them, so they are not a finding.

## Spec issues

These are carried from round 1, and I still agree with each:

- I agree with the planner's spec issues in `docs/PLAN.md` (`## Spec issues`). One in particular should become SPEC wording: S-02 read literally would refuse the summarizer's own runner traffic after the archive moves the log. P0-07's "until this run has seen the genesis" is the reading that lets a sandboxed flight finish, and `test/sandbox.mjs` pins it.
- C-10's refusal text tells the caller to "Call kukulu_run_finish to open a new draft". By the time `kukulu_pr_finalize` runs, `kukulu_run_finish` usually refuses, because the flight is summarized and often archived. The text was copied verbatim, as the plan required. SPEC should say "push the branch under a new name" first, or name the step that works.
- Known-gap candidates: none. This is a general-mode repository with no `docs/cleanroom.json`, and no guard rule changed in this flight.

## Manual checks still owed

All are NOT VERIFIED (human) and are copied from `docs/HANDOFF.md`.

Phase 0:

- On Linux with a real engine, in a throwaway copy of a clean-room project: `node scripts/sandbox.mjs run`, then the flight controller, passes its first gate with the genesis at entry 1.
- `KUKULU_SANDBOX_IT=1 node test/sandbox.mjs` passes and leaves no `kukulu-<id>-home` volume.
- `ps` during a run shows no credential value.
- Time a real sandboxed run against the specification's under-two-seconds figure (P0-06).

Phase 1:

- A general-mode flight that archives ends with a summarizer row in its archived `METRICS.json` and `totals.missing` empty.

Phase 2:

- `--shape` fails against the unpatched first template, reports `delivered: false` against the second model's own template, and passes against both patched ones.
- A capture of what the installed Claude Code sends from an interactive session with the plugin loaded has no content item type the shape lacks; if it has, `covers` and `checkedAgainst` are out of date.
- With a runner's `effort` set, does the level reach the runner's request?
- `KUKULU_RUNNER_IT=1` against a real runner: it timed out once in `initialize` and passed on the next run; the cause was not found.

Phase 3:

- A local flight with `permissions.mode: "dontAsk"` and an allow list runs to its end with no prompt, and a command outside the list is denied at once.
- Does `permissions.defaultMode` from `.claude/settings.local.json` take effect in the next session, and does the variable in its `env` reach the harness and the MCP server?
- A headless flight (`claude -p "/kukulu:go-flight"`) runs past ten minutes of one stage.
- With `policies.holdUnclassified` on, a denied call holds the flight and a recorded verdict releases it.

Phase 4:

- `kukulu_metrics` on one of project-g's archived clean-room flights reports a `usage.unread` whose `error` and `invalid` add up to the entries the earlier pricing could not read.

Phase 5:

- The commands in `docs/local-runners.md`, the smoke test included, start a fully local session on the owner's inference host and complete a tool loop.

Owed from earlier releases:

- 0.9.0's check 1 failed on 0.9.0 and is replaced by Phase 1's check.
- 0.9.0's check 2 was met for a swap (seven waits of 14.1 to 18.2 s that match the proxy's log) and not seen for the larger model inside a flight.
- 0.9.0's checks 3 and 4 were met. Check 5 ran, with the one unexplained timeout of Phase 2.
- 0.8.1's manual checks for its Phases 0 to 3 (`docs/flights/v0-8-1/HANDOFF.md`) are still owed, unchanged.

## Notes

- The round-1 log says that `kukulu_mutate` was not run during the fix round, and that the mutants were checked by reasoning or by hand. The re-runs above confirm all of them with the tool.
- In round 1, one `sandbox` assertion failed under load. This round's full `npm test` passed all sixteen suites, `sandbox` (278/278) included. The timing assertions in `test/cleanroom.mjs` and `test/sandbox.mjs` can still flake on a busy machine, as HANDOFF says.
- Carried from round 1 (advisory): `unclassifiedDenials` in `mcp/server.mjs` is a third copy of the `verdicts.unclassified` rule, beside `summarizeEntries` and the verifier. The test that feeds the verifier the same chain keeps them equal. Reusing `summarizeEntries` would remove the copy.
- Carried from round 1 (advisory): in `closeArchivedSpan`, `metricsInputs({ committing: true })` adds one commit even when `gitCommitIfChanged` then finds nothing to commit. That cannot happen while the span's `end` record is new, so it is only an edge case.
