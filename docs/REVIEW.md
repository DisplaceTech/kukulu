# Review: Kūkulu 0.9.1 (build/2026-11-28)

Round: 1

## Verdict

CHANGES REQUESTED

The branch is in good shape. All 46 constraints pass their fixture self-tests and scan clean. Lint and pre-commit pass, and 15 of the 16 suites passed in the full `npm test`. No task is blocked or skipped, and no file outside the SPEC's architecture table changed (`docs/SPEC.md`, `docs/plans/`, `docs/flights/`, `site/`, `docs/site/`, `agents/`, `hooks/`, the guard scripts, `mcp/relay.mjs` and `scripts/compare-bundles.mjs` are all untouched). `test/fixtures/bundles/v0-9-0` has exactly one commit (P0-01), and the version reads 0.9.1 in `package.json`, `.claude-plugin/plugin.json` and `mcp/server.mjs`.

Three things block approval: one spec drift in C-03, and two groups of surviving mutants (category 3).

## Findings

### 1. Category 5 (spec drift), with a category 3 survivor: the comparison's floor line counts `unattributed` (C-03)

- Where: `mcp/metrics.mjs`, `compareMetrics`. `unreadSum` is `Object.values(m.usage.unread).reduce(...)`, so it sums all four keys, `unattributed` included. `scripts/compare-flights.mjs`'s `render` prints `<A|B>: <n> usage entries could not be read; its token and cost totals are a floor` from that sum.
- What is wrong: SPEC C-03 says the line is printed "for each flight whose `unparsed`, `error` and `invalid` sum is above 0". An `unattributed` chain entry belongs to an agent the metrics cannot place, not to a role whose totals it would have raised. So a flight whose only unread entries are unattributed prints a floor line it should not print, and a flight with both kinds prints a count that is too high.
- Survivor in the same rule: `kukulu_mutate` on `scripts/compare-flights.mjs`, replacing `h.unread > 0` with `h.unread > 1`, survived the `metrics` suite. No test has a flight with exactly one unread entry, so "above 0" is untested.
- What would break: a comparison of two clean-room flights says totals are a floor when they are not, and gets the count wrong when they are.
- Minimal fix: sum only `unparsed`, `error` and `invalid` (a `null` counts as 0). `header.<side>.unread` keeps `not recorded` for a file with no `usage.unread`. Then re-check the compare fixtures by the rule.
- Task: P4-04.

### 2. Category 3 (tests): `rolesUsage`'s last-stop key is untested in both copies (C-01, principle 21)

- Where: `mcp/cleanroom.mjs` and `scripts/verify-attestation.mjs`, `rolesUsage(entries, rule)`, in the `"last-stop"` filter `later.session === e.session && later.role === e.role && (later.data.first ?? null) === (e.data.first ?? null)`.
- Survivors, all run with the `attest` suite:
  - `mcp/cleanroom.mjs`: dropping the `first` comparison survived (also under the `metrics` suite).
  - `mcp/cleanroom.mjs`: dropping the `session` comparison survived.
  - `mcp/cleanroom.mjs`: dropping the `role` (agent spelling) comparison survived.
  - `scripts/verify-attestation.mjs`: dropping the `first` comparison survived.
- Killed in the same sweep: making `"last-stop"` the default in `mcp/cleanroom.mjs`, and reading a manifest with no `usageRule` as `"last-stop"` in the verifier.
- What is wrong: the chain that "both copies of rolesUsage agree under each rule" uses has no pair of stops that differ in just one of the three keys. So either copy can lose a key, or both can lose the same one, and nothing fails. SPEC C-01 defines the rule by those three keys: a record supersedes an earlier one with the same `session`, `agent` and `first`.
- What would break: a bundle made by 0.9.1 could drop a real second session's or a second agent's requests from `roles.<role>.usage`, and the verifier would recount the same wrong sums.
- Minimal fix: a fixture chain with three pairs of stops. Each pair shares two of the keys and differs in the third: a different `data.first`; a different `session`; `kukulu-implementer` against `kukulu:implementer`. Feed it to both copies under `"last-stop"` and assert that both records of every pair are counted, with the sums worked out from the fixture. No code change is expected. The test is shared, so one task covers both files.
- Task: P4-01.

### 3. Category 3 (tests): two mechanics in `mcp/server.mjs` are untested (R-05, U-08)

- Survivor 1 (R-05): in `reviewSubmit`, replacing `survivorsReviewed !== true` with `survivorsReviewed === undefined` survived the `review` suite. SPEC R-05 refuses when `survivorsReviewed` "is not `true`", so an explicit `survivorsReviewed: false` must be refused like an absent one. No test passes `false`.
- Survivor 2 (U-08): in `nextDecision`'s hold, replacing `open.length > 20` with `open.length > 21` survived the `cleanroom` suite. The only cut test uses 23 denials. SPEC U-08 says more than twenty entries are listed as the first twenty and `and <k> more`, so the boundary at 20 and 21 is untested.
- Killed in the same sweep: the stage-offer limit (`>=` changed to `>`), `syncSettings` removing a rule it did not record, and `openPrFor` returning the URL of a merged pull request.
- Minimal fix: tests only. In `test/review.mjs`, `survivorsReviewed: false` with survivors and no mutation task is refused with the R-05 text. In `test/cleanroom.mjs`, twenty denials list twenty seqs with no `and … more`, and twenty-one list twenty seqs and `and 1 more`.
- Tasks: P1-07 and P3-09.

## Mutation sampling (round 1)

| File | Mutant | Suite | Result |
|---|---|---|---|
| `mcp/metrics.mjs` | drop the zero-token skip (C-02) | metrics | killed |
| `scripts/cleanroom-log.mjs` | tool-wait union replaced by the plain sum (R-03) | metrics | killed |
| `mcp/cleanroom.mjs` | last-stop key without `first` | attest, metrics | survived |
| `mcp/cleanroom.mjs` | last-stop key without `session` | attest | survived |
| `mcp/cleanroom.mjs` | last-stop key without `role` | attest | survived |
| `mcp/cleanroom.mjs` | default rule `last-stop` | attest | killed |
| `scripts/verify-attestation.mjs` | no `usageRule` read as `last-stop` | attest | killed |
| `scripts/verify-attestation.mjs` | last-stop key without `first` | attest | survived |
| `mcp/server.mjs` | `survivorsReviewed === undefined` | review | survived |
| `mcp/server.mjs` | hold cut at 21 | cleanroom | survived |
| `mcp/server.mjs` | offer limit `>` in place of `>=` | state | killed |
| `mcp/server.mjs` | `syncSettings` removes from the file's own list | routing | killed |
| `mcp/server.mjs` | `openPrFor` without the `OPEN` check | implement | killed |
| `scripts/sandbox.mjs` | `makeDecide` forgets a seen genesis | sandbox | killed |
| `scripts/runner-probe.mjs` | `delivered` is true for any tool call | routing | killed |
| `scripts/compare-flights.mjs` | floor line at `> 1` | metrics | survived |
| `scripts/compare-flights.mjs` | the different-rate-tables clause always on | metrics | killed |
| `scripts/compare-flights.mjs` | same-model line for a `null` | metrics | killed |
| `scripts/compare-flights.mjs` | no `not recorded` unread line | metrics | killed |

## Spec issues

- I agree with each of the planner's spec issues in `docs/PLAN.md` (`## Spec issues`). One in particular should become SPEC wording: S-02 read literally would refuse the summarizer's own runner traffic after the archive moves the log. P0-07's "until this run has seen the genesis" is the reading that lets a sandboxed flight finish, and `test/sandbox.mjs` pins it.
- C-10's refusal text tells the caller to "Call kukulu_run_finish to open a new draft". By the time `kukulu_pr_finalize` runs, `kukulu_run_finish` usually refuses (the flight is summarized and often archived). The text was copied verbatim, as the plan required. SPEC should say "push the branch under a new name" first, or name the step that works.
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

- `kukulu_metrics` on one of project-g's archived clean-room flights reports a `usage.unread` whose `error` and `invalid` add up to the entries the earlier pricing could not read. Finding 1 changes what the comparison's floor line counts, not `usage.unread` itself.

Phase 5:

- The commands in `docs/local-runners.md`, the smoke test included, start a fully local session on the owner's inference host and complete a tool loop.

Owed from earlier releases:

- 0.9.0's check 1 failed on 0.9.0 and is replaced by Phase 1's check.
- 0.9.0's check 2 was met for a swap and not seen for the larger model inside a flight.
- 0.9.0's checks 3 and 4 were met. Check 5 ran, with the one unexplained timeout of Phase 2.
- 0.8.1's manual checks for its Phases 0 to 3 (`docs/flights/v0-8-1/HANDOFF.md`) are still owed, unchanged.

## Notes

- The full `npm test` inside my `kukulu_verify` failed one `sandbox` assertion. The failure tail was cut, so the assertion's name is not known. `node test/sandbox.mjs` then passed 278/278 four times in a row on the same tree. This fits the timing assertions under load that HANDOFF and the P0-05 log describe; it is not a finding. Rerun the full suite on a quiet machine before merging.
- This review ran on the installed 0.9.0 server, so R-05's mutant counters and the survivors refusal were not active. The sources above were set by the rule anyway. `.kukulu/state.json` stayed clean during the mutations for the same reason.
- `unclassifiedDenials` in `mcp/server.mjs` is a third copy of the `verdicts.unclassified` rule, beside `summarizeEntries` and the verifier. The test that feeds the verifier the same chain keeps them equal. Reusing `summarizeEntries` would remove the copy.
- In `closeArchivedSpan`, `metricsInputs({ committing: true })` adds one commit even when `gitCommitIfChanged` then finds nothing to commit. That cannot happen while the span's `end` record is new, so it is only an edge.
