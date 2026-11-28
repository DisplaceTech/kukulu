# Summary: Kūkulu 0.9.1 (build/2026-11-28)

**Merge:** `build/2026-11-28` into `main`, `5786157` → `d38eb4e`, 139 commits, 2 reviews, final verdict **APPROVED** (review 2).

## What was built

**Phase 0, the sandbox (P0-01 to P0-11).** A 0.9.0 attestation bundle is kept as a fixture and still verifies. `node mcp/server.mjs --genesis` writes a flight's genesis without a session, and one function (`genesisDue`) decides when a genesis is due. `sandbox.mjs run` writes the genesis before the harness starts, and the container's entry script waits for a `ready` file. Under `container+proxy`, the proxy and the log socket append nothing and let nothing out until the genesis exists. Credentials reach the engine by name, so no value is on its command line. `stop --remove-home` removes the home volume, and every project command gets `KUKULU_PLUGIN_ROOT`. P0-06 measured `GENESIS_WAIT_MS`.

**Phase 1, records (P1-01 to P1-09).** Logger fixes: a linear active-time scan, and each usage record carries its own stage's round. General-mode usage is now recorded after an archive. New `toolMs`/`longestToolMs` fields, with tool-wait, stage and other seconds in `METRICS.json` and the comparison. New mutant counters. `kukulu_review_submit` refuses a submission that hides survivors (`survivorsReviewed`). The `kukulu_next` call after the summarizer closes the archived summarize span and rewrites `METRICS.json`.

**Phase 2, runners (P2-01 to P2-08).** `runner-probe.mjs --shape` and `activate: "shape"`. `kukulu_next` checks the request shape once per runner and served id. A runner that rejects the shape, or drops a system message, halts the flight. Generated agent files name the served id. A `session` report covers the base URL host, the aliases and unmapped variables. A runner can carry an `effort` level.

**Phase 3, unattended flights (P3-01 to P3-10).** `permissions` (mode plus allow list) can be set in the global file and its profiles, and is refused in `docs/kukulu.json`. `kukulu_agents_sync` writes the allow rules and `defaultMode` into `.claude/settings.local.json`, and later removes only what it wrote. The headless ceiling is lifted. The fifth identical sync or config-show call halts the flight (`REPEAT_LIMIT`), and so does a stage offered three times with nothing done (`STAGE_OFFER_LIMIT`). Stage prompts name their skill file by absolute path. Commit messages go to `.kukulu-scratch/`. A plan with no constraints and no stated reason is refused. `policies.holdUnclassified` holds a clean-room flight until every denial has a verdict.

**Phase 4, the comparison and the carried items (P4-01 to P4-13).** `rolesUsage` takes a rule, and the bundle manifest names it (`usageRule: "last-stop"`). One supersede rule plus `usage.superseded`. Zero-token entries are no longer counted as requests. New `usage.unread` with a floor line in the comparison. Costs are labelled estimates with `rates.asOf`. New cache, tool-call and API-error rows, and a same-model reviewer line. `tree.commits` counts the commit that carries the file. New `kukulu_plan_commit({ dryRun })`. `kukulu_mutate` returns a constraint summary. A merged or closed PR is no longer treated as the flight's own. Changelog headings without brackets are read. A test pins profile policies in state.

**Phase 5, documentation and release (P5-01 to P5-09).** Updates to `docs/local-runners.md`, `docs/sandbox.md`, `docs/metrics.md`, `docs/cleanroom.md`, `docs/operations.md` and README (including an "Upgrading to 0.9.1" section). The 0.9.0 corrections were checked. A link check fetched 23 URLs, all 200, and corrected three sentences (`docs/spikes/P5-07.md`). The release is 0.9.1.

**Review fixes (R1-01 to R1-03).** The floor line now counts only `unparsed`, `error` and `invalid`. New tests pin `rolesUsage`'s last-stop key in both copies, an explicit `survivorsReviewed: false`, and the hold's twenty-entry cut.

## Decisions that shaped it

- Plan: SPEC §8's six phases in order, fully serial, 60 tasks. R-06 comes first in Phase 1 and R-02 last.
- Plan: `npm test` timeout is 1800000 ms, not SPEC's 900000. A busy run took 1,035 s.
- Plan: slug `v0-9-1`, base `main`, `maxRounds` 8 / `maxRoundsHard` 14. No `policies` block, because the running 0.9.0 would refuse `holdUnclassified`.
- Plan: constraints are 0.9.0's 39 rules, SPEC's four new ones, and three plan-level rules: `no-hardcoded-genesis-wait`, `no-hardcoded-shape-max-tokens` and `verdict-tool-controller-only`.
- P4-05: `cost-is-an-estimate` had four base hits, not one. All four were reworded.
- Plan: §9 open questions Q1 to Q9 were not built, except as manual checks or documentation.
- Plan, P5-07: spike files were numbered P0-06 and P5-07 to avoid earlier flights' spike files.
- P0-04: the launcher polls `inspect` every 250 ms, and the entry script polls for `ready` every 100 ms (both fixed). It uses no cid file and no watcher.
- P0-03: an existing genesis is checked before `genesisDue`, so a halted flight answers `written: false` and can be resumed.
- P0-05: the entry script's `main` takes an optional `bridgePort` for tests.
- P0-07: one `run` remembers that it has seen the genesis, so the proxy still lets the summarizer's traffic through after the archive moves the log. Appends still need a genesis. A refusal is a 403 with a body and no record. `makeDecide` is exported for the test.
- P0-08: credential assertions now check bare names, not `NAME=value`.
- P1-01: a request with no `requestId` is a request of its own.
- P1-03: a usage record after an archive is accepted for a non-controller role, or for a session already in `usage.jsonl`.
- P1-04: `validateUsageRecord` accepts seventeen keys, or 0.9.0's fifteen with the two new ones read as null.
- P1-05: existing row labels are unchanged. Four new rows were added, and old fixtures read `not recorded`.
- P1-06: `state.review` is saved by `kukulu_mutate` without a commit and cleared by `kukulu_review_submit`. `mutationRepo` excludes `.kukulu/state.json`.
- P1-06, P1-07: a survivor is `killed: false` with no `inconclusive`. The boolean check runs before the clean-room gate.
- P1-08: the closing `end` record carries the call's time when this process made the archive, and `archived.at` otherwise. Policies come from `finalizeConfig(st)`. One cleanroom assertion now expects the `chore: flight metrics` commit.
- P2-01: a 2xx body that is not JSON gives `ok: true, toolUse: false, delivered: null`. The runner error fixtures are constructed and labelled as such.
- P2-02: `"shape"` warms like `"warm"` until P2-03 adds the shape check. The refusal names the three legal values.
- P2-03: a failed shape probe records no `shape` key. The not-delivered case is `ok: false`.
- P2-05: the config example is unchanged.
- P2-06: the multi-alias line format is fixed. Notes carry no trailing full stop.
- P2-07: the source column reads `model:global effort:runner` when the two differ.
- P3-01: `permissions` is validated in `resolveRouting`, and the refusal texts are SPEC's own. No generic top-level unknown-key refusal was added.
- P3-02: only rules the sync added are recorded and removed. The MCP rule is never removed. The plugin-root rule is recorded.
- P3-02, P3-03: existing assertions changed because the sync now writes the plugin-root rule and the headless variable.
- P3-04: the halt is written at the first refused call and committed as `chore: run halted`. An error result still counts as a call.
- P3-05: only a result with an `agent` counts as an offer.
- P3-04, P3-05, P3-09: counter and policy-count assertions changed.
- P3-06: no existing assertion compared a whole prompt.
- P3-07: the guard does not deny `.kukulu-scratch/`.
- P3-08: a Decisions line `No constraints: <reason>` is accepted. `ONE_RULE` is exported from the harness.
- P3-09: the example names the first unclassified seq, and `<note>` stays literal.
- P4-01: both `rolesUsage` copies are the same twenty lines. The manifest may also name `"sum"`.
- P4-01 to P4-06: metrics assertions and compare fixtures changed with each rule. Fixtures were checked line by line.
- P4-04: a 0.9.0 file prints `usage entries that could not be read: not recorded`. An absent field prints `not recorded`, and a null field prints `n/a`.
- P4-08: a constraint problem's message is the fixture failure or the first hit. A rule that scans `docs/` must exclude `docs/kukulu.json`. A renumber error on a started run is returned as a problem in a dry run.
- P4-09: one review assertion now reads the summary's `failing` list.
- P4-10: `openPrFor()` guards `kukulu_pr_finalize` once, before its first write, only for `pr: draft` with an origin. A `gh` failure counts as no PR.
- P4-11: when the changelog cannot be read and `breaking` is passed, the caller's value is used.
- P4-12: the test passed unchanged on the base, so there is no code change and no changelog line.
- P5-01 to P5-07: documentation states only what the tree and the fetched pages say. P5-06 is an empty commit.
- P5-08: `docs/feedback/2026-11-26-project-h.md` is absent, so it was not edited.

## Assumptions still in play

| Key | Final default | Status |
|---|---|---|
| `GENESIS_WAIT_MS` (`scripts/sandbox-entry.mjs`) | 60000 ms | Measured with the fake engine only (545 ms worst, `docs/spikes/P0-06.md`). Unchanged, and no real engine was measured |
| `SHAPE_MAX_TOKENS` (`scripts/runner-probe.mjs`) | 512 | Still a guess |
| `STAGE_OFFER_LIMIT` (`mcp/server.mjs`) | 3 | Still a guess, from one flight |
| `REPEAT_LIMIT` (`mcp/server.mjs`) | 5 | Still a guess, from one flight |
| `activateTimeoutMs` (`runnerFor`) | 1800000 ms | Unchanged. New load data is in `docs/spikes/P1-07.md` (66 to 80 s for 73 GB). The owner decides |
| `maxRounds` / `maxRoundsHard` | 8 / 14 | Set by the spec (decision 33) |

## Spec issues

- §7's `npm test` timeout of 900000 ms is too short on a busy machine. The plan uses 1800000 ms. Set it back if wanted.
- §5.5 says `cost-is-an-estimate` has one base hit. It had four. SPEC's R-03 phrasing cannot be copied into the scanned docs.
- S-02 read literally refuses the summarizer's traffic after the archive. Proposed wording: "until this run has seen the genesis" (P0-07). The reviewer agrees.
- S-01 and decision 2: a halted flight must stay resumable, so an existing genesis answers `written: false`. After an archive, `run` refuses, so a re-sign or release is run from a plain session.
- R-02 does not say what time the closing `end` record carries. The owner may prefer that old archives are never rewritten.
- R-01: a D-05 independent review of an archived flight is counted in that flight's `kukulu_metrics`. Proposed fixes: a distinct agent name, or ignore unknown sessions.
- R-05: `state.review` dirties the tracked tree between `kukulu_mutate` and `kukulu_review_submit`. A counter under `.kukulu/metrics/` would avoid that.
- §7 claims `docs/kukulu.json` refuses unknown keys. It does not at the top level.
- U-01 refuses `permissions` in `docs/kukulu.json`, but the planner may still write `permissionMode`, including `bypassPermissions`.
- A-01's "recorded" fixtures do not exist. Constructed bodies stand in for them.
- A-02/A-03: between the two tasks, `"shape"` would be accepted and ignored.
- A-03's "same record" was read as `ok: false`.
- C-03 names no line for a 0.9.0 file.
- C-10's refusal says "Call kukulu_run_finish to open a new draft". That usually refuses by then. SPEC should name pushing under a new branch name first.
- C-12 could not be reproduced by reading.
- §8 and §6 E disagree on which task creates `[Unreleased]`.
- D-06's `docs/spikes/<ID>.md` collides across flights and needs a flight prefix.
- §5.6's `GENESIS_WAIT_MS` and `SHAPE_MAX_TOKENS` had no constraint, so plan-level rules were added.

Known-gap candidates:

- Known-gap candidates: none. This is a general-mode repository with no `docs/cleanroom.json`, and no guard rule changed in this flight.

## Manual checks owed

All are NOT VERIFIED (human).

- Phase 0:
  - On Linux with a real engine, in a throwaway copy of a clean-room project: `node scripts/sandbox.mjs run` then the controller passes its first gate with the genesis at entry 1.
  - `KUKULU_SANDBOX_IT=1 node test/sandbox.mjs` passes and leaves no `kukulu-<id>-home` volume.
  - `ps` during a run shows no credential value.
  - Time a real sandboxed run against the under-two-seconds figure.
- Phase 1: a general-mode flight that archives ends with a summarizer row in its archived `METRICS.json`, and `totals.missing` is empty.
- Phase 2:
  - `--shape` fails against the unpatched first template, reports `delivered: false` against the second model's template, and passes against both patched ones.
  - A capture of real Claude Code traffic shows no content item type the shape lacks.
  - A runner's `effort` level reaches the request.
  - `KUKULU_RUNNER_IT=1` once timed out in `initialize`, cause unknown.
- Phase 3:
  - A `dontAsk` flight with an allow list runs without prompts, and a command outside the list is denied at once.
  - `defaultMode` and its `env` from `settings.local.json` take effect in the next session.
  - A headless `claude -p "/kukulu:go-flight"` runs past ten minutes of one stage.
  - `holdUnclassified` holds the flight, and a recorded verdict releases it.
- Phase 4: `kukulu_metrics` on a project-g archived clean-room flight reports `usage.unread`, whose `error` plus `invalid` match the entries the earlier pricing could not read.
- Phase 5: the commands in `docs/local-runners.md`, smoke test included, start a fully local session and complete a tool loop.
- Owed from 0.9.0:
  - Check 1 is replaced by Phase 1's check.
  - Check 2 was met for a swap but not seen for the larger model inside a flight.
  - Checks 3 and 4 were met. Check 5 ran, with the one unexplained timeout.
- Owed from 0.8.1: its Phases 0 to 3 checks (`docs/flights/v0-8-1/HANDOFF.md`), unchanged.

## Review history

- Review 1: CHANGES REQUESTED, 3 findings, 3 fix tasks (review 1, mutation 2, blocked 0), not non-converging.
- Review 2: APPROVED, 0 findings, 0 fix tasks, no recurrence. All round-1 survivors and three mutants of the R1-01 fix were killed.
- Review 2 was a notes-only approval. Its `## Notes` flagged these items without queuing work:
  - The round-1 fixes were checked by reasoning, then confirmed with `kukulu_mutate`.
  - The timing assertions in `test/cleanroom.mjs` and `test/sandbox.mjs` can flake under load.
  - `unclassifiedDenials` is a third copy of the `verdicts.unclassified` rule.
  - `closeArchivedSpan` counts one commit even when nothing is committed, which is an edge case.

## Pipeline friction

- plan, spike-path-collision: `docs/spikes/` is not archived with a flight, so it already holds earlier flights' `<id>.md` files. The planner had to number this flight's spike tasks around them. A flight-prefixed name, or archiving spikes with the flight, would fix it.
- review, tool-misleading-result: `kukulu_mutate` with the targeted suite `node test/{filter}.mjs` and a two-item filter built `node test/'metrics' 'cleanroom'.mjs`. That fails with MODULE_NOT_FOUND and was reported as `killed: true`. The tool should refuse a list filter for a path template, or flag the command as unrunnable.

## Suggested CLAUDE.md additions

- The metrics fixtures under `test/fixtures/metrics/` and the compare expectations are verified row by row against the rules, not copied from output. `test/fixtures/bundles/v0-9-0*` is a 0.9.0 bundle and is never regenerated.
- `test/cleanroom.mjs` has 50 ms and 100 ms timing assertions that flake under load. They pass on a rerun.
- `ONE_RULE` in `test/harness.mjs` is the smallest valid constraint rule. Use it for any test that calls `kukulu_plan_commit` on a plan with no rules.
- `kukulu_plan_commit({ dryRun: true })` runs `checkConstraints` with the candidate `PROGRESS.md` (`progressOverride`), so a rule's `from` activates from the candidate.
- `REPEAT_LIMIT` and `STAGE_OFFER_LIMIT` live on one line each in `mcp/server.mjs`, guarded by `no-hardcoded-loop-limits`.
- The checkpoint key, the controller and `scripts/sandbox.mjs` remain the only place a container engine is spawned. `scripts/sandbox-entry.mjs` and `mcp/relay.mjs` read no key and write no `.kukulu/`.

## Advisory mutation survivors

None.

## Breaking call

Breaking: no — CHANGELOG.md's newest entry, `[0.9.1]`, has no `### Breaking changes` section. Note: the `### Changed` lines say that a clean-room flight whose genesis was written by 0.9.0 fails gate check 3 on 0.9.1, and that `kukulu_agents_sync` must be re-run after updating. An in-flight clean-room user would notice the first. It is an upgrade note, not an interface break, so I agree with no.
