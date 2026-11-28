**Before the sandboxed clean-room flight, run `node scripts/sandbox.mjs run` once from the working tree on Linux in a throwaway copy and see `gate: ok` with the genesis at entry 1 (SPEC §8 Phase 0).** This is not a "do not merge" line.

# Handoff: Kūkulu 0.9.1 (sandbox genesis order, runner shape probe, permissions, loop limits, metrics fixes)

- Branch: `build/2026-11-28`, base `5786157` (main), head `1faddb3` before this file.
- Tasks: 60 done, 0 blocked, 0 skipped, 0 open.
- Final `kukulu_verify` with no files was green: lint, pre-commit, `npm test` with 5,787 assertions across sixteen suites, and all 46 constraints. Commits after the last code task (`P5-08`) are empty task commits and progress commits.
- Pushed at the end of each phase (P0-11, P1-09, P2-08, P3-10, P4-13, P5-09); `kukulu_run_finish` pushes again.
- Tool count stays twenty-seven; no tool was added or removed.

## Blocked and skipped tasks

None.

## Interpretation choices

- P0-03: an existing genesis is checked before `genesisDue`, so a halted flight with a genesis answers `written: false`.
- P0-05: the entry script's `main` takes an optional `bridgePort` so a test can run it without binding port 3128.
- P0-07: `makeDecide` is exported so the test runs the decide function `runSandbox` uses.
- P0-08: the assertion "passes only the credential variables that are set, in order" changed from `NAME=value` to the bare names.
- P1-01: a request without a `requestId` is a request of its own, one second after the previous assistant row.
- P1-03: a usage record is accepted when its role is not null and not the controller, or its session is already in `usage.jsonl`; a controller record with an unknown session is refused.
- P1-04: assertions that counted fifteen usage fields became seventeen (`test/metrics.mjs`, `test/sandbox.mjs`); `test/attest.mjs` keeps fifteen-key records, which stay valid.
- P1-05: existing comparison row labels are unchanged; the four new rows are labelled stage seconds, tool wait, longest tool wait and other. The 0.9.0-form compare fixtures read `not recorded` in every new cell and were checked row by row.
- P1-06: `mutationRepo` in `test/review.mjs` excludes `.kukulu/state.json` (not `.kukulu/`, because `feedback.jsonl` must stay committable); the counters assertion lists the two new counters.
- P1-07: the boolean check of `survivorsReviewed` runs before the clean-room gate.
- P1-08: one assertion in `test/cleanroom.mjs` ("HEAD does not move" after the archive) now expects the one `chore: flight metrics` commit that closes the open summarize span.
- P2-01: a 2xx body that is not JSON gives `ok: true`, `toolUse: false`, `delivered: null`.
- P2-02: the refusal text for `activate` names the three legal values.
- P2-03: a second probe call by a shape runner changed one `test/state.mjs` count to `--warm` calls only; a shape probe that is not ok records no `shape` key (the halts are P2-04).
- P2-05: `templates/kukulu.config.example.json` is unchanged: no profile routes through a router by a prefix.
- P2-06: `session.notes` follow the specification's wording; they carry no trailing full stop.
- P2-07: the routing table's source column reads `model:global effort:runner` when the two sources differ.
- P3-01: the broad-Bash and auto/bypassPermissions refusal texts are the specification's own, without the global-file prefix.
- P3-02, P3-03: existing assertions about the MCP allow rule, the fixed container environment and the settings record changed because the sync now also writes the plugin-root read rule and the headless variable.
- P3-04, P3-05, P3-09: existing counters and policy-count assertions changed (`repeatRefusals`, `stageReoffers`, ten policy keys); the offer-count commit also carries the hook-appended log.
- P3-06: no existing assertion compared a whole prompt.
- P3-08: `ONE_RULE` is exported from `test/harness.mjs`; the `plannedRepo` calls that feed `kukulu_plan_commit` pass it.
- P4-01 to P4-06: existing metrics assertions and fixtures changed with each new rule or row (supersession by `session`, `agent` and `first`; zero-token entries are no longer requests; `usage.unread`; `rates`; cache rows; tool-wait rows). Compare fixtures were regenerated after each added row and checked line by line.
- P4-05: the words the cost constraint forbids were removed from one comment in `mcp/metrics.mjs` and from `docs/metrics.md`.
- P4-08: a constraint problem's `message` is the fixture failure or the first hit as `<file>:<line>: <text>`, with its rule id in `id`; a rule scanning `docs/` must exclude `docs/kukulu.json`, which holds its own pattern.
- P4-09: one assertion in `test/review.mjs` ("...with the hit") became the summary's `failing` list.
- P4-10: a `gh` failure or unparseable output reads as no pull request, so `kukulu_pr_finalize` continues as on 0.9.0.
- P4-11: with a changelog it cannot read and `breaking` passed, the caller's value is used.
- P4-12: the test passed unchanged on the base tree, so no server code changed and there is no changelog line.
- P5-01 to P5-07: documentation tasks. Headings the specification does not name were chosen (`Effort`, `Other things seen`, `What has been tried`); statements are limited to what the specification and the fetched pages say; the model-config page was fetched on 2026-11-28 and quoted as read and not tried. P5-06 found nothing uncorrected, so it is an empty commit. P5-07 fetched 23 URLs (all 200) and corrected three sentences (`docs/spikes/P5-07.md`).
- P5-08: `docs/feedback/2026-11-26-project-h.md` is absent, so nothing was edited.

## ⚠️ ASSUMPTION defaults

| Default | Where | Tuned? |
|---|---|---|
| `GENESIS_WAIT_MS` 60000 | `scripts/sandbox-entry.mjs` | Measured (P0-06, `docs/spikes/P0-06.md`): the slowest run until `ready` was 545 ms with the fake engine, about 110 times under the default. Default unchanged; no real engine was measured |
| `SHAPE_MAX_TOKENS` 512 | `scripts/runner-probe.mjs` | No; no task measures it |
| `STAGE_OFFER_LIMIT` 3 | `mcp/server.mjs` | No; from one flight |
| `REPEAT_LIMIT` 5 | `mcp/server.mjs` | No; from one flight (four identical calls seen in a flight that went on correctly, 76 in one that did not) |
| `activateTimeoutMs` 1800000 ms | `runnerFor` | Not changed. P5-02 added the loads of three flights (66 to 80 s for a 73 GB model, 14 to 18 s for a 20B one, one machine) to `docs/spikes/P1-07.md`; the default is the owner's call |
| `maxRounds` 8, `maxRoundsHard` 14 | this flight's `docs/kukulu.json` | Set by the specification (decision 33) |

## Manual checks (all NOT VERIFIED (human))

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
- Check 2 was met for a swap (seven waits of 14.1 to 18.2 s that match the proxy's log) and not seen for the larger model inside a flight.
- Checks 3 and 4 were met; check 5 ran, with the one unexplained timeout of Phase 2.
- 0.8.1's manual checks for its Phases 0 to 3 (`docs/flights/v0-8-1/HANDOFF.md`) are still owed, unchanged.

## Codebase notes

- The metrics fixtures under `test/fixtures/metrics/` and the compare expectations were verified row by row against the rules, not copied from the code's output; `test/fixtures/bundles/v0-9-0*` is a 0.9.0 bundle and is never regenerated.
- `test/cleanroom.mjs` has 50 ms and 100 ms timing assertions that flake when another process loads the machine; they pass on a rerun.
- `ONE_RULE` in `test/harness.mjs` is the smallest valid constraint rule; use it for any test that calls `kukulu_plan_commit` on a plan with no rules.
- `kukulu_plan_commit({ dryRun: true })` runs `checkConstraints` with the candidate `PROGRESS.md` (`progressOverride`), so a rule's `from` activates from the candidate, not from the file on disk.
- The repeat and offer limits (`REPEAT_LIMIT`, `STAGE_OFFER_LIMIT`) live on one line each in `mcp/server.mjs`; the constraint `no-hardcoded-loop-limits` guards that.
- The checkpoint key, the controller and `scripts/sandbox.mjs` stay the only place a container engine is spawned; `scripts/sandbox-entry.mjs` and `mcp/relay.mjs` still read no key and write no `.kukulu/`.

## Round 1

Review-fix round 1: three tasks, all done, none blocked. Head 3914ee6 before this handoff commit.

- R1-01: `compareMetrics`'s floor-line count sums `usage.unread`'s `unparsed`, `error` and `invalid` only; `unattributed` is excluded. Three tests added in `test/metrics.mjs`; `docs/metrics.md` updated; compare fixtures unchanged (they hold `not recorded`). No CHANGELOG line, since the existing entry describes the floor line generally.
- R1-02: test-only. `test/attest.mjs` proves last-stop supersedes only on matching session, agent spelling and first, in both `rolesUsage` copies. Six hand-made mutants (each of three comparisons, both copies) are caught.
- R1-03: test-only. `survivorsReviewed: false` is refused like an absent value; the hold lists twenty seqs and adds `and <k> more` only above twenty.
- Interpretation: none. `kukulu_mutate` was not run; mutants were checked by reasoning (R1-01, R1-03) or by hand (R1-02).
- Manual checks: none.
