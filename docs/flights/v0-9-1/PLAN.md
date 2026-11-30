# Kūkulu 0.9.1 build plan

Derived from docs/SPEC.md v0.9.1 on 2026-11-27. SPEC.md wins over this file.

## Decisions

- Phases → SPEC §8's six, in order, none merged: the sandbox (S-01 to S-05), records (R-01 to R-06), runners (A-01 to A-06), unattended flights (U-01 to U-08), the comparison and the carried items (C-01 to C-12), documentation and release (D-01 to D-07, E). Sixty tasks. Inside a phase the order is the plan's: R-06 comes first in Phase 1 (its "unchanged record" test is cleanest before R-03 adds keys) and R-02 last; C-07's one header line is built with C-04's.
- The base is green → `main` at `0a2d362` passes `npm run lint` and `npm test` (5,299 assertions in sixteen suites), measured while planning. All 46 constraints of this flight's `docs/kukulu.json` pass their fixture self-test, and every rule without a `from` scans clean on the base. No base-fix task is needed.
- `npm test`'s timeout → 1800000 ms, not SPEC §7's 900000. Measured while planning: that full run took 1,035 s, the `state` suite alone 541 s, because the machine was busy with other work; a second run of `state` alone took 119 s, which puts a quiet full run near 615 s. At 900 s the first run would have failed every task's verification for a reason no task can fix, and this flight adds tests to the slowest suites. The command itself is SPEC's, unchanged. See Spec issues; the owner can set it back with one edit.
- Parallel streams → none; the plan is fully serial, as SPEC's Scope says. Nearly every task edits `mcp/server.mjs`, `scripts/sandbox.mjs`, `scripts/cleanroom-log.mjs`, `mcp/metrics.mjs` or `CHANGELOG.md`.
- Flight slug → `v0-9-1`, the operator's slug and SPEC's own (`flight=v0-9-1`). `docs/flights/v0-9-1/` does not exist.
- `baseBranch` → `main`, the branch the plan is committed on (SPEC §7); build branches are `build/<date>`.
- `maxRounds` 8 and `maxRoundsHard` 14 → SPEC §7 and decision 33. No `policies` block: the running 0.9.0 defaults `archive` to `true`, `finalize` to `"ready"` and `metrics` to `true`, and it would refuse `policies.holdUnclassified` as an unknown policy key.
- "Decided for you" 1 to 33 → recorded as given; tasks cite them as `decision <n>`.
- Constraints → the 39 rules of `docs/flights/v0-9-0/kukulu.json`, every field unchanged and in the same order (principle 19); SPEC §5.5's four (`sandbox-append-after-genesis` from P0-07, `sandbox-credentials-by-name` from P0-08, `no-hardcoded-loop-limits` from P3-04, `cost-is-an-estimate` from P4-05); and three plan-level rules that turn line-expressible statements of SPEC into data, as the plan-build rules require: `no-hardcoded-genesis-wait` and `no-hardcoded-shape-max-tokens` (§5.6's two other one-line ⚠️ ASSUMPTION values) and `verdict-tool-controller-only` (U-08's pin on who can name `kukulu_cleanroom_record`). The three plan-level rules pass on the base and carry no `from`. The file is ASCII-only.
- `cost-is-an-estimate` → SPEC §5.5 says the base has one hit. It has four: the comment in `mcp/metrics.mjs` and three "time spent waiting on a model" sentences in `docs/metrics.md` (lines 38, 50 and 75). The pattern is SPEC's and stands; P4-05 rewords all four, and every later documentation task avoids the five words in the two documents the rule scans.
- `extraVerify` and `mutation.targeted` → SPEC §7: as in `docs/flights/v0-9-0/kukulu.json`, with `scripts/cleanroom-log.mjs` and `scripts/sandbox.mjs` added to the paths that run both guard self-tests; `suite` = `node test/{filter}.mjs`.
- §9 Q1 (shape by default) → not built; `"warm"` behaves as on 0.9.0 (decision 12). Q2 (content item types) → Phase 2's manual check. Q3 (the prompt wait alone) → not built; a prompt is inside tool wait (decision 8). Q4 (a `template` field) → not built (decision 29). Q5 (a tool that reviews an archive) → documentation only (decision 21). Q6 (what a general flight requires of its reviewer) → nothing; reported twice (A-05, C-07). Q7 (a model that cannot follow a stage) → U-04's halt only. Q8 (binding a verdict to the operator) → not built; U-08 pins what exists. Q9 (labels on a one-off prompt's entries) → not built; D-02 item 9 documents it. None needs a spike.
- Tuning → `GENESIS_WAIT_MS` gets P0-06, which measures the genesis step where it can be measured (the server's own `--genesis` run, and `run` to `ready` under the fake engine) and leaves the default to the owner. `STAGE_OFFER_LIMIT` and `REPEAT_LIMIT` get no tuning task: SPEC §5.6 says no test can measure them. `SHAPE_MAX_TOKENS` gets none either: only a real model's reply length can measure it, and the opt-in `KUKULU_RUNNER_IT=1` step prints the `stop` it got (P2-01). `activateTimeoutMs` keeps its default; P5-02 appends decision 30's loads to `docs/spikes/P1-07.md`.
- Spike file names → this flight writes `docs/spikes/P0-06.md` and `docs/spikes/P5-07.md`. `docs/spikes/` already holds earlier flights' files named by task id (P0-04, P1-07, P1-10, P2-03, P2-04, P3-01, P3-13, P4-06, P5-05), so the two spike tasks were numbered to collide with none of them.
- Appendix C, entry script and launcher (S-01) → read. A bind mount is a live view, so a file the launcher creates in the runtime directory appears under the read-only `/run/kukulu`; the entry script polls for it (`fs.existsSync` every `READY_POLL_MS`, a fixed 100 ms) and uses no file watcher. The launcher learns the container is running by polling `<engine> inspect <name>` every 250 ms (`RUNNING_POLL_MS`, fixed) until `State.Running` is true or the engine's client process has exited; `containerArgs` may gain no flag, so no cid file is possible. A container that exits before it was seen running gets no genesis and `run` returns its status.
- Appendix C, the genesis commit under a mount → a bind mount holds no lock on the work tree, and the rehearsal's commit succeeded; no test can show it without an engine, so it is Phase 0's first manual check.
- `--genesis` checks an existing genesis first → a state that already has a genesis answers `written: false` before any "none due" reason is considered. Otherwise a halted sandboxed flight could never be resumed: `run` would exit 1 on the halt, and resuming needs a session inside the sandbox. The "none due" reasons apply only to a state with no genesis.
- "A genesis is due" → one function, `genesisDue(s, st, c, forcedHalt)`, owns every return `nextDecision` makes before its genesis step and the condition itself (P0-03). The reason `--genesis` prints for "none due" is the reason `kukulu_next` would give for that return; for "no policy file" it is `no clean-room policy at <cleanroom.policy>; without one the flight runs in general mode and has no genesis`.
- The proxy after an archive (S-02) → `kukulu_flight_archive` moves the log, so a literal "refuse every connection until the log's first entry is a genesis" would refuse the summarizer's own requests to its runner and end every sandboxed flight before `kukulu_pr_finalize`. One `run` therefore remembers that it has seen the genesis: after that, connections are decided by the policy as before. `appendAfterGenesis` has no such memory, so after the archive nothing is appended (the chain is sealed, and the next flight's log must start with its own genesis). See Spec issues.
- The refusal before a genesis (S-02) → `decide` may return `body` and `record: false`; the proxy answers 403 with that body and calls `record` for nothing.
- R-02's `end` record → stamped with the time of the call when the archive was made by this server process (`archived.at` is not before the process started), which is the documented path; otherwise with `archived.at`, the last moment the flight is known to have been running. An archive whose controller never made the closing call (every flight archived by 0.9.0, `docs/flights/v0-9-0/` included) is thereby closed without a summarize span that runs for days. See Spec issues.
- R-02's policies → `finalizeConfig(st).policies`, the resolution `kukulu_pr_finalize` used for the same flight, decides both `metrics` and `push`.
- `state.review` (R-05) → `kukulu_mutate` saves it to `.kukulu/state.json` without a commit, after its last residue undo, so its own restore never reverts the count; `kukulu_review_submit` removes the key and its commit carries the change. A review that ends without a submission leaves the count for the next `kukulu_next`'s state commit.
- A survived mutant (R-05) → a call whose result has `killed: false` and no `inconclusive`. A call that refused before running its commands counts nothing.
- Appendix C, `USAGE_KEYS` (R-03) → `validateUsageRecord` is strict about the key set, so P1-04 teaches it both sets (seventeen keys, or 0.9.0's fifteen with the two read as `null`). Neither the verifier nor the log socket checks a `usage` entry's `data` keys.
- Appendix C, `rolesUsage` (C-01) → both copies are the same twenty lines and take the entries only; check 12 compares `reported` and `usage` per role with the manifest; `kukulu_attest` is the manifest's one writer. `usageRule` is written after `roles`. A manifest may also name `"sum"`.
- Appendix C, `verdicts.unclassified` (U-08) → the verifier counts `denied` entries with no `human` entry whose `data.kind` is `verdict` and whose target starts `#<seq>:` with one of the three classes; an `egress` refusal is kind `egress`. `summarizeEntries` in `mcp/cleanroom.mjs` is the same rule.
- Appendix C, PLAN.md's Decisions (U-07) → found by the line `## Decisions` and ended by the next `## ` heading (`withDecisions`). The Decisions list is a bullet list, so the line may be written `No constraints: <reason>` or `- No constraints: <reason>`.
- Appendix C, `.kukulu-scratch/` (U-06) → the guard does not deny it. `allow.paths` only exempts `deny.words` matches; a write is denied for a protected path, `deny.paths`, a `pathPatterns` entry or a `deny.words` entry in the path, and `.kukulu-scratch/commit-<ID>.txt` is none of those. The path stays as SPEC names it.
- Appendix C, the plugin root (U-05) → the guard lets an agent read under it unless the policy's own deny lists name that path.
- Appendix C, `gh pr view` (C-10) → six calls: `kukulu_run_finish`'s lookup, `prState` (a report, used by `kukulu_summary_commit` and `kukulu_pr_finalize`), `prChecks` and `prChecksViaApi` (reports for `kukulu_status`), the merge subject's title lookup, and `kukulu_release`'s. `openPrFor()` replaces the first and guards `kukulu_pr_finalize` once, before its first write; the reports keep saying what `gh` says, and `prState` already carries `state`.
- `kukulu_pr_finalize`'s refusal (C-10) → checked once, after the merge-base check and before the first write or push, only when `policies.pr` is `"draft"`, an origin exists and `gh` answers. A pull request that is `MERGED` or `CLOSED` refuses; no pull request at all continues as on 0.9.0.
- Appendix C, `planCommit` (C-08) → `validatePlanTexts` is pure and returns problems; the only throw past the argument checks is `renumber` on a started run. In a dry run that one is returned as a problem (`check: "renumber"`) instead, since a dry run returns problems.
- Appendix C, the unknown-key refusal (§5.1) → `docs/kukulu.json` has none at its top level today (only `policies`, `parallel`, `mutation`, `review`, `cleanroom` and each constraint refuse unknown keys), so `permissions` gets SPEC's own text in `cfgFrom` and no generic refusal is added.
- Appendix C, the fakes → read. `mkFakeProbe` answers every mode from one list, so P2-03 gives `--shape` its own list. `mkFakeGhBin`'s `pr view` already prints `pr.json`, which holds `state`. `mkFakeDocker`'s `run` exits at once, so P0-04 teaches it to stay up until `ready` appears.
- Appendix C, the suites → CONTRIBUTING's table: `routing` owns the probe, config merge, `kukulu_agents_sync` and `kukulu_config_show`; `state` owns `kukulu_next` and `kukulu_plan_commit`; `review` owns `kukulu_review_submit`, `kukulu_mutate`, `kukulu_pr_finalize` and the archive; `implement` owns `kukulu_verify` and `kukulu_run_finish`; `metrics` owns the logger's usage path and `mcp/metrics.mjs`; `cleanroom`, `attest`, `sandbox` and `protocol` as named.
- Appendix C, the plugin-update command (D-05) → `claude plugin update <plugin>@<marketplace>`, read on 2026-11-27 at <https://code.claude.com/docs/en/discover-plugins> ("To update one plugin, … run `claude plugin update <plugin>@<marketplace>` in your shell").
- The recorded runner errors (A-01) → the repository holds neither recording. `test/fixtures/runners/template-error-400.json` carries the two fragments SPEC §6 A quotes in one error object, and `unknown-model-404.json` is a constructed body; the directory's README says which words are SPEC's and that the rest is not a recording.
- `"shape"` before the shape check exists → P2-02 makes `activate: "shape"` run the warm probe exactly as `"warm"` does, so the key is never accepted and ignored; P2-03 adds the second probe.
- A-05's line for several aliases → one line: `this session sends its requests to <host>, and the <a>, <b> and <c> aliases are not mapped (<VAR A>, <VAR B> and <VAR C> are unset). …`, with `alias is` / `is unset` / `Set the variable` for one and `aliases are` / `are unset` / `Set the variables` for more, in the order sonnet, opus, haiku.
- U-01's record → `.claude/kukulu-permissions.json` lists only what a sync added: a rule that was already in the file is the operator's, is not recorded and is never removed. The MCP allow rule is not recorded and is never removed, as on 0.9.0; the plugin-root rule is recorded, so an update of the plugin removes the old version's rule.
- U-01's validation → in `resolveRouting`, so every tool refuses a malformed `permissions` block, as for `runners`; `kukulu_config_show` gains `permissions: { mode, allow, source }`.
- U-03's halt → written at the first refused call when `docs/PLAN.md`, `docs/PROGRESS.md` and `docs/kukulu.json` all exist and the flight is neither halted nor summarized, committed as `chore: run halted`; the lock is left as it is. The sentence about the halt ends the refusal whenever `state.halted` is that loop reason. A call that returned an error still counts as a call.
- U-04's offers → only a result with an `agent` counts (a `restartRequired` result has none). A repeated offer that writes no timeline record commits the state alone as `chore: stage <name>`.
- U-08's example → the refusal's example names the first unclassified seq; `<note>` stays literal.
- C-03's lines → `compare-flights.mjs` prints `<A|B>: usage entries that could not be read: not recorded` for a file without `usage.unread`, which is what "a 0.9.0 file printing `not recorded`" tests.
- New `METRICS.json` fields in the comparison → absent from a file prints `not recorded` (§5.4); present and `null` prints `n/a`.
- README → gains a short `## Upgrading to 0.9.1` (P5-05) holding SPEC §1's nine points, as the 0.9.0 flight added one for its release; SPEC §6 D-05 names the README's other changes.
- Documentation tasks and blocked features → every Phase 5 task describes only what the tree has and names in its log what it left out; none depends on a feature task, so one blocked feature never skips the documentation.
- Changelog → P0-02 creates `## [Unreleased]` above `## [0.9.0] — 2026-11-14` with `### Added`, `### Changed` and `### Fixed`; every later task adds its lines, each citing its requirement. No Breaking changes heading (decision 4). P5-08 renames the heading.
- HANDOFF.md → its first line, in bold, is SPEC §6 E's; it is not a "do not merge" line. It lists §8's manual checks and those still owed from 0.9.0 and 0.8.1.

## Conventions

- Commit template: `CLAUDE.md` `## Commit template`, title `<ID>: <title>`, written to a file and committed with `git commit -F <file>`. `Measurement: n/a` except on P0-06 and P5-02.
- Every task's verification is `kukulu_verify` with its Files touched: `npm run lint`, `pre-commit run --all-files` and `npm test` (about ten minutes on a quiet machine; its timeout is 1,800 s) always; both guard self-tests when a task touches `mcp/cleanroom.mjs`, `scripts/cleanroom-guard.mjs`, `scripts/cleanroom-log.mjs`, `scripts/sandbox.mjs` or the guard fixtures; `npm run check:site` never fires.
- Shared protocols are in `CLAUDE.md` `## Task protocols`: metrics tests, notes not refusals, the fake docker (extended by P0-04), sandbox sockets, clean-room tests, adding a `docs/kukulu.json` key (P3-09), tuning and measuring an assumption (P0-06, P5-02), the changelog (every task), and this flight's two: "Comparison fixtures" and "Loop-limit tests".
- Tests are named by their assertion message; the names below are the messages to use. Write the macron letter in test and script source as a Unicode escape.
- "The running server" is the installed 0.9.0: none of this flight's behavior is active while it runs, so no task may rely on an earlier task's server change being live in the pipeline. This flight's own implementer still writes its commit message wherever the 0.9.0 skill says.
- Each task updates `docs/mcp-tools.md` (the tool's section and, where the description changes, the `TOOLS` entry in `mcp/server.mjs`) and `CHANGELOG.md` in its own commit. The tool count stays twenty-seven.
- A refusal or halt text quoted below is SPEC's; copy it verbatim. `<…>` marks a substituted value.

## Phase 0 — The sandbox

### P0-01: The 0.9.0 bundle fixture and its compatibility test

**Goal:** A bundle made by the unchanged 0.9.0 code is committed as recorded data, and a test proves the working tree's verifier gives it the recorded result.

**Files touched:** `test/fixtures/bundles/v0-9-0/`, `test/fixtures/bundles/v0-9-0.verify.json`, `test/fixtures/bundles/README.md`, `test/attest.mjs`

**Design constraints:**

- SPEC "Compatibility" (first rule), §3 principle 1, Appendix A item 2. This is the flight's first commit and the only one that ever touches `test/fixtures/bundles/v0-9-0/`: the fixture is never regenerated and never edited afterwards. Change no file under `mcp/`, `scripts/`, `hooks/` or `agents/` in this task, and check `git status` is clean before you start, so the bundle is 0.9.0's.
- Generate the bundle with a throwaway script kept outside the repository (never committed). It imports `test/harness.mjs` and follows `summarizedFlight()` in `test/attest.mjs` (a clean-room repo, `kukulu_next`, a two-task plan with `flight: "w1"`, a prompt, `kukulu_run_start`, the two task commits with trailers, one guard denial with its verdict, `kukulu_run_finish`, an APPROVED review, `kukulu_summary_commit`), with these additions before `kukulu_run_finish`: run `scripts/cleanroom-log.mjs` with `runHook` three times, payloads `{ hook_event_name: "SubagentStop", session_id: "s1", cwd: <repo>, agent_type, agent_transcript_path }` and env `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`: (1) `kukulu-implementer` with a temp file holding the first six lines of `test/fixtures/transcripts/agent-full.jsonl`; (2) `kukulu-implementer` with the whole `agent-full.jsonl` (the same agent stopping again: same `session`, same `first`); (3) `kukulu-reviewer` with `test/fixtures/transcripts/subagent.jsonl`. Then call `kukulu_attest` with no evidence and copy `docs/attestation/` to `test/fixtures/bundles/v0-9-0/`.
- Run the script with `HOME` set to a temp directory (the harness passes it to the server and the hooks), so no entry of the log holds the developer's home directory; the server's key is the harness's per-repo temp `KUKULU_CLEANROOM_KEY`. The bundle holds `publisher.pub` and signatures only. Never commit a PEM private key.
- Record the result: `node scripts/verify-attestation.mjs test/fixtures/bundles/v0-9-0 --json` printed to `test/fixtures/bundles/v0-9-0.verify.json` (one JSON line and a newline). It sits beside the directory, not in it, so `git log -- test/fixtures/bundles/v0-9-0` shows one commit.
- Before committing, run `pre-commit run --all-files`. If a hook rewrote a file of the fixture (its hashes would no longer match the manifest), delete the fixture, regenerate it and look for the cause; never hand-edit a fixture file and never add a hook exclusion.
- `test/fixtures/bundles/README.md` gains a `v0-9-0/` entry: made once by plugin 0.9.0's `kukulu_attest` on `main` at the flight's base, with a throwaway key, its signer fingerprint, that its implementer stopped twice so its `roles.implementer.usage` is the 0.9.0 sum of both stops, that its manifest has no `usageRule`, and that it is never regenerated.
- No `CHANGELOG.md` line: the heading does not exist yet (P0-02), and this task changes nothing a user sees.

**Acceptance tests:** `test/attest.mjs`, in a new block after the `v0-7-2` assertions: "the 0.9.0 bundle in test/fixtures verifies" (exit 0 with `--key <its fingerprint>`); "...and the verifier's JSON equals the recorded one, field for field" (the parsed `--json` output deep-equals the parsed `v0-9-0.verify.json`, compared through `JSON.stringify`); "...its manifest names plugin 0.9.0 and no usageRule"; "...its implementer usage is the sum of both stops" (`manifest.roles.implementer.usage.requests` equals the requests of the six-line record plus those of the full record, worked out from the fixture transcript: 2 + 5 = 7); "...and it holds no private key" (no file of the directory contains `PRIVATE KEY`).

**Out of scope:** any change to the verifier, to `rolesUsage` or to `kukulu_attest` (P4-01); `test/fixtures/bundles/v0-7-2/`; the changelog.

**Verification:** `kukulu_verify`; `node test/attest.mjs`; `git status --short` shows only this task's files before the commit.

**Depends on:** none

### P0-02: CHANGELOG [Unreleased] with the update notes

**Goal:** `CHANGELOG.md` has the heading every later task adds its lines under, and already says what an updating user must do.

**Files touched:** `CHANGELOG.md`

**Design constraints:**

- SPEC §6 E, "Compatibility" ("What does not survive the update"), decisions 3 and 4, §8 Phase 0.
- Insert `## [Unreleased]` above `## [0.9.0] — 2026-11-14`, with `### Added`, `### Changed` and `### Fixed`, in that order. No `### Breaking changes` heading, now or in any later task.
- `### Changed` carries two lines now: (1) a clean-room flight whose genesis was written by 0.9.0 fails gate check 3 on 0.9.1, because `scripts/cleanroom-log.mjs` and `mcp/cleanroom.mjs` change, so finish or archive it before updating; general-mode flights are not affected (Compatibility); (2) run `kukulu_agents_sync` after updating, because a generated agent file now names the served id (A-04).
- `### Added` and `### Fixed` each carry one line now, so no heading is empty: under Fixed, that a 0.9.0 attestation bundle is kept as a test fixture and verifies unchanged (Compatibility); under Added, that 0.9.1's requirements are listed below as they land (the release task removes this placeholder line).
- Never write "patented"; write "patent pending".

**Acceptance tests:** `test/plugin.mjs`'s existing "CHANGELOG.md's newest entry is the package version" keeps passing (the newest numbered entry is still 0.9.0); markdownlint passes on the file.

**Out of scope:** renaming the heading and the version (P5-08); any line for a requirement not yet built.

**Verification:** `kukulu_verify`.

**Depends on:** none

### P0-03: node mcp/server.mjs --genesis, and one function for "a genesis is due"

**Goal:** The server can write the genesis entry from the command line, with the same decision and the same entry as `kukulu_next`.

**Files touched:** `mcp/server.mjs`, `test/cleanroom.mjs`, `test/harness.mjs`, `docs/mcp-tools.md`, `docs/cleanroom.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-01 ("The server's part"), "Compatibility" (second rule), §3 principles 2, 5, 9, 13, 15, decision 1, PLAN Decisions (`--genesis` checks an existing genesis first; "A genesis is due"). `server-synchronous`, `server-no-network`, `relay-not-in-server` hold: no `async`, no socket.
- `genesisDue(s, st, c, forcedHalt = null)` owns everything `nextDecision` decides before its genesis step. It returns `{ early: { stage, reason, why } }` for the six returns that come first, in today's order and with today's reason texts (`why` is `no-spec`, `mode-break`, `forced`, `halted`, `awaiting-signing` or `archived`); else `{ due: true }` when the policy file exists and `st.cleanroom` is unset; else `{ due: false, reason }`, where `reason` is `no clean-room policy at <cleanroom.policy>; without one the flight runs in general mode and has no genesis` when there is no policy file and `null` when the state already has a `cleanroom` record. `nextDecision` returns `stage(early.stage, early.reason)` from its answer and calls `cleanroomGenesis` only when `due` is true; it holds no copy of those conditions.
- `cleanroomGenesis` is unchanged: same fields, same `stage: "controller"` and `role: "session"`, same commit `chore: clean-room genesis`. `KINDS` and `CHECKPOINT_KEYS` do not change.
- `node mcp/server.mjs --genesis` (checked once at start-up, after the relay hand-off at the top of the file and before the stdin loop is attached) runs no JSON-RPC loop, prints exactly one JSON line and exits: (1) the state has `cleanroom.genesis` → `{ "ok": true, "genesis": "<hash>", "written": false }`, exit 0; (2) `genesisDue` says `due` → run `cleanroomGenesis`, print `{ "ok": true, "genesis": "<hash>", "written": true }`, exit 0; (3) `early` or `due: false` → `{ "ok": true, "genesis": null, "written": false, "reason": "<early.reason or the no-policy reason>" }`, exit 0; (4) a `ToolError` or `CleanroomError` anywhere (a routing or boundary refusal, a malformed config) → `{ "ok": false, "error": "<the message kukulu_next would give>" }`, exit 1. It calls `checkLayout()` first, as a tool call does. Nothing else is printed on stdout.
- `test/harness.mjs` gains `runGenesis(repo, env = {})`: `spawnSync` of `node mcp/server.mjs --genesis` with `KUKULU_PROJECT_DIR`, the repo's `testKeyFor` key as `KUKULU_CLEANROOM_KEY`, a `KUKULU_CONFIG` naming a file that does not exist and `KUKULU_PROFILE` empty unless `env` overrides them; returns `{ status, line (the parsed JSON), stdout, stderr }`.
- `docs/mcp-tools.md`: a short paragraph in the overview (not a tool section; the tool count stays twenty-seven) on `--genesis`, its four outputs and that `scripts/sandbox.mjs run` is its caller. `docs/cleanroom.md`'s "Genesis, sticky mode and the gate" says the genesis is written by the first `kukulu_next`, or by `--genesis` when the sandbox launcher starts a flight.
- `CHANGELOG.md`, `### Added`: `node mcp/server.mjs --genesis` writes a flight's genesis entry without a session (S-01).

**Acceptance tests:** `test/cleanroom.mjs`: "--genesis in a project with a policy and no state writes entry 1" (the log has one entry, kind `genesis`, and the line is `ok: true, written: true` with that entry's hash); "...and commits it as chore: clean-room genesis"; "a second --genesis prints written: false and appends nothing" (log byte-identical, HEAD unmoved); "none due: no docs/SPEC.md", "none due: no policy file", "none due: a mode break", "none due: a halted flight", "none due: a flight awaiting signing", "none due: an archived flight whose spec has not changed" (each: exit 0, `genesis: null`, the reason text, no log file, HEAD unmoved); "a halted flight that has a genesis answers written: false"; "a routing refusal exits 1 with kukulu_next's text and writes nothing" (a policy with `runners.locality: "local"` and default routing; the `error` starts `clean-room genesis refused: routing:`); "a genesis written by --genesis and one written by kukulu_next have the same keys and the same data apart from head" (two identical repos, one key for both through `KUKULU_CLEANROOM_KEY`; compare `Object.keys(entry)`, `stage`, `role` and `data` with `head` removed); "kukulu_next after --genesis writes no second genesis and passes its gate"; the existing kukulu_next genesis and gate assertions pass unchanged.

**Out of scope:** `scripts/sandbox.mjs` (P0-04); the entry script (P0-05); any change to the gate or to the genesis entry's fields.

**Verification:** `kukulu_verify`; `node test/cleanroom.mjs` (about 150 s; run it in the background).

**Depends on:** none

### P0-04: sandbox.mjs run writes the genesis before the harness starts

**Goal:** `node scripts/sandbox.mjs run` writes the genesis once the container is running and signals it with a `ready` file, or stops the container when no flight can start.

**Files touched:** `scripts/sandbox.mjs`, `test/sandbox.mjs`, `test/harness.mjs`, `docs/sandbox.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-01 ("The launcher's part", its tests), decisions 1 and 2, §3 principles 3, 5, 17, PLAN Decisions (entry script and launcher). Constraints on the file: `sandbox-network-none`, `sandbox-no-escape-flags` (no new engine flag: `containerArgs` does not change in this task), `no-hardcoded-genesis-wait` (the literal 60000 may not appear here), `no-hardcoded-log-socket-timeout`, `scripts-node-builtins`.
- In `runSandbox`, in this order: remove a stale `<runtime dir>/ready`; start the three listeners and the container as today; poll `spawnSync(engine, ["inspect", plan.name])` every `RUNNING_POLL_MS` (a fixed `250`, not a tunable) until its JSON's `[0].State.Running` is `true` or the engine's client process has exited. If the client exited first, skip the genesis step and return its status as today.
- Once running, run `spawnSync(process.execPath, [<plugin root>/mcp/server.mjs, "--genesis"])` with the environment the controller socket gives its children (`env` plus `KUKULU_PROJECT_DIR`, `KUKULU_SANDBOX`, `KUKULU_SANDBOX_ENGINE`, `KUKULU_SANDBOX_HOOKS_PATH`, and without `KUKULU_CONTROLLER_SOCKET`), and parse the last JSON line of its stdout. `ok` with a genesis (written or not) → write the file `ready` into the runtime directory, holding the genesis hash and a newline. `ok` with `genesis: null` → write `sandbox run: no flight to start: <reason>` to stderr, run `<engine> stop <name>`, exit 1. `ok: false` → `sandbox run: <error>`, stop, exit 1. No parseable line → `sandbox run: the genesis step printed no result (exit <status>)`, stop, exit 1. In those three cases the launcher still waits for the client to exit and closes the listeners before it returns 1.
- When `run` returns, by any path, `ready` is removed with `run.json`.
- `mkFakeDocker` in `test/harness.mjs` gains, as "The fake docker" in CLAUDE.md describes: `run` copies `inspect-after-run.json` (when present) to `inspect.json` at its start and removes that `inspect.json` when it exits; with `run-wait-ready` present it polls every 0.1 s, for at most 30 s, for `ready` in the runtime directory (the host side of the `:/run/kukulu:ro` mount) or for `<dir>/stopped`: on `ready` it copies `<the -w directory>/.kukulu/cleanroom/log.jsonl` to `<dir>/log-at-ready.jsonl` (or creates `log-at-ready.missing`), on `stopped` it exits 137, on the time limit it creates `ready-timeout` and exits 1; then, with `run-hold` present, it waits the same way for `<dir>/release` or `<dir>/stopped` before exiting with `run-exit`'s status. `stop` creates `<dir>/stopped`. A directory with none of the new files behaves exactly as before, so the existing `run` tests pass unchanged.
- Every `sandboxRun` in `test/sandbox.mjs`, and the `KUKULU_SANDBOX_IT=1` step's environment, gains a `KUKULU_CLEANROOM_KEY` under a temp directory, so a genesis written by `run` never creates a key in the developer's home.
- `docs/sandbox.md`, "Running a flight": step 4 says the order (container running, genesis written, `ready`, harness started), what `run` now also refuses with the container stopped (no flight to start, a refused genesis), and that `-- --exec` writes the genesis first too.
- `CHANGELOG.md`, `### Fixed`: a sandboxed flight started with `node scripts/sandbox.mjs run` has its genesis as entry 1 and passes its first gate (S-01, patent pending).

**Acceptance tests:** `test/sandbox.mjs`, with the fake docker, `inspect-after-run.json` built from `test/fixtures/docker/inspect.json` as the existing boundary tests build theirs (the `/run/kukulu` source set to this run's runtime directory) and `run-wait-ready`: "run writes the genesis after the container starts" (`calls.log` has the `run` line before any second `inspect` answer, and the run exits 0); "at the moment ready appears the log holds exactly one entry, the genesis" (`log-at-ready.jsonl` has one line of kind `genesis`); "ready holds the genesis hash"; "ready and run.json are gone after run returns"; "a stale ready is removed before the container starts" (a `ready` written before the call is not what the fake saw: `log-at-ready.jsonl` still shows the genesis); "a second run in the same project writes ready at once and appends no second genesis"; "run with no flight to start exits 1" (a state with `halted` and no genesis: stderr is `sandbox run: no flight to start: <reason>`, `calls.log` has `stop kukulu-<id>`, no log file exists); "a refused genesis stops the container and prints the refusal" (routing refused: stderr starts `sandbox run: clean-room genesis refused: routing:`); "a container that exits before it runs gets no genesis" (the plain fake: no log file, status as returned); "run, then kukulu_next over the controller socket, gives gate ok and a genesis at entry 1" (with `run-hold`: wait for `ready`, connect to `controller.sock` in-process, send `initialize` and a `kukulu_next` call, assert `gate.ok` is true and entry 1 of the log is the genesis, then create `release`); the existing `run` and `stop` assertions pass unchanged.

**Out of scope:** the entry script's wait (P0-05); refusing appends before a genesis (P0-07); credentials (P0-08); any change to `containerArgs`.

**Verification:** `kukulu_verify`; `node test/sandbox.mjs`.

**Depends on:** P0-03

### P0-05: The entry script waits for the ready file

**Goal:** Inside the container nothing starts until the launcher has reported a genesis.

**Files touched:** `scripts/sandbox-entry.mjs`, `test/sandbox.mjs`, `docs/sandbox.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-01 ("The entry script's part"), §5.6 (`GENESIS_WAIT_MS`), §3 principles 16, 17. `no-hardcoded-genesis-wait`: the value is written once, as the line `export const GENESIS_WAIT_MS = 60000;` (⚠️ ASSUMPTION; put the comment on the line above, not after the value), and nowhere else in `scripts/sandbox-entry.mjs`, `scripts/sandbox.mjs` or `mcp/relay.mjs`, in any form. The script imports `node:` modules only, never reads a key and never writes under `.kukulu/`.
- `main(argv, { readyPath = "/run/kukulu/ready", waitMs = GENESIS_WAIT_MS, pollMs = READY_POLL_MS } = {})`: start the bridge as today, then poll `fs.existsSync(readyPath)` every `pollMs` (`READY_POLL_MS` is a fixed 100, not a tunable; no file watcher, the directory is a read-only bind mount). When the file exists, start the harness or the `--exec` command exactly as today. When `waitMs` has passed without it, write `sandbox: the launcher did not report a genesis within <n> s; nothing was started` to stderr (`<n>` is `waitMs / 1000`), close the bridge and exit 1. Export the exit decision so a test can run it without the process exiting (for example a `waitForReady({ readyPath, waitMs, pollMs })` that resolves `true` or `false`).
- `docs/sandbox.md` says the entry script waits for `/run/kukulu/ready` and what it prints when the wait ends. `docs/operations.md`'s environment or tunables text gains `GENESIS_WAIT_MS` with its default, its file and its ⚠️ ASSUMPTION status.
- `CHANGELOG.md`, `### Changed`: the container's entrypoint starts the harness only after the launcher's `ready` file appears (S-01).

**Acceptance tests:** `test/sandbox.mjs`, running the entry script with `--exec` and a temp directory as its runtime path (injected, so the test never waits a minute): "the entry script starts its command only after ready exists" (the command writes a marker file; the marker is absent while `ready` is absent and present after the test creates it); "without ready it exits 1 with the message and starts nothing" (`waitMs` 300: the message names `0.3 s`, the marker is absent); "GENESIS_WAIT_MS is exported and is the default wait" (the export is a positive integer; the test does not spell its value).

**Out of scope:** the launcher (P0-04); changing the default.

**Verification:** `kukulu_verify`; `node test/sandbox.mjs`.

**Depends on:** none

### P0-06: Measure the genesis step against GENESIS_WAIT_MS

**Goal:** `GENESIS_WAIT_MS` has a measured before and after on record.

**Files touched:** `docs/spikes/P0-06.md`

**Design constraints:**

- SPEC §5.6 (`GENESIS_WAIT_MS`: ⚠️ ASSUMPTION, "The rehearsal's genesis took under two seconds"), CLAUDE.md "Tuning an assumption". Before = the default of `scripts/sandbox-entry.mjs`. After = what this task measures, with its headroom. The default does not change: a new default is the owner's call.
- Measure with a throwaway script (not committed): (a) the wall time of `node mcp/server.mjs --genesis` in a fresh temp clean-room repo (`cleanroomRepo()` with the template policy, a temp key), ten runs in ten fresh repos, reporting minimum, median and maximum in milliseconds; (b) the wall time from `sandboxMain(["run"])` starting to `ready` appearing, with the fake docker and a `container+proxy` policy, five runs. State plainly that no real engine and no real boundary check was measured, and that SPEC's "under two seconds" came from the rehearsal with docker 29.10.1.
- `docs/spikes/P0-06.md` (markdownlint-clean): the question, the method, the machine in one line, the raw numbers of both series, the before and after values, the headroom (the default divided by the slowest measured run), and the conclusion.
- The commit body's `Measurement:` line and the progress log carry before, after and headroom.

**Acceptance tests:** none added; `test/plugin.mjs`'s documentation checks pass with the new file (track it with `git add` before running the suite).

**Out of scope:** any change to `scripts/` or `mcp/`; changing the default.

**Verification:** `kukulu_verify`.

**Depends on:** P0-03, P0-05

### P0-07: Nothing is appended before the genesis

**Goal:** No path through `scripts/sandbox.mjs` can append to a chain that has no genesis, and nothing leaves the boundary before one exists.

**Files touched:** `scripts/sandbox.mjs`, `test/sandbox.mjs`, `docs/sandbox.md`, `docs/cleanroom.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-02, decision 2, §3 principle 3, PLAN Decisions (the proxy after an archive; the refusal before a genesis). Constraint `sandbox-append-after-genesis` is active from this task: in `scripts/sandbox.mjs` the text `appendEntry(` may appear only on the line `  return appendEntry(logPath, fields);` (indentation free), and no alias such as `const append = appendEntry` may be made. A comment may not spell the call either.
- Export `hasGenesis(logPath)`: `true` when the file exists and its first line parses as an object whose `kind` is `"genesis"`; read only as much of the file as the first line needs. Export `appendAfterGenesis(logPath, fields)`: when `hasGenesis` is false throw `new Error("the chain has no genesis yet")`, else `return appendEntry(logPath, fields);`.
- `startLogSocket` appends through `appendAfterGenesis`, so before a genesis every line is answered `{ "error": "the chain has no genesis yet" }` and nothing is created. The proxy's `record` in `runSandbox` appends through it too, inside its existing `try`.
- `startProxy`: when `decide` returns `allowed: false` with a `body`, that string is the 403's body in place of the default; with `record: false`, `record` is not called for that refusal. Every other refusal behaves as on 0.9.0.
- `runSandbox`'s `decide`: until this `run` has seen a genesis (`hasGenesis(logPath)` was true once; remember it in a local variable for the life of the run) it returns `{ allowed: false, reason: "no genesis yet", body: "kukulu egress: no flight has started in this project", record: false }` for every host, the runner endpoints included. After that it is `egressDecision` as today, even when the archive has since moved the log.
- `docs/sandbox.md` ("Egress" and "The sockets") and `docs/cleanroom.md` (the log section) say: under `container+proxy` entry 1 is the genesis, nothing is appended and nothing is let out before it, the two error texts, and that after the archive the proxy still decides by the policy while nothing more is recorded.
- `CHANGELOG.md`, `### Fixed`: under `container+proxy` the proxy and the log socket append nothing, and let nothing out, until the genesis exists (S-02, patent pending).

**Acceptance tests:** `test/sandbox.mjs`, listeners started in-process on sockets under a short temp directory and closed in a `finally`: "hasGenesis is false for a missing log, an empty log and a log whose first entry is not a genesis"; "appendAfterGenesis throws the chain has no genesis yet and creates no file"; "before a genesis the log socket answers the error and appends nothing"; "before a genesis the proxy answers 403 to an allowed runner endpoint" (the body is `kukulu egress: no flight has started in this project`, `record` was not called, the log is absent; the decide function is the one `runSandbox` uses, exported or built by an exported helper so the test runs the real one); "after a genesis is written the log socket appends as on 0.9.0" (seq 2, `data.source` is `box`); "...and the proxy allows the runner endpoint and records the egress entry"; "once a genesis was seen the proxy still decides by the policy after the log is moved away, and records nothing"; the existing log-socket and proxy assertions pass after their setup writes a genesis first.

**Out of scope:** the launcher's genesis step (P0-04); `scripts/cleanroom-log.mjs` and the guard (they already fail closed on an error reply); the gate.

**Verification:** `kukulu_verify`; `node test/sandbox.mjs`.

**Depends on:** none

### P0-08: Credentials reach the engine by name

**Goal:** No credential value is an argument of the container engine.

**Files touched:** `scripts/sandbox.mjs`, `test/sandbox.mjs`, `docs/sandbox.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-03, decision 5, §3 principle 4. Constraint `sandbox-credentials-by-name` is active from this task: no line of `scripts/sandbox.mjs` may put `=` after one of the four credential names, join a name and a value with `=` on a line that mentions `CREDENTIAL_ENV` or `credentials`, or copy `env[<name>]` into a map on a line that mentions `CREDENTIAL_ENV`. Write the code in exactly this shape so the rule's fixtures describe it: in `planFor`, `credentials: CREDENTIAL_ENV.filter((name) => env[name]),` and no credential in `fixed`; in `containerArgs`, `for (const name of plan.credentials) args.push("-e", name);` after the fixed variables' `-e NAME=value` loop, which stays as it is.
- The engine takes a `-e NAME` value from its own environment, and `runSandbox` already spawns the engine with the launcher's `env`. Nothing else changes: the fixed, non-secret variables stay `-e NAME=value`.
- `docs/sandbox.md` says what this does and does not do: the value is no longer in the process list or in the launcher's arguments, and the engine's `inspect` still shows a container's environment to anyone allowed to use the engine.
- `CHANGELOG.md`, `### Fixed`: the sandbox passes credentials to the engine by name, so no value is on its command line (S-03).

**Acceptance tests:** `test/sandbox.mjs`: "with a credential in the environment no element of the argument list contains its value" (`ANTHROPIC_API_KEY` set to a marker string; no element of `containerArgs(planFor(...))` includes the marker); "...and the list holds -e followed by the bare name"; "the fake docker's calls.log does not contain the value" (a `run` through `sandboxMain`); "a variable that is not set is not named" (`CLAUDE_CODE_OAUTH_TOKEN` unset: the list never names it); "the fixed variables are still NAME=value" (`KUKULU_LOG_SOCKET=/run/kukulu/log.sock` is an element).

**Out of scope:** hiding the environment from `inspect`; the headless variable (P3-03).

**Verification:** `kukulu_verify`; `node test/sandbox.mjs`.

**Depends on:** none

### P0-09: stop --remove-home, and the integration step leaves no volume

**Goal:** An operator, and the integration step, can remove the project's home volume.

**Files touched:** `scripts/sandbox.mjs`, `test/sandbox.mjs`, `docs/sandbox.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-04, Appendix A item 4. `sandbox-no-escape-flags` and `sandbox-network-none` hold.
- `node scripts/sandbox.mjs stop --remove-home` does everything `stop` does, then runs `<engine> volume rm kukulu-<id>-home` and prints `sandbox stop: ok (home volume removed)` in place of `sandbox stop: ok`. A failing `volume rm` (no such volume) is not an error: print the same line. Without the flag `stop` is unchanged and the volume stays. Any other argument after `stop` is a usage error (exit 2, the usage text). `USAGE` gains the line `node scripts/sandbox.mjs stop [--remove-home]` in place of the `stop` line.
- The `KUKULU_SANDBOX_IT=1` step in `test/sandbox.mjs` ends with `sandboxMain(["stop", "--remove-home"], …)` in its `finally`, before the image is removed, so a run leaves no `kukulu-<id>-home` volume.
- `docs/sandbox.md`: "Running a flight" step 5 gains the flag and why a flight's own volume is otherwise kept (it holds the package cache); "The integration step" says it removes its volume.
- `CHANGELOG.md`, `### Added`: `node scripts/sandbox.mjs stop --remove-home` (S-04).

**Acceptance tests:** `test/sandbox.mjs`, with the fake docker: "stop --remove-home removes the home volume after stopping" (`calls.log` has `stop kukulu-<id>` and then `volume rm kukulu-<id>-home`, and stdout is `sandbox stop: ok (home volume removed)`); "stop without the flag removes no volume"; "an unknown stop flag is a usage error" (exit 2, the usage text names `--remove-home`); the existing `stop` assertions pass.

**Out of scope:** removing a volume at the end of a flight; images.

**Verification:** `kukulu_verify`; `node test/sandbox.mjs`. The real-engine step is a manual check (Phase 0).

**Depends on:** none

### P0-10: KUKULU_PLUGIN_ROOT for a project's commands

**Goal:** A project's check command can name a plugin script without the plugin's version in its path.

**Files touched:** `mcp/server.mjs`, `test/implement.mjs`, `test/sandbox.mjs`, `docs/operations.md`, `docs/sandbox.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 S-05. `server-synchronous` holds.
- `runShell` gives every command `KUKULU_PLUGIN_ROOT`, the running plugin's root (`PLUGIN_ROOT`): outside the sandbox through the `env` of the `spawnSync` that starts `mcp/run-command.mjs` (the process environment plus the variable); behind the sandbox as `-e KUKULU_PLUGIN_ROOT=<quoted plugin root>` on the `<engine> exec` line, before `-w`. The plugin is mounted at the same path inside. `runShell` is the one function behind `verify`, `extraVerify`, `parallel.setup` and both kinds of mutation command, so all of them get it; the gate's own self-test call (`inside: false`) gets it too.
- `docs/operations.md` (the environment-variable table and one sentence under Configuration) and `docs/sandbox.md` ("What runs where") say: write `node "$KUKULU_PLUGIN_ROOT/scripts/cleanroom-guard.mjs" --self-test docs/cleanroom.json`, and why a versioned cache path breaks (only the running version is mounted in the container; one project's check failed there after 333 s of otherwise passing checks). `docs/mcp-tools.md`'s `kukulu_verify` section names the variable.
- `CHANGELOG.md`, `### Added`: `KUKULU_PLUGIN_ROOT` in the environment of every command the server runs for a project (S-05).

**Acceptance tests:** `test/implement.mjs`: "a verify command sees KUKULU_PLUGIN_ROOT" (a verify command `printf %s "$KUKULU_PLUGIN_ROOT"`; its `stdoutTail` is the repository root the test server runs from); "...and it names a directory that holds mcp/server.mjs". `test/sandbox.mjs`: "behind the sandbox the exec line carries -e KUKULU_PLUGIN_ROOT" (the fake docker's `calls.log` `exec` line holds `-e KUKULU_PLUGIN_ROOT=` followed by the plugin root, before `-w`); the existing exec assertions pass (update an exact-line expectation where the new option is now part of the line).

**Out of scope:** any other variable; changing how a command's working directory is chosen.

**Verification:** `kukulu_verify`; `node test/implement.mjs`; `node test/sandbox.mjs`.

**Depends on:** none

### P0-11: Phase 0 end: push and record the manual checks

**Goal:** Push the branch and record Phase 0's manual checks for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 0. Follow "Phase-end tasks" in the implement skill: push when the run's policies say `push=on` and a remote exists; make the task's commit an empty one (`git commit --allow-empty`) titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and these three checks, verbatim: (1) on Linux with a real engine, in a throwaway copy of a clean-room project, `node scripts/sandbox.mjs run`, then the flight controller, passes its first gate with the genesis at entry 1 (this also shows the genesis commit works while the container holds the project mount); (2) `KUKULU_SANDBOX_IT=1 node test/sandbox.mjs` passes and leaves no `kukulu-<id>-home` volume; (3) `ps` during a run shows no credential value.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the phase's tree.

**Out of scope:** running any of the three checks; waiting for anyone.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Phase 1 — Records

### P1-01: Three notes on the logger

**Goal:** The logger's active-time scan is linear, it excludes `.kukulu/metrics/` itself, and its source holds no literal macron letter, with the record it produces unchanged.

**Files touched:** `scripts/cleanroom-log.mjs`, `test/metrics.mjs`, `test/cleanroom.mjs`, `docs/metrics.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-06, §3 principles 6, 17. Constraints on the script: `hooks-lazy-cleanroom` (no static import of `mcp/cleanroom.mjs`), `no-hardcoded-target-max` and `no-hardcoded-log-socket-timeout` (the literals 4000 and 2000 may not appear), `scripts-node-builtins`. The script changes, so gate check 3 no longer accepts a genesis written by 0.9.0; P0-02's changelog line already says so.
- The scan: in `usageFromClaudeCode`, build once, before the per-request loop, a `Map` from each conversation row to its position in `conv` and a `Map` from each `requestId` to the last conversation row that carries it. The loop then reads both; it no longer calls `conv.indexOf(row)` and no longer walks `conv` for every request. The counting and timing rules do not change by a single case.
- The exclusion: where the general-mode branch creates `.kukulu/metrics/` and the directory did not exist before, add the line `.kukulu/metrics/` to the clone's `info/exclude` unless it is already there. Find the file without starting a process: `<root>/.git/info/exclude` when `.git` is a directory; when `.git` is a file, read its `gitdir: <path>` line, then that directory's `commondir` file when present, and use `<common dir>/info/exclude`. Any failure is ignored: the hook never blocks anything.
- The comments on lines 2 and 43 that hold the macron letter are reworded without the display name (for example "The clean-room logger" and "not a project of this plugin"); the file then holds no U+016B character and no escape of it is needed.
- `docs/metrics.md`, "Where usage is recorded": the logger adds the exclusion itself when it first creates the directory, as `kukulu_run_start` and `kukulu_next` do.
- `CHANGELOG.md`, `### Changed`: the logger's active-time scan is linear in the transcript, and it excludes `.kukulu/metrics/` itself (R-06).

**Acceptance tests:** `test/metrics.mjs`: "the fixture transcript gives the exact usage record" passes unchanged (the 0.9.0 record of `agent-full.jsonl`: `activeMs` 17000, `toolCalls` 4, `toolErrors` 2, `apiErrors` 1, `cost` null); "a generated transcript of 3,000 requests gives the activeMs the rule gives" (the test writes the transcript: for request `i` a `user` row at second `10i`, an `assistant` row at `10i + 2` and a second `assistant` row of the same `requestId` at `10i + 3`, so `activeMs` is 3000 × 3000 = 9,000,000; it also interleaves one `attachment` row and one row without a `requestId`, whose expected time the test works out from the rule); "the logger adds .kukulu/metrics/ to .git/info/exclude when it creates the directory"; "...once: a second stop adds no second line"; "...and a worktree's exclude file is the common one" (a `git worktree add` directory); "the logger's source holds no macron letter" (the file's text has no code point U+016B; write the test with an escape). `test/cleanroom.mjs`: the 50 ms budgets and the "token use per subagent" assertions pass unchanged.

**Out of scope:** any new key in the record (P1-04); the round (P1-02); what is written after an archive (P1-03); the other notes of the 0.9.0 review (SPEC §2 non-goals).

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P1-02: A usage record's round is its stage's round

**Goal:** A usage record carries the round its stage began in, not the state's counter.

**Files touched:** `scripts/cleanroom-log.mjs`, `test/metrics.mjs`, `docs/metrics.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-04, decision 9. The constraints on the script named in P1-01 hold.
- `stageAndRound()` returns `round` from the same record its `stage` comes from: the last `start` or `end` record of `state.timeline` when it is a `start` (the open span), and that record's integer `round`. With no open span both `stage` and `round` are `null`. `state.round` is no longer read.
- `docs/metrics.md`, the usage record table and "How Claude Code's adapter counts": a record's `round` is the number of fix rounds finished when its stage began, so the first review is round 0; `null` when no span is open.
- `CHANGELOG.md`, `### Fixed`: a usage record's `round` is its stage's round; a review that requested changes no longer carries the next round's number (R-04).

**Acceptance tests:** `test/metrics.mjs`, with `runHook` and a state written by the test: "a reviewer stop after a CHANGES REQUESTED submission carries the span's round, not the state's" (state `round: 1`, timeline ending `{ event: "start", stage: "review", round: 0 }`: the record's `round` is 0); "an approving review carries the span's round"; "no open span gives stage null and round null" (the timeline ends in an `end`); existing assertions that expected `state.round` are updated to the span's round and listed in the commit body.

**Out of scope:** `mcp/metrics.mjs`; how `kukulu_next` writes the timeline.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P1-03: General-mode usage after an archive

**Goal:** A general-mode flight that archives still records its summarizer and the controller's last stops.

**Files touched:** `scripts/cleanroom-log.mjs`, `test/metrics.mjs`, `docs/metrics.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-01, decision 6, §3 principle 6. The constraints on the script named in P1-01 hold. Clean-room mode does not change: with a policy file the script behaves as before and never writes `usage.jsonl`.
- General mode (no policy file) writes a record when the event is `SubagentStop` or `Stop`, `KUKULU_LOG_SOCKET` is unset, and either (a) `docs/kukulu.json` exists (0.9.0's rule, unchanged: a record whose `role` is not `null` is appended), or (b) `.kukulu/state.json` has an `archived` object with a string `dir`, and the record's `role` is one of `planner`, `implementer`, `reviewer`, `summarizer`, or its `session` is not `null` and already appears as the `session` of a line of `.kukulu/metrics/usage.jsonl`. Rule (b) keeps a later, unrelated session's `Stop` out of an archived flight's file.
- After an archive the live state has no timeline, so `stageAndRound()` reads `timeline` from `<root>/<archived.dir>/state.json` when the live state has `archived` and no timeline of its own, by the same rule as for a live one. The summarizer's record then carries `stage: "summarize"`.
- Everything stays inside the existing `try`; every path ends in exit 0 with nothing on stdout or stderr.
- `docs/metrics.md`: "Where usage is recorded" gains rule (b); "Known limits" says that in clean-room mode the summarizer's record and the controller's last stops are not in the chain, because the summarizer seals it: its attestation and the archive come before it stops, so an entry for its own usage would fall after the last signed checkpoint and outside the bundle (its role stays in `totals.missing`). Do not write any of bill, bills, billed, spent or paid in this document.
- `CHANGELOG.md`, `### Fixed`: in general mode the summarizer's usage and the controller's last stops are recorded after the flight is archived (R-01).

**Acceptance tests:** `test/metrics.mjs`, with `runHook` in a repo whose state is `{ archived: { slug, dir, at } }`, whose archive directory holds a `state.json` with a timeline ending in `{ event: "start", stage: "summarize", round: 0 }`, and which has no `docs/kukulu.json`: "a summarizer SubagentStop after an archive writes one record with stage summarize"; "a controller Stop whose session is in the file writes one"; "a Stop of a session not in the file writes nothing"; "a project with neither docs/kukulu.json nor an archive writes nothing" (no `.kukulu/metrics/` appears); "another agent type after an archive writes nothing"; "clean-room mode writes nothing to usage.jsonl after an archive"; the existing general-mode assertions pass unchanged.

**Out of scope:** `kukulu_next`'s rewrite of the archived metrics (P1-08); the chain.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P1-04: toolMs and longestToolMs in the usage record

**Goal:** The usage record says how long the agent waited on tool calls, and how long the longest single wait was.

**Files touched:** `scripts/cleanroom-log.mjs`, `mcp/metrics.mjs`, `test/metrics.mjs`, `test/sandbox.mjs`, `test/attest.mjs`, `test/fixtures/transcripts/tool-waits.jsonl`, `test/fixtures/transcripts/README.md`, `docs/metrics.md`, `docs/cleanroom.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-03 (the adapter), §5.3, "Compatibility" ("a `usage` entry's `data` gains two keys"), decision 8, PLAN Decisions (`USAGE_KEYS`). `metrics-module-pure` and `metrics-harness-neutral`: `mcp/metrics.mjs` names no harness and no transcript field; the transcript is known only to `usageFromClaudeCode`.
- `USAGE_KEYS` has seventeen keys: `toolMs` and `longestToolMs` are inserted after `activeMs`, in that order. `validateUsageRecord` accepts a full record whose keys are exactly the seventeen, or exactly 0.9.0's fifteen (both new keys absent); a record with only one of the two is a problem naming the missing one. Each new key is an integer of at least 0 or `null`. `usageFromChain` fills a key the entry lacks with `null`, as it does today.
- The adapter: for each `tool_use` item with a string `id` in a row's `message.content`, the call's start is that row's timestamp; its end is the timestamp of the first later row holding a `tool_result` item whose `tool_use_id` is that id. A call with no result row, or with a row that has no parseable timestamp, is skipped. `toolMs` is the length of the union of the intervals (sort by start, merge overlaps, sum), so overlapping calls count once; `longestToolMs` is the longest single interval. Both are `null` when no call has both rows. For the controller's record the sidechain rows are already dropped. The adapter cannot tell a permission prompt from the tool's own running time, and does not try.
- `test/fixtures/transcripts/tool-waits.jsonl`, nine lines, timestamps `2026-11-27T10:00:SS.000Z`, no content text beyond what is listed: (1) `user`, :00, one `text` item `go`; (2) `assistant`, :02, `requestId` `req_a`, model `m-one`, usage input 10, output 5, content one `tool_use` with `id` `t1`; (3) `assistant`, :03, `req_a`, same model and usage, content one `tool_use` `t2`; (4) `user`, :05, one `tool_result` with `tool_use_id` `t1`; (5) `user`, :09, one `tool_result` `t2`; (6) `assistant`, :10, `req_b`, usage input 10, output 5, content one `tool_use` `t3`; (7) `user`, :50, one `tool_result` `t3`; (8) `assistant`, :52, `req_c`, usage input 10, output 5, content one `tool_use` `t4` (never answered); (9) `assistant`, :55, `req_d`, usage input 10, output 5, content one `text` item. Worked from the rule: intervals `t1` 2 to 5 s and `t2` 3 to 9 s merge to 7,000 ms, `t3` is 40,000 ms, `t4` is skipped; `toolMs` is 47000 and `longestToolMs` is 40000. The fixture's README entry says so.
- Existing assertions that count fifteen fields in a usage record or entry (`test/sandbox.mjs`'s log-socket usage test, `test/attest.mjs`'s full-record helper, `test/metrics.mjs`) become seventeen; list each in the commit body. The expected record of `agent-full.jsonl` gains `toolMs: null` and `longestToolMs: null` (its `tool_use` items have no `id`); every other value is unchanged.
- `docs/metrics.md`: the usage record table gains the two rows (type, meaning, `null` when); "How Claude Code's adapter counts" says how the intervals are taken, that a wait includes any time the harness was asking for permission, and that the adapter cannot tell the two apart. `docs/cleanroom.md`'s paragraph on the `usage` entry names the two added keys. Write neither document with the words bill, bills, billed, spent or paid.
- `CHANGELOG.md`, `### Added`: a usage record carries `toolMs` and `longestToolMs` (R-03).

**Acceptance tests:** `test/metrics.mjs`: "USAGE_KEYS lists the seventeen fields in order"; "a record with the fifteen keys of 0.9.0 is valid"; "a record with toolMs and no longestToolMs names the missing key"; "toolMs -1 and longestToolMs 1.5 are problems"; "two overlapping calls and one long one give the union and the maximum" (`tool-waits.jsonl`: 47000 and 40000); "a transcript with no tool result gives null for both" (`subagent.jsonl`); "the controller's record leaves a sidechain call out of the tool wait"; "usageFromChain reads a 0.9.0 usage entry with the two keys null". `test/sandbox.mjs` and `test/attest.mjs`: the usage assertions pass with seventeen fields, and check 12's recount is unchanged.

**Out of scope:** `buildMetrics` and the comparison (P1-05); `rolesUsage` in either copy; `KINDS`, `CHECKPOINT_KEYS`.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P1-05: Tool wait, stage seconds and the rest in METRICS.json and the comparison

**Goal:** A role's time in `METRICS.json` separates model wait from tool wait, shows the longest single wait, and says what is left over.

**Files touched:** `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-03 (`buildMetrics`, the comparison), §5.4, §3 principle 7, PLAN Decisions (new fields in the comparison). `metrics-module-pure`, `metrics-harness-neutral`, `compare-flights-imports`. `v` stays 1: every change is an added field.
- Per role, in `roles.<role>`: `toolSeconds` is the sum of the role's counted records' non-null `toolMs`, in whole seconds, `null` when every record's is `null`; `longestToolSeconds` is the maximum of their non-null `longestToolMs`, in whole seconds, `null` likewise; `stageSeconds` is the sum of the role's own stage spans of `state.timeline` in every round (planner `plan`, implementer `implement`, reviewer `review`, summarizer `summarize`; an open span counts up to `now`), `null` when there is no timeline or no span of that stage; `otherSeconds` is `stageSeconds - activeSeconds - toolSeconds`, `null` when any of the three is `null`, and never clamped. The controller's `stageSeconds` and `otherSeconds` are `null`. A role with no usage record has all four `null` with the others.
- `compareMetrics`: after `outputPerActiveSecond`, each role gains four rows labelled `<role> stage seconds`, `<role> tool wait`, `<role> longest tool wait` and `<role> other`. A file in which the field is absent (a 0.9.0 file) shows `not recorded` in that cell; present and `null` shows `n/a`; a role with `usage: null` shows `not recorded` as its other usage rows do.
- Follow "Comparison fixtures" in CLAUDE.md: update `test/fixtures/metrics/compare.expected.txt` and `compare.expected.json` by working the new rows out from the rules, and add the fixture this task's tests name.
- `docs/metrics.md`: the `METRICS.json` table gains the four fields with their sources (§5.4); a paragraph says what each holds, that a prompt is inside tool wait, and that a `longestToolSeconds` far above the project's longest command usually means the agent waited for a human; "Comparing two flights" names the four rows. Write none of bill, bills, billed, spent or paid.
- `docs/mcp-tools.md`'s `kukulu_metrics` section names the four fields. `CHANGELOG.md`, `### Added`: `toolSeconds`, `longestToolSeconds`, `stageSeconds` and `otherSeconds` per role, and their rows in the comparison (R-03).

**Acceptance tests:** `test/metrics.mjs`: "two implement spans and two records give the four values" (a new `test/fixtures/metrics/tool-wait.inputs.json`: implement spans of 3,600 s in round 0 and 1,200 s in round 1; two implementer records with different `first`, `activeMs` 1,000,000 and 500,000, `toolMs` 2,000,000 and 100,000, `longestToolMs` 1,800,000 and 60,000; expected `stageSeconds` 4800, `activeSeconds` 1500, `toolSeconds` 2100, `longestToolSeconds` 1800, `otherSeconds` 1200); "otherSeconds is not clamped" (a negative result stays negative); "no timeline gives stageSeconds null and otherSeconds null"; "records without toolMs give toolSeconds null and otherSeconds null" (0.9.0 records); "the controller has no stageSeconds and no otherSeconds"; "the comparison prints the four rows per role" (the exact text of `compare.expected.txt`); "a 0.9.0 file shows not recorded in the four rows".

**Out of scope:** the adapter (P1-04); cache, tool-call and API-error rows (P4-06); the cost line (P4-05).

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** P1-04

### P1-06: Mutant counters

**Goal:** The flight counts the mutants the reviewer ran and those no test killed, for the review in progress and for the whole flight.

**Files touched:** `mcp/server.mjs`, `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/review.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-05 (first and last bullets), §5.3, §5.4, §3 principle 6, PLAN Decisions (`state.review`; a survived mutant). `server-synchronous`. Follow "Notes, not refusals" in CLAUDE.md.
- `COUNTER_START` gains `mutantsRun: 0` and `mutantsSurvived: 0`. `kukulu_mutate` counts only a call that ran its commands (it reached `results`): `mutantsRun` always, `mutantsSurvived` when the result has `killed: false` and no `inconclusive`. A counter that cannot be written is `countersNote` on the result; the kill decision, the restore and every refusal are unchanged.
- The same call saves `state.review = { round, mutantsRun, mutantsSurvived }` in `.kukulu/state.json`, where `round` is `state.round + 1` (the review in progress); a `state.review` of another round is replaced by fresh counts. Save it after the last `undoMutationResidue`, just before the result is returned, and make no commit. A failure to save is a `countersNote` too.
- `buildMetrics`: `friction.mutantsRun` and `friction.mutantsSurvived` from the counters (`null` without the file or the key). `compareMetrics`: the Friction section gains the rows `mutantsRun` and `mutantsSurvived` after `verifyFailures`; a file without the field shows `not recorded`. Follow "Comparison fixtures" in CLAUDE.md.
- `docs/metrics.md`: the Counters table and the `METRICS.json` table gain the two; `docs/mcp-tools.md`: `kukulu_mutate` says what it counts and that it writes `state.review` uncommitted; `kukulu_status` lists the two counters. Update `kukulu_mutate`'s description in `TOOLS`.
- `CHANGELOG.md`, `### Added`: `mutantsRun` and `mutantsSurvived` in the counters, `kukulu_status.counters`, `METRICS.json` and the comparison (R-05).

**Acceptance tests:** `test/review.mjs`: "a killed mutant counts mutantsRun 1 and mutantsSurvived 0"; "a survived mutant counts both" (`kukulu_status.counters` and `state.review`); "state.review names the review in progress" (`round` is `state.round + 1`); "an inconclusive result counts a run and no survivor"; "a refused kukulu_mutate counts nothing" (a `find` that does not appear in the file); "a counters file that cannot be written is a countersNote and the result is otherwise the same" (a directory where `counters.json` belongs); "a second mutant after the first finds its file clean and restores only its own residue" (`.kukulu/state.json` still holds the count after the second call). `test/metrics.mjs`: "friction carries mutantsRun and mutantsSurvived"; "a 0.9.0 file shows not recorded for both".

**Out of scope:** the refusal in `kukulu_review_submit` and the reset (P1-07); the review-build skill.

**Verification:** `kukulu_verify`; `node test/review.mjs`; `node test/metrics.mjs`.

**Depends on:** none

### P1-07: kukulu_review_submit refuses a submission that hides survivors

**Goal:** A review in which mutants survived cannot queue its fix tasks without saying which came from a survivor.

**Files touched:** `mcp/server.mjs`, `skills/review-build/SKILL.md`, `test/review.mjs`, `test/plugin.mjs`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-05 (second to fourth bullets), decision 10, §3 principles 5, 13, 15, 20. `server-synchronous`; `no-hardcoded-mutation-fix-rounds` (read `c.review.mutationFixRounds`, never write its value).
- `kukulu_review_submit` gains the optional boolean input `survivorsReviewed` (in the tool's `inputSchema` too). A value that is not a boolean is refused with `survivorsReviewed must be a boolean`, before anything else is checked or written. It is ignored in every case but the one below.
- With verdict `CHANGES REQUESTED`, `N` at or below `review.mutationFixRounds`, `state.review.round === N` and `state.review.mutantsSurvived > 0`, no task with `source: "mutation"`, and `survivorsReviewed` not `true`, refuse before any write with exactly: `<n> mutant(s) survived in this review and no fix task has source "mutation". A task written because a mutant survived has source "mutation", whatever else you also found by reading. Correct the sources and resubmit; if none of your tasks comes from a survivor, resubmit with survivorsReviewed: true`, where `<n>` is `state.review.mutantsSurvived`.
- `state.review` is removed from the state when a review is submitted, with either verdict, in the commit the submission already makes.
- The server never relabels a task's `source`.
- `skills/review-build/SKILL.md`: the paragraph on `source` ("Capping mutation-only rounds") gains the rule in the refusal's words: a task written because a mutant survived has source `mutation`, whatever else was also found by reading; the server refuses a submission whose review had survivors and no `mutation` task, and `survivorsReviewed: true` is the answer when none of the tasks comes from a survivor. The skill counts nothing itself.
- `docs/mcp-tools.md`'s `kukulu_review_submit` section: the input, the refusal, the reset. Update the tool's description in `TOOLS`. `CHANGELOG.md`, `### Changed`: `kukulu_review_submit` refuses a submission that hides surviving mutants, and accepts `survivorsReviewed` (R-05).

**Acceptance tests:** `test/review.mjs`: "survivors and no mutation task are refused with the text" (the whole message compared, and REVIEW.md, PLAN.md, PROGRESS.md and HEAD unchanged); "the same submission is accepted with one mutation task"; "...and with survivorsReviewed: true"; "no refusal past mutationFixRounds" (a review round above the configured value); "no refusal with an APPROVED verdict"; "state.review is reset after a CHANGES REQUESTED submission"; "...and after an APPROVED one"; "survivorsReviewed: \"yes\" is refused as not a boolean". `test/plugin.mjs`: "the review-build skill states the survivor rule" (it names `survivorsReviewed`).

**Out of scope:** relabelling sources; changing `review.mutationFixRounds`.

**Verification:** `kukulu_verify`; `node test/review.mjs`.

**Depends on:** P1-06

### P1-08: kukulu_next rewrites the archived metrics after the summarizer

**Goal:** The committed `METRICS.json` of an archived flight includes the summarizer, and its summarize span is closed.

**Files touched:** `mcp/server.mjs`, `test/review.mjs`, `test/state.mjs`, `docs/metrics.md`, `docs/mcp-tools.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 R-02, decision 7, §3 principles 6, 7, 13, PLAN Decisions (R-02's `end` record; R-02's policies). `server-synchronous`. Follow "Notes, not refusals" in CLAUDE.md.
- In `next()`, after `nextDecision()` returned `done` because the flight is archived and the spec has not changed (the live state has `archived`, there is no `docs/PLAN.md`, and the state has neither `awaitingSigning` nor `halted`): read `<archived.dir>/state.json`. When its timeline's last `start` or `end` record is a `start` (an open span), do this once, inside one `withRollback` over the archived `state.json` and `METRICS.json`: (1) append `{ event: "end", stage, round, at }` for that span to the archived `state.json`, where `at` is the time of the call when `Date.parse(archived.at)` is not before this server process started (keep the process's start time in a module constant), and `archived.at` otherwise; (2) when `finalizeConfig(st).policies.metrics` is true, write `<archived.dir>/METRICS.json` from `buildMetrics(metricsInputs())`; (3) commit both as `chore: flight metrics`, with `{ stage: "controller" }`. Then push with `pushBranch(<current branch>, finalizeConfig(st).policies.push)`.
- A failure anywhere in this (a `METRICS.json` path that is a directory, checked before the rollback snapshot; an unreadable archived state; a commit that fails) restores both files and is a one-line `metricsNote` on the result. The decision is still `done`, with its reason unchanged. A second call finds the span closed, writes nothing and moves no HEAD.
- A flight that did not archive is unchanged: its `done` already writes the file. The awaiting-signing `done` is not the archived one and writes nothing. No feedback entry is written: after an archive the feedback file is the next flight's.
- Existing tests that assert `kukulu_next` moves no HEAD after an archive keep passing when their archived state has no open span; where one has an open span, the first call now makes this one commit: update the assertion and name the test in the commit body.
- `docs/metrics.md`, "When METRICS.json is written": replace the sentence about `kukulu_metrics` after the flight with this behavior, and say the pull request therefore gets one commit after `kukulu_pr_finalize`. `docs/mcp-tools.md`: `kukulu_next` (and its `TOOLS` description). `docs/operations.md`, "What the flight leaves behind": the second `chore: flight metrics` commit. Write none of bill, bills, billed, spent or paid in `docs/metrics.md`.
- `CHANGELOG.md`, `### Fixed`: the `kukulu_next` call that follows the summarizer closes the archived flight's summarize span and rewrites its `METRICS.json`, so the committed file includes the summarizer (R-02).

**Acceptance tests:** `test/review.mjs`, one server process through summary, archive and finalize in a general-mode flight, then one valid 0.9.0-shape summarizer record (fifteen keys, `role: "summarizer"`) appended to `.kukulu/metrics/usage.jsonl` by the test: "kukulu_next after the summarizer returns done"; "the archived METRICS.json has a summarizer usage and totals.missing without summarizer"; "the archived state's summarize span is closed"; "HEAD moved by one commit, chore: flight metrics"; "a second kukulu_next moves nothing"; "with policies.metrics false the span is closed and no METRICS.json is written"; "a directory where METRICS.json belongs gives metricsNote and still done" (HEAD unmoved, the archived state byte-identical); "an archive made before this process started is closed at archived.at" (a second server process over a copy of the archived repo: the `end` record's `at` equals `archived.at`). `test/state.mjs`: "kukulu_next after an archive with a closed span moves no HEAD and leaves .kukulu/state.json byte-identical".

**Out of scope:** `tree.commits` (P4-07); the clean-room chain (sealed at the archive: no entry is written); `kukulu_pr_finalize`.

**Verification:** `kukulu_verify`; `node test/review.mjs`; `node test/state.mjs` (about 120 s; run it in the background).

**Depends on:** none

### P1-09: Phase 1 end: push and record the manual check

**Goal:** Push the branch and record Phase 1's manual check for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 1. Follow "Phase-end tasks" in the implement skill; the task's commit is an empty one titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and the check: a general-mode flight that archives ends with a summarizer row in its archived `METRICS.json` and `totals.missing` empty.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the phase's tree.

**Out of scope:** running the check.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Phase 2 — Runners

### P2-01: runner-probe.mjs --shape

**Goal:** The probe can send one request shaped like the harness's own and say whether the runner accepted it, called the tool and returned the code.

**Files touched:** `scripts/runner-probe.mjs`, `test/routing.mjs`, `test/fixtures/runners/`, `docs/routing.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-01, §5.6 (`SHAPE_MAX_TOKENS`, `HARNESS_SHAPE.checkedAgainst`), §3 principles 10, 11, 16, 17, decision 11, PLAN Decisions (the recorded runner errors). Constraints: `probe-node-only` (`node:` imports only, no sibling file), `no-hardcoded-shape-max-tokens` (512 is written once, as the line `export const SHAPE_MAX_TOKENS = 512;`, with its ⚠️ ASSUMPTION comment on the line above), `one-hash-one-signature`, `scripts-node-builtins`. No shebang; the CLI runs only as the entry script.
- Usage gains a third line: `node scripts/runner-probe.mjs --endpoint <http(s)://host[:port]> --shape <served id> [--timeout-ms N] [--token-env NAME]`. Exactly one of `--models`, `--warm` and `--shape` must be given; `--shape` with no id, or followed by another option, is a usage error (exit 2, `runner-probe: --shape needs a served model id`, then the usage text).
- `export const HARNESS_SHAPE = { checkedAgainst: "Claude Code 2.1.332", checkedOn: "2026-11-27", covers: ["roles", "text-items", "delivery"], system, messages, tools }`, holding SPEC A-01's request with `{code}` marking the code's place in the second message's text. The comment above it says the harness's request shape changes between releases and that this constant is the only place to update. No other line of the repository's code spells the shape.
- `--shape` sends one `POST /v1/messages` with the header `anthropic-version: 2023-06-01`, the token headers as `--warm` sends them, and the body SPEC A-01 gives: `model` is the served id; `max_tokens` is `SHAPE_MAX_TOKENS`; `system` is the string `You are answering a readiness check.`; `messages` is the user message (content a list with one text item, `Call the kukulu_ready tool. Its code argument is given in the next message.`) followed by a `system`-role message (content a list with one text item, `The code is <code>. Call kukulu_ready with it now.`); `tools` is the one `kukulu_ready` definition with its `input_schema`. `<code>` is eight hex characters drawn for this request (`randomBytes(4)` of `node:crypto`). No `tool_choice`, no effort level.
- Output, one JSON line: on a 2xx, `{ ok: true, status, ms, reported, toolUse, delivered, stop, checkedAgainst, covers }`. `reported` is the body's `model` or `null`. `toolUse` is `true` when the response's `content` holds a `tool_use` block, `null` when it holds none and `stop_reason` is `max_tokens`, `false` otherwise. `delivered` is `true` when a `tool_use` block's `input.code` equals the code sent, `false` when there is a `tool_use` block and none carries it, `null` when there is no `tool_use` block. `stop` is the response's `stop_reason` or `null`. A 2xx body that is not JSON gives `toolUse: false`, `delivered: null`, `stop: null`. On failure, `{ ok: false, status, ms, error }` exactly as `--warm`, with the token redacted before the text is cut. Exit 0 when `ok`, 1 otherwise, 2 for a usage error. `ok` says only that the runner accepted the request.
- `test/fixtures/runners/`: `template-error-400.json` holds one line, `{"error":{"code":400,"message":"Unable to generate parser for this template. Jinja Exception: System message must be at the beginning.","type":"invalid_request_error"}}`; `unknown-model-404.json` holds `{"error":"model not found"}`; `README.md` says the two quoted sentences of the first are the fragments SPEC §6 A records from `llama-server` build 8245 (2026-11-26), that the object around them and the whole second file are constructed, and that neither is a recording.
- The opt-in `KUKULU_RUNNER_IT=1` step in `test/routing.mjs` also runs `--shape` against the first served id and prints `# shape: toolUse <v>, delivered <v>, stop <v>`; it asserts only that the probe printed one JSON line.
- `docs/routing.md`, "Checking a runner by hand": the third form, its output fields, what `ok` does and does not say, and that the shape is a copy of what Claude Code 2.1.332 sent on 2026-11-27, with text items only. In documents, the changelog and skills, never write the request's tool by its identifier: `test/plugin.mjs` fails on any `kukulu_`-prefixed identifier in prose that is not a server tool. Write "the readiness tool the request defines".
- `CHANGELOG.md`, `### Added`: `runner-probe.mjs --shape` (A-01, patent pending).

**Acceptance tests:** `test/routing.mjs`, against a `node:http` server the test starts on `127.0.0.1` port 0 and closes in a `finally`, the script run with `spawn`: "the shape request has a string system, the two messages in order with those roles and list content, and exactly one tool" (the body the fake received); "max_tokens equals the exported SHAPE_MAX_TOKENS" (the test reads the export and does not spell the number); "the code is eight hex characters and differs between two runs"; "the code appears only in the later system message"; "a reply that returns the code gives toolUse true and delivered true"; "a reply with another code gives delivered false"; "a tool call with no code gives delivered false"; "a text reply gives toolUse false and delivered null"; "stop_reason max_tokens with no tool block gives toolUse null"; "the success line carries stop, checkedAgainst and covers"; "the recorded template error gives ok false, exit 1 and the error's first words" (`HTTP 400: ` followed by the fixture's text); "a 404 for an unknown model gives ok false and exit 1"; "the token reaches the fake in both headers and is absent from the output when the fake echoes it"; "--shape with no id is a usage error"; "--shape with --warm is a usage error"; the existing `--models` and `--warm` assertions pass unchanged.

**Out of scope:** the server (P2-02, P2-03); other content item types (none was captured); `tool_choice`.

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P2-02: activate: "shape"

**Goal:** A runner can be configured with `activate: "shape"`, which is validated like `"warm"` and warms the model as `"warm"` does.

**Files touched:** `mcp/server.mjs`, `test/routing.mjs`, `test/state.mjs`, `docs/routing.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-02, §5.1, decision 12, PLAN Decisions (`"shape"` before the shape check exists). `server-synchronous`, `server-no-network`, `no-hardcoded-activate-timeout` (the default stays on its one line).
- `validateRunners` accepts `"none"`, `"warm"` and `"shape"`; the refusal becomes `runners.<name>.activate must be "none", "warm" or "shape"` (with the `where` prefix the existing message has). Every rule 0.9.0 applies to `"warm"` applies to `"shape"`: an endpoint is required (the existing text, saying `activate is "shape"`), the default `activateTimeoutMs` is checked against the MCP timeout, and the whole block stays refused on `anthropic`.
- `activateRunner` treats `"shape"` as `"warm"` in this task: the warm probe runs, its wait is recorded and a failure halts, exactly as for `"warm"`. A runner set to `"warm"` or `"none"` behaves as on 0.9.0. The routing table's `activate` column and `kukulu_config_show` show `shape`.
- `docs/routing.md`'s runner table: `.activate` is `"none"`, `"warm"` or `"shape"`; one sentence says `"shape"` does everything `"warm"` does and adds the shape check. `docs/mcp-tools.md`: `kukulu_config_show`.
- `CHANGELOG.md`, `### Added`: `activate: "shape"` (A-02).

**Acceptance tests:** `test/routing.mjs`: "activate \"hot\" is refused with the three legal values" (the exact text); "activate shape without an endpoint is refused"; "activate shape with the default timeout at the MCP limit is refused" (a `tempPlugin()` whose `.mcp.json` timeout the test sets; never spell the plugin's own limit); "a shape runner shows activate shape in config_show and the table". `test/state.mjs`, with `mkFakeProbe()`: "a shape runner is warmed before its stage as a warm one is" (one `--warm` call, an `activate` record, `activation` on the result); "a warm runner behaves as on 0.9.0".

**Out of scope:** the shape probe in `kukulu_next` (P2-03); the halts (P2-04).

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P2-03: The shape check in kukulu_next

**Goal:** Before a stage on a runner set to `"shape"`, `kukulu_next` proves once per runner and served id that the runner accepts the harness's request shape, and records what it saw.

**Files touched:** `mcp/server.mjs`, `mcp/metrics.mjs`, `skills/go-flight/SKILL.md`, `test/state.mjs`, `test/metrics.mjs`, `test/cleanroom.mjs`, `test/harness.mjs`, `docs/mcp-tools.md`, `docs/metrics.md`, `docs/local-runners.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-03 (the accepted case, the rules, the go-flight line, the limit), §5.3, decision 11, §3 principles 5, 9, 11. `server-synchronous`, `server-no-network`: the probe runs through `spawnSync`, the server opens no socket and never reads the token variable. `metrics-module-pure`.
- `runProbe` gains the mode `shape` (`--shape <served>`). In `activateRunner`, for a role whose runner has `activate: "shape"`: run the warm probe first, unchanged. If it succeeds and `state.timeline` holds no `activate` record with this `runner` and `served` whose `shape.ok === true` and `shape.delivered !== false`, run the probe once more with `--shape` and the same `activateTimeoutMs`. So the shape check runs once per runner and served id in a flight, and again after a failure. A runner set to `"warm"` never runs it.
- Accepted and delivered (`ok` true and `delivered` `true` or `null`): the `activate` record and the result's `activation` both gain `shape: { ok: true, toolUse, delivered, ms, checkedAgainst }` (from the probe's line). The record's own `ms` stays the warm wait. When `toolUse` is `false` and `policies.feedback` is on, one feedback entry with `category: "runner-shape"` joins the timeline commit: `runner <name> accepted the harness's request shape for <served> but its reply held no tool call (stop: <stop>). A stage needs tool calls; run the smoke test in docs/local-runners.md before a long flight.` It is a note, never a halt. `toolUse: null` and `true` log nothing.
- `shape.ms` is added to the runner's total in `kukulu_status.activateSeconds` and in `wall.activateSeconds` (`wallOf` in `mcp/metrics.mjs`): a successful record contributes `ms + (shape?.ms ?? 0)`.
- Nothing reaches the chain: in clean-room mode the stage's `start` entry carries `data.activate: { runner, served, reported, ms }` exactly as on 0.9.0, with no `shape` key. No token value reaches the record, the result or the feedback entry.
- A parallel wave checks once, for the wave's role, as the warm probe does.
- `mkFakeProbe()` in `test/harness.mjs` gains `shapeAnswers(list)`: a run whose arguments include `--shape` prints the next entry of `<dir>/shape.json` (its own counter, the last entry repeating); every other run answers from `answers.json` as today. The default shape answer is `{ ok: true, status: 200, ms: 800, reported: "qwen38-27b", toolUse: true, delivered: true, stop: "tool_use", checkedAgainst: "Claude Code 2.1.332", covers: ["roles", "text-items", "delivery"] }`.
- `skills/go-flight/SKILL.md`, loop step 1: when `activation.shape` is present with `ok` true, print after the `ready in` line `runner <name>: accepts the harness's request shape` followed by a space and `(tool call: yes, content delivered)` when `toolUse` is true, `(tool call: no)` when it is false, or `(tool call: not shown)` when it is null. The skill decides nothing from it.
- `docs/mcp-tools.md` (`kukulu_next`, `kukulu_status`, and the `TOOLS` description of `kukulu_next`), `docs/metrics.md` (`wall.activateSeconds` includes the shape probe's wait) and `docs/local-runners.md` ("What activation measures": the shape check and the limit it cannot remove, in SPEC's words: the shape is a copy of what one harness release sent, with text items only, and the smoke test with the real harness is what proves a runner). Write none of bill, bills, billed, spent or paid in the last two.
- `CHANGELOG.md`, `### Added`: with `activate: "shape"`, `kukulu_next` checks once per runner and served id that the runner accepts the harness's request shape (A-03, patent pending).

**Acceptance tests:** `test/state.mjs`, with the fake probe and a profile routing the implementer to a `shape` runner (its generated agent file written by `kukulu_agents_sync` in an earlier server process): "an accepted, delivered shape is recorded on the activate record" (`shape` has the five keys); "...and on the result's activation"; "the record's ms stays the warm wait"; "the next stage on the same runner and id runs no second shape probe" (the fake's call log); "a different served id runs one"; "toolUse false writes one runner-shape feedback entry with the text"; "toolUse null writes none"; "a warm runner never runs the shape probe"; "activateSeconds includes shape.ms"; "a wave checks once". `test/metrics.mjs`: "wall.activateSeconds adds a record's shape.ms". `test/cleanroom.mjs`: "the clean-room start entry's activate keys are runner, served, reported, ms and nothing else".

**Out of scope:** the two halts (P2-04); the probe script (P2-01); the documentation sections on templates (P5-01).

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background); `node test/metrics.mjs`.

**Depends on:** P2-01, P2-02

### P2-04: A runner that rejects or drops the harness's request halts the flight

**Goal:** A stage never starts on a runner that rejected the harness-shaped request or dropped its later system message.

**Files touched:** `mcp/server.mjs`, `test/state.mjs`, `docs/mcp-tools.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-03 (Rejected; Accepted, not delivered; the rules), decision 11, §3 principles 6, 11, 20. `server-synchronous`, `server-no-network`.
- Rejected (the shape probe's line has `ok: false`): the `activate` record is written with `ok: false` and `shape: { ok: false, ms }`, `activateFailures` is incremented, `state.halted` is set and `kukulu_next` returns `stage: "halt"` with exactly: `runner <name> answered a one-token request for <served> but rejected a request shaped like the harness's (<error>). No stage can run on it as it is served now. See "When the runner rejects the harness's requests" in docs/local-runners.md, fix the runner, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`. `<error>` is the probe's `error`, which the probe has already redacted.
- Accepted, not delivered (`ok` true and `delivered === false`): the record is written with `ok: false` and `shape: { ok: true, toolUse: true, delivered: false, ms, checkedAgainst }`, the same counter, and a halt with exactly: `runner <name> accepted a request shaped like the harness's for <served>, but the reply did not carry the code sent in a system message after the first user message: the runner's chat template drops such messages. A stage on it would lose the harness's later instructions without an error. See "When the runner drops a later system message" in docs/local-runners.md, fix the template, then resume: kukulu_run_resume({ reason: "<what you fixed>" })`.
- Both halts take the path the failed warm activation takes today (the record in the timeline, `chore: stage end`, the counter bumped after the metrics directory's reset) and both are cleared by `kukulu_run_resume`. After a resume the shape probe runs again, because no record satisfies `shape.ok === true && shape.delivered !== false`. A failed record adds nothing to `activateSeconds`.
- `docs/operations.md`, "Halts": the two halts, what causes each and how to resume; the count of things that halt a flight in that section's first sentence is updated. `docs/mcp-tools.md`: `kukulu_next` and its `TOOLS` description.
- `CHANGELOG.md`, `### Added`: a runner that rejects the harness's request shape, or drops a system message that follows a user message, halts the flight before the stage (A-03, patent pending).

**Acceptance tests:** `test/state.mjs`: "a rejected shape halts with the text" (the whole reason compared, with the fake's error in it); "...writes an activate record with ok false and shape { ok: false, ms }"; "...and counts activateFailures"; "kukulu_run_resume clears it and the shape probe runs again"; "an accepted, undelivered shape halts with the text"; "...and its record carries delivered false"; "...and after a resume the shape probe runs again"; "neither halt's reason, record or feedback holds the token's value" (a marker in the variable `tokenEnv` names); "a failed shape adds nothing to activateSeconds".

**Out of scope:** `docs/local-runners.md`'s two template sections, which the halt texts name (P5-01 writes them; the names are fixed here); the accepted path (P2-03).

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background).

**Depends on:** P2-03

### P2-05: The agent file names the served id

**Goal:** A generated agent file asks the runner for the id the probe asks for.

**Files touched:** `mcp/server.mjs`, `test/routing.mjs`, `docs/routing.md`, `docs/mcp-tools.md`, `templates/kukulu.config.example.json`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-04, decision 13, Appendix A item 6. `server-synchronous`.
- `renderAgentFile` writes `model: <served id>` for a role whose runner is a configured one (a runner that is neither `null` nor `anthropic`), and the model string as given for a role on the `anthropic` runner or on no runner. Nothing else changes: `kukulu_next`'s `model`, the routing table's `model` column, the genesis roles, `identities` lookups, `familyOf` and `agentToolModel` all keep the model string.
- `kukulu_config_show`'s `agentsStale` then reports files written by 0.9.0 as stale, and `kukulu_agents_sync` rewrites them; no migration code is needed.
- `docs/routing.md`: the served-id paragraph says the generated agent file carries the served id, so the warm probe, the shape probe and the stage's first request all ask for the same id; the claude-code-router section says a router that needs the prefixed string keeps it with `servedAs: { "<model string>": "<model string>" }`. `docs/mcp-tools.md`: `kukulu_agents_sync`. `templates/kukulu.config.example.json` gains nothing it does not need: leave it as it is unless a profile in it routes through a router by a `match` prefix (none does today).
- `CHANGELOG.md`, `### Changed`: a generated agent file names the served id for a role on a configured runner; run `kukulu_agents_sync` after updating (A-04).

**Acceptance tests:** `test/routing.mjs`: "a role on spark/qwen38-27b with prefix spark/ renders model: qwen38-27b"; "a servedAs entry is what the file names"; "a servedAs entry mapping the model string to itself keeps the string"; "an Anthropic alias is unchanged"; "a model no runner matches is unchanged"; "kukulu_next's model is still the model string"; "an agent file written with the prefixed string is reported stale, and a sync rewrites it".

**Out of scope:** the probe; a new runner key to choose the behavior (decision 13 rules it out).

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P2-06: session: what the session will send

**Goal:** Before a flight, the operator can see which model aliases the session leaves unmapped and which roles it cannot reach.

**Files touched:** `mcp/server.mjs`, `skills/go-flight/SKILL.md`, `test/routing.mjs`, `test/plugin.mjs`, `docs/mcp-tools.md`, `docs/routing.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-05, decision 14, Appendix A item 7, §3 principles 11, 20, PLAN Decisions (A-05's line for several aliases). `server-synchronous`. The go-flight skill keeps `model: sonnet`.
- `kukulu_config_show` and `kukulu_agents_sync` gain `session`, from one helper reading the server's own environment: `{ baseUrl, aliases: { sonnet, opus, haiku }, model, notes }`. `baseUrl` is the `host` of `ANTHROPIC_BASE_URL` parsed as a URL (host and port, never userinfo, path or query), or `null` when unset or unparseable. `aliases` are `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL`, each the value or `null`. `model` is `ANTHROPIC_MODEL` or `null`. No token variable (`ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`) is read at all.
- `notes` holds one line for each of these that applies, in this order. (1) `baseUrl` is set, its hostname is not `api.anthropic.com`, and at least one alias is unset, one line naming every unmapped alias in the order sonnet, opus, haiku: for one, `this session sends its requests to <host>, and the <alias> alias is not mapped (ANTHROPIC_DEFAULT_<ALIAS>_MODEL is unset). The flight controller asks for sonnet; a runner that does not serve it ends the session at once. Set the variable to a model the runner serves`; for several, the same with `the <a> and <b> aliases are not mapped (<VAR A> and <VAR B> are unset)` or `the <a>, <b> and <c> aliases are not mapped (<VAR A>, <VAR B> and <VAR C> are unset)` and `Set the variables to models the runner serves`. (2) the same `baseUrl` condition and a role that resolves to the `anthropic` runner, one line per such role in the order planner, implementer, reviewer, summarizer: `<role> is routed to <model> on the anthropic runner, but this session sends every request to <host>`. (3) the reviewer's model string equals the implementer's: `the reviewer and the implementer are both <model>; general mode allows it, and a review by the implementer's own model has been seen to pass faults an independent check found`.
- `notes` never refuses and never halts. With `KUKULU_SANDBOX` set (the server runs behind the controller socket and cannot see the harness's environment) `session` is `null`.
- `skills/go-flight/SKILL.md`, "Before the loop": after printing `table`, print each line of `session.notes` on its own line, prefixed `note: `; print nothing when `session` is `null` or has no notes. The skill decides nothing from them.
- `docs/mcp-tools.md`: both tools' sections (and `TOOLS` descriptions). `docs/routing.md`: one paragraph on `session` and its three notes, saying that under the sandbox the check is run outside.
- `CHANGELOG.md`, `### Added`: `session` in `kukulu_config_show` and `kukulu_agents_sync` (A-05).

**Acceptance tests:** `test/routing.mjs`, variables given through `startServer`'s `env`: "session reports the base URL's host and port and the three aliases"; "no base URL gives baseUrl null and no alias note"; "one unmapped alias gives the one-alias line"; "three unmapped aliases give one line naming all three"; "api.anthropic.com as the base URL gives no alias note"; "a role on the anthropic runner behind another base URL is noted"; "the reviewer on the implementer's model is noted"; "...and not when they differ"; "a token variable's value is never in the result" (markers in `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_API_KEY`, and credentials in the base URL's userinfo); "session is null with KUKULU_SANDBOX set"; "kukulu_agents_sync carries the same session". `test/plugin.mjs`: "go-flight prints session.notes".

**Out of scope:** `headlessCeiling` (P3-03); changing the go-flight skill's model; refusing anything.

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P2-07: A runner's effort level

**Goal:** An operator can give a non-Anthropic runner an effort level that its generated agent files carry.

**Files touched:** `mcp/server.mjs`, `test/routing.mjs`, `docs/routing.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 A-06, §5.1, decision 15, §3 principle 14. `server-synchronous`.
- `RUNNER_KEYS` gains `effort`. `validateRunners` refuses a value outside the five levels with `runners.<name>.effort must be one of low, medium, high, xhigh, max` (with the `where` prefix the other messages have; build the list from `EFFORTS`). A block named `anthropic` is still refused whole.
- In `resolveRouting`, a role's own `effort` is still dropped for a non-Anthropic model and still listed in `effortDropped`. Then, when the role's runner is a configured one that has `effort`, the role's resolved `effort` is the runner's level and `source.effort` is `runner`. `renderAgentFile` writes `effort: <level>` as it does for any resolved effort; the routing table's effort column shows the level and its source column shows `effort:runner`. A runner without the key renders no effort, as on 0.9.0.
- `docs/routing.md`: the runner table gains `.effort`; "Caching and effort" says the role's effort is dropped for a non-Anthropic model and points to the runner key and to `docs/local-runners.md`. `docs/mcp-tools.md`: `kukulu_config_show`, `kukulu_agents_sync`.
- `CHANGELOG.md`, `### Added`: `runners.<name>.effort` (A-06).

**Acceptance tests:** `test/routing.mjs`: "runners.a.effort \"extreme\" is refused with the five levels" (the exact text); "a role on a runner with effort gets effort: <level> in its agent file"; "the routing table shows the runner's level with source effort:runner"; "the role's own effort is still listed in effortDropped"; "a runner without effort renders no effort line"; "kukulu_config_show reports the role's effort and its source runner".

**Out of scope:** whether the harness sends the level to such a runner (Phase 2's manual check); `CLAUDE_CODE_EFFORT_LEVEL` (documentation, P5-02).

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P2-08: Phase 2 end: push and record the manual checks

**Goal:** Push the branch and record Phase 2's manual checks for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 2. Follow "Phase-end tasks" in the implement skill; the task's commit is an empty one titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and these four checks: (1) `--shape` fails against the unpatched first template, reports `delivered: false` against the second model's own template, and passes against both patched ones; (2) a capture of what the installed Claude Code sends from an interactive session with the plugin loaded has no content item type the shape lacks (if it has, `covers` and `checkedAgainst` are out of date); (3) with a runner's `effort` set, does the level reach the runner's request; (4) `KUKULU_RUNNER_IT=1` against a real runner: it timed out once in `initialize` and passed on the next run, and the cause was not found.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the phase's tree.

**Out of scope:** running any of the four checks.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Phase 3 — Unattended flights

### P3-01: permissions in the global file

**Goal:** The operator's global file can carry a permission mode and an allow list, validated and resolved, and a project file cannot.

**Files touched:** `mcp/server.mjs`, `test/routing.mjs`, `test/state.mjs`, `test/plugin.mjs`, `docs/operations.md`, `docs/routing.md`, `docs/mcp-tools.md`, `templates/kukulu.config.example.json`, `CHANGELOG.md`

**Design constraints:**

- SPEC §5.1, §6 U-01 (Validation), decisions 16, §3 principles 12, 13, 14, 20, PLAN Decisions (U-01's validation; the unknown-key refusal). `server-synchronous`. Follow "Adding a `docs/kukulu.json` key" in CLAUDE.md for the documentation rows, with a branch for `permissions` in `test/plugin.mjs`'s "config keys documented" block that checks `docs/operations.md` names `permissions.mode`, `permissions.allow` and `profiles.<name>.permissions`.
- `GLOBAL_KEYS` gains `permissions`; a profile block may hold `permissions` beside its roles and `policies` (`validateRolesBlock` skips it as it skips `policies`). The existing `permissionMode` key (the agent files' mode) is a different key and does not change.
- One validator, used for the global block (`where` = `global config <path> permissions`) and for every profile's (`global config <path> profiles.<name>.permissions`), run from `resolveRouting` so every tool refuses a bad block: not a plain object → `<where> must be an object`; a key other than `mode` and `allow` → `<where> has an unknown key '<k>'`; `allow` not an array of non-empty strings with no newline → `<where>.allow must be an array of non-empty strings with no newline`; `mode` `auto` or `bypassPermissions` → exactly `permissions.mode "<mode>" is not written: Claude Code does not apply it from a project's local settings. Start the session with --permission-mode <mode> yourself, or choose default, acceptEdits or dontAsk`; any other `mode` outside `default`, `acceptEdits`, `dontAsk` → `<where>.mode must be one of default, acceptEdits, dontAsk`; an `allow` entry equal to `Bash`, `Bash(*)`, `Bash(:*)` or `Bash(**)` → exactly `permissions.allow[<i>] ("<rule>") allows every Bash command. Name the commands the flight needs, for example "Bash(npm test *)"`.
- Resolution: `resolveRouting()`'s result gains `permissions: { mode, allow, source: { mode, allow } }`. `mode` is the active profile's when its block sets one, else the global block's, else `null`; `allow` is the active profile's when its block sets one, else the global block's, else `[]`; each `source` is `profile:<name>`, `global` or `default`. A profile's block replaces the global one key by key, never merged entry by entry.
- `cfgFrom` refuses a project file that has the key, with exactly: `docs/kukulu.json has a 'permissions' key. Permissions are the operator's and are read only from the global config (<path>); remove the key`, where `<path>` is `globalConfigPath()`. So `kukulu_plan_commit` lists it as a `config` problem.
- `kukulu_config_show` gains `permissions`, the resolved object. Nothing is written anywhere in this task.
- `docs/operations.md`: the configuration section gains the rows of SPEC §5.1 for `permissions.mode`, `permissions.allow` and `profiles.<name>.permissions`, saying they live only in the global file. `docs/routing.md`, "The global file": the key and one example. `docs/mcp-tools.md`: `kukulu_config_show`. `templates/kukulu.config.example.json` gains nothing (SPEC §4).
- `CHANGELOG.md`, `### Added`: `permissions` in the global file and its profiles, refused in `docs/kukulu.json` (U-01).

**Acceptance tests:** `test/routing.mjs`: one assertion per refusal above, each with its exact text ("permissions that is an array is refused", "an unknown permissions key is refused", "permissions.allow with an empty string is refused", "...with a newline is refused", "permissions.mode auto is refused with the text", "permissions.mode bypassPermissions is refused with the text", "permissions.mode plan is refused", "Bash, Bash(*), Bash(:*) and Bash(**) are each refused with the text", "a profile's bad permissions block names the profile"); "kukulu_config_show reports the global mode and allow list with source global"; "a profile's permissions replace the global ones key by key" (the profile sets `allow` only: `mode` stays the global one with source `global`); "no permissions block resolves to mode null and an empty list". `test/state.mjs`: "permissions in docs/kukulu.json is refused with the global path" (through `kukulu_status`); "kukulu_plan_commit lists it as a config problem". `test/plugin.mjs`: "operations.md documents permissions.mode, permissions.allow and profiles.<name>.permissions".

**Out of scope:** writing anything into `.claude/settings.local.json` (P3-02); `permissionMode`.

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** none

### P3-02: kukulu_agents_sync writes the allow list and the mode

**Goal:** A sync writes the permissions an unattended flight needs into `.claude/settings.local.json`, and removes only what an earlier sync wrote.

**Files touched:** `mcp/server.mjs`, `test/routing.mjs`, `docs/mcp-tools.md`, `docs/operations.md`, `docs/routing.md`, `README.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-01 (the four writes, the record, the result), decisions 16, 17, §3 principles 12, 13, PLAN Decisions (U-01's record). `server-synchronous`. The sync resolves and validates everything (P3-01) before it writes anything: a sync that refuses writes nothing.
- By the same read-merge-write as today, with every other key and entry of `.claude/settings.local.json` kept, a sync ensures in `permissions.allow`: (1) the MCP allow rule, exactly as today (`ensureMcpAllowRule`, its `permissions` result string unchanged, never recorded and never removed); (2) `Read(/<plugin root>/**)`, where `<plugin root>` is the absolute `PLUGIN_ROOT` (it begins with `/`, so the rule reads `Read(//…/**)`, Claude Code's form for an absolute path); (3) every rule of the resolved `permissions.allow`. And (4) `permissions.defaultMode`, set to the resolved `permissions.mode` when one is configured and the file has no `defaultMode` or has one the record says this tool wrote.
- The record is `.claude/kukulu-permissions.json`, `{ "allow": [...], "defaultMode": "<mode>" | null }` (later tasks add keys), added to `.git/info/exclude` beside the agent files' line. `allow` lists the rules a sync added: a rule of (2) or (3) that was already in the file and not in the record is the operator's and is not recorded. On a later sync, a recorded rule that (2) and (3) no longer produce is removed from the settings file and from the record; a recorded `defaultMode` is removed from the file when no mode is configured and the file still holds the recorded value. When the file's `defaultMode` differs from the recorded one, the operator changed it: leave it and drop it from the record. An entry not in the record is never removed or changed.
- The result gains `settings: { allowAdded: [...], allowRemoved: [...], defaultMode, env }`: `defaultMode` is the mode when this call wrote it, `"removed"` when it removed it, `"unchanged"` otherwise; `env` is `null` in this task (P3-03 fills it). A `settings.local.json` that is not valid JSON is never overwritten: `permissions` starts `failed:` as today, nothing of this section is written, the record is not touched and `settings` is `null`.
- The tool never writes `auto` or `bypassPermissions`, and never a rule that allows every Bash command: P3-01's validation refuses both before this code runs.
- `docs/mcp-tools.md`: `kukulu_agents_sync` (what it writes, the record, `settings`), and its `TOOLS` description. `docs/operations.md`, "What the flight leaves behind": `.claude/kukulu-permissions.json`. `docs/routing.md`: what a sync writes. `README.md`'s permissions list: one line that a sync also writes the configured allow list and mode. Say that a settings file is read by the next session where the harness does not reload it (Appendix A item 8).
- `CHANGELOG.md`, `### Added`: `kukulu_agents_sync` writes the plugin-root read rule, the configured allow rules and `defaultMode`, and removes only what it wrote (U-01).

**Acceptance tests:** `test/routing.mjs`: "a sync writes the plugin-root Read rule once" (a second sync adds no second entry and reports no `allowAdded`); "the configured rules and mode are written and reported in settings"; "the record file lists what was added"; "the record file is excluded from git"; "a rule removed from the config is removed from the file and reported in allowRemoved"; "an operator's own rule is left alone" (present before the first sync, absent from the record, still there after the config drops it); "an operator's own defaultMode is left alone and reported unchanged"; "a mode no longer configured is removed and reported removed"; "a defaultMode the operator changed after a sync is left alone"; "a refused sync leaves settings.local.json byte-identical and writes no record" (one of P3-01's refusals); "an invalid settings.local.json is never overwritten, permissions starts failed: and settings is null"; "every other key of the settings file survives a sync" (an `env` object and an unrelated top-level key).

**Out of scope:** the `env` key (P3-03); the documentation of which mode to choose (P5-02).

**Verification:** `kukulu_verify`; `node test/routing.mjs`.

**Depends on:** P3-01

### P3-03: The headless ceiling

**Goal:** A headless flight is not stopped by the harness's ten-minute ceiling, and a session that still has it is told.

**Files touched:** `scripts/sandbox.mjs`, `mcp/server.mjs`, `test/sandbox.mjs`, `test/routing.mjs`, `docs/mcp-tools.md`, `docs/sandbox.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-02, decision 18. `server-synchronous`; on `scripts/sandbox.mjs`, `sandbox-credentials-by-name`, `sandbox-network-none`, `sandbox-no-escape-flags`.
- `scripts/sandbox.mjs`: `planFor`'s fixed environment gains `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0"`, so the container gets `-e CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`.
- `kukulu_agents_sync`: when `.claude/settings.local.json`'s `env` has no `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` key, set it to the string `"0"` (keeping every other `env` entry) and record it in `.claude/kukulu-permissions.json` as `"env": ["CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS"]`. `settings.env` in the result is `"added"` when this call wrote it, `"present"` when the key already holds `"0"`, and `"kept: <value>"` for any other value, which is the operator's and is never changed. Nothing removes the key.
- `session` (P2-06) gains `headlessCeiling`: the variable's value in the server's own environment, or `null`. When it is not `"0"`, `notes` gains, last: `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS is not 0 in this session. If it is headless (claude -p), the harness stops a stage ten minutes after the controller's last turn. It is now in .claude/settings.local.json for the next session; for this one, export it and start again`.
- `docs/sandbox.md`: the container's fixed environment lists the variable. `docs/operations.md`, "When something goes wrong": a headless session that ends ten minutes after the controller's last turn, and what Kūkulu now sets. `docs/mcp-tools.md`: `kukulu_agents_sync`, `kukulu_config_show`. Cite <https://code.claude.com/docs/en/headless> (read 2026-11-27) for the ceiling, the variable and `0` meaning no cap; say that whether a settings file's `env` reaches a running MCP server is not documented on the pages read, which is why the note says "if".
- `CHANGELOG.md`, `### Added`: the headless ceiling is lifted in the sandbox and in `.claude/settings.local.json`, and `session.headlessCeiling` reports it (U-02).

**Acceptance tests:** `test/sandbox.mjs`: "the container's arguments carry CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0". `test/routing.mjs`: "a sync adds the env key once and reports added, then present"; "an operator's value is kept and reported kept: <value>"; "the record lists the env key"; "session.headlessCeiling is the variable's value, or null"; "the ceiling note is present when the variable is unset or not 0"; "...and absent when it is 0".

**Out of scope:** any finite ceiling; the documentation section on headless flights (P5-02).

**Verification:** `kukulu_verify`; `node test/routing.mjs`; `node test/sandbox.mjs`.

**Depends on:** P2-06, P3-02

### P3-04: A repeated call is refused and halts the flight

**Goal:** A controller that calls `kukulu_agents_sync` or `kukulu_config_show` over and over is refused and the flight is halted with a reason.

**Files touched:** `mcp/server.mjs`, `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/protocol.mjs`, `test/state.mjs`, `test/metrics.mjs`, `test/routing.mjs`, `test/fixtures/metrics/`, `docs/operations.md`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-03, §5.3, §5.4, §5.6, decision 19, §3 principles 5, 6, 16, 20, PLAN Decisions (U-03's halt). `server-synchronous`. Constraint `no-hardcoded-loop-limits` is active from this task: the limit is the line `const REPEAT_LIMIT = 5;` in `mcp/server.mjs`, alone on its line (put the ⚠️ ASSUMPTION comment on the line above, and never write the digit on a line that names the constant, in `mcp/`, `skills/` or `agents/`).
- In the server's `tools/call` handling, count consecutive calls of `kukulu_agents_sync` or of `kukulu_config_show` with the same tool name and the same arguments (compared as JSON), in this process, with no other tool call between. A call of any other tool, of the other of the two, or with different arguments starts the count again. A call that returned an error still counts. `kukulu_status`, `kukulu_verify` and every other tool are never refused for repetition.
- The `REPEAT_LIMIT`-th such call, and every one after it, does not run the tool and is refused with: `<tool> has been called <n> times in a row with the same arguments, and repeating it changes nothing. If you are the flight controller: call kukulu_next for the next stage, or kukulu_run_halt({ reason: "<what failed>" }) if a stage failed. The flight has been halted so that the next session starts from a clear state`. `<n>` is the count including this call.
- At the first refused call, when `docs/PLAN.md`, `docs/PROGRESS.md` and `docs/kukulu.json` all exist and the state is neither halted nor summarized: set `state.halted` to `the flight controller called <tool> <n> times in a row without calling kukulu_next or kukulu_run_halt; the session was looping`, append one feedback entry (`category: "controller-loop"`, stage `controller`, that sentence, when `policies.feedback` is on) and commit the state and the feedback file as `chore: run halted`. The lock is left as it is. `repeatRefusals` in `counters.json` counts every refused call while a plan is on disk (`COUNTER_START` gains `repeatRefusals: 0`; a write failure is ignored, since a refusal has no result to carry a note).
- The refusal's last sentence (`The flight has been halted …`) is included exactly when `state.halted` is that loop reason after this call's handling. With no plan on disk it is left off and nothing is written: no state, no feedback, no counter.
- `kukulu_run_resume` clears the halt as it clears any halt that is not a round cap; being another tool call, it also restarts the count.
- `buildMetrics`: `friction.repeatRefusals`; `compareMetrics`: a Friction row `repeatRefusals` after `activateFailures` (`not recorded` for a file without the field). Follow "Comparison fixtures" and "Loop-limit tests" in CLAUDE.md: existing tests that make five or more identical calls of one of the two tools in one server process must put another tool call between them or use a fresh server; change the tests, never the limit, and list each in the commit body.
- `docs/operations.md`: "Halts" (the cause, the reason, how to resume) and one row in "When something goes wrong"; the tunables text names `REPEAT_LIMIT` with its default and ⚠️ ASSUMPTION status. `docs/metrics.md`: the counter and the field. `docs/mcp-tools.md`: both tools' sections.
- `CHANGELOG.md`, `### Added`: the fifth identical `kukulu_agents_sync` or `kukulu_config_show` call in a row is refused and halts the flight (U-03).

**Acceptance tests:** `test/protocol.mjs`: "four identical kukulu_config_show calls answer and the fifth is refused with the text" (no plan on disk: the message ends before the halt sentence); "a different tool between them resets the count"; "different arguments reset the count"; "kukulu_agents_sync is counted separately from kukulu_config_show"; "kukulu_status is never refused for repetition" (ten calls). `test/state.mjs`: "with a plan on disk the fifth call halts the flight" (`state.halted` is the loop reason, the refusal ends with the halt sentence, HEAD is `chore: run halted`); "...writes one controller-loop feedback entry"; "...and counts repeatRefusals, once more for a sixth call"; "a sixth call makes no second commit"; "kukulu_run_resume clears the halt and the count"; "with no plan on disk nothing is written" (no state change, no counters file, HEAD unmoved); "kukulu_verify is never refused for repetition". `test/metrics.mjs`: "friction carries repeatRefusals"; the comparison's exact text.

**Out of scope:** `kukulu_next` offers (P3-05); any other tool; an environment override of the limit.

**Verification:** `kukulu_verify`; `node test/protocol.mjs`; `node test/state.mjs` (in the background).

**Depends on:** none

### P3-05: A stage offered again with nothing done halts the flight

**Goal:** A stage whose agent keeps returning without finishing halts the flight before its runner is probed again.

**Files touched:** `mcp/server.mjs`, `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/state.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/operations.md`, `docs/metrics.md`, `docs/mcp-tools.md`, `docs/architecture.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-04, §5.3, §5.4, §5.6, decision 19, §3 principles 5, 6, 16, 20, PLAN Decisions (U-04's offers). `server-synchronous`. `no-hardcoded-loop-limits`: the limit is the line `const STAGE_OFFER_LIMIT = 3;` in `mcp/server.mjs`, alone on its line, with its ⚠️ ASSUMPTION comment on the line above and the digit on no line that names it.
- Each time `kukulu_next` is about to return a stage whose result has an `agent` (not `done`, not `halt`, not a `restartRequired` result), compute `progress`: the SHA-256 hex of `docs/PROGRESS.md`'s bytes, or `-` when the file is absent. When `state.offer` has the same `stage`, `round` and `progress`, the new count is `state.offer.count + 1`; otherwise it is 1. A parallel wave counts as one offer.
- When the new count is below `STAGE_OFFER_LIMIT`: `state.offer` becomes `{ stage, round, progress, count }`, saved in the commit the call already makes (the timeline's), or in a commit of its own, `chore: stage <name>`, when the call writes no timeline record. Then the call goes on to runner activation as before.
- When the new count would reach `STAGE_OFFER_LIMIT`: the stage is not offered and no probe runs. `kukulu_next` returns a halt, shaped as `nextDecision`'s own halts are, with exactly: `the <stage> stage was offered <n> times in round <round> and nothing changed between the offers: its agent returned without finishing. Read the agent's last message in the session, fix the cause (a permission it lacks, a runner that cannot serve it, a model that cannot follow the stage's instructions), then resume: kukulu_run_resume({ reason: "<what you fixed>" })`, `<n>` being `STAGE_OFFER_LIMIT`. It sets `state.halted` to that text, increments `stageReoffers` (`COUNTER_START` gains `stageReoffers: 0`; a failure is `countersNote`), writes one feedback entry (`category: "stage-stalled"`, when `policies.feedback` is on) and closes the open span, all in the `chore: stage end` commit.
- A stage that made progress (a task done or blocked, a plan written, a review submitted) changes `progress`, the stage or the round, so the count starts again. `kukulu_run_resume` removes `state.offer` with the halt.
- `buildMetrics`: `friction.stageReoffers`; `compareMetrics`: a Friction row `stageReoffers` after `activateFailures` and before `repeatRefusals` when that row exists. Follow "Comparison fixtures" and "Loop-limit tests" in CLAUDE.md: an existing test that calls `kukulu_next` three times for one stage and round with nothing changed between now halts on the third, and one that asserts a repeated call writes nothing now sees a `chore: stage <name>` commit. Change those tests (make progress between the calls, resume, or assert the new commit), never the limit, and list each in the commit body.
- `docs/operations.md`: "Halts" and "When something goes wrong" (what causes it, how to resume, and that starting `/kukulu:go-flight` again after a crashed session counts as an offer, the third in a row with nothing done halting); the tunables text names `STAGE_OFFER_LIMIT`. `docs/metrics.md`: the counter and the field. `docs/mcp-tools.md`: `kukulu_next` (and `TOOLS`), `kukulu_run_resume`. `docs/architecture.md`, "The unattended contract" and "State on disk": `state.offer` and the halt.
- `CHANGELOG.md`, `### Added`: a stage offered three times in one round with nothing done halts the flight (U-04).

**Acceptance tests:** `test/state.mjs`: "two offers of a review with nothing between them answer" (the second carries the stage and commits `chore: stage review`, and `state.offer.count` is 2); "the third halts with the text" (the whole reason compared); "...counts stageReoffers and writes one stage-stalled feedback entry"; "...and state.halted is the reason"; "a task finished between offers starts the count again"; "a new round starts the count again"; "the halt comes before the probe" (a `warm` runner and the fake probe: its call log is the same before and after the halting call); "kukulu_run_resume clears state.offer with the halt, and the next call offers the stage"; "a wave counts as one offer"; "a restartRequired result is not counted"; "done and halt results are not counted". `test/metrics.mjs`: "friction carries stageReoffers"; the comparison's exact text.

**Out of scope:** the repeat limit on the two tools (P3-04); judging why an agent returned; ending a stage on its first failing request (SPEC §2 non-goal).

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background); `npm test -- drive streams cleanroom` to see every suite that drives `kukulu_next` still passes.

**Depends on:** none

### P3-06: Stage prompts name the skill file

**Goal:** An agent whose skill is not in its context is told which file to read, and that it is a file and not a command.

**Files touched:** `mcp/server.mjs`, `test/state.mjs`, `test/streams.mjs`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-05. `server-synchronous`.
- Each of the four stage prompts and the stream prompt gains one sentence, directly after its first sentence (the one that names the stage): `Your instructions are the <skill> skill, which is already in your context. If it is not, read the file <plugin root>/skills/<dir>/SKILL.md with the Read tool; it is a file to read, not a command to run.` `<skill>` and `<dir>` are `plan-build`, `implement`, `review-build` and `summarize` (the stream prompt uses `implement`); `<plugin root>` is the absolute `PLUGIN_ROOT`, which is also the path the plugin is mounted at inside the sandbox. The rest of each prompt is unchanged.
- `docs/mcp-tools.md`: `kukulu_next`'s `prompt`. `CHANGELOG.md`, `### Changed`: every stage prompt names its skill file by absolute path (U-05).

**Acceptance tests:** `test/state.mjs`: "the plan prompt names an existing SKILL.md under the plugin root"; the same for implement, review and summarize; "the sentence follows the prompt's first sentence"; "the prompt says it is a file to read, not a command to run". `test/streams.mjs`: "a stream prompt names skills/implement/SKILL.md"; existing assertions on prompt text are updated where they compared a whole prompt.

**Out of scope:** the allow rule that lets the read through (P3-02); the skills themselves.

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background); `node test/streams.mjs`.

**Depends on:** none

### P3-07: .kukulu-scratch/ for the commit message

**Goal:** The implementer writes its commit message to a named file inside the project, where a session that limits writes to the project does not prompt.

**Files touched:** `mcp/server.mjs`, `skills/implement/SKILL.md`, `test/implement.mjs`, `test/state.mjs`, `test/plugin.mjs`, `docs/operations.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-06, decision 28, PLAN Decisions (`.kukulu-scratch/` and the guard). `server-synchronous`.
- `kukulu_run_start` and `kukulu_next` add the line `.kukulu-scratch/` to `.git/info/exclude` where they add `.kukulu/metrics/` today (`ensureMetricsExcluded`, or a function beside it called from the same two places), once.
- `skills/implement/SKILL.md`, step 6: write the message to `.kukulu-scratch/commit-<ID>.txt` with the Write tool and commit with `git commit -F .kukulu-scratch/commit-<ID>.txt`. Keep "not `-m`" and its reason, and add: and not on standard input, because a heredoc puts the message back on the command line. Say the directory is at the project root and not under `.kukulu/`, which is read-only inside the sandbox. The skill then holds neither `/tmp` nor the words "scratch space".
- `docs/operations.md`: "What the flight leaves behind" lists `.kukulu-scratch/` (on your machine only, never committed), and the troubleshooting row about a hook that scans the command line names the path. `docs/mcp-tools.md`: `kukulu_run_start`, `kukulu_next`.
- `CHANGELOG.md`, `### Changed`: the implementer's commit message goes to `.kukulu-scratch/commit-<ID>.txt`, excluded per clone (U-06).

**Acceptance tests:** `test/implement.mjs`: "kukulu_run_start adds .kukulu-scratch/ to .git/info/exclude" (once: a second call adds no second line); "a file under .kukulu-scratch/ leaves kukulu_task_done's dirty-tree check clean"; "...and is not listed by kukulu_verify's constraint scan" (a rule over `.` with a pattern the file would match reports no hit). `test/state.mjs`: "kukulu_next excludes .kukulu-scratch/". `test/plugin.mjs`: "the implement skill names .kukulu-scratch/commit-<ID>.txt"; "...and holds neither /tmp nor scratch space".

**Out of scope:** `CLAUDE.md`'s own commit template; cleaning the directory up.

**Verification:** `kukulu_verify`; `node test/implement.mjs`.

**Depends on:** none

### P3-08: A plan with no constraint rules is refused

**Goal:** A plan cannot be committed with zero constraint rules unless it says why.

**Files touched:** `mcp/server.mjs`, `skills/plan-build/SKILL.md`, `test/state.mjs`, `test/plugin.mjs`, `test/harness.mjs`, `docs/mcp-tools.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 U-07, decision 27, PLAN Decisions (PLAN.md's Decisions). `server-synchronous`.
- `validatePlanTexts` adds a problem with `check: "constraints"` when the candidate config parsed, its `constraints` is absent or an empty array, and `docs/PLAN.md`'s `## Decisions` section (from the line `## Decisions` to the next `## ` heading) has no line that, after an optional `- ` bullet marker, starts with `No constraints:` followed by at least one non-space character. The message is exactly: `docs/kukulu.json has no constraint rules, so kukulu_verify would check nothing mechanically. Write at least one rule from the principles in SPEC section 3. If none of them can be a line pattern, add a line starting "No constraints:" with the reason under ## Decisions in docs/PLAN.md`. A plan already committed is never re-checked: only `kukulu_plan_commit` runs this.
- `test/harness.mjs`'s `addPlan` commits its plan with git directly and is not affected; a test that calls `kukulu_plan_commit` on a plan without constraints now needs one rule or the line. Give the harness one tiny valid rule to reuse (an exported constant) and list every test changed in the commit body.
- `skills/plan-build/SKILL.md`, in "`constraints` in `docs/kukulu.json`": one sentence saying `kukulu_plan_commit` refuses a plan with no constraint rules unless `## Decisions` has a line starting `No constraints:` with the reason.
- `docs/mcp-tools.md`: `kukulu_plan_commit`'s checks; `docs/operations.md`, "Constraints": the same in one sentence. `CHANGELOG.md`, `### Changed`: `kukulu_plan_commit` refuses a plan with no constraint rules and no stated reason (U-07).

**Acceptance tests:** `test/state.mjs`: "a config with no constraints key is refused with the text" (`structuredContent.problems` has `check: "constraints"`, and nothing is committed); "an empty constraints array is refused"; "a No constraints: line under Decisions is accepted"; "a bulleted - No constraints: line is accepted"; "No constraints: with nothing after the colon is refused"; "the line outside the Decisions section does not count"; "one rule and no line is accepted". `test/plugin.mjs`: "the plan-build skill states the no-constraints rule".

**Out of scope:** the dry run (P4-08); judging a rule's quality.

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background).

**Depends on:** none

### P3-09: policies.holdUnclassified and the hold before summarize

**Goal:** An owner who wants a verdict on every denial can have a clean-room flight wait for them before its summary.

**Files touched:** `mcp/server.mjs`, `test/cleanroom.mjs`, `test/plugin.mjs`, `test/routing.mjs`, `docs/operations.md`, `docs/cleanroom.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §5.2, §6 U-08, decision 20, Appendix A item 10, §3 principles 5, 6, 14, PLAN Decisions (`verdicts.unclassified`; U-08's example). `server-synchronous`. No chain entry kind and no gate check is added; `KINDS` and `CHECKPOINT_KEYS` do not change. Follow "Adding a `docs/kukulu.json` key" in CLAUDE.md. Never write "patented".
- The key: `POLICY_KEYS` gains `holdUnclassified`; `validatePolicies` refuses a non-boolean (`… policies.holdUnclassified must be a boolean`, by the existing helper); its default `false` is written only in `cfgFrom` (`holdUnclassified: c.policies?.holdUnclassified ?? false,`). It resolves like every policy (default, global, profile, project) and appears in `kukulu_config_show`'s `policies` and `policySources`.
- One function in the server, `unclassifiedDenials(entries)`, returns the seqs, ascending, of the `denied` entries that have no `human` entry with `data.kind: "verdict"` whose target starts `#<seq>:` followed by one of the three classes (the rule of `summarizeEntries` in `mcp/cleanroom.mjs` and of the verifier's `verdicts.unclassified`). An `egress` refusal is not a `denied` entry.
- In `nextDecision`, where the summarize stage would be offered (verdict `APPROVED`, not summarized): when `policies.holdUnclassified` is true, the state has a genesis and `unclassifiedDenials` of the chain is not empty, return `stage: "halt"` with exactly: `held before summarize: <n> denied call(s) have no verdict (entries #<seq>, #<seq>, …). Record each one, for example /kukulu:go-flight record verdict: #<seq>: false positive — <note>, then run /kukulu:go-flight again. Set policies.holdUnclassified to false to summarize without them`. The list names at most the first twenty seqs and then ` and <k> more`; the example's `#<seq>` is the first listed seq; `<note>` stays literal.
- The hold is not stored in `state.halted` and needs no resume: the next call decides again from the chain. The open stage's `end` is recorded as for any halt. General mode and a `false` value are unaffected.
- `docs/operations.md`: the configuration row (§5.2) and a short paragraph in "Halts". `docs/cleanroom.md`: the policy, in "Recording what you did"; that without it an owner who wants a verdict on every denial has to watch the log; and "who can record a verdict", as SPEC U-08 states it: a verdict entry's `role: "operator"` is the server's label for that tool call, nothing in the chain ties it to the operator's own prompt entry, and the agents' tool lists are what keep a stage agent from making one. `docs/mcp-tools.md`: `kukulu_next`, `kukulu_config_show`.
- Existing assertions that count nine policy keys become ten; list each in the commit body.
- `CHANGELOG.md`, `### Added`: `policies.holdUnclassified` holds a clean-room flight before its summary until every denied call has a verdict (U-08, patent pending).

**Acceptance tests:** `test/cleanroom.mjs`: "one denial with no verdict holds the flight before summarize, with the text"; "the hold is not stored in state.halted"; "recording the verdict releases it on the next call" (the stage is `summarize`); "the policy off never holds"; "general mode never holds"; "the count equals the verifier's verdicts.unclassified for the same chain" (the chain built into a bundle with the harness's `buildBundle`, or `summarizeEntries` and the verifier's recount both fed the entries); "an egress refusal is not counted"; "twenty-three denials list twenty seqs and 3 more". `test/plugin.mjs`: "operations.md documents policies.holdUnclassified"; "no agents/*.md tools: line and no stage skill names kukulu_cleanroom_record". `test/routing.mjs`: "policies.holdUnclassified: \"yes\" is refused"; "kukulu_config_show reports holdUnclassified false by default".

**Out of scope:** binding a verdict to the operator (§9 question 8); a guard rule; a verifier check.

**Verification:** `kukulu_verify`; `node test/cleanroom.mjs` (in the background).

**Depends on:** none

### P3-10: Phase 3 end: push and record the manual checks

**Goal:** Push the branch and record Phase 3's manual checks for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 3. Follow "Phase-end tasks" in the implement skill; the task's commit is an empty one titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and these four checks: (1) a local flight with `permissions.mode: "dontAsk"` and an allow list runs to its end with no prompt, and a command outside the list is denied at once; (2) does `permissions.defaultMode` from `.claude/settings.local.json` take effect in the next session, and does the variable in its `env` reach the harness and the MCP server; (3) a headless flight (`claude -p "/kukulu:go-flight"`) runs past ten minutes of one stage; (4) with `policies.holdUnclassified` on, a denied call holds the flight and a recorded verdict releases it.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the phase's tree.

**Out of scope:** running any of the four checks.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Phase 4 — The comparison and the carried items

### P4-01: rolesUsage takes a rule, and the manifest names it

**Goal:** A bundle made by 0.9.1 counts a re-blocked agent's requests once and says so, and a 0.9.0 bundle verifies as it did.

**Files touched:** `mcp/cleanroom.mjs`, `scripts/verify-attestation.mjs`, `mcp/server.mjs`, `test/attest.mjs`, `test/harness.mjs`, `docs/cleanroom.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-01 (second and third bullets), "Compatibility", decision 23, §3 principles 1, 2, 21, PLAN Decisions (`rolesUsage`). Constraints: `cleanroom-module-pure`, `server-synchronous`, `verifier-node-only`, `one-hash-one-signature`. `KINDS` and `CHECKPOINT_KEYS` do not change. `test/fixtures/bundles/v0-9-0/` is not touched. `mcp/cleanroom.mjs` changes, so both guard self-tests run with this task.
- `rolesUsage(entries, rule = "sum")` in both copies, changed together and kept textually the same but for the duplication comment. `"sum"` is 0.9.0's behavior, byte for byte in its results. `"last-stop"` first drops, among a role's non-error `usage` entries, every entry that a later one supersedes: same `session` (the entry's own), same `role` (the entry's agent spelling) and same `data.first`; the sums and `reported` are then computed from what is left, as for `"sum"`. Any other rule throws an `Error` naming it.
- `kukulu_attest` computes the roles' usage with `"last-stop"` and writes `usageRule: "last-stop"` into the manifest, directly after `roles`.
- Verifier check 12 recounts with the rule the manifest names, and with `"sum"` when it names none. A value other than `"sum"` and `"last-stop"` fails the check with exactly: `the manifest names usage rule "<x>", which this verifier does not know`, and no recount is attempted.
- `test/harness.mjs`'s `buildBundle` gains `opts.usageRule`: when given, the manifest carries it and `roles` is recounted with it; when absent the manifest has no key, as before.
- `docs/cleanroom.md`: "Reading a bundle" (the manifest's `usageRule` and what each rule counts) and "Verifying offline" (check 12 follows the marker; a bundle without one is read with the 0.9.0 rule). `docs/mcp-tools.md`: `kukulu_attest`. Never write "patented".
- `CHANGELOG.md`, `### Changed`: a bundle's per-role usage counts a repeated stop once and its manifest says `usageRule: "last-stop"`; the verifier applies the rule the manifest names (C-01).

**Acceptance tests:** `test/attest.mjs`, with a chain whose implementer stopped twice (two `usage` entries of `kukulu-implementer` with the same `session` and `data.first`, the second holding more requests) and whose reviewer stopped once: "last-stop gives the second record's sums"; "sum gives the first record's sums more" (the two added); "both copies of rolesUsage agree under each rule" (`JSON.stringify` of the module's and the verifier's results, for `"sum"`, `"last-stop"` and the default); "an unknown rule throws in both copies"; "a bundle made now carries usageRule last-stop and verifies" (through `kukulu_attest` in the finished-flight test: the manifest key follows `roles`, and the existing key-order assertion is updated); "a last-stop manifest whose sums are the sum rule's fails check 12"; "the committed 0.9.0 bundle, which has no marker, verifies with its recorded sums" (P0-01's assertions pass unchanged); "a manifest naming an unknown rule fails check 12 with the text"; "a manifest naming sum verifies with the summed counts".

**Out of scope:** `mcp/metrics.mjs` (P4-02); `scripts/compare-bundles.mjs`; a new verifier check.

**Verification:** `kukulu_verify`; `node test/attest.mjs`.

**Depends on:** P0-01

### P4-02: One supersede rule in the metrics, and usage.superseded

**Goal:** The metrics follow one rule for a repeated stop in both modes, and say how many records it dropped.

**Files touched:** `mcp/metrics.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-01 (first bullet), §5.4, decision 23. `metrics-module-pure`, `metrics-harness-neutral`. `v` stays 1.
- `countedRecords` applies one rule to both sources (`usage.jsonl` and `chain`): among the role-agent records, a record supersedes an earlier one with the same `session`, `agent` and `first`. The controller still keeps the last record per session. `buildMetrics`'s `usage` gains `superseded`: the number of role-agent records dropped by that rule (the controller's dropped records are not counted in it). `usage.records` still counts what was summed.
- For a chain, the per-role sums then equal `rolesUsage(entries, "last-stop")` of the same log; the existing test that compares the metrics with `rolesUsage` passes that rule.
- `docs/metrics.md`: the paragraph on counted records states the one rule for both sources; the "Known limits" bullet that says clean-room sums count a re-blocked agent's earlier stops again is removed; the `METRICS.json` table gains `usage.superseded` with its source; a sentence says the bundle's manifest follows the same rule from 0.9.1 (`usageRule`). Write none of bill, bills, billed, spent or paid. `docs/mcp-tools.md`: `kukulu_metrics`.
- `CHANGELOG.md`, `### Fixed`: a clean-room flight's metrics no longer count a re-blocked agent's requests twice; `usage.superseded` says how many records a later stop replaced (C-01).

**Acceptance tests:** `test/metrics.mjs`: "from the chain, an implementer that stopped twice gives the second record's sums and usage.superseded 1" (the fixture chain of P4-01's shape, written by the test with `appendEntry`); "from usage.jsonl the same two records give the same result"; "records with a different first are both counted and supersede nothing"; "the controller's earlier records are not counted in superseded"; "each role's token sums equal rolesUsage(entries, last-stop)"; "no usage input gives usage null".

**Out of scope:** `rolesUsage` itself (P4-01); `usage.unread` (P4-04).

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** P4-01

### P4-03: A zero-token model entry is not a request

**Goal:** A request the runner refused is not counted as a request.

**Files touched:** `mcp/metrics.mjs`, `test/metrics.mjs`, `docs/metrics.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-02, decision 24, Appendix B item 5. `metrics-module-pure`; `metrics-harness-neutral`: the rule is stated on token counts alone, and the module still names no harness, no placeholder model name and no transcript field, in code or comment.
- In `rolesAndTotals`, a `models` entry whose `input`, `output`, `cacheRead` and `cacheWrite` are all 0 is left out of the role's `requests` and out of its `reported` list. `apiErrors` is unchanged. The adapter is not touched, so a chain written by 0.9.0 is read the same way as a new one.
- `docs/metrics.md`: "How Claude Code's adapter counts" and the `METRICS.json` table say a model entry with no tokens (a request the runner refused) is not counted in `requests` or `reported`, and is still counted in `apiErrors`. Write none of bill, bills, billed, spent or paid.
- `CHANGELOG.md`, `### Fixed`: a request the runner refused, recorded with no tokens, is no longer counted as a request (C-02).

**Acceptance tests:** `test/metrics.mjs`: "one real and one zero-token entry count one request and one reported model"; "a record whose only entry is zero-token gives requests 0 and reported []" (and the role still has a usage, so it is not in `totals.missing`); "apiErrors is unchanged by the rule"; "totals.requests follows the roles".

**Out of scope:** the adapter in `scripts/cleanroom-log.mjs`; `priceModels` (it already skips such an entry).

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P4-04: usage.unread

**Goal:** The metrics say how many usage entries could not be read, by reason, and the comparison says when a flight's totals are a floor.

**Files touched:** `mcp/metrics.mjs`, `mcp/server.mjs`, `scripts/compare-flights.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-03, §5.4, Appendix A item 11, §3 principle 7, PLAN Decisions (C-03's lines). `metrics-module-pure`, `metrics-harness-neutral`, `server-synchronous`, `compare-flights-imports`.
- `buildMetrics`'s `usage` gains `unread: { unparsed, error, invalid, unattributed }`. `error` counts the records in the error form; `invalid` counts the records that are not in the error form and fail `validateUsageRecord`; `unparsed` counts the lines of `usage.jsonl` that are not JSON and is `null` when the source is the chain; `unattributed` counts the chain's `usage` entries whose role is neither a role agent's nor the controller's (`session` with `data.role` `controller`) and is `null` for `usage.jsonl`.
- The inputs carry what the pure module cannot see: `metricsInputs()` passes `usage.unparsed` (the count of non-empty lines of `usage.jsonl` that did not parse) for the `usage.jsonl` source; `usageFromChain` returns `unattributed` beside `records` and `chainHead`, and the server passes it on. An input without the count gives `null` for that key.
- `compareMetrics`'s header gains, per side, `unread`: the sum of `unparsed`, `error` and `invalid` (a `null` counted as 0), or the string `not recorded` when the file has no `usage.unread`. `compare-flights.mjs` prints, after the two header lines and any different-specs line: for a side whose sum is above 0, `<A|B>: <n> usage entries could not be read; its token and cost totals are a floor`; for a side whose file has no `usage.unread`, `<A|B>: usage entries that could not be read: not recorded`; nothing for a sum of 0. Follow "Comparison fixtures" in CLAUDE.md.
- `docs/metrics.md`: the `METRICS.json` table gains `usage.unread` and its four keys with SPEC C-03's table; "Comparing two flights" gains the two lines. Write none of bill, bills, billed, spent or paid. `docs/mcp-tools.md`: `kukulu_metrics`.
- `CHANGELOG.md`, `### Added`: `usage.unread` counts the usage entries that could not be read, by reason, and the comparison says when totals are a floor (C-03).

**Acceptance tests:** `test/metrics.mjs`: "usage.jsonl with one unparsed line, one error record and one invalid record counts each, and unattributed is null" (through the server on a temp repo for `unparsed`, and through `buildMetrics` for the rest); "a chain with an error entry, an invalid one and one of another agent counts each, and unparsed is null"; "the floor line is printed for a flight with unread entries"; "no line for a flight with none"; "a 0.9.0 file prints usage entries that could not be read: not recorded"; the comparison's exact text.

**Out of scope:** classifying project-g's seven entries (Phase 4's manual check); repairing an unreadable record.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P4-05: A cost is called an estimate, and the comparison's header lines

**Goal:** Every place that shows a cost calls it an estimate with the date of its rate table, and the comparison says when a reviewer ran on its implementer's model.

**Files touched:** `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `docs/local-runners.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-04 and C-07, §5.4, §5.5, §3 principle 8, PLAN Decisions (`cost-is-an-estimate`). Constraint `cost-is-an-estimate` is active from this task: none of the words bill, bills, billed, spent or paid, in any case, in `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `docs/metrics.md` or `docs/local-runners.md`. The base has four hits and this task removes all of them: the comment `bills nothing` in `priceModels` (reword it, for example "costs nothing"), and the three sentences of `docs/metrics.md` that say "time spent waiting on a model" (write "time waiting on a model"). Search both documents for any hit an earlier task of this flight added and reword it too. `metrics-module-pure`, `metrics-harness-neutral`, `compare-flights-imports`.
- `buildMetrics` gains `rates: { asOf: RATES_AS_OF }`, always.
- `compareMetrics`'s header gains `rates: { a, b }` (each the file's `rates.asOf` or `not recorded`) and `sameModel: { a, b }` (each the model string when the file's `roles.reviewer.model` is a string equal to its `roles.implementer.model`, else `null`).
- `compare-flights.mjs` prints: directly above the `Roles` title, `cost: an estimate at API list prices from logged token usage (A: rates of <date>, B: rates of <date>)`, with `A: not recorded` or `B: not recorded` for a file without `rates`, and `; the two flights were priced with different rate tables` appended when both dates are present and differ; and, after the two header lines and any different-specs line, for each side whose `sameModel` is not null, `<A|B>: the reviewer ran on the same model as the implementer (<model>)`. Follow "Comparison fixtures" in CLAUDE.md.
- `docs/metrics.md`: the Cost section opens by saying a cost is an estimate at API list prices from logged token usage and is not an invoice; the `METRICS.json` table gains `rates.asOf` (source `RATES_AS_OF`); "Comparing two flights" gains the cost line and the same-model line. `docs/mcp-tools.md`: `kukulu_metrics`.
- `CHANGELOG.md`, `### Changed`: a cost is called an estimate and carries the date of its rate table (C-04); `### Added`: the comparison says when a flight's reviewer ran on its implementer's model (C-07).

**Acceptance tests:** `test/metrics.mjs`: "METRICS.json carries rates.asOf"; "the cost line names both rate dates"; "...says not recorded for a file without rates"; "...and says the tables differ when the dates differ"; "the same-model line is printed for a flight whose reviewer is its implementer's model"; "...absent when they differ"; "...and absent when either is null"; the comparison's exact text; the constraint `cost-is-an-estimate` scans clean in `kukulu_verify`.

**Out of scope:** changing `RATES` or `RATES_AS_OF` (SPEC §2 non-goal); requiring anything of a reviewer.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P4-06: Cache, tool-call and API-error rows

**Goal:** The comparison shows the rows it left out, so cached prompt tokens are no longer read as missing input.

**Files touched:** `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `test/metrics.mjs`, `test/fixtures/metrics/`, `docs/metrics.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-05, §5.4, PLAN Decisions (new fields in the comparison). `metrics-module-pure`, `metrics-harness-neutral`, `cost-is-an-estimate`, `compare-flights-imports`. `v` stays 1.
- `buildMetrics`'s `totals` gains `cacheRead` and `cacheWrite`: sums over the roles that have records, `null` when none has.
- `compareMetrics`'s Roles section, per role, in this order: `model`, `runner`, `family`, `requests`, `input`, `cache read`, `cache write`, `output`, `activeSeconds`, `outputPerActiveSecond`, the four rows of P1-05 when they exist, `tool calls`, `toolErrors`, `API errors`, `cost`. The four new labels are written with the space, as SPEC gives them (`<role> cache read`, `<role> cache write`, `<role> tool calls`, `<role> API errors`), from `cacheRead`, `cacheWrite`, `toolCalls` and `apiErrors`. The totals rows become `totals requests`, `totals input`, `totals cache read`, `totals cache write`, `totals output`, `totals cost`, each partial as the others are. A file whose `totals` has no `cacheRead` (a 0.9.0 file) shows `not recorded` in those two cells.
- Follow "Comparison fixtures" in CLAUDE.md. `docs/metrics.md`: the `METRICS.json` table (`totals.cacheRead`, `totals.cacheWrite`) and "Comparing two flights" (the new rows; one sentence that a harness which caches reports most of its prompt as cache reads and writes, so `input` alone is not a flight's prompt size).
- `CHANGELOG.md`, `### Added`: cache-read, cache-write, tool-call and API-error rows in the comparison, and `totals.cacheRead` and `totals.cacheWrite` (C-05).

**Acceptance tests:** `test/metrics.mjs`: "totals carries cacheRead and cacheWrite summed over the recorded roles"; "...null when no role has a record"; "the Roles section prints cache read and cache write after input"; "...and tool calls and API errors beside toolErrors"; "the totals rows print both cache totals, partial when a role is missing"; "a 0.9.0 file's two cache totals cells read not recorded"; the comparison's exact text.

**Out of scope:** separating reasoning tokens (SPEC §2 non-goal); pricing changes.

**Verification:** `kukulu_verify`; `node test/metrics.mjs`.

**Depends on:** none

### P4-07: tree.commits counts the commit that carries the file

**Goal:** A committed `METRICS.json` states the number of commits git shows once it is committed, and the summary takes its commit count from the server.

**Files touched:** `mcp/server.mjs`, `skills/summarize/SKILL.md`, `test/state.mjs`, `test/review.mjs`, `test/plugin.mjs`, `docs/metrics.md`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-06. `server-synchronous`. `METRICS.json` still holds no commit hash.
- `metricsInputs` takes an option that says the metrics are about to be committed in a new commit; with it, `git.commits` is one higher than `git rev-list --count <merge-base>..HEAD` gives. The three places that build the metrics in order to commit them pass it: `kukulu_next`'s `done` or `halt` write, `kukulu_pr_finalize`'s `chore: flight metrics`, and the rewrite after the summarizer (P1-08). `kukulu_metrics`, which commits nothing, reports the count as it is.
- `kukulu_status` gains `commits`: the same `rev-list` count, or `null` outside a repository or without a merge base.
- `skills/summarize/SKILL.md`: the merge line's commit count is `kukulu_status`'s `commits`, taken as it is, with nothing added to it.
- `docs/metrics.md`: `tree.commits` in the table says a committed file counts its own commit. `docs/mcp-tools.md`: `kukulu_status`, `kukulu_metrics` (and the `TOOLS` description of `kukulu_status`). Write none of bill, bills, billed, spent or paid in `docs/metrics.md`.
- `CHANGELOG.md`, `### Fixed`: a committed `METRICS.json`'s `tree.commits` counts the commit that carries it; `kukulu_status` reports `commits` (C-06).

**Acceptance tests:** `test/state.mjs`: "kukulu_status.commits equals git rev-list --count since the merge base"; "...and is null without a merge base"; "after a halt the committed file's tree.commits equals git's count". `test/review.mjs`: "after kukulu_pr_finalize the committed file's tree.commits equals git's count at the metrics commit" (`git rev-list --count <merge-base>..<the chore: flight metrics commit>`); "after the rewrite that follows the summarizer it equals git's count at HEAD"; "kukulu_metrics reports the count as it is". `test/plugin.mjs`: "the summarize skill takes the commit count from kukulu_status.commits".

**Out of scope:** the awaiting-signing commit count (SPEC §2 non-goal).

**Verification:** `kukulu_verify`; `node test/review.mjs`; `node test/state.mjs` (in the background).

**Depends on:** P1-08

### P4-08: kukulu_plan_commit dryRun

**Goal:** The planner can test its plan and its constraints, fixtures and scan included, without committing anything.

**Files touched:** `mcp/server.mjs`, `skills/plan-build/SKILL.md`, `test/state.mjs`, `test/plugin.mjs`, `docs/mcp-tools.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-08, decision 25, Appendix D (F-01, F-02, F-05), §3 principles 5, 13, PLAN Decisions (`planCommit`). `server-synchronous`.
- `kukulu_plan_commit` gains the optional boolean `dryRun` (in `inputSchema`). A non-boolean is refused with `dryRun must be a boolean`; `renumber must be a boolean` stays. Those are the only refusals of a dry run.
- `kukulu_plan_commit({ dryRun: true })` returns `{ dryRun: true, ok, problems, constraints, tasks, phases, waves }`, and with `renumber: true` also `renumbered`, the id map it would apply. It runs every check a real call runs (`validatePlanTexts`, P3-08's check included when that task has landed) on the files as they are on disk, or with `renumber` on the renumbered text held in memory. `renumber` on a plan a run has touched is returned as a problem with `check: "renumber"` and the real call's text, never thrown.
- Then, when the candidate config parsed and resolved, it runs the candidate's constraints through `checkConstraints`: each rule's fixture self-test, then the scan of the working tree, with `from` activation read from the candidate `docs/PROGRESS.md` (give `checkConstraints` the parsed progress as an argument instead of reading the file, defaulting to today's behavior). It runs no `verify` command. `constraints` is `{ ok, total, failing }` (`failing` the ids); each failing rule is also a problem with `check: "constraint"`, its `id`, and one line: the fixture failure, or the first hit as `<file>:<line>: <text>`. A rule waiting on its `from` task is self-tested and not scanned, and is not failing unless its fixtures fail. With a config that is not valid JSON, or one `cfgFrom` refuses, the step is skipped and `constraints` is `null`.
- `ok` is true when `problems` is empty. `tasks`, `phases` and `waves` are computed as a real call's are from the candidate text, and are `0`, `[]` and `[]` when `docs/PROGRESS.md` is missing or does not parse.
- It writes nothing: no file, no commit, no state, no counter, no feedback entry. A real call behaves as on 0.9.0 (plus P3-08).
- `skills/plan-build/SKILL.md`, "When you finish": before the committing call, call `kukulu_plan_commit({ dryRun: true })`, fix everything it lists, and repeat until `ok`; it tests the constraints' fixtures and scans the tree, so the first `kukulu_verify` does not start red.
- `docs/mcp-tools.md`: `kukulu_plan_commit` (and its `TOOLS` description); `docs/operations.md`, "Constraints": one sentence. `CHANGELOG.md`, `### Added`: `kukulu_plan_commit({ dryRun: true })` (C-08; 0.9.0's plan-stage entry and project-h F-01, F-02, F-05).

**Acceptance tests:** `test/state.mjs`: "a dry run of a clean plan returns ok with every file byte-identical, HEAD unmoved and git status unchanged"; "a structural problem and a failing fixture are returned together" (`problems` holds a `depends` problem and a `constraint` problem with the rule's id); "a scan hit is returned with file and line"; "a from rule is inactive but self-tested" (not failing while its task is `[ ]`; failing when its `shouldMatch` line does not match); "renumber with dryRun returns the map and renumbers nothing on disk"; "renumber on a started run is a problem, not a refusal"; "a config that is not valid JSON gives a config problem and constraints null"; "dryRun: \"yes\" is refused as not a boolean"; "a real call after a dry run commits as before"; "a dry run writes no state, counter or feedback file". `test/plugin.mjs`: "the plan-build skill calls the dry run before the commit".

**Out of scope:** running `verify` commands in a dry run (decision 25); linting the plan files.

**Verification:** `kukulu_verify`; `node test/state.mjs` (in the background).

**Depends on:** none

### P4-09: kukulu_mutate returns a constraint summary

**Goal:** A mutation result carries a three-field constraint summary in place of every rule's result.

**Files touched:** `mcp/server.mjs`, `skills/review-build/SKILL.md`, `test/review.mjs`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-09, decision 26, Appendix D (F-04). `server-synchronous`.
- `kukulu_mutate`'s result carries `constraints: { ok, total, failing }` where it carries the whole scan today: `total` is the number of rules and `failing` the ids of the rules that are not ok. Whether the mutant was killed is decided exactly as before, from the full scan inside the call, and the verdict still names the rule that caught it. `kukulu_verify` is unchanged and keeps its full list.
- `skills/review-build/SKILL.md`: where it describes `kukulu_mutate`'s result, one sentence that `constraints` is a summary and that `kukulu_verify` has the full list.
- `docs/mcp-tools.md`: `kukulu_mutate`'s Returns (and its `TOOLS` description). `CHANGELOG.md`, `### Changed`: `kukulu_mutate` returns `constraints: { ok, total, failing }` in place of every rule's result (C-09, project-h F-04).

**Acceptance tests:** `test/review.mjs`: "a mutant no constraint catches returns the summary with ok true and failing []" (`total` is the number of rules and the result has no per-rule `results` under `constraints`); "a mutant a constraint catches returns its id in failing and is killed as before" (the verdict text names the rule); "kukulu_verify still returns the full list".

**Out of scope:** shortening `kukulu_verify`; the command results' tails.

**Verification:** `kukulu_verify`; `node test/review.mjs`.

**Depends on:** none

### P4-10: A merged or closed pull request is not this flight's

**Goal:** A flight never reports or finalizes an earlier flight's merged or closed pull request as its own.

**Files touched:** `mcp/server.mjs`, `test/implement.mjs`, `test/review.mjs`, `test/harness.mjs`, `test/fixtures/gh/`, `docs/mcp-tools.md`, `docs/operations.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-10, Appendix D (F-03), §3 principles 13, 20, PLAN Decisions (`gh pr view`; `kukulu_pr_finalize`'s refusal). `server-synchronous`, `no-sync-merge` (the `gh pr merge` argument array is not touched).
- One helper, `openPrFor()`, runs `gh pr view --json url,state` in the project and returns `{ url, state }`: `url` is the pull request's URL only when `state` is `OPEN`, else `null`; `state` is `OPEN`, `MERGED`, `CLOSED`, or `null` when `gh` reports no pull request or fails.
- `kukulu_run_finish` uses it in place of its `gh pr view --json url -q .url` lookup: an open pull request is reused, and with none open (none at all, a merged one, a closed one) it runs `gh pr create` as it does today for none.
- `kukulu_pr_finalize` calls it once, after the merge-base check and before its first write or push, when `policies.pr` is `"draft"`, an origin exists and `gh --version` succeeds. When `state` is `MERGED` or `CLOSED` it refuses with exactly: `the pull request for <branch> is <merged|closed>, so it is not this flight's. Call kukulu_run_finish to open a new draft, or push the branch under a new name`. With an open pull request or none it continues as on 0.9.0.
- `kukulu_release` reads a merged pull request on purpose and is unchanged; `prState` and `prChecks` are reports and are unchanged.
- `mkFakeGhBin` already prints `pr.json` for `pr view --json …`; give it a documented way to hold a given state (the test writes `pr.json` with `"state":"MERGED"` or `"CLOSED"`; say so in its comment). Recorded `gh` output added by this task lives in `test/fixtures/gh/`.
- `docs/mcp-tools.md`: `kukulu_run_finish`, `kukulu_pr_finalize` (and their `TOOLS` descriptions). `docs/operations.md`, "When something goes wrong": two flights on one date reusing a branch name, and the refusal. `CHANGELOG.md`, `### Fixed`: a merged or closed pull request on the branch is no longer taken for the flight's own (C-10, project-h F-03).

**Acceptance tests:** `test/implement.mjs`: "kukulu_run_finish reuses an open pull request"; "a merged pull request on the branch leads to gh pr create" (the fake's `calls.log` has `pr create`, and the result's `pr` is the new URL); "a closed one does too". `test/review.mjs`: "kukulu_pr_finalize refuses a merged pull request with the text" (the whole message, with the branch name; HEAD unmoved and no push); "...and a closed one"; "with policies.pr none it does not look"; "an open pull request finalizes as before".

**Out of scope:** renaming branches; `kukulu_release`.

**Verification:** `kukulu_verify`; `node test/review.mjs`; `node test/implement.mjs`.

**Depends on:** none

### P4-11: A changelog without brackets

**Goal:** `kukulu_pr_finalize` reads a changelog whose entries are headed without brackets, and says what to do when it can read none.

**Files touched:** `mcp/server.mjs`, `skills/summarize/SKILL.md`, `test/review.mjs`, `test/plugin.mjs`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-11. `server-synchronous`.
- `changelogVerdict` takes the first line matching `/^## \[?(v?\d+\.\d+|Unreleased)/i` as the newest entry; the entry still runs to the next `## ` line and is breaking when it has a `### Breaking changes` heading.
- When a `CHANGELOG.md` exists, no line matches, no `breaking` was passed and none is remembered in the state, `kukulu_pr_finalize` refuses with exactly: `CHANGELOG.md has no entry heading kukulu_pr_finalize can read (## [x.y.z] or ## x.y.z), so it cannot decide whether this flight is breaking. Call kukulu_pr_finalize again with breaking: true or false, from SUMMARY.md's Breaking call`. Without a `CHANGELOG.md` the existing `breaking is required on the first call: pass true or false` stays. The disagreement refusal is unchanged.
- `skills/summarize/SKILL.md`, last paragraph: when `kukulu_pr_finalize({})` is refused because the changelog has no entry heading it can read, call it again with `breaking` from the Breaking call.
- `docs/mcp-tools.md`: `kukulu_pr_finalize` (and its `TOOLS` description). `CHANGELOG.md`, `### Fixed`: `kukulu_pr_finalize` reads `## 0.1.0` and `## v0.1.0` headings, and says how to answer when a changelog has no entry it can read (C-11).

**Acceptance tests:** `test/review.mjs`: "a changelog headed ## 0.1.0 gives a verdict with {}"; "## v0.1.0 does too"; "## [0.1.0] does, as before"; "## [Unreleased] and ## Unreleased are read as the newest entry"; "a changelog with no entry heading and no breaking is refused with the text"; "the same changelog with breaking: false finalizes"; "a breaking that disagrees with the changelog is refused as before". `test/plugin.mjs`: "the summarize skill says what to do when the changelog cannot be read".

**Out of scope:** `kukulu_release`'s own changelog reader; changing what counts as breaking.

**Verification:** `kukulu_verify`; `node test/review.mjs`.

**Depends on:** none

### P4-12: A profile's policies in the state

**Goal:** A test pins that a profile's `push` and `pr` policies reach the state and are obeyed, and the state is fixed if they do not.

**Files touched:** `test/implement.mjs`, `mcp/server.mjs`, `docs/mcp-tools.md`, `CHANGELOG.md`

**Design constraints:**

- SPEC §6 C-12. `server-synchronous`. Write the test first and run it on the tree as it stands.
- The test: a global file (through `writeGlobalConfig` and `KUKULU_CONFIG`) whose profile sets `policies: { push: false, pr: "none" }`, selected with `KUKULU_PROFILE`; a planned repo whose `docs/kukulu.json` has no `policies`, with a bare origin and the fake `gh`. After `kukulu_run_start`, `state.policies.push` is `false` and `state.policies.pr` is `"none"`, and `kukulu_status.policies` says the same; after the tasks and `kukulu_run_finish`, nothing was pushed (the origin has no build branch) and the fake `gh`'s `calls.log` has no `pr create`.
- If the test passes unchanged, commit the test alone, change no code, and say so in the commit body's `Interpretation:` line and in the log (reading the code while planning: `kukulu_run_start` stores `cfg().policies`, which is the resolved set, and before the first run starts the state holds the defaults, which is what a reading during the plan stage would show). If it fails, make `state.policies` the resolved policies where it is written, name the function you changed in the commit body, and add a `### Fixed` line to `CHANGELOG.md` citing C-12.
- Either way `docs/mcp-tools.md`'s `kukulu_status` section says that `policies` is what the last `kukulu_run_start` recorded and holds the defaults before any run starts, and that `kukulu_config_show`'s `policies` is the resolved set at any time.

**Acceptance tests:** `test/implement.mjs`: "a profile's push and pr policies are in state.policies after kukulu_run_start"; "kukulu_status reports them"; "kukulu_run_finish neither pushes nor opens a pull request under them".

**Out of scope:** changing what the state holds before a run starts; any other policy key.

**Verification:** `kukulu_verify`; `node test/implement.mjs`.

**Depends on:** none

### P4-13: Phase 4 end: push and record the manual check

**Goal:** Push the branch and record Phase 4's manual check for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 4. Follow "Phase-end tasks" in the implement skill; the task's commit is an empty one titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and the check: `kukulu_metrics` on one of project-g's archived clean-room flights reports a `usage.unread` whose `error` and `invalid` add up to the entries the earlier pricing could not read.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the phase's tree.

**Out of scope:** running the check.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Phase 5 — Documentation and release

### P5-01: local-runners.md: layouts, variables, templates and the smoke test

**Goal:** `docs/local-runners.md` covers what the first bring-up found about starting a local session: the layouts, the variables, the two template faults and the smoke test.

**Files touched:** `docs/local-runners.md`, `docs/routing.md`, `test/plugin.mjs`

**Design constraints:**

- SPEC §6 D (the opening paragraph on dates and versions) and D-01 items 1 to 7, §6 A ("What was seen"), §3 principle 18, §1 (Patent note). Every statement is what was seen, with its date and the versions: "the older build" is `llama-server` build 8245, "the newer build" is 1.1.0-dev, commit `ed2153e`, the harness was Claude Code 2.1.332, the dates are 2026-11-26 and 27. Something read and not tried is written as read and not tried; nothing is generalized beyond those runs. A fact about other software carries its link.
- Constraint `cost-is-an-estimate` scans this file: never write bill, bills, billed, spent or paid in it. Write "patent pending", never "patented". Never write the shape request's tool by its identifier (`test/plugin.mjs` fails on a `kukulu_`-prefixed identifier in prose that is not a server tool); write "the readiness tool the request defines".
- Write, each under its own heading or in the section SPEC names: (1) the third layout, one model for everything, with `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL` set to that id; (2) the alias variables, the "There's an issue with the selected model" exit, and `kukulu_config_show`'s `session.notes`; (3) a runner with no token: `ANTHROPIC_AUTH_TOKEN` must still be set, the connectors line is expected, and `API_TIMEOUT_MS` 900000 in "Timeouts"; (4) the context window: the 1M-token assumption for an unrecognized id against a 131,072-token server, the implementer compacted "out of context", `CLAUDE_CODE_AUTO_COMPACT_WINDOW` at 120000 as what was used. Fetch <https://code.claude.com/docs/en/model-config> and quote what it says under "Correct the window for a gateway or custom model ID", `CLAUDE_CODE_MAX_CONTEXT_TOKENS` included, as read and not tried; if the page cannot be fetched, write only what was used and say so in the commit's `Manual check:` line; (5) two sections with exactly these titles, which the halt texts of P2-04 name: `## When the runner rejects the harness's requests` and `## When the runner drops a later system message`, each with what SPEC D-01 item 5 lists (the symptom and error text, the two-request diagnosis, `/props`, the fix that was applied, the warning not to delete the guard; the second model's case, the developer-turn patch, `--shape`'s `delivered`; both naming `activate: "shape"`; the second template's two further faults as read and not exercised; and the template file passed to `node scripts/model-identity.mjs` with the weight files, so the digest identifies the weights and the template together); (6) the smoke test: step 1 gains `--shape <served id>` and says to load the exact model file the flight will use, step 2 gives the full command with `--permission-mode acceptEdits`, citing <https://code.claude.com/docs/en/cli-reference>, and how to tell the session reached the runner (the connectors line and the unrecognized-model line), with the run that had gone to the Anthropic API because the variables were not set in that command, step 3 reads `session.notes`; (7) the model name the runner is asked for (A-04), with the 404 a prefixed name got from a swapping proxy after five passing probes.
- Describe only what the tree has: before writing about `--shape`, `activate: "shape"`, `session.notes` or the served id in agent files, check the code has it; leave out a feature whose task was blocked and name it in the log.
- `docs/routing.md`: its served-id paragraph and its sentence about the dropped effort point to this page.

**Acceptance tests:** `test/plugin.mjs`: "local-runners.md has the two template sections under the titles the halts name" (both headings, exactly); "...names activate shape, --shape and session.notes"; "...and every external link in it is one of the hosts the page already cites or SPEC D-01 names" (a list in the test: `code.claude.com`, `github.com`, `forums.developer.nvidia.com`, `docs.ollama.com`); the existing documentation assertions (links, tool names, display name) pass.

**Out of scope:** items 8 to 14 (P5-02); any code; `docs/sandbox.md`.

**Verification:** `kukulu_verify`; `node test/plugin.mjs`.

**Depends on:** none

### P5-02: local-runners.md: the controller rule, permission mode, headless flights, effort and what was tried

**Goal:** `docs/local-runners.md` covers what the three flights found about running one: swaps, permissions, the headless ceiling, effort, load times and which servers were tried.

**Files touched:** `docs/local-runners.md`, `docs/routing.md`, `docs/spikes/P1-07.md`, `templates/runners/llama-swap.example.yaml`, `test/plugin.mjs`

**Design constraints:**

- SPEC §6 D-01 items 8 to 14 and its closing paragraph on `docs/routing.md`, §5.6 (`activateTimeoutMs`), decisions 15, 16, 18, 30, Appendix A items 13, 14, 16, §3 principle 18. The rules of P5-01 on dates, versions, links and the five forbidden words hold here too.
- Write: (8) the controller rule with numbers (22 swaps in 38 minutes, 998 s of loading, for two reviewer attempts of about five minutes; 112 s of it in Kūkulu's own activation figure, because the load back lands in the controller's next request; the resident small model received no request in that headless flight), ending in the rule: the controller on a model outside the stages' swap group, or both stage models resident; (9) a new section `## Permission mode`: a local flight cannot use auto mode's check; what `acceptEdits` and `dontAsk` each do, as documented and cited (<https://code.claude.com/docs/en/permissions>, <https://code.claude.com/docs/en/sub-agents>, read 2026-11-27, none of the three statements of SPEC U-01's last paragraph was tried); `permissions` in the global file and what the sync writes; the three prompts that stopped one flight (a compound `node --check … || node -e …`, a heredoc writing the commit message to `/tmp`, a pipe into `xxd`) as the kinds of command to allow or expect a denial for; a headless run denies where an interactive one would prompt; read the allow rules in force before a local flight and remove any broader than it needs; in a clean-room flight the guard still checks every call and the sandbox is the boundary that does not depend on any of this; (10) `## Headless flights`: the ceiling, the variable, where Kūkulu now sets it, and that a session ended this way writes no usage record for the stage it cut off; (11) effort: the 400, `CLAUDE_CODE_EFFORT_LEVEL=medium` as what got past it, the runner key, and that the documentation says an agent file's effort does not override that variable; (12) thinking models, one slot, renamed flags, a model newer than its server, each as SPEC item 12 states it, with one sentence that the newer build's router mode was seen and not tried; (13) in "Timeouts", how long loads took (66 to 80 s for one 73 GB model and 14 to 18 s for a 20B one, on one machine) and that the default was not changed because of them; (14) the table "What has been tried", SPEC's four rows verbatim, with the sentence on Ollama below it and no Ollama row.
- `docs/routing.md`: the runner table has `"shape"` and `effort` (add what an earlier task left out), the served-id paragraph has A-04, and the sentence about the dropped effort points to this page.
- `templates/runners/llama-swap.example.yaml`: the header keeps its release line and gains the controller note of item 8 as comment lines; nothing else changes (the file must stay valid for yamllint).
- `docs/spikes/P1-07.md`: append a section with decision 30's loads, the machine count (one), and that the default stays; markdownlint-clean. Follow "Tuning an assumption" in CLAUDE.md: the commit body's `Measurement:` line and the progress log carry before (the default, 30 minutes) and after (the measured loads). The default does not change in any file.
- Describe only what the tree has, as in P5-01.

**Acceptance tests:** `test/plugin.mjs`: "local-runners.md has the Permission mode and Headless flights sections"; "...and the What has been tried table with a date in every row" (four rows, each holding `2026-11-2`); "it has no Ollama row"; "routing.md's runner table names shape and effort"; "the llama-swap example still names its release"; the constraint `cost-is-an-estimate` scans clean in `kukulu_verify`.

**Out of scope:** changing `activateTimeoutMs`; items 1 to 7 (P5-01).

**Verification:** `kukulu_verify`; `node test/plugin.mjs`.

**Depends on:** none

### P5-03: docs/sandbox.md

**Goal:** `docs/sandbox.md` says how a sandboxed flight starts now, and what the rehearsal found about signing in, images, the home volume and recording a verdict.

**Files touched:** `docs/sandbox.md`, `test/plugin.mjs`

**Design constraints:**

- SPEC §6 D-02 items 1 to 9, §6 S ("What was seen"), §3 principle 18. Every statement is what was seen on 2026-11-27 with plugin 0.9.0 and docker 29.10.1 unless SPEC says otherwise; what was not tried is written as not tried. Earlier tasks of this flight documented their own changes on this page; this task reads the page as a whole, fills what is missing and removes what is now untrue (for example the opening sentence that says the page only describes the sockets).
- Cover, in order: (1) how a sandboxed flight starts: the order, the `ready` file, what `run` refuses, and that `--exec` also writes the genesis first; (2) signing in: the four variables passed when set, the `Not logged in · Please run /login` line without one, what a headless session with `CLAUDE_CODE_OAUTH_TOKEN` and Anthropic runners contacted (`api.anthropic.com:443` and no other host: 3 connections for a one-prompt session, 9 through planning and five tasks), that an interactive session did not open (two refused `egress` entries for `platform.claude.com:443`, read on screen as a proxy tunnel error; one connection that opened before lockdown closed after it), so a sandboxed flight is run headless, and that an API key, a local runner and what an interactive session would need allowed were not tried; (3) `sandbox.image` is an image id, the value `image inspect --format {{.Id}}` prints, and `<name>@sha256:<id>` cannot be given to `docker run` for a local image, so the launcher passes the bare id; (4) filling the home volume before a flight, both ways SPEC item 4 gives; (5) what a base image needed, given as one project's case; (6) a headless sandboxed flight, the plugin path (`KUKULU_PLUGIN_ROOT`) and `stop --remove-home`; (7) the integration step's five markers: add the refused write to `/run/kukulu` and the connection to the log socket to the three the page lists; (8) what was seen working; (9) recording a verdict in a sandboxed flight: the command form, what it wrote, and the three things SPEC item 9 says with it (`run` refuses while the project's container is running, so the hold of `policies.holdUnclassified` is what stops the flight between passes; a command run outside the project directory fails before anything is recorded; a denial caused by a one-off prompt carries the stage and task of whatever task `PROGRESS.md` shows in progress).
- Also say what PLAN Decisions settled: after the archive `run` refuses (there is no flight to start), so a signing or release step after it is run from a plain session.
- Describe only what the tree has, as in P5-01. Never write "patented".

**Acceptance tests:** `test/plugin.mjs`: "sandbox.md names the ready file and the genesis order"; "...lists five integration markers" (the two added ones by name); "...and no longer says it only describes the sockets"; the existing documentation assertions pass.

**Out of scope:** any code; `docs/cleanroom.md` (P5-04).

**Verification:** `kukulu_verify`; `node test/plugin.mjs`.

**Depends on:** none

### P5-04: docs/metrics.md and docs/cleanroom.md

**Goal:** The metrics page names the source of every new field and every limit this release found, and the clean-room page carries the hold, the genesis order and the ruling owed from 0.8.1.

**Files touched:** `docs/metrics.md`, `docs/cleanroom.md`, `test/plugin.mjs`

**Design constraints:**

- SPEC §6 D-03 and D-04, §5.4, §3 principles 7, 18, decision 6. Constraint `cost-is-an-estimate` scans `docs/metrics.md`: never write bill, bills, billed, spent or paid in it. No fixture and no guard code changes in this task. Never write "patented".
- `docs/metrics.md`: check that every field of SPEC §5.4's table is in the `METRICS.json` table with its source, and add any that is missing; check R-01 and R-02 and the clean-room limit of decision 6, R-03 and R-04, C-01's rule and the manifest marker, and C-02 to C-04 are each stated, and fill what is short. Add what no task wrote: that a session ended by the headless ceiling leaves no record for the stage it cut off; that a flight which neither ends nor halts has no `METRICS.json` and `kukulu_metrics` still answers for it; and the thinking-model sentence (a 32-token reply from one served model was all reasoning, so a short reply is not proof of a tool call and reasoning tokens are counted as output).
- `docs/cleanroom.md`: check U-08's policy and S-01's order (in the section on genesis) are stated, and fill what is short. Add the R6-03 ruling in one sentence, inside the heredoc rule's text (rule 6's long paragraph, where it describes `!(`): reading `!(` as a pattern word and then a subshell decides how the line is parsed, not the verdict, and every heredoc body line is checked for a write to a protected path in every case.
- Describe only what the tree has, as in P5-01.

**Acceptance tests:** `test/plugin.mjs`: "metrics.md names every new METRICS.json field" (the test lists the field names of SPEC §5.4: `usage.superseded`, `usage.unread`, `rates`, `totals.cacheRead`, `totals.cacheWrite`, `toolSeconds`, `longestToolSeconds`, `stageSeconds`, `otherSeconds`, `mutantsRun`, `mutantsSurvived`, `stageReoffers`, `repeatRefusals`); "cleanroom.md states the R6-03 ruling"; "cleanroom.md names policies.holdUnclassified"; the constraint scan is clean.

**Out of scope:** `test/fixtures/guard-cases.json`; `mcp/cleanroom.mjs`.

**Verification:** `kukulu_verify`; `node test/plugin.mjs`.

**Depends on:** none

### P5-05: docs/operations.md and README.md

**Goal:** The runbook and the README cover the new configuration, the two loop halts, the installed version, reviewing an archived flight and what a subagent's permission mode really does.

**Files touched:** `docs/operations.md`, `README.md`, `test/plugin.mjs`

**Design constraints:**

- SPEC §6 D-05, §5.1, §5.2, decisions 21, 22, §1 ("What changes for someone updating"), §3 principle 18, PLAN Decisions (the plugin-update command). Earlier tasks added their own rows and paragraphs; this task reads both files as a whole and fills what is missing.
- `docs/operations.md`: the configuration rows of §5.1 and §5.2 (checked by `test/plugin.mjs`'s "config keys documented" loop and its `permissions` branch); the two halts of U-03 and U-04 in troubleshooting, with what causes each and how to resume; a section on the installed version: the plugin a flight runs is the installed one, `kukulu_status` and `METRICS.json`'s `plugin` say which, the update command `claude plugin update <plugin>@<marketplace>` cited to <https://code.claude.com/docs/en/discover-plugins> (read 2026-11-27), and one real case without the project's name: four flights ran on 0.8.1 twelve days after 0.9.0 was released; a section on reviewing an archived flight: after an archive `kukulu_next` reports `done` until the spec changes, and for a second opinion on a finished tree, delegate to the `kukulu-reviewer` agent with a prompt the page gives in full, which tells it to review `docs/flights/<slug>/` against that flight's own `SPEC.md` and `PLAN.md`, to write `docs/flights/<slug>/REVIEW-independent.md`, and not to call `kukulu_review_submit`; the page says this changes no state and is not part of the flight's record; `.kukulu-scratch/` and `.claude/kukulu-permissions.json` under "What the flight leaves behind".
- Both files, where they say the generated agents carry `permissionMode: acceptEdits`, "which covers file edits": add what Claude Code's documentation says (<https://code.claude.com/docs/en/sub-agents>, read 2026-11-27, not tried here): in a session in `acceptEdits`, `auto` or `bypassPermissions` the session's mode applies and the agent file's is ignored.
- `README.md`: a short `## Upgrading to 0.9.1` after the 0.9.0 one, with SPEC §1's nine points; the tool sentence stays "The server exposes twenty-seven tools."
- Use labels for other projects (`project-g`, `project-h`), never a real name. Describe only what the tree has, as in P5-01.

**Acceptance tests:** `test/plugin.mjs`: "operations.md gives the plugin update command"; "...has a section on reviewing an archived flight that names REVIEW-independent.md and says not to call kukulu_review_submit"; "...lists .kukulu-scratch/ and .claude/kukulu-permissions.json among what a flight leaves behind"; "both files say a session's mode overrides an agent file's permissionMode"; "README has a 0.9.1 upgrade section"; "README still says twenty-seven tools"; the existing documentation assertions pass.

**Out of scope:** a tool that reviews an archived flight; a check that the installed plugin is current; the version number (P5-08).

**Verification:** `kukulu_verify`; `node test/plugin.mjs`.

**Depends on:** none

### P5-06: The 0.9.0 corrections

**Goal:** No live document still states something Appendix B corrects.

**Files touched:** `docs/metrics.md`, `docs/routing.md`, `docs/local-runners.md`, `docs/operations.md`, `docs/mcp-tools.md`, `docs/architecture.md`, `docs/cleanroom.md`, `README.md`

**Design constraints:**

- SPEC §6 D-07 and Appendix B items 1 to 14, decision 32. `docs/flights/v0-9-0/SPEC.md` is not edited, and nothing else under `docs/flights/` is.
- Read each of the fourteen corrected statements, then search the live documentation (the files above) for the uncorrected one. Change a document only where it states the uncorrected behavior; where it already states the corrected one, leave it. Touch no file that needs no change (the list above is the most this task may touch, not what it must).
- Put in the log entry, for each of the fourteen items, one line: the file and what changed, or "already correct".
- `docs/metrics.md` and `docs/local-runners.md`: never write bill, bills, billed, spent or paid.

**Acceptance tests:** none added; `test/plugin.mjs`'s documentation assertions and the constraint scan pass.

**Out of scope:** any code; the archived spec; rewording that is not a correction.

**Verification:** `kukulu_verify`; `git diff --stat <merge-base>..HEAD -- docs/flights` is empty.

**Depends on:** none

### P5-07: The external links

**Goal:** Every external link the release's documents cite was fetched, and its sentence still matches what the page says.

**Files touched:** `docs/spikes/P5-07.md`, `docs/local-runners.md`, `docs/routing.md`, `docs/metrics.md`, `docs/operations.md`, `docs/sandbox.md`, `templates/runners/llama-swap.example.yaml`

**Design constraints:**

- SPEC §6 D-06, §3 principle 18. This is a bounded check, at most one hour: one fetch per distinct URL, no crawling.
- List every `http(s)` link in the six files after the first one above. Fetch each once (for example `curl -sS -L --max-time 20 -o <file> -w '%{http_code}' <url>`, sending nothing about this project). Write `docs/spikes/P5-07.md` (markdownlint-clean): the question, the method, and a table of URL, the file that cites it, the status it got and the date.
- A link that no longer answers, or whose page no longer says what the sentence citing it says, is fixed or the sentence is removed. Never replace a cited fact with one from memory: when the page cannot confirm a sentence, remove the sentence or mark it as read on its original date and not re-checked.
- A link that could not be fetched (no network, a refusal) is listed in the table as `not checked` and named in the commit's `Manual check:` line and in the log entry. If no link can be fetched at all, write the table with every row `not checked`, change no sentence, and say so.
- `docs/metrics.md` and `docs/local-runners.md`: never write bill, bills, billed, spent or paid. Touch a cited file only where a link or its sentence must change.

**Acceptance tests:** none added; `test/plugin.mjs`'s documentation assertions pass with the new file (track it with `git add` before running the suite); markdownlint and yamllint pass.

**Out of scope:** links in archived flights, plans, the site or the changelog; rewriting a section because its source changed (remove the sentence and say so).

**Verification:** `kukulu_verify`.

**Depends on:** none

### P5-08: Release 0.9.1

**Goal:** The release reads 0.9.1 everywhere, the changelog entry is complete, and the tool reference describes every changed tool.

**Files touched:** `CHANGELOG.md`, `package.json`, `.claude-plugin/plugin.json`, `mcp/server.mjs`, `README.md`, `docs/mcp-tools.md`, `test/plugin.mjs`, `test/fixtures/metrics/`

**Design constraints:**

- SPEC §6 E, §1 ("the version reads 0.9.1 everywhere"; "What changes for someone updating"), decision 4. Follow "Changelog" in CLAUDE.md.
- `CHANGELOG.md`: rename `## [Unreleased]` to `## [0.9.1] — <today>` with `### Added`, `### Changed` and `### Fixed` only, no Breaking changes heading. Remove P0-02's placeholder line. Read the lines earlier tasks added and fill any gap, so every §6 requirement that was built (S-01 to S-05, R-01 to R-06, A-01 to A-06, U-01 to U-08, C-01 to C-12, D-01 to D-07) has a line citing it, and `### Changed` carries the sentence of "What does not survive the update" and the instruction to run `kukulu_agents_sync`. A requirement whose task was blocked gets no line. Never write "patented".
- `0.9.1` in `package.json`, `.claude-plugin/plugin.json`, `VERSION` in `mcp/server.mjs`, and README's version badge. A test fixture that pins the plugin version in an expected file is updated; `test/fixtures/bundles/v0-9-0/` is not (it is a 0.9.0 bundle, and its test says so).
- `docs/mcp-tools.md`: read it through once against the `TOOLS` array: every tool this flight changed (`kukulu_next`, `kukulu_status`, `kukulu_plan_commit`, `kukulu_run_start`, `kukulu_run_finish`, `kukulu_verify`, `kukulu_mutate`, `kukulu_review_submit`, `kukulu_attest`, `kukulu_pr_finalize`, `kukulu_agents_sync`, `kukulu_config_show`, `kukulu_metrics`, `kukulu_run_resume`) describes its new inputs, results, refusals and halts. Its first line keeps "Twenty-seven tools"; README keeps "The server exposes twenty-seven tools."
- If `docs/feedback/2026-11-26-project-h.md` exists (it is gitignored and may be absent), edit its "addressed in" header line to name 0.9.1 and nothing else, and never stage it. If it is absent, do nothing and say so in the log.

**Acceptance tests:** `test/plugin.mjs`'s existing "package.json and plugin.json agree on the version", "the MCP server reports the plugin's version" and "CHANGELOG.md's newest entry is the package version" pass with 0.9.1; "the 0.9.1 entry has no Breaking changes heading and tells a clean-room user to finish or archive first"; "mcp-tools.md still opens with Twenty-seven tools"; `node test/metrics.mjs` and `node test/attest.mjs` pass.

**Out of scope:** tagging, publishing or merging (that is `kukulu_release`, run by the owner after the merge); `docs/SPEC.md`.

**Verification:** `kukulu_verify`.

**Depends on:** none

### P5-09: Phase 5 end: push and record the manual checks

**Goal:** Push the release branch and record Phase 5's manual check, and the checks still owed, for a human.

**Files touched:** none

**Design constraints:**

- SPEC §8 Phase 5 and "Owed from earlier releases", §6 E (`docs/HANDOFF.md`). Follow "Phase-end tasks" in the implement skill; the task's commit is an empty one titled with the task id.
- The log entry carries `Manual check: NOT VERIFIED (human)` and the check: the commands in `docs/local-runners.md`, the smoke test included, start a fully local session on the owner's inference host and complete a tool loop.
- It also lists, for `docs/HANDOFF.md`, what is owed from earlier releases as SPEC §8 states it: 0.9.0's check 1 failed on 0.9.0 and is replaced by Phase 1's manual check; check 2 was met for a swap (seven waits of 14.1 to 18.2 s that match the proxy's log) and not seen for the larger model inside a flight; checks 3 and 4 were met; check 5 ran, with the one unexplained timeout of Phase 2; and 0.8.1's manual checks for its Phases 0 to 3 (`docs/flights/v0-8-1/HANDOFF.md`) are still owed, unchanged.

**Acceptance tests:** none; `kukulu_verify` with no files is green on the final tree.

**Out of scope:** running any check; `kukulu_release`.

**Verification:** `kukulu_verify`; `git status --short` is empty.

**Depends on:** none

## Spec issues

- §7 gives `npm test` a timeout of 900000 ms and says the commands stay as they are. One full run on the base took 1,035 s while planning (the machine was busy; a quiet run is near 615 s), so at 900 s a busy hour would fail every task's verification. Resolution: the plan's `docs/kukulu.json` gives that one command 1800000 ms and changes nothing else. This is the one place the plan departs from SPEC's letter; set it back to 900000 before the flight if the machine will be idle and the shorter limit is wanted.
- §5.5 says the base tree has one hit of `cost-is-an-estimate`. It has four: the comment in `mcp/metrics.mjs` and three "time spent waiting on a model" sentences in `docs/metrics.md`. Resolution: the pattern stands and P4-05 rewords all four. SPEC's own R-03 wording ("any time the harness spent asking for permission") cannot be copied into `docs/metrics.md` or `docs/local-runners.md`; the documentation tasks say "was asking for permission".
- S-02, read literally, refuses every proxy connection whenever the log's first entry is not a genesis. `kukulu_flight_archive` moves the log before the summarizer and the controller have finished, so the summarizer's own requests would be refused and no sandboxed flight could reach `kukulu_pr_finalize`. Resolution (P0-07): one `run` remembers that it has seen the genesis; appends still require one, so nothing is recorded after the archive. Proposed SPEC wording: "until this run has seen the genesis".
- Decision 2 and S-01 make `run` exit 1 when no genesis is due. Read with `nextDecision`'s order, a halted flight is such a case, and a halted sandboxed flight could then never be resumed from inside. Resolution (P0-03): a state that already has a genesis answers `written: false` first. A consequence SPEC does not state: after an archive `run` refuses until the spec changes, so a re-sign or a release after it is run from a plain session (P5-03 documents it).
- R-02 does not say what time the closing `end` record carries. Stamping the call's time is right when the call follows the summarizer, and wrong for an archive whose controller never made that call: every flight archived by 0.9.0 has an open summarize span (`docs/flights/v0-9-0/state.json` does), and the first archived-`done` call after the update would give it a summarize span that runs for days, in a commit on whatever branch is checked out. Resolution (P1-08): the call's time when the archive was made by this server process, else `archived.at`. The owner may prefer that an old archive is not rewritten at all.
- R-01's rule (b) records any role agent that stops after an archive. D-05's independent review of an archived flight delegates to `kukulu-reviewer`, so its usage is appended to the archived flight's `usage.jsonl`, and a later `kukulu_metrics` counts it, though D-05 says the review is not part of the flight's record. The committed `METRICS.json` is not affected (R-02 rewrites once). Left as it is; proposed: the independent review's prompt names a different agent, or R-01 ignores a role agent whose session is not in the file.
- R-05 puts `state.review` in `.kukulu/state.json`, which is tracked, from a tool that commits nothing. The tree is therefore dirty between `kukulu_mutate` and `kukulu_review_submit`. Nothing in the review stage refuses on that (checked: `kukulu_verify`, `kukulu_mutate`, `kukulu_feedback_log`, `kukulu_run_halt`), and P1-06 pins it with a test. A counter under `.kukulu/metrics/` would avoid it.
- §7 says the running 0.9.0 "refuses unknown keys" in `docs/kukulu.json`. It refuses unknown keys inside `policies`, `parallel`, `mutation`, `review`, `cleanroom` and a constraint, and accepts any unknown top-level key silently. §5.1's refusal of `permissions` is therefore new code with its own text (P3-01); a generic top-level refusal is not added, since SPEC does not ask for one.
- U-01 refuses `permissions` in `docs/kukulu.json` because an agent must not grant its own permissions, but `docs/kukulu.json` may still carry `permissionMode` (the generated agent files' mode, any of seven values, `bypassPermissions` included), which the planner writes. SPEC does not mention it and it is left unchanged; the owner may want the same rule for it.
- A-01 asks for fixtures of "the recorded template error" and "a recorded 404". The repository holds neither recording; SPEC quotes two fragments of the first. Resolution (P2-01): constructed bodies, labelled as such. The owner can replace them with the recordings.
- A-02 accepts `"shape"` and A-03 gives it its meaning; between the two tasks `"shape"` would be accepted and ignored. Resolution: P2-02 makes it warm the model as `"warm"` does.
- A-03 says the not-delivered case writes "the same record". Read as: `ok: false` like the rejected case (the activation failed and the flight halts), with the `shape` object SPEC gives.
- C-03's test list includes "a 0.9.0 file printing `not recorded`", but C-03 names no line a 0.9.0 file would print. Resolution (P4-04): `<A|B>: usage entries that could not be read: not recorded`.
- C-10's refusal tells the caller to "Call kukulu_run_finish to open a new draft". By the time `kukulu_pr_finalize` runs, the flight is summarized and usually archived, and `kukulu_run_finish` then refuses. The text is copied verbatim; pushing the branch under a new name is the half that works.
- C-12 could not be reproduced by reading: `kukulu_run_start` stores the resolved policies. The reading that showed `push: true, pr: "draft"` fits a state read before the first run started, when it holds the defaults. P4-12 writes the test first, as SPEC says.
- §8 Phase 0 puts the bundle fixture first "then the changelog heading", while §6 E says "the first task creates `## [Unreleased]`". Resolution: P0-01 is the fixture alone (so principle 1's one-commit rule is plain) and P0-02 the heading.
- D-06 names `docs/spikes/<ID>.md`, and `docs/spikes/` already holds nine files named by earlier flights' task ids. Resolution: the two spike tasks are P0-06 and P5-07, which collide with none. A later flight will need a naming rule (a flight prefix).
- §5.6 lists `GENESIS_WAIT_MS` and `SHAPE_MAX_TOKENS` as one-line ⚠️ ASSUMPTION values but §5.5 gives them no constraint. Two plan-level rules were added so the "one line" is checked mechanically.

## Review fixes (round 1)

### R1-01: The comparison's floor line counts unparsed, error and invalid only

**Goal:** compare-flights prints the floor line, with its count, from usage.unread's unparsed + error + invalid (SPEC C-03), never from unattributed, and the 'above 0' boundary is tested.
**Files touched:** mcp/metrics.mjs, scripts/compare-flights.mjs, test/metrics.mjs, test/fixtures/metrics/compare.expected.json, test/fixtures/metrics/compare.expected.txt, docs/metrics.md, CHANGELOG.md
**Design constraints:** SPEC C-03 ("for each flight whose unparsed, error and invalid sum is above 0"), principle 7. In compareMetrics, unreadSum sums only unparsed, error and invalid (a null counts as 0) and keeps 'not recorded' for a file with no usage.unread; usage.unread itself in METRICS.json is unchanged. metrics-module-pure, metrics-harness-neutral, cost-is-an-estimate and compare-flights-imports hold. Recheck the compare fixtures by the rule (CLAUDE.md 'Comparison fixtures'), never by pasting the script's output. Add a CHANGELOG [0.9.1] Fixed line only if the release notes describe the floor line's count.
**Acceptance tests:** test/metrics.mjs: 'a flight whose only unread entries are unattributed prints no floor line' (usage.unread { unparsed: null, error: 0, invalid: 0, unattributed: 2 }); 'the floor line counts unparsed, error and invalid, not unattributed' (unattributed 2 plus error 1 prints '1 usage entries could not be read'); 'a flight with exactly one unread entry prints the floor line' (kills the surviving mutant h.unread > 0 -> h.unread > 1 in scripts/compare-flights.mjs).
**Out of scope:** usage.unread's keys and how buildMetrics counts them; any other comparison row.
**Verification:** kukulu_verify with the files; node test/metrics.mjs; kukulu_mutate scripts/compare-flights.mjs 'h.unread > 0' -> 'h.unread > 1' is killed.
**Depends on:** none

### R1-02: rolesUsage's last-stop key is tested in both copies

**Goal:** A test proves that under "last-stop" a record supersedes an earlier one only when session, agent spelling and data.first all match, in mcp/cleanroom.mjs and scripts/verify-attestation.mjs alike (SPEC C-01, principle 21).
**Files touched:** test/attest.mjs
**Design constraints:** SPEC C-01, principle 21 (the two copies change together, and test/attest.mjs feeds both the same inputs). Surviving mutants to kill: in mcp/cleanroom.mjs, dropping the first comparison, the session comparison and the role (agent spelling) comparison in rolesUsage's last-stop filter; in scripts/verify-attestation.mjs, dropping the first comparison. Build the fixture chain in the test (or under test/fixtures/, ASCII), with sums worked out from the fixture, not copied from the code's output. test/fixtures/bundles/v0-9-0/ is never touched. No source change is expected; if one is needed, change both copies identically.
**Acceptance tests:** test/attest.mjs: 'last-stop counts both stops of one agent whose first differs'; '...both stops of two sessions with the same agent and first'; '...both stops of kukulu-implementer and kukulu:implementer in one session with the same first'; 'a later stop with the same session, agent and first supersedes the earlier one'; 'both copies of rolesUsage agree on that chain under sum and last-stop'.
**Out of scope:** countedRecords in mcp/metrics.mjs (already covered by test/metrics.mjs); the manifest's usageRule; the 0.9.0 bundle fixture.
**Verification:** kukulu_verify; node test/attest.mjs; each of the four mutants named above is killed by kukulu_mutate with targeted suite / filter attest.
**Depends on:** none

### R1-03: survivorsReviewed false and the hold's twenty-entry cut are tested

**Goal:** Tests cover two mechanics of mcp/server.mjs that surviving mutants showed untested: an explicit survivorsReviewed: false is refused like an absent one (SPEC R-05), and the hold lists at most twenty seqs with 'and <k> more' exactly when there are more than twenty (SPEC U-08).
**Files touched:** test/review.mjs, test/cleanroom.mjs
**Design constraints:** SPEC R-05 (refused when survivorsReviewed 'is not true') and U-08 ('More than twenty entries are listed as the first twenty and and <k> more'). Surviving mutants to kill in mcp/server.mjs: 'survivorsReviewed !== true' -> 'survivorsReviewed === undefined' in reviewSubmit; 'open.length > 20' -> 'open.length > 21' in nextDecision's hold. Tests only; no change to mcp/server.mjs is expected. Clean-room tests follow CLAUDE.md's protocol (per-repo temp key, no developer home).
**Acceptance tests:** test/review.mjs: 'survivorsReviewed: false with survivors and no mutation task is refused with the text' (and nothing written). test/cleanroom.mjs: 'twenty denials list twenty seqs and no more'; 'twenty-one denials list twenty seqs and 1 more'.
**Out of scope:** the refusal and hold texts; any other reviewSubmit or nextDecision behavior.
**Verification:** kukulu_verify; node test/review.mjs; node test/cleanroom.mjs; both mutants named above are killed by kukulu_mutate with targeted suite (filter review, then cleanroom).
**Depends on:** none
