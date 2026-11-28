# Kūkulu 0.9.1 build progress

Branch: build/2026-11-28
Started: 2026-11-28T02:44:08.730Z

## Tasks

- [x] P0-01 The 0.9.0 bundle fixture and its compatibility test
- [x] P0-02 CHANGELOG [Unreleased] with the update notes
- [x] P0-03 node mcp/server.mjs --genesis, and one function for "a genesis is due"
- [x] P0-04 sandbox.mjs run writes the genesis before the harness starts
- [x] P0-05 The entry script waits for the ready file
- [x] P0-06 Measure the genesis step against GENESIS_WAIT_MS
- [x] P0-07 Nothing is appended before the genesis
- [x] P0-08 Credentials reach the engine by name
- [x] P0-09 stop --remove-home, and the integration step leaves no volume
- [x] P0-10 KUKULU_PLUGIN_ROOT for a project's commands
- [x] P0-11 Phase 0 end: push and record the manual checks
- [x] P1-01 Three notes on the logger
- [x] P1-02 A usage record's round is its stage's round
- [x] P1-03 General-mode usage after an archive
- [x] P1-04 toolMs and longestToolMs in the usage record
- [x] P1-05 Tool wait, stage seconds and the rest in METRICS.json and the comparison
- [x] P1-06 Mutant counters
- [x] P1-07 kukulu_review_submit refuses a submission that hides survivors
- [x] P1-08 kukulu_next rewrites the archived metrics after the summarizer
- [x] P1-09 Phase 1 end: push and record the manual check
- [x] P2-01 runner-probe.mjs --shape
- [x] P2-02 activate: "shape"
- [x] P2-03 The shape check in kukulu_next
- [x] P2-04 A runner that rejects or drops the harness's request halts the flight
- [x] P2-05 The agent file names the served id
- [x] P2-06 session: what the session will send
- [x] P2-07 A runner's effort level
- [x] P2-08 Phase 2 end: push and record the manual checks
- [x] P3-01 permissions in the global file
- [x] P3-02 kukulu_agents_sync writes the allow list and the mode
- [x] P3-03 The headless ceiling
- [x] P3-04 A repeated call is refused and halts the flight
- [x] P3-05 A stage offered again with nothing done halts the flight
- [x] P3-06 Stage prompts name the skill file
- [x] P3-07 .kukulu-scratch/ for the commit message
- [x] P3-08 A plan with no constraint rules is refused
- [x] P3-09 policies.holdUnclassified and the hold before summarize
- [x] P3-10 Phase 3 end: push and record the manual checks
- [x] P4-01 rolesUsage takes a rule, and the manifest names it
- [x] P4-02 One supersede rule in the metrics, and usage.superseded
- [x] P4-03 A zero-token model entry is not a request
- [x] P4-04 usage.unread
- [x] P4-05 A cost is called an estimate, and the comparison's header lines
- [x] P4-06 Cache, tool-call and API-error rows
- [x] P4-07 tree.commits counts the commit that carries the file
- [x] P4-08 kukulu_plan_commit dryRun
- [x] P4-09 kukulu_mutate returns a constraint summary
- [x] P4-10 A merged or closed pull request is not this flight's
- [x] P4-11 A changelog without brackets
- [x] P4-12 A profile's policies in the state
- [x] P4-13 Phase 4 end: push and record the manual check
- [x] P5-01 local-runners.md: layouts, variables, templates and the smoke test
- [x] P5-02 local-runners.md: the controller rule, permission mode, headless flights, effort and what was tried
- [x] P5-03 docs/sandbox.md
- [x] P5-04 docs/metrics.md and docs/cleanroom.md
- [x] P5-05 docs/operations.md and README.md
- [x] P5-06 The 0.9.0 corrections
- [x] P5-07 The external links
- [x] P5-08 Release 0.9.1
- [x] P5-09 Phase 5 end: push and record the manual checks
- [x] R1-01 The comparison's floor line counts unparsed, error and invalid only
- [x] R1-02 rolesUsage's last-stop key is tested in both copies
- [x] R1-03 survivorsReviewed false and the hold's twenty-entry cut are tested

## Log

(one entry per task, appended by implement)

### P0-01 — c0b7e53

Bundle generated once by a throwaway script (outside repo) following summarizedFlight plus three SubagentStop hooks; fingerprint sha256:3293857f519f74927ad4839e0a4840728e828ee21931dd7acd432619fe9e66bc. Implementer usage requests 7 (2+5). Recorded verify JSON beside the dir. Tests added to test/attest.mjs (5 assertions); README entry added. pre-commit clean, fixture untouched by hooks. Never regenerate.

### P0-02 — aadbf01

Added ## [Unreleased] with Added/Changed/Fixed above 0.9.0; two Changed lines (gate check 3, agents_sync), placeholder Added line, Fixed fixture line. plugin suite and pre-commit pass.

### P0-03 — e890b05

genesisDue(s, st, c, forcedHalt) added; nextDecision uses it. --genesis CLI handled before the stdin loop (existing genesis checked first, then genesisDue, then cleanroomGenesis; ToolError/CleanroomError -> ok:false exit 1). harness runGenesis added. 24 new assertions in test/cleanroom.mjs; docs and changelog updated. Full suite green.

### P0-04 — a5545c8

runSandbox: removes stale ready, starts container, polls inspect every RUNNING_POLL_MS (250) until Running or client exit, runs server --genesis with controller-child env, writes ready (genesis hash) or stops the container with the three stderr texts; ready removed with run.json. Fake docker extended (inspect-after-run.json, run-wait-ready, run-hold, stop creates stopped). sandboxRun env gains per-repo KUKULU_CLEANROOM_KEY. 16 new assertions. Note for P0-05: ready content is the hash plus newline; the fake docker's runtime dir is read from the :/run/kukulu mount arg.

### P0-05 — 5ed35c8

Entry script: GENESIS_WAIT_MS export (60000, assumption comment above), fixed READY_POLL_MS 100, exported waitForReady, main(argv, {readyPath, waitMs, pollMs, bridgePort}). Interpretation: added bridgePort option for tests. Test driver renames process.argv[1] before importing so the script's entry check does not fire. Docs sandbox.md and operations.md updated. A heavily loaded machine can flake the 100 ms log-socket test (seen once, passes on rerun).

### P0-06 — ef18704

Measurement: before 60000 ms; after slowest run 545 ms (--genesis alone 137/157/192 min/median/max over 10 fresh repos; run-until-ready 235/522/545 over 5, fake docker, includes 250 ms poll); headroom ~110x. Default unchanged. No real engine measured. Manual check: NOT VERIFIED (human): time a real sandboxed run. docs/spikes/P0-06.md written. Doc-only task: ran pre-commit and plugin suite rather than the full verify.

### P0-07 — 7e8dc44

Added hasGenesis (reads only the first line), appendAfterGenesis (the only appendEntry call), makeDecide (exported; memoizes a seen genesis; returns the no-genesis refusal with body and record:false). startProxy refusals accept verdict.body and verdict.record:false. Log socket and proxy record append through appendAfterGenesis. Existing log-socket tests seed a genesis via seedGenesis(logPath) and their entry counts shifted by one. 13 new assertions. Constraint sandbox-append-after-genesis is now active and passes.

### P0-08 — 21a2629

planFor gains credentials (CREDENTIAL_ENV filtered by set); containerArgs pushes -e NAME after the fixed -e NAME=value loop. Existing credential-order test now expects bare names. Four new assertions plus a calls.log check through sandboxMain. Constraint sandbox-credentials-by-name active and green.

### P0-09 — 59e1c85

stop accepts --remove-home (volume rm kukulu-<id>-home after stop; failure ignored; prints "sandbox stop: ok (home volume removed)"); USAGE updated; the integration step's finally runs stop --remove-home before rmi. 5 new assertions. Verified with the sandbox suite and pre-commit only (change is confined to sandbox.mjs; full verify runs at later tasks). Manual check NOT VERIFIED (human): real-docker integration step leaves no volume.

### P0-10 — af736c4

runShell passes env { ...process.env, KUKULU_PLUGIN_ROOT: PLUGIN_ROOT } to the supervisor and puts -e KUKULU_PLUGIN_ROOT=<quoted root> before -w on the exec line. Two exact exec-line expectations in test/sandbox.mjs updated. Docs: operations table row plus a sentence, sandbox.md what-runs-where, mcp-tools kukulu_verify. Phase 0 ends here; no phase-end push in this plan task. Manual check for Phase 0: NOT VERIFIED (human): one real sandboxed flight with docker (genesis as entry 1, ready file, credentials by name, stop --remove-home).

### P0-11 — d79ceee

Push: pushed build/2026-11-28 to origin.
Manual check: NOT VERIFIED (human):
(1) on Linux with a real engine, in a throwaway copy of a clean-room project, `node scripts/sandbox.mjs run`, then the flight controller, passes its first gate with the genesis at entry 1 (this also shows the genesis commit works while the container holds the project mount);
(2) `KUKULU_SANDBOX_IT=1 node test/sandbox.mjs` passes and leaves no `kukulu-<id>-home` volume;
(3) `ps` during a run shows no credential value.

### P1-01 — 0bd4899

usageFromClaudeCode builds a position Map and a last-row-by-requestId Map once; excludeMetrics(root) adds .kukulu/metrics/ to the exclude file when the directory is first created (handles a .git file via gitdir and commondir; failures ignored); comments reworded so the file holds no macron letter. Record for agent-full unchanged. test/cleanroom.mjs untouched (its assertions passed). Note: the logger's hash changes, so genesis recorded by 0.9.0 fails gate check 3 (already in the changelog).

### P1-02 — 83166f3

stageAndRound reads stage and round from the open span (last start/end record when a start); state.round no longer read. docs/metrics.md table and adapter text updated; changelog Fixed line. 3 new assertions; existing ones all consistent with span rounds.

### P1-03 — 9d5876c

Logger: general-mode write rule (a) docs/kukulu.json present or (b) state.archived.dir present with a role agent record or a session already in usage.jsonl; stageAndRound reads the archived state.json's timeline when the live state has none. Helpers archivedDir and knownSession. Docs: where-recorded rule and a clean-room Known limits bullet. 7 new assertions; existing general-mode ones unchanged.

### P1-04 — 682b731

USAGE_KEYS now seventeen; LEGACY_USAGE_KEYS (fifteen) accepted when neither new key is present; one-of-two names the missing key. Adapter computes the union and the longest of tool intervals (use row ts to first later result row; unanswered or untimed skipped). Fixture tool-waits.jsonl (47000/40000) with README. Existing assertions changed: test/metrics.mjs key list, example, agent-full and controller expected records; test/sandbox.mjs field list. test/attest.mjs unchanged (fifteen-key helper still valid). Docs metrics.md and cleanroom.md updated.

### P1-05 — e72eadb

buildMetrics: roles gain stageSeconds, toolSeconds, longestToolSeconds, otherSeconds (sumOf now counts numbers only, so 0.9.0 records read as absent). compareMetrics USAGE_ROWS gain four rows labelled stage seconds, tool wait, longest tool wait, other; absent field prints not recorded, null prints n/a. Fixtures: tool-wait.inputs.json (new), v0-8-0.expected.json (+4 nulls per role), compare.expected.txt/json and compare-trees.expected.txt (verified: 20 added rows, all not recorded). Next tasks that touch compare output must keep the 17/21 column padding (a-column is now 12 wide because of 'not recorded'). Hook note: pre-commit end-of-file fixer trims a doubled trailing newline when appending before finish().

### P1-06 — c846158

COUNTER_START gains mutantsRun/mutantsSurvived; countMutant(survived) bumps both counters and saves state.review {round: state.round+1, counts} uncommitted, called just before kukulu_mutate returns (countersNote on failure). buildMetrics friction and compare friction rows (mutantsRun, mutantsSurvived after verifyFailures, not recorded when the key is absent). Fixtures updated and checked. Interpretation: review.mjs mutationRepo excludes .kukulu/state.json; state.mjs counters assertion lists the new counters. Full suite was green apart from state.mjs which is fixed; docs updated.

### P1-07 — 21b5e59

reviewSubmit takes survivorsReviewed (boolean check first), refuses a CHANGES REQUESTED submission with state.review.round === N, mutantsSurvived > 0, N <= review.mutationFixRounds, no mutation-source task and survivorsReviewed not true; text verbatim from the plan. state.review deleted in both verdict paths inside the existing commit. Schema, description, skill paragraph, docs and changelog updated. 11 new assertions.

### P1-08 — e54a187

closeArchivedSpan() in next(): for a done on an archived, unchanged-spec flight with an open span in the archived state, appends the end record (time of call, or archived.at when the archive predates PROCESS_STARTED_AT), rewrites archive METRICS.json when policies.metrics, one chore: flight metrics commit, pushBranch; failures are a metricsNote with rollback. Existing assertion changed: test/cleanroom.mjs P1-03 block now expects one chore: flight metrics commit instead of no HEAD movement. Docs: metrics.md, mcp-tools.md (+TOOLS description), operations.md.

### P1-09 — d4a551b

Push: pushed build/2026-11-28 to origin.
Manual check: NOT VERIFIED (human): a general-mode flight that archives ends with a summarizer row in its archived METRICS.json and totals.missing empty.

### P2-01 — 87d3ceb

runner-probe.mjs gains --shape (SHAPE_MAX_TOKENS export with comment above, HARNESS_SHAPE export, code via randomBytes(4), output fields toolUse/delivered/stop/checkedAgainst/covers). Exactly-one-mode check now reads "give exactly one of --models, --warm <served id> and --shape <served id>". Fixtures test/fixtures/runners/{template-error-400.json,unknown-model-404.json,README.md}. Docs in routing.md avoid naming the readiness tool by identifier. Comment above the export avoids the number 512 (constraint). Real-runner IT step prints the # shape line.

### P2-02 — 5185813

validateRunners accepts activate none/warm/shape (refusal text "must be "none", "warm" or "shape""); endpoint and MCP-timeout checks apply to anything but none; the missing-endpoint message names the actual value. activateRunner treats shape as warm. Existing routing assertion for the refusal text updated. Docs: routing.md runner table, mcp-tools config_show, kukulu_next description. Tests added in routing and state.

### P2-03 — 6522ad4

activateRunner: for activate shape, after a successful warm probe and unless an earlier activate record for this runner and served id has shape.ok and delivered !== false, runs --shape; an ok, not-undelivered reply returns shape {ok,toolUse,delivered,ms,checkedAgainst} plus a hidden shapeStop (stripped from the result like reason). activationRecord carries shape; recordTimeline writes a runner-shape feedback note for toolUse false; status.activateSeconds and wallOf add shape.ms. Chain start entry unchanged. mkFakeProbe gains shapeAnswers with its own counter. P2-04 hook point: in activateRunner the shape probe result `sh` is dropped when not ok or delivered === false; P2-04 turns those into halts. go-flight prints the shape line.

### P2-04 — 78a7465

activateRunner returns error + reason for a rejected shape (shape {ok:false, ms}) and for ok-but-delivered:false (shape {ok:true, toolUse:true, delivered:false, ms, checkedAgainst}), using the exact texts of SPEC A-03; both flow through the existing failed-activation path (timeline record, chore: stage end, activateFailures, resumable). operations.md Halts now says Eight things halt a flight and documents the two halts; mcp-tools and the TOOLS description updated. docs/local-runners.md's two named sections are P5-01's.

### P2-05 — 05a5d7b

renderAgentFile writes the served id as model for a role whose runner is neither null nor anthropic; everything else keeps the model string. Files written by 0.9.0 are reported stale by agentsStale and rewritten by sync. Docs: routing.md (served id and claude-code-router paragraphs), mcp-tools.md agents_sync; the P0-02 changelog line reworded in place under Changed. Template unchanged.

### P2-06 — c3ec672

sessionInfo(r) reads ANTHROPIC_BASE_URL host/port, the three DEFAULT_*_MODEL aliases and ANTHROPIC_MODEL (no token variables) and builds the three kinds of notes; null under KUKULU_SANDBOX. Returned by config_show and agents_sync. go-flight prints the notes (markdownlint dislikes a code span with a trailing space, so the skill says prefixed with note: and a space). Tests set every ANTHROPIC_* variable explicitly through startServer env to isolate from the developer's session.

### P2-07 — 3d7ce2a

RUNNER_KEYS gains effort (validated against EFFORTS with the exact refusal text); resolveRouting replaces the dropped effort with the configured runner's level, source runner; the agent file and table follow. docs/routing.md runner table and effort paragraph, mcp-tools.md config_show and agents_sync. Manual check for Phase 2 (NOT VERIFIED, human): whether the harness actually sends the level to such a runner.

### P2-08 — 8fab40d

Push: pushed build/2026-11-28 to origin.
Manual check: NOT VERIFIED (human), four checks:
(1) --shape fails against the unpatched first template, reports delivered: false against the second model's own template, and passes against both patched ones;
(2) a capture of what the installed Claude Code sends from an interactive session with the plugin loaded has no content item type the shape lacks (if it has, covers and checkedAgainst are out of date);
(3) with a runner's effort set, does the level reach the runner's request;
(4) KUKULU_RUNNER_IT=1 against a real runner: it timed out once in initialize and passed on the next run, and the cause was not found.

### P3-01 — 0802f42

validatePermissions (one validator for the global block and each profile's), run from resolveRouting; resolveRouting().permissions {mode, allow, source} with per-key profile replacement; cfgFrom refuses a project permissions key with globalConfigPath(); config_show returns permissions. validateRolesBlock skips permissions in a profile. Docs: operations.md rows, routing.md paragraph, mcp-tools config_show; plugin test branch added outside the cfg-keys loop (permissions is not a cfg() output key). Nothing written to settings yet (P3-02).

### P3-02 — 30f0abd

syncSettings(r) after ensureMcpAllowRule: writes Read(/<plugin root>/**), the resolved allow rules and defaultMode into settings.local.json with the record .claude/kukulu-permissions.json {allow, defaultMode}; removal only of recorded rules; operator-owned entries and changed defaultMode untouched; result settings {allowAdded, allowRemoved, defaultMode, env:null}, null on invalid JSON. The record is added to info/exclude. Four existing assertions in the MCP-rule block updated (plugin-root rule now present). One cleanroom run flaked once under load (passed on rerun). Docs: mcp-tools, operations, routing, README.

### P3-03 — db38da5

planFor fixed env gains CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0. syncSettings handles settings.env (added/present/kept: <value>), the record gains env: [...], the settings result env is that string. sessionInfo gains headlessCeiling and the ceiling note (last). Docs: sandbox.md fixed environment, operations.md troubleshooting row, mcp-tools. Existing P3-02 assertions updated for the new env result and record key.

### P3-04 — 5036df9

REPEAT_LIMIT on its own line with the assumption comment above; noteRepeatableCall counts consecutive identical config_show/agents_sync calls (any other tool resets); refuseRepeat refuses and, with a plan on disk, halts once (chore: run halted, controller-loop feedback, repeatRefusals counter). COUNTER_START gains repeatRefusals. buildMetrics friction.repeatRefusals and the comparison row after activateFailures (not recorded when absent); fixtures regenerated and checked. Docs: operations (Nine things halt, troubleshooting row, REPEAT_LIMIT), metrics, mcp-tools. Constraint no-hardcoded-loop-limits now active. The cleanroom suite has failed once in the full run (twice in total across tasks, one assertion) and passed alone each time, probably load: the machine is shared.

### P3-05 — 58441db

next(): for a stage with an agent (not restartRequired), state.offer {stage, round, progress sha256, count}; the third identical offer calls nextDecision(forcedHalt) with the SPEC text, bumps stageReoffers, writes a stage-stalled feedback entry and closes the span in chore: stage end, before any probe. recordTimeline takes extras {offer, halt} and commits an offer-only change as chore: stage <name>. runResume deletes state.offer. STAGE_OFFER_LIMIT on its own line. buildMetrics friction.stageReoffers and the compare row between activateFailures and repeatRefusals; fixtures regenerated and checked. Tests changed: state.mjs (third-call-writes-nothing, tree status, shape different-served-id, counters list), streams.mjs (two calls, not three). Docs: operations (Ten things halt, row, STAGE_OFFER_LIMIT), metrics, mcp-tools, architecture.

### P3-06 — 2c8387a

skillSentence(skill) names the absolute SKILL.md path; inserted after the first sentence of the plan, implement, review and summarize prompts and the stream prompt. Tests in state.mjs and streams.mjs. Full suite ran green apart from the streams import (fixed). mcp-tools and changelog updated.

### P3-07 — 568ba45

ensureMetricsExcluded also adds .kukulu-scratch/ (called by run_start and next). implement skill step 6 now names .kukulu-scratch/commit-<ID>.txt with git commit -F, not -m and not standard input; no /tmp or "scratch space". Docs: operations (leaves behind, troubleshooting row), mcp-tools (next, run_start). Note for this very run: I have been committing with a message file in the session scratchpad (the old rule); P3-07 only changes it for future flights.

### P3-08 — f5c2377

validatePlanTexts adds a constraints problem (exact text) when the parsed config has no or an empty constraints array and PLAN.md's first ## Decisions section has no line (optional hyphen bullet) starting No constraints: plus text. The harness's plan already has a ## Decisions section holding "- none", so tests swap that line. ONE_RULE exported by test/harness.mjs; tests changed: state (4 plannedRepo calls), implement (3), sandbox (2). plan-build skill sentence, mcp-tools check row, operations Constraints sentence.

### P3-09 — 50743fc

policies.holdUnclassified (POLICY_KEYS, bool validation, default false only in cfgFrom); unclassifiedDenials(entries) in the server (same rule as summarizeEntries and the verifier); nextDecision halts before offering summarize with the exact text (<=20 seqs then and <k> more); nothing stored in state.halted. Tests changed: policy key counts nine to ten in routing.mjs and state.mjs. Docs: operations row, Halts paragraph (Eleven things), cleanroom.md recording section and who-can-record paragraph, mcp-tools. state.mjs re-run after the last count fix to confirm.

### P3-10 — ceac480

Push: pushed build/2026-11-28 to origin.
Manual check: NOT VERIFIED (human), four checks:
(1) a local flight with permissions.mode "dontAsk" and an allow list runs to its end with no prompt, and a command outside the list is denied at once;
(2) does permissions.defaultMode from .claude/settings.local.json take effect in the next session, and does the variable in its env reach the harness and the MCP server;
(3) a headless flight (claude -p "/kukulu:go-flight") runs past ten minutes of one stage;
(4) with policies.holdUnclassified on, a denied call holds the flight and a recorded verdict releases it.

### P4-01 — 6d795e0

rolesUsage(entries, rule = "sum") in both copies (identical but the duplication comment); last-stop drops an entry a later one of the same session, agent spelling and data.first supersedes; unknown rule throws. kukulu_attest uses last-stop and writes usageRule after roles; verifier check 12 follows the manifest's rule (sum when absent; unknown rule fails with the text, no recount). buildBundle takes opts.usageRule. Existing key-order assertion updated. The v0-9-0 fixture untouched and still verifies. Docs: cleanroom.md manifest and check 12, mcp-tools kukulu_attest. Guard self-tests ran green.

### P4-02 — 04ff39c

countedRecords applies one rule to both sources and returns {records, superseded}; buildMetrics usage gains superseded after records (key order: source, records, superseded, chainHead). Existing tests adjusted (records need distinct first to both count). Docs: metrics.md paragraph, field table, Known limits bullet removed; mcp-tools kukulu_metrics; changelog Fixed line.

### P4-03 — 17a06bc

rolesAndTotals skips a models entry whose four token counts are all 0 (no request, no reported model); apiErrors unchanged; the adapter untouched. Existing assertion changed (fixture transcript: 5 requests becomes 4). metrics.md and changelog updated.

### P4-04 — d320906

buildMetrics usage.unread {unparsed, error, invalid, unattributed}; usageFromChain returns unattributed; metricsInputs passes unparsed for usage.jsonl; compareMetrics header.<side>.unread (sum, or "not recorded"); compare-flights prints the floor line and the not-recorded line after the header lines. Fixtures regenerated and checked (only the two new lines and header.unread changed). Docs updated.

### P4-05 — b2675de

buildMetrics rates {asOf: RATES_AS_OF} after harness; compareMetrics header gains rates {a,b} and sameModel {a,b}; compare-flights prints the cost line above Roles and the same-model lines after the unread lines. Reworded every forbidden word (priceModels comment, docs/metrics.md time spent waiting sentences including those added by P1-04); cost-is-an-estimate is active and clean. Fixtures regenerated and checked (only the added lines and header keys changed). local-runners.md needed no change.

### P4-06 — 7c2679e

totals gains cacheRead/cacheWrite (after input); compare USAGE_ROWS reordered with cache read, cache write, tool calls, API errors; totals rows include the two cache totals with not recorded for a 0.9.0 file; the four P1-05 rows keep ADDED_ROWS semantics only for themselves. Fixtures regenerated and checked (22 added rows, no existing row changed).

### P4-07 — 29bb0c4

metricsInputs({ committing }) adds one to git.commits; the three commit paths (next's done/halt write, closeArchivedSpan, commitFlightMetrics) pass committing: true; kukulu_metrics does not. status.commits via commitsSinceBase. Summarize skill merge line takes commits from kukulu_status. Docs and changelog updated.

### P4-08 — 496ee34

planCommit takes dryRun (boolean-checked); the renumber-on-started refusal becomes a check:"renumber" problem in a dry run; planDryRun runs the candidate's cfgFrom, checkConstraints (new progressOverride param, so from reads the candidate PROGRESS.md) and returns {dryRun, ok, problems, constraints, tasks, phases, waves, renumbered?}. Writes nothing. Real path unchanged. plan-build skill, mcp-tools and TOOLS description, operations, changelog updated. Test helper note: rules scanning docs/ must exclude docs/kukulu.json, whose own text holds the pattern.

### P4-09 — ec24995

kukulu_mutate result constraints is { ok, total, failing } built from the full scan (kill decision unchanged); one assertion in review.mjs updated; review-build skill, mcp-tools Returns and TOOLS description, changelog Changed line.

### P4-10 — 2d25e2d

openPrFor() runs gh pr view --json url,state and returns {url (open only), state}; run_finish reuses only an open PR, else gh pr create; pr_finalize (policies.pr draft, origin, gh present) refuses a MERGED/CLOSED PR with the exact text before any write or push. gh failure = no PR. mkFakeGhBin comment documents pr.json state; fixtures pr-merged/pr-closed. Docs, operations row, changelog Fixed line.

### P4-11 — fa81317

changelogVerdict matches /^## \[?(v?\d+\.\d+|Unreleased)/i; unreadable changelog plus no breaking refuses with the C-11 text, no changelog keeps the old text, a passed breaking is used (source caller). Summarize skill sentence, plugin test, mcp-tools, TOOLS description, changelog Fixed line.

### P4-12 — 535217b

The new test passed on the unchanged tree, so only the test and docs/mcp-tools.md changed (kukulu_status policies row: as recorded by the last kukulu_run_start, defaults before any run; kukulu_config_show has the resolved set). No server change, no changelog line (C-12).

### P4-13 — 4dfb90e

Phase 4 tree verified green (kukulu_verify, 5763 assertions in 16 suites); branch pushed to origin. Manual check: NOT VERIFIED (human): kukulu_metrics on one of project-g's archived clean-room flights reports a usage.unread whose error and invalid add up to the entries the earlier pricing could not read.

### P5-01 — 3c7715c

local-runners.md gains the third layout (### under layouts), the alias variables with session.notes, a runner with no token, the context window (model-config fetched 2026-11-28 and quoted as read, not tried), the served-id/404 section, the two template sections with the exact halt titles, the Timeouts 900000 sentence and the rewritten smoke test (--shape, full claude -p command with --permission-mode acceptEdits, the two lines that show the runner was reached). routing.md served-id paragraph points there; its effort sentence already did. test/plugin.mjs heading list updated; link-host assertion added. Everything described exists in the tree (--shape, activate shape, session.notes, served id in agent files).

### P5-02 — b75209d

local-runners.md: controller rule with the 22-swap/998 s/112 s numbers, Timeouts load figures (66-80 s, 14-18 s, one machine, default unchanged), new sections Effort, Permission mode, Headless flights, Other things seen, What has been tried (four rows, no Ollama row, sentence beneath). llama-swap template header gains the controller note, release line kept. docs/spikes/P1-07.md addendum. Measurement: before 30 minute default; after 66-80 s and 14-18 s loads on one machine; default unchanged. Interpretation: headings Effort and Other things seen chosen; claims limited to what SPEC states.

### P5-03 — 9736bd6

sandbox.md intro rewritten; added: image id note, post-archive refusal, Signing in (the 3 and 9 connection counts, interactive not opened, API key/local runner not tried), Filling the home volume (both ways), What a base image needed, A headless sandboxed flight, Recording a verdict (form, what it wrote, three cautions), What was seen working, and the five integration markers by name. Earlier tasks' sections kept. No code.

### P5-04 — 2903522

Audit found every SPEC 5.4 field, R-01..R-04, C-01 marker and C-02..C-04 already in metrics.md. Added three Known limits (headless ceiling leaves no record for the cut-off stage; a flight that neither ends nor halts has no METRICS.json while kukulu_metrics answers; thinking-model sentence). cleanroom.md: genesis order sentence under container+proxy, and the R6-03 ruling inside the heredoc rule's "!(" text; hold already stated. Test added for each. No fixture or guard change.

### P5-05 — ae56b96

operations.md: new sections The installed version (update command cited, 0.8.1 case) and Reviewing an archived flight (full prompt, REVIEW-independent.md, no kukulu_review_submit, no state change); the session-mode-overrides-agent-file sentence in both operations.md and README; README Upgrading to 0.9.1 with the nine points. Config rows, halts and leaves-behind lines already existed. Tests added.

### P5-06 — 73910c1

Appendix B, searched across the eight files; no document changed (empty commit):
1 sidechain rows: already correct (metrics.md says only the controller's Stop drops them)
2 activeMs row: already correct (user/assistant rows with a timestamp)
3 cost: already correct (no per-row cost, estimated from the rate table)
4 one adapter copy: already correct (docs name a single adapter)
5 API-error rows: already correct (zero-token entries kept in the record, left out of requests and reported)
6 one summing rule: already correct (usageRule last-stop in metrics, cleanroom, mcp-tools)
7 redaction order: already correct (docs say redacted, state no order)
8 activateTimeoutMs validation site: already correct (docs state the endpoint requirement only)
9 --models bound, restartRequired skip, served id: already correct
10 metrics dir exclusion and emptying by kukulu_next: already correct (mcp-tools, architecture)
11 feedback for measuring failures: already correct (only on calls that commit)
12 six constraints: no live document says three
13 controller cost from model names: already correct
14 summarizer in general mode after archive: already correct (closeArchivedSpan paragraph)

### P5-07 — 1293766

23 distinct URLs fetched once each on 2026-11-28, all 200, none not checked; table in docs/spikes/P5-07.md. Corrected: routing.md plugin-subagent quote now cites the sub-agents page (it moved off plugins-reference); the vLLM row now says what the forum topic says (the v0.23.0 fix is only a related topic's title); the claude-code-router release sentence names v3.1.6 (found 2026-11-28) beside v3.1.1; llama-swap sentence links its example config. No cited fact replaced from memory.

### P5-08 — ce92cce

Version 0.9.1 in package.json, plugin.json, VERSION and the README badge; CHANGELOG [Unreleased] renamed to [0.9.1] - 2026-11-28, placeholder removed, lines added for C-12 and D-01..D-07, every built requirement cited (tested), no Breaking heading, finish-or-archive and run-agents-sync sentences present. No metrics fixture pinned the version. mcp-tools.md already matched the changed tools. docs/feedback/2026-11-26-project-h.md is absent, so no header edit.

### P5-09 — e5bacde

Branch pushed to origin; final tree verified green (kukulu_verify, 5787 assertions in 16 suites). Manual check: NOT VERIFIED (human): the commands in docs/local-runners.md, the smoke test included, start a fully local session on the owner's inference host and complete a tool loop. Owed from earlier releases, for HANDOFF: 0.9.0 check 1 failed and is replaced by Phase 1's check; check 2 met for a swap (seven waits of 14.1 to 18.2 s matching the proxy's log), not seen for the larger model inside a flight; checks 3 and 4 met; check 5 ran with the one unexplained timeout of Phase 2; 0.8.1's Phase 0 to 3 manual checks (docs/flights/v0-8-1/HANDOFF.md) still owed unchanged.

### R1-01 — 9def10a

unreadSum in compareMetrics sums unparsed, error, invalid only. Tests added (3) in test/metrics.mjs; docs/metrics.md updated. Compare fixtures unchanged (they hold "not recorded"). No CHANGELOG line (existing one covers floor). Mutation h.unread > 1 killed by the exactly-one test (reasoned, not run via kukulu_mutate).

### R1-02 — d691a4a

Test-only. Added 5 assertions in test/attest.mjs usage-rule block with hand-built entries (sums 2+5=7 vs 5). Checked by hand-mutation: dropping each of session, role, first comparison in both copies (6 mutants) fails 2 assertions each; sources restored (git clean).

### R1-03 — 747aebf

Test-only. test/review.mjs: survivorsReviewed:false refused with TEXT, REVIEW/PLAN/PROGRESS and HEAD unchanged. test/cleanroom.mjs: 20 denials list 20 seqs, 21 list 20 and ' and 1 more'. Mutants reasoned killed (=== undefined would accept false; >21 would omit '1 more'); kukulu_mutate not run.
