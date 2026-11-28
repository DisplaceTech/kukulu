# Kūkulu 0.9.1 — Specification

Version: 0.9.1 Status: draft for the owner (2026-11-27); not yet approved for build

The Kūkulu planner reads this file in full and derives the build plan from it. The 0.9.0 spec is archived at [flights/v0-9-0/SPEC.md](flights/v0-9-0/SPEC.md); ids written `0.9.0 A-03` or `0.8.1 C-01` refer to the archived specs. This spec is written against `main` at 0.9.0 (`69f586c`).

0.9.1 fixes what the first two weeks of 0.9.0 showed. It has six sources:

- **The sandbox rehearsal** (2026-11-27): a flight started the documented way under `container+proxy` halts at its first gate.
- **The first local-runner bring-up** (2026-11-26): the warm probe reported a runner ready that rejected every request the harness sent.
- **The two-runner comparison** (2026-11-27): one small spec flown twice on 0.9.0, once on Anthropic models and once on one local model (Appendix E).
- **A third flight of that spec on a swapping runner with two model families** (2026-11-27), which did not finish (Appendix F).
- **Items carried from the 0.9.0 flight**: its summary's spec issues and its one feedback entry.
- **Feedback from four general-mode flights of project-h** on plugin 0.8.1 (Appendix D).

## Scope

The owner's decision, 2026-11-27: "Let's just do it all in 0.9.1 and be done. No need to split. We've got all weekend." So every item in the inputs is in this spec, and nothing is left for a 0.9.2. Two items are answered with documentation and no mechanism, and "Decided for you" says which and why (decisions 21 and 22).

One flight (`flight=v0-9-1`), six phases, all serial, about fifty tasks. No tool is added or removed and no input field is removed or renamed, so the tool count stays 27.

**The phases are ordered by consequence**, so that a halt part-way still leaves the important fixes built and pushed:

1. Phase 0, the sandbox. Without it no flight at `container+proxy` can start.
2. Phase 1, records that are wrong.
3. Phase 2, runners.
4. Phase 3, unattended flights.
5. Phase 4, the comparison's rows and the carried items.
6. Phase 5, documentation and release.

**One thing only the owner can accept.** The inputs ask that a flight in progress on 0.9.0 be able to continue on 0.9.1. This spec does not keep that for a clean-room flight: fixing the summarizer's usage, the round label and the repeated-stop rule changes two of the four files gate check 3 pins. It keeps the other half of the rule, that a 0.9.0 bundle verifies, and it changes when the genesis is written and not its format. No clean-room flight was in progress on 2026-11-27. "Compatibility" below has the detail.

Every phase ends with a push, and each phase's tasks update `docs/mcp-tools.md` and `CHANGELOG.md` as they go, so a flight that stops after any phase leaves a tree that passes its checks and documents what it has.

## Decided for you

Each of these is a choice this spec made where the inputs left one open. Overrule any of them before the flight; the planner records them under `## Decisions` as given.

1. **The genesis entry is written by `sandbox.mjs run`, before the harness starts** (S-01). The inputs offered three ways: refuse entries that arrive first, hold them and append them afterwards, or make them impossible. This spec makes them impossible. Holding would give held entries a time that is not when they happened, or a new field to say so. The entry's format does not change.
2. **Under `container+proxy`, nothing is appended to a chain that has no genesis** (S-02). The proxy refuses every connection and the log socket answers with an error until the genesis exists. `run` in a project with no flight to start is refused.
3. **A clean-room flight begun on 0.9.0 cannot continue on 0.9.1.** The logger and `mcp/cleanroom.mjs` change, and gate check 3 compares both with the hashes recorded at genesis. None was in progress on 2026-11-27. The earlier draft of this spec kept all four pinned files byte-identical; that rule is gone, and with it the reason three fixes were deferred. See "Compatibility".
4. **No "Breaking changes" heading.** 0.8.1 and 0.9.0 also changed pinned files without one. The changelog says, under "Changed", to finish or archive a clean-room flight before updating.
5. **Credentials reach the engine by name** (S-03). `-e KEY` takes the value from the launcher's environment, so it is not on the command line. The engine's own `inspect` still shows a container's environment to anyone who can use the engine; the page says so, and nothing here hides it.
6. **The summarizer's usage is fixed in general mode and documented as a limit in clean-room mode** (R-01, R-02). In clean-room mode the summarizer seals the chain: its attestation and the archive come before it stops, so an entry for its own usage would fall after the last signed checkpoint and outside the bundle. Its role stays in `totals.missing` there, with that reason.
7. **The final `METRICS.json` is rewritten by the `kukulu_next` call that follows the summarizer** (R-02), in one more commit, pushed. Moving the archive and the finalize out of the summarizer's stage was the other option; it changes the stage loop and the summarize skill for the same result.
8. **Time at a permission prompt is reported as tool wait, with the longest single wait beside it** (R-03). A transcript shows when a tool call was asked for and when its result came back, not why it took that long. So a prompt is inside `toolSeconds`, and `longestToolSeconds` is what makes one visible: the comparison's 16,565 s wait would have read as exactly that. Measuring the prompt alone needs a harness event this spec did not verify (§9 question 3).
9. **A usage record's round is the round its stage began in** (R-04), read from the open span, not from the state's counter, which a review that requests changes has already moved on.
10. **The server does not relabel a finding's source; it refuses a submission that hides survivors** (R-05). When mutants survived in this review and no fix task has `source: "mutation"`, `kukulu_review_submit` refuses once and says how to answer. The reviewer can still say none of its tasks came from a survivor.
11. **The shape check proves the content arrived, and a runner that drops it halts the flight** (A-01, A-03). One served model's own template dropped a system message that came after a user message, with no error. A stage on such a runner loses the harness's later instructions silently, so this is treated like a rejected request. A reply with no tool call at all stays a note.
12. **`activate: "shape"` is opt-in, and `"warm"` behaves as on 0.9.0** (A-02).
13. **A generated agent file carries the served id for a role on a configured runner** (A-04). 0.9.0 wrote the whole model string, prefix included, while its documentation and its probe both said the runner is asked for the served id. A swapping proxy answered 404 to the prefixed name after the probe had passed. A router that needs the prefix keeps it with a `servedAs` entry that maps the model string to itself. The other option was a new runner key to choose; one behavior that matches the documentation is simpler.
14. **The go-flight skill keeps `model: sonnet`** (A-05). On a runner that serves no Anthropic model the session exits before any tool can run, so no server check can catch it. `kukulu_config_show` reports the alias variables for the smoke test, and the page says to set them. Changing the skill to inherit the session's model would change what every Anthropic flight's controller costs.
15. **An effort level for a non-Anthropic runner is one runner key, `effort`** (A-06). It is written into the generated agent file of every role on that runner. Whether the harness then sends it to such a runner was not tried; Phase 2 has the manual check, and `CLAUDE_CODE_EFFORT_LEVEL` stays documented as the way that was seen to work.
16. **The permission mode and allow list come only from the operator's global file** (U-01). `docs/kukulu.json` may not carry them: the planner writes that file, and an agent must not grant its own permissions. `auto` and `bypassPermissions` are refused as a session mode, because Claude Code's documentation says neither takes effect from a project's local settings.
17. **`kukulu_agents_sync` removes only what it wrote** (U-01). It keeps a list of its own rules and removes one when the config no longer names it. A rule the operator added is never touched.
18. **The headless ceiling is lifted, not raised** (U-02): the variable is set to `0`. A stage runs for hours, and any finite ceiling stops one. The implement guard, the stage re-offer limit of U-04 and the MCP timeout are what bound a flight.
19. **A stage offered three times with no progress halts the flight** (U-04), and **five identical calls of `kukulu_agents_sync` or `kukulu_config_show` in a row are refused and halt it** (U-03). Both limits are ⚠️ ASSUMPTION values from one flight: its reviewer failed twice and its controller then made 76 identical calls.
20. **The hold before summarize is a policy, off by default** (U-08): `policies.holdUnclassified`. It writes no new kind of chain entry and adds no gate check.
21. **Reviewing an archived flight is a documented procedure, not a tool** (D-05). The page gives the prompt and the agent. A tool would be the twenty-eighth and needs its own state; say so and it goes into 0.10.0.
22. **An installed plugin behind the marketplace is a documentation line, not a check** (D-05). The server makes no network request.
23. **`rolesUsage` changes in both copies, behind a marker in the manifest** (C-01). A bundle made by 0.9.1 says `usageRule: "last-stop"`; the verifier applies the rule the manifest names and the 0.9.0 rule when it names none. So a 0.9.0 bundle verifies as it did.
24. **API-error rows are dropped in the metrics, not in the adapter** (C-02), so a chain written by 0.9.0 is read the same way as a new one.
25. **`kukulu_plan_commit`'s dry run checks structure and constraints, and runs no verify command** (C-08).
26. **Only `kukulu_mutate`'s result is shortened** (C-09). `kukulu_verify` keeps its full constraint list.
27. **A plan with no constraint rules is refused unless the plan says why** (U-07), in a line starting `No constraints:` under `## Decisions`.
28. **The implementer's commit message goes to a file inside the project** (U-06), `.kukulu-scratch/commit-<ID>.txt`.
29. **No new field for a chat template's digest** (D-01). The template file goes to `scripts/model-identity.mjs` with the weight files.
30. **`activateTimeoutMs` stays at 30 minutes.** More loads are now timed: 66 to 80 s for one 73 GB model and 14 to 18 s for a 20B one, on one machine. That is still one machine, so the default is yours to change.
31. **project-h's feedback is used under its label**, with that project's paths and names removed (Appendix D).
32. **The archived 0.9.0 spec is not edited.** Its corrections are Appendix B.
33. **The round caps are `maxRounds: 8` and `maxRoundsHard: 14`** (§7). The 0.8.1 flight took eleven reviews, most of them queuing one fix in the same area, and each of those counted as non-converging: it stopped at its cap in round 5 and waited for the owner. 0.9.0's caps of 4 and 10 would stop this flight the same way and would not have let 0.8.1 finish at all. This flight is about twice 0.8.1's size and is meant to run through a weekend unattended, so the hard cap is 0.8.1's eleven plus three and the non-converging cap is above the number 0.8.1 reached.

## Compatibility

Two rules hold, and each has a test:

- **A bundle made by 0.9.0 verifies with 0.9.1's verifier, with the same result.** The first task of the flight builds one bundle with the unchanged 0.9.0 code and commits it as `test/fixtures/bundles/v0-9-0/` (a public key and signatures only, never a private key). A test in `test/attest.mjs` verifies it with the working tree's `scripts/verify-attestation.mjs` on every later task and compares the verifier's JSON output with the recorded one, field for field. The fixture is never regenerated.
- **The genesis entry's format does not change.** S-01 changes when it is written and who starts the write. Its keys, its `data` keys, its `stage` and `role` are those of 0.9.0, and a test compares a genesis written by `run` with one written by `kukulu_next`, ignoring only `at`, `seq`-dependent hashes and the recorded `head`.

No chain entry kind is added and `KINDS` and `CHECKPOINT_KEYS` do not change. A `usage` entry's `data` gains two keys (R-03) and a manifest gains one (C-01); a reader of an older one finds them absent.

**What does not survive the update.** A clean-room flight whose genesis was written by 0.9.0 fails gate check 3 on 0.9.1, because `scripts/cleanroom-log.mjs` and `mcp/cleanroom.mjs` change. Finish or archive it first. General-mode flights are not affected.

## 1. Overview

Kūkulu is a Claude Code plugin. A dependency-free MCP server (`mcp/server.mjs`) holds the mechanics, and the skills (`skills/*/SKILL.md`) hold the judgment.

Done means:

- every requirement in §6 has its tests;
- `npm run lint`, `pre-commit run --all-files`, `npm test`, `npm run check:site` and both guard self-tests pass;
- the version reads 0.9.1 everywhere;
- a draft PR is open against `main`.

**What changes for someone updating:**

- A sandboxed flight started with `node scripts/sandbox.mjs run` has its genesis as entry 1 (S-01, S-02).
- A generated agent file names the served id, not the prefixed model string (A-04). Run `kukulu_agents_sync` after updating.
- `activate` accepts `"shape"`; runners accept `effort`; the global file accepts `permissions`; `policies` accepts `holdUnclassified`.
- `kukulu_agents_sync` writes more into `.claude/settings.local.json` (U-01, U-02).
- `kukulu_next` can halt a flight that makes no progress (U-04), and two tools refuse a fifth identical call (U-03).
- `kukulu_plan_commit` accepts `dryRun` and refuses a plan with no constraint rules and no stated reason.
- `kukulu_mutate`'s result carries a constraint summary in place of the full list.
- `METRICS.json` gains fields; `v` stays 1.
- A clean-room flight begun on 0.9.0 must be finished or archived first.

**Patent note.** Four items may go beyond U.S. Provisional Application No. 64/178,095. Each is marked `⚠️ NEW MATTER (possible)` where it appears. The owner judges them; nothing waits on that.

- S-01 and S-02: the start of the signed log is written by the boundary's launcher before the agent harness runs, and the boundary lets nothing out and records nothing until it exists.
- A-01 and A-03: before a stage, a request shaped like the harness's own, carrying a value the reply must return, as a condition of starting the stage.
- U-08: holding a flight before its summary until the owner has classified every denied call. §9 question 8, binding a verdict to the operator, is marked too and is not built.
- D-01: counting a patched chat template as part of a served model's identity.

Write "patent pending", never "patented".

## 2. Goals and non-goals

- Goal: a flight at `container+proxy`, started the documented way, passes its first gate (S-01, S-02).
- Goal: no credential value is an argument of the container engine (S-03), and the integration step leaves nothing behind (S-04).
- Goal: a general-mode flight that archives has a usage record for every role, and its committed `METRICS.json` includes the summarizer (R-01, R-02).
- Goal: a stage's time separates model wait from tool wait, and one long wait is visible (R-03).
- Goal: a usage record's round and a round's finding sources say what happened (R-04, R-05).
- Goal: a runner that rejects the harness's requests, drops their content, or does not know the model name the harness will send is caught before a stage starts on it (A-01 to A-04).
- Goal: an operator can see, before a flight, which model aliases the session leaves unmapped (A-05), and can give a runner an effort level it accepts (A-06).
- Goal: an unattended flight on a local runner does not wait at a prompt: its permission mode and allow list are written when the agents are synced (U-01).
- Goal: a headless flight is not stopped by the harness's ten-minute ceiling (U-02).
- Goal: a controller that repeats one call, or a stage whose agent returns without finishing, halts the flight with a reason (U-03, U-04).
- Goal: a plan cannot silently carry zero constraint rules (U-07).
- Goal: an owner who wants a verdict on every denial can have the flight wait for them (U-08).
- Goal: a comparison shows cache tokens, tool calls and API errors, and says when a reviewer ran on its implementer's model (C-05, C-07).
- Goal: the metrics follow one rule for a repeated stop in both modes and in the bundle (C-01).
- Goal: the planner can test its plan and its constraints without committing (C-08).
- Goal: the documentation covers what the bring-up, the comparison, the swapping flight and the rehearsal found (D-01 to D-07).
- Non-goal: a second harness or a new model source. OpenCode and OpenRouter are 0.10.0.
- Non-goal: strategy goals G-11 to G-14 (kernel-level audit, the two-team clean room, lineage, standards packaging).
- Non-goal: changing any default. `activateTimeoutMs`, `MODEL_FAMILIES`, `RATES`, `policies.*` and the skills' own `model:` lines stay as they are.
- Non-goal: a new chain entry kind, a new gate check or a new verifier check.
- Non-goal: a tool that reviews an archived flight (decision 21) and a check that the installed plugin is current (decision 22).
- Non-goal: separating reasoning tokens from output tokens. Whether a local server reports them apart was not established.
- Non-goal: ending a stage on its first failing request. The harness decides that: the same template fault came back as an immediate 400 on one server build and was retried on another. The shape check and U-04 are what this release does about it.
- Non-goal: `llama-server`'s own router mode, which was seen and not tried.
- Non-goal: these notes from the 0.9.0 review, which stay for 0.10.0: `afterReset` running outside `withRollback`; the awaiting-signing `unsigned` count missing the metrics commit; a token straddling the probe's body cap.
- Non-goal: any change to `site/` or `docs/site/`.

## 3. Engineering principles

Each is checkable by grep or test. Those marked `[rule:<id>]` are `constraints` in `docs/kukulu.json`. The rest are checked by the reviewer, by reading.

1. **A 0.9.0 bundle verifies, unchanged.** The fixture of "Compatibility" is committed first and never edited; `git log <merge-base>..HEAD -- test/fixtures/bundles/v0-9-0` shows one commit.
2. **The genesis entry's format does not change**, and `KINDS` and `CHECKPOINT_KEYS` do not change.
3. **Under `container+proxy`, entry 1 is the genesis.** No code path in `scripts/sandbox.mjs` appends to a log that has no genesis, and `appendEntry` is called there only through one helper that checks `[rule:sandbox-append-after-genesis]`.
4. **No credential value is an engine argument.** `scripts/sandbox.mjs` never builds a `KEY=value` argument from `CREDENTIAL_ENV` `[rule:sandbox-credentials-by-name]`.
5. **Mechanics live in the server, judgment in the skills.** The genesis step, the shape check, the settings written at sync, the two loop limits, the hold and the dry run are server or launcher changes with tests. No skill counts calls, decides a halt or computes a number.
6. **Measuring never stops a flight** (0.9.0 principle 6, unchanged). The halts this release adds are not measuring failures: a runner that cannot serve its stage (A-03), a flight making no progress (U-03, U-04), and a hold the owner asked for (U-08).
7. **A number with no source is `null`, never 0**, and a total that leaves something out says so. `docs/metrics.md` names the source of every new field.
8. **A cost is an estimate, and is called one** `[rule:cost-is-an-estimate]`.
9. **The server stays synchronous and opens no socket.** `[rule:server-synchronous]`, `[rule:server-no-network]` and `[rule:probe-node-only]` carry over.
10. **The harness's request shape is written once**, in `HARNESS_SHAPE` in `scripts/runner-probe.mjs`, with the harness version it was checked against.
11. **The server never calls the `anthropic` runner and never reads a runner's token** (unchanged).
12. **An agent cannot grant its own permissions.** `permissions` is read only from the global file and its profiles; `docs/kukulu.json` carrying it is refused. `kukulu_agents_sync` never writes `auto` or `bypassPermissions`, never writes a rule that allows every Bash command, and never removes or rewrites an entry it did not write.
13. **Tools validate, then mutate.** A dry run mutates nothing at all. A sync that refuses writes nothing.
14. **Config never silently defaults a bad value.** Every new key has a refusal for every bad shape and for an unknown sub-key.
15. **Every server behavior change has a test** in the suite that owns the tool, and every new or changed refusal text has a test that triggers it and asserts its message.
16. **Each ⚠️ ASSUMPTION value is written in one place** (§5.6) `[rule:no-hardcoded-loop-limits]`.
17. **Tests need no GPU, model, container engine or second machine.**
18. **Documentation states only what was seen.** A fact about other software carries a link, the version and the date. Something a third party reported is written as reported, and something not tried is written as not tried.
19. **No dependencies anywhere**, and every constraint in `docs/flights/v0-9-0/kukulu.json` carries over unchanged. Four are added (§5.5).
20. **Error messages are written for a model**: say what is wrong and what to do instead.
21. **The two copies stay equal.** `rolesUsage` in `mcp/cleanroom.mjs` and in `scripts/verify-attestation.mjs` change together, and `test/attest.mjs` feeds both the same inputs.

## 4. Architecture

| Path | Changes |
|---|---|
| `scripts/sandbox.mjs` | The genesis step and the ready file (S-01); the append helper and the proxy's refusal before genesis (S-02); credentials by name (S-03); `stop --remove-home` (S-04); the headless variable (U-02) |
| `scripts/sandbox-entry.mjs` | Waits for the ready file before the harness or `--exec` starts (S-01) |
| `mcp/server.mjs` | `--genesis` (S-01); `KUKULU_PLUGIN_ROOT` for commands (S-05); the post-archive metrics (R-02); survivors in `reviewSubmit` and the mutant counters (R-05); `"shape"`, the shape check, the served id in agent files, `session`, runner `effort` (A-02 to A-06); `permissions` and the settings written at sync (U-01, U-02); the two loop limits (U-03, U-04); the stage prompts (U-05); `.kukulu-scratch/` (U-06); the no-constraints check (U-07); the hold (U-08); the manifest's `usageRule` (C-01); `dryRun` (C-08); the mutate summary (C-09); the open-PR lookup (C-10); `changelogVerdict` (C-11) |
| `scripts/cleanroom-log.mjs` | General-mode usage after an archive (R-01); `toolMs` and `longestToolMs` (R-03); the round (R-04); the three notes (R-06) |
| `mcp/cleanroom.mjs`, `scripts/verify-attestation.mjs` | `rolesUsage` with the rule argument, in both; verifier check 12 reads `usageRule` (C-01) |
| `mcp/metrics.mjs` | The two new usage keys; `toolSeconds`, `longestToolSeconds`, `stageSeconds`, `otherSeconds` (R-03); one supersede rule (C-01); zero-token entries (C-02); `usage.superseded`, `usage.unread` (C-03); `rates` (C-04); cache totals and the new rows (C-05); the mutant and loop counters; `compareMetrics` prints the new lines |
| `scripts/runner-probe.mjs` | `--shape`, `HARNESS_SHAPE`, `SHAPE_MAX_TOKENS` (A-01) |
| `scripts/compare-flights.mjs` | The cost line, the unread line, the same-model line (C-03, C-04, C-07) |
| `skills/go-flight/SKILL.md` | Prints the shape line and the session notes; `kukulu_flight_archive` is not added |
| `skills/plan-build/SKILL.md`, `skills/implement/SKILL.md`, `skills/review-build/SKILL.md`, `skills/summarize/SKILL.md` | As U-06, U-07, R-05, C-08, C-09 and C-11 say |
| `templates/kukulu.config.example.json`, `templates/runners/llama-swap.example.yaml` | The `spark` runner's example gains nothing it does not need; the yaml's header keeps its release and gains the controller note of D-01 |
| `docs/*.md`, `README.md`, `CHANGELOG.md` | As each requirement says |
| `test/*.mjs`, `test/fixtures/` | Tests and fixtures, in the suite CONTRIBUTING.md's table gives each tool |

Not touched: `scripts/cleanroom-guard.mjs`, `scripts/implement-guard.mjs`, `scripts/compare-bundles.mjs`, `hooks/hooks.json`, `agents/*.md`, `mcp/relay.mjs`, `site/`, `docs/site/`, `docs/flights/`, `docs/plans/`.

## 5. Data and configuration

### 5.1 The global file

| Key | Type | Default | Notes |
|---|---|---|---|
| `runners.<name>.activate` | `"none"` \| `"warm"` \| `"shape"` | `"none"` | `"shape"` does everything `"warm"` does and adds the shape check (A-03) |
| `runners.<name>.effort` | one of `low`, `medium`, `high`, `xhigh`, `max` | absent | Written as `effort:` into the generated agent file of every role on this runner (A-06) |
| `permissions.mode` | `"default"` \| `"acceptEdits"` \| `"dontAsk"` | absent | Written as `permissions.defaultMode` in `.claude/settings.local.json` at sync (U-01). Absent means nothing is written |
| `permissions.allow` | array of rule strings | `[]` | Appended to `permissions.allow` in the same file (U-01) |
| `profiles.<name>.permissions` | the same object | absent | Replaces the global `permissions` key by key when the profile is active |

`permissions` is refused in `docs/kukulu.json`:

```text
docs/kukulu.json has a 'permissions' key. Permissions are the operator's and are read only from the global config (<path>); remove the key
```

### 5.2 `docs/kukulu.json`

| Key | Type | Default | Notes |
|---|---|---|---|
| `policies.holdUnclassified` | boolean | `false`, written only in `cfgFrom` | U-08. Resolved like every policy: default, global, profile, project |

### 5.3 `.kukulu/state.json` and `.kukulu/metrics/`

- An `activate` record in `timeline[]` may carry `shape: { ok, toolUse, delivered, ms, checkedAgainst }` (A-03).
- `state.offer` is `{ stage, round, progress, count }` (U-04).
- `state.review` is `{ round, mutantsRun, mutantsSurvived }`, the counts of the review in progress, reset when a review is submitted (R-05).
- `counters.json` gains `mutantsRun`, `mutantsSurvived`, `stageReoffers` and `repeatRefusals`.
- A usage record gains `toolMs` and `longestToolMs`, after `activeMs` (R-03). `USAGE_KEYS` has seventeen keys; `validateUsageRecord` accepts a record with the fifteen of 0.9.0 and reads the two as `null`.

### 5.4 `METRICS.json`

`v` stays 1; every change is an added field. `compare-flights.mjs` prints `not recorded` for one that is absent.

| Field | Meaning | Source |
|---|---|---|
| `usage.superseded` | Records dropped because a later record of the same agent replaced them (C-01) | the usage source |
| `usage.unread` | `{ unparsed, error, invalid, unattributed }` (C-03) | the usage source |
| `rates` | `{ asOf }`, the date of the rate table that priced this file (C-04) | `RATES_AS_OF` |
| `totals.cacheRead`, `totals.cacheWrite` | Sums over the roles that have records (C-05) | the usage source |
| `roles.<role>.toolSeconds` | Time between a tool call being asked for and its result (R-03) | usage `toolMs` |
| `roles.<role>.longestToolSeconds` | The longest single such wait (R-03) | usage `longestToolMs` |
| `roles.<role>.stageSeconds` | The time of the role's own stage spans (R-03) | `state.timeline` |
| `roles.<role>.otherSeconds` | `stageSeconds` minus `activeSeconds` minus `toolSeconds` (R-03) | all three |
| `friction.mutantsRun`, `friction.mutantsSurvived` | Mutants the reviewer ran, and those no test killed (R-05) | `counters.json` |
| `friction.stageReoffers`, `friction.repeatRefusals` | U-04 and U-03 | `counters.json` |

### 5.5 Constraints

The constraints in `docs/flights/v0-9-0/kukulu.json` carry over unchanged. Four are added, each taking `from` the task that makes the base tree pass it:

- `cost-is-an-estimate`: no `\b(bill|bills|billed|spent|paid)\b`, in any case, in `mcp/metrics.mjs`, `scripts/compare-flights.mjs`, `docs/metrics.md` or `docs/local-runners.md`. The base tree has one hit, the comment "bills nothing" in `mcp/metrics.mjs` (C-04).
- `sandbox-credentials-by-name`: in `scripts/sandbox.mjs`, no template literal or concatenation that puts `=` after a name taken from `CREDENTIAL_ENV`; the planner writes the pattern against the code S-03 produces and gives it fixtures of both forms.
- `sandbox-append-after-genesis`: in `scripts/sandbox.mjs`, `appendEntry(` appears only inside the helper `appendAfterGenesis` (S-02).
- `no-hardcoded-loop-limits`: in `mcp/`, `skills/` and `agents/`, the values of `STAGE_OFFER_LIMIT` and `REPEAT_LIMIT` appear beside those names only on their defining lines in `mcp/server.mjs`.

### 5.6 Tunables

| Value | Where | Status |
|---|---|---|
| `STAGE_OFFER_LIMIT`: 3 | One line in `mcp/server.mjs` | ⚠️ ASSUMPTION, from one flight (U-04). No test can measure it, so there is no tuning task |
| `REPEAT_LIMIT`: 5 | One line in `mcp/server.mjs` | ⚠️ ASSUMPTION, from one flight (U-03): four identical calls were seen in a flight that went on correctly, 76 in one that did not |
| `GENESIS_WAIT_MS`: 60000 | One line in `scripts/sandbox-entry.mjs` | ⚠️ ASSUMPTION: how long the entry script waits for the ready file. The rehearsal's genesis took under two seconds |
| `SHAPE_MAX_TOKENS`: 512 | One line in `scripts/runner-probe.mjs` | ⚠️ ASSUMPTION. A 32-token reply from one served model was all reasoning. The opt-in `KUKULU_RUNNER_IT=1` step prints the `stop` it got |
| `HARNESS_SHAPE.checkedAgainst`: `"Claude Code 2.1.332"` | The same file | Fixed until someone checks a newer release by hand |
| `activateTimeoutMs`: 1800000 ms | Unchanged | ⚠️ ASSUMPTION. The task that writes D-01 appends the loads of decision 30 to `docs/spikes/P1-07.md` and puts both values on its `Measurement:` line. The default does not change |

## 6. Interfaces

### S — The sandbox

What was seen on 2026-11-27, plugin 0.9.0, docker 29.10.1, in a throwaway copy of a clean-room project:

- A flight started with `node scripts/sandbox.mjs run` halted before any stage: `clean-room gate failed: chain: the first entry is not the genesis entry recorded in state.json`.
- The genesis was entry 7. Before it came two `egress` entries for the harness's own connections to the runner endpoint, the `human` entry for the prompt, and three `allowed` entries for the controller's first tool calls.
- The cause: the proxy's `record` and `startLogSocket` call `appendEntry` whether or not a genesis exists, the first proxy entry creates the log, and `loggingActive` is true once the log exists. The first `kukulu_next` then writes the genesis after them.
- `run -- --exec` in a project with no genesis does the same: one failed fetch wrote 36 `egress` entries from entry 1.
- It does not depend on how the harness is driven. Any session connects to its runner and logs its prompt before it can call a tool.
- The integration step does not catch it, because it runs `--exec` and never calls `kukulu_next`.

#### S-01 — the genesis is written when `run` starts ⚠️ NEW MATTER (possible)

**The server's part.** `node mcp/server.mjs --genesis` runs no JSON-RPC loop. It does what `kukulu_next` does up to and including the genesis step, prints one JSON line and exits:

- `{ "ok": true, "genesis": "<hash>", "written": true }` when it wrote the genesis, exit 0;
- `{ "ok": true, "genesis": "<hash>", "written": false }` when the state already has one, exit 0;
- `{ "ok": true, "genesis": null, "written": false, "reason": "<why none is due>" }` when no genesis is due, exit 0. The reasons are the returns that come before the genesis step in `nextDecision`: no `docs/SPEC.md`, no policy file, a mode break, a halted flight, a flight awaiting signing, and an archived flight whose spec has not changed;
- `{ "ok": false, "error": "<the refusal>" }` and exit 1 when the genesis is refused (routing or boundary), with the text `kukulu_next` would give.

The condition "a genesis is due" is one function, used by `nextDecision` and by `--genesis`, so the two cannot disagree. The entry is written by `cleanroomGenesis`, unchanged: the same fields, the same commit `chore: clean-room genesis`. `kukulu_next` still writes the genesis itself when none exists, which is what a hook-enforced flight relies on.

**The launcher's part.** `runSandbox` in `scripts/sandbox.mjs`:

1. starts the three listeners and the container, as today;
2. waits until the engine reports the container running;
3. runs `node mcp/server.mjs --genesis` through `spawnSync`, with the environment the controller socket gives its children (`KUKULU_PROJECT_DIR`, `KUKULU_SANDBOX`, `KUKULU_SANDBOX_ENGINE`, `KUKULU_SANDBOX_HOOKS_PATH`);
4. on `ok` with a genesis, writes the file `ready` into the runtime directory; on `ok` with none due, or on a refusal, prints the reason or the error to stderr, stops the container and exits 1.

**The entry script's part.** `scripts/sandbox-entry.mjs` starts the bridge as today, then waits for `/run/kukulu/ready` before it starts the harness or the `--exec` command. If the file has not appeared after `GENESIS_WAIT_MS` it prints `sandbox: the launcher did not report a genesis within <n> s; nothing was started` and exits 1. `run` removes a stale `ready` before it starts the container and when it stops.

So the order under `container+proxy` is fixed: container running, genesis written, harness started. The genesis records the boundary of the container the harness then runs in, as it does today.

A restart mid-flight is the second output line: the state has a genesis, `ready` is written at once, and entries append as before.

Tests, in `test/sandbox.mjs` with the fake docker and in `test/cleanroom.mjs`:

- `--genesis` in a project with a policy and no state writes entry 1 and commits it; a second run prints `written: false` and appends nothing;
- each "none due" reason, with nothing written;
- a routing refusal: exit 1, the text, nothing written;
- a genesis written by `--genesis` and one written by `kukulu_next` in an identical project have the same keys and the same `data`, apart from `head`;
- `main(["run"], …)` with the fake docker: the fake's `calls.log` shows the container started, then the log holds exactly one entry, the genesis, at the moment `ready` appears;
- `run` when no genesis is due exits 1, prints the reason, stops the container and leaves the log absent;
- the entry script, run with a temp directory as its runtime path, starts its command only after `ready` exists, and exits 1 with the message when it never does (the wait is injected, so the test does not sleep for a minute);
- the rehearsal's sequence end to end with the fake: `run`, then one `kukulu_next` over the controller socket, gives `gate: ok` and a genesis at entry 1.

#### S-02 — nothing is appended before the genesis ⚠️ NEW MATTER (possible)

S-01 makes an early entry impossible in the documented path. S-02 is the backstop for every other path.

- `scripts/sandbox.mjs` appends through one helper, `appendAfterGenesis(logPath, fields)`: it appends when the log's first entry is a genesis and throws `the chain has no genesis yet` otherwise. The proxy's `record` and the log socket both use it.
- Until the genesis exists the proxy's `decide` refuses every connection, the runner endpoints included, with the reason `no genesis yet`, and the refusal body says `kukulu egress: no flight has started in this project`. The refusal is not recorded: there is no chain to record it in.
- The log socket answers `{ "error": "the chain has no genesis yet" }`. The logger inside the boundary already fails closed on an error reply.

Tests in `test/sandbox.mjs`, with the listeners started in-process: before a genesis the proxy answers 403 to an allowed runner endpoint and the log stays absent; the log socket returns the error and appends nothing; after a genesis is written to the log both behave as on 0.9.0.

#### S-03 — credentials are not on the engine's command line

`containerArgs` passes each of `CREDENTIAL_ENV` that is set as `-e <NAME>`, with no value, and `runSandbox` already gives the engine the launcher's environment. The fixed, non-secret variables stay `-e NAME=value`.

`docs/sandbox.md` says what this does and does not do: the value is no longer in the process list or the launcher's arguments; the engine's `inspect` still shows a container's environment to anyone allowed to use the engine.

Tests in `test/sandbox.mjs`: with a credential in the environment, no element of the argument list contains its value and the list holds `-e` followed by the bare name; the fake docker's `calls.log` does not contain the value; a variable that is not set is not named.

#### S-04 — the home volume

`node scripts/sandbox.mjs stop --remove-home` stops the container as `stop` does and then removes the volume `kukulu-<id>-home`, printing `sandbox stop: ok (home volume removed)`. Without the flag `stop` is unchanged and the volume stays, because it holds the package cache. The usage text gains the form. The integration step (`KUKULU_SANDBOX_IT=1`) ends with it, in a `finally`, so a run leaves no volume.

Tests: the fake docker's log shows `volume rm kukulu-<id>-home` only with the flag, and only after `stop`; an unknown flag is a usage error.

#### S-05 — a project's commands can name the plugin without its version

A project's check command named the plugin by its versioned cache path (`…/kukulu/0.8.0/scripts/cleanroom-guard.mjs`). Only the running version is mounted in the container, so the command failed there after 333 s of otherwise passing checks.

Every command the server runs for a project (`verify`, `extraVerify`, `parallel.setup`, the mutation commands) gets `KUKULU_PLUGIN_ROOT` in its environment, set to the running plugin's root, inside the sandbox and outside it. A project then writes `node "$KUKULU_PLUGIN_ROOT/scripts/cleanroom-guard.mjs" --self-test docs/cleanroom.json`. `docs/operations.md` and `docs/sandbox.md` say so and say why a versioned path breaks.

Tests in `test/implement.mjs`: a verify command that prints the variable gets the plugin root; in `test/sandbox.mjs`, the `exec` the fake docker receives carries it.

### R — Records that are wrong

#### R-01 — the summarizer's usage after the archive

With `policies.archive` on, which is the default, the summarizer archives the flight and then stops. The logger writes general-mode usage only while `docs/kukulu.json` exists, and the archive has just moved it. So no general-mode flight that archives has a summarizer record, and the controller's record ends where summarize began. Neither leg of the comparison has one.

In `scripts/cleanroom-log.mjs`, general mode writes a record when the event is `SubagentStop` or `Stop`, `KUKULU_LOG_SOCKET` is unset, and either:

- `docs/kukulu.json` exists (0.9.0's rule); or
- `.kukulu/state.json` has an `archived` object, and the record is a role agent's (`role` is one of the four) or its `session` already appears in `.kukulu/metrics/usage.jsonl`.

The second rule is what records the summarizer and the controller's last stops, and it keeps a later, unrelated session in the same project out of an archived flight's file.

After an archive the live state has no timeline. `stageAndRound` then reads the timeline of `<archived.dir>/state.json`, so the summarizer's record carries `stage: "summarize"`.

Clean-room mode is not changed, and cannot be (decision 6): `docs/metrics.md` says the summarizer and the controller's last stops are not in the chain, and why.

Tests in `test/metrics.mjs` with `runHook`: a summarizer `SubagentStop` after an archive writes one record with stage `summarize`; a controller `Stop` whose session is in the file writes one; a `Stop` of a session not in the file writes nothing; a project with neither file writes nothing; clean-room mode writes nothing to `usage.jsonl`.

#### R-02 — the committed metrics include the summarizer

`kukulu_pr_finalize` commits `METRICS.json` inside the summarizer's stage, so the file cannot hold the summarizer's record, and the archived state's summarize span is never closed.

When `kukulu_next` takes the archived-flight `done` return and the archived `state.json` has an open span, it, once:

1. appends the span's `end` record to the archived `state.json`;
2. when `policies.metrics` was true for that flight, rebuilds `<archived.dir>/METRICS.json`;
3. commits both as `chore: flight metrics` and pushes when the flight's `policies.push` allowed it.

A failure in any of this is a `metricsNote` on the result and changes nothing else: the decision is still `done`. A second call finds the span closed and does nothing. A flight that did not archive is unchanged: its `done` already writes the file.

`docs/metrics.md` replaces its sentence about `kukulu_metrics` after the flight with this, and says the pull request therefore gets one commit after `kukulu_pr_finalize`.

Tests in `test/review.mjs`: after summary, archive, finalize and a recorded summarizer usage line, `kukulu_next` returns `done`, the archived `METRICS.json` has `roles.summarizer.usage` not null and `totals.missing` without `summarizer`, the span is closed, HEAD moved by one commit with that subject, and a second `kukulu_next` moves nothing; with a directory where the file belongs, the result carries `metricsNote` and is still `done`.

#### R-03 — tool wait, and the longest single wait

One leg's implement stage read as 29,525 s. Of that, 17,051 s were three permission prompts, one of them 16,565 s. `wall.idleSeconds` was 1, and nothing in `METRICS.json` separated the waiting from the work.

The usage adapter measures, from the transcript it already reads:

- `toolMs`: for each tool call, the time from the row that asked for it to the row that carried its result, with overlapping calls counted once (the union of the intervals);
- `longestToolMs`: the longest single interval.

Both are `null` when no call has both rows. A call's wait includes any time the harness spent asking for permission; the adapter cannot tell that from the tool's own running time.

`buildMetrics` reports `toolSeconds` and `longestToolSeconds` per role (the sum and the maximum over the role's counted records), `stageSeconds` (the sum of the role's own stage spans, in every round) and `otherSeconds` (`stageSeconds` minus `activeSeconds` minus `toolSeconds`). Each is `null` when a part is missing; `otherSeconds` is not clamped; the controller has no `stageSeconds` or `otherSeconds`. `compare-flights.mjs` prints the four rows per role, labelled `stage seconds`, `tool wait`, `longest tool wait` and `other`.

`docs/metrics.md` says what each holds, that a prompt is inside tool wait, and that a `longestToolSeconds` far above the project's longest command usually means the agent waited for a human.

Tests in `test/metrics.mjs`: a fixture transcript with two overlapping calls and one long one gives the union and the maximum; a transcript with no tool result gives `null`; the four metrics values from a fixture timeline with two implement spans; each `null` path; a 0.9.0 record without the keys; the comparison rows.

#### R-04 — the round on a usage record

`stageAndRound` reads `state.round`. A review that requests changes has already moved that on when the reviewer stops, so its record carried the next round's number: one flight's second review was labelled round 1, the other's second and third both round 2.

The record's `round` is the `round` of the open span's `start` record, the same record its `stage` comes from. It is `null` when no span is open. `docs/metrics.md` says a usage record's round is the number of fix rounds finished when its stage began, so the first review is round 0.

Tests in `test/metrics.mjs`: a reviewer stop after a CHANGES REQUESTED submission carries the span's round, not the state's; an approving review the same; no open span gives `null`.

#### R-05 — finding sources, and the mutants behind them

One leg's review queued three fix tasks for surviving mutants with `source: "review"`, so the round read `mutation: 0` while its `REVIEW.md` called all three survivors.

- `kukulu_mutate` increments `mutantsRun` in `counters.json` on every call that ran its commands and `mutantsSurvived` on each whose result is `survived`, and the same two counts in `state.review` for the review in progress. A counter that cannot be written is `countersNote`.
- `kukulu_review_submit` with `CHANGES REQUESTED`, in a round where mutation tasks are still accepted (`N` at or below `review.mutationFixRounds`), refuses when `state.review.mutantsSurvived` is above 0, no task has `source: "mutation"`, and `survivorsReviewed` is not `true`:

```text
<n> mutant(s) survived in this review and no fix task has source "mutation". A task written because a mutant survived has source "mutation", whatever else you also found by reading. Correct the sources and resubmit; if none of your tasks comes from a survivor, resubmit with survivorsReviewed: true
```

- `survivorsReviewed` is a new optional boolean input. It is refused when it is not a boolean, and ignored in every other case.
- `state.review` is reset when a review is submitted, with either verdict.
- `friction.mutantsRun` and `friction.mutantsSurvived` are in `METRICS.json`, `kukulu_status.counters` and the comparison's Friction section.

The review-build skill's sentence on `source` gains the rule in the refusal's words.

Tests in `test/review.mjs`: the counters after a killed and a survived mutant; the refusal and its text; the same submission accepted with one `mutation` task, and with `survivorsReviewed: true`; no refusal past `mutationFixRounds`; no refusal with an APPROVED verdict; the reset; the non-boolean refusal.

#### R-06 — three notes on the logger

The file changes in this release, so the three notes the 0.9.0 review left on it are taken now: the `activeMs` scan no longer searches the whole conversation for every request (an index built once); the logger adds `.kukulu/metrics/` to `.git/info/exclude` itself when it first creates the directory; and the literal macron letter in a comment becomes the display name written with its Unicode escape or is reworded. The record a 0.9.0 fixture transcript produces is unchanged, and a test compares the two.

### A — Runners

What was seen on 2026-11-26 and 27, with Claude Code 2.1.332:

- `runner-probe.mjs --warm` got a 200 from a runner (`llama-server` build 8245, one GGUF model, `--jinja`) whose first real request failed: `400 Unable to generate parser for this template`, ending `Jinja Exception: System message must be at the beginning.` The model's chat template raises on a system-role message that is not first, and the harness's request has one.
- On a newer build (`llama-server` 1.1.0-dev, commit `ed2153e`) the same fault did not come back as a 400: the harness retried it.
- A second model's own template has no such guard. Its message loop handles only assistant, tool and user turns, so a later system message was dropped with no error: asked for a tool call whose argument was in that message, the model answered "which city?".
- Through a swapping proxy, five warm probes passed in a row and the stage's first request got a 404. The probe asked for the served id; the harness sent the agent file's model string, prefix included. A single `llama-server` ignores the model field, which is why the first flight did not see it.
- The same session exited at once with "There's an issue with the selected model (claude-sonnet-5-5)": the go-flight skill asks for `sonnet`, and the proxy served no such model.
- On the newer build the harness's first request failed with `400 reasoning_effort "high" is not supported by the chat template, supported levels: low, medium, xhigh`.

#### A-01 — `runner-probe.mjs --shape` ⚠️ NEW MATTER (possible)

```text
node scripts/runner-probe.mjs --endpoint <http(s)://host[:port]> --shape <served id> [--timeout-ms N] [--token-env NAME]
```

It sends one `POST /v1/messages` with the header `anthropic-version: 2023-06-01` and this body, built from `HARNESS_SHAPE`, where `<code>` is eight hex characters the probe draws for this request:

```json
{
  "model": "<served id>",
  "max_tokens": 512,
  "system": "You are answering a readiness check.",
  "messages": [
    { "role": "user", "content": [{ "type": "text", "text": "Call the kukulu_ready tool. Its code argument is given in the next message." }] },
    { "role": "system", "content": [{ "type": "text", "text": "The code is <code>. Call kukulu_ready with it now." }] }
  ],
  "tools": [
    {
      "name": "kukulu_ready",
      "description": "Report that the model can call a tool.",
      "input_schema": { "type": "object", "properties": { "code": { "type": "string" } }, "required": ["code"] }
    }
  ]
}
```

The shape has the four things the failures turned on: a top-level system prompt, a system-role message after a user message, content given as a list of text items, and one tool definition. The code appears only in the later system message, so a reply that returns it proves that message reached the model. It sends no `tool_choice` and no effort level.

`HARNESS_SHAPE` is one exported constant: `{ checkedAgainst: "Claude Code 2.1.332", checkedOn: "2026-11-27", covers: ["roles", "text-items", "delivery"], system, messages, tools }`, with the code's place marked. The comment above it says the harness's request shape changes between releases and that this is the only place to update. Other content item types (an interactive session with plugins sends some a one-shot run does not) are not in the shape: none was captured. `covers` says what is, and Phase 2 has the manual check.

Output, one JSON line, as the other modes:

- Success (2xx): `{ "ok": true, "status": 200, "ms": 2210, "reported": "<body.model or null>", "toolUse": true, "delivered": true, "stop": "tool_use", "checkedAgainst": "Claude Code 2.1.332", "covers": [...] }`.
- `toolUse` is `true` when the response's `content` holds a `tool_use` block; `null` when there is none and `stop_reason` is `max_tokens`; `false` otherwise. `stop` is the response's `stop_reason`, or `null`.
- `delivered` is `true` when a `tool_use` block's `input.code` equals the code sent, `false` when there is a `tool_use` block and none carries it, and `null` when there is no `tool_use` block.
- Failure: `{ "ok": false, "status": 400 | null, "ms": 31, "error": "<one line>" }`, with the token redacted before the text is cut.
- Exit status 0 when `ok`, 1 otherwise, 2 for a usage error. `ok` says only that the runner accepted the request.

Tests in `test/routing.mjs`, against a `node:http` server the test starts:

- the body the fake received has a string `system`, the two messages in that order with those roles and list content, exactly one tool, `max_tokens` equal to the exported `SHAPE_MAX_TOKENS`, and a code of eight hex characters that differs between two runs;
- a reply that returns the code gives `toolUse: true, delivered: true`; one with another code or none gives `delivered: false`; a text reply gives `toolUse: false, delivered: null`; `stop_reason: "max_tokens"` with no tool block gives `toolUse: null`;
- a 400 whose body is the recorded template error (a fixture under `test/fixtures/runners/`) gives `ok: false`, exit 1 and the error's first words; a recorded 404 for an unknown model the same;
- the token reaches the fake in both headers and is absent from the output when the fake echoes it;
- `--shape` with no id is a usage error.

#### A-02 — `activate: "shape"`

`validateRunners` accepts the third value. The refusal becomes:

```text
runners.<name>.activate must be "none", "warm" or "shape"
```

Every rule 0.9.0 applies to `"warm"` applies to `"shape"`: an endpoint is required, the default `activateTimeoutMs` is checked against the MCP timeout, and the key is refused on `anthropic`. Tests in `test/routing.mjs`: each of those, and the new text.

#### A-03 — the shape check in `kukulu_next` ⚠️ NEW MATTER (possible)

When a stage's runner has `activate: "shape"`, `next` runs 0.9.0 A-03's warm probe first, unchanged. If it succeeds, and `state.timeline` holds no `activate` record for this runner and served id with `shape.ok === true` and `shape.delivered !== false`, `next` runs the probe once more with `--shape` and the same timeout. So the shape check runs once per runner and served id in a flight, and again after a failure.

- **Accepted and delivered** (`delivered` is `true` or `null`). The `activate` record gains `shape: { ok: true, toolUse, delivered, ms, checkedAgainst }` and the result's `activation` the same. When `toolUse` is `false`, one feedback entry with `category: "runner-shape"`: `runner <name> accepted the harness's request shape for <served> but its reply held no tool call (stop: <stop>). A stage needs tool calls; run the smoke test in docs/local-runners.md before a long flight.` A note, not a halt. `toolUse: null` logs nothing.
- **Rejected.** The record is written with `ok: false` and `shape: { ok: false, ms }`, `activateFailures` is incremented, `state.halted` is set and `next` returns `stage: "halt"`:

```text
runner <name> answered a one-token request for <served> but rejected a request shaped like the harness's (<error>). No stage can run on it as it is served now. See "When the runner rejects the harness's requests" in docs/local-runners.md, fix the runner, then resume: kukulu_run_resume({ reason: "<what you fixed>" })
```

- **Accepted, not delivered** (`delivered` is `false`). The same record with `shape: { ok: true, toolUse: true, delivered: false, ms, checkedAgainst }`, the same counter and a halt:

```text
runner <name> accepted a request shaped like the harness's for <served>, but the reply did not carry the code sent in a system message after the first user message: the runner's chat template drops such messages. A stage on it would lose the harness's later instructions without an error. See "When the runner drops a later system message" in docs/local-runners.md, fix the template, then resume: kukulu_run_resume({ reason: "<what you fixed>" })
```

Rules:

- A runner set to `"warm"` never runs the shape probe.
- The record's `ms` stays the warm wait. `shape.ms` is added to `kukulu_status`'s `activateSeconds` and to `wall.activateSeconds`.
- **Nothing reaches the chain.** In clean-room mode the stage's `start` entry carries `data.activate: { runner, served, reported, ms }` exactly as on 0.9.0.
- A parallel wave checks once, for the wave's role. Both halts are cleared by `kukulu_run_resume`. No token value reaches the record, the result, the feedback entry or a reason.

The go-flight skill prints, after the `ready in` line, `runner <name>: accepts the harness's request shape` followed by `(tool call: yes, content delivered)`, `(tool call: no)` or `(tool call: not shown)`.

**The limit this cannot remove.** The shape is a copy of what one harness release sent, with text items only. A later release, or an item type the shape lacks, may still be rejected. The smoke test with the real harness (D-01) is what proves a runner.

Tests in `test/state.mjs`, with `mkFakeProbe()` extended to answer `--shape`: an accepted, delivered shape and its record; no second shape probe on the next stage of the same runner and id; a second one for a different id; the note for `toolUse: false` and none for `null`; each halt's text, counter and resume, and the shape probe running again after it; `"warm"` never running it; `activateSeconds` including `shape.ms`; the clean-room `start` entry's keys unchanged; one check for a wave.

#### A-04 — the agent file names what the runner is asked for

`renderAgentFile` writes `model: <served id>` for a role whose runner is a configured one, and the model string as given for a role on the `anthropic` runner or on no runner. `kukulu_next`'s `model` field, the routing table's `model` column, the genesis roles, `identities` lookups and `familyOf` all keep the model string; only the line the harness reads changes.

So the warm probe, the shape probe and the stage's first request all ask the runner for the same id. A router that needs the prefixed string keeps it with `servedAs: { "<model string>": "<model string>" }`; `docs/routing.md`'s served-id paragraph and its router section say so.

`kukulu_config_show`'s `agentsStale` reports the files as stale after the update, and `kukulu_agents_sync` rewrites them. `CHANGELOG.md` says to sync.

Tests in `test/routing.mjs`: a role on `spark/qwen38-27b` with prefix `spark/` renders `model: qwen38-27b`; with a `servedAs` entry, that entry; with the identity entry, the string unchanged; an Anthropic alias and an unmatched string unchanged; `kukulu_next`'s `model` still the model string; files written by 0.9.0 reported stale.

#### A-05 — what the session will send, reported before the flight

`kukulu_config_show` and `kukulu_agents_sync` gain `session`, read from the server's own environment, names and set-or-unset only, never a value of a token:

```text
session: {
  baseUrl: "<ANTHROPIC_BASE_URL's host:port, or null>",
  aliases: { sonnet: "<ANTHROPIC_DEFAULT_SONNET_MODEL or null>", opus: …, haiku: … },
  model: "<ANTHROPIC_MODEL or null>",
  notes: [ … ]
}
```

`notes` holds one line for each of these that applies:

- `baseUrl` is set, is not `api.anthropic.com`, and an alias is unset: `this session sends its requests to <host>, and the <alias> alias is not mapped (ANTHROPIC_DEFAULT_<ALIAS>_MODEL is unset). The flight controller asks for sonnet; a runner that does not serve it ends the session at once. Set the variable to a model the runner serves`. One line names every unmapped alias.
- `baseUrl` is set, is not `api.anthropic.com`, and a role resolves to the `anthropic` runner: `<role> is routed to <model> on the anthropic runner, but this session sends every request to <host>`.
- The reviewer's model equals the implementer's: `the reviewer and the implementer are both <model>; general mode allows it, and a review by the implementer's own model has been seen to pass faults an independent check found`.

`notes` never refuses and never halts. The go-flight skill prints each line after the routing table. The server cannot see the harness's environment when it runs behind the sandbox's controller socket; there `session` is `null`, and the page says to run the check outside.

Tests in `test/routing.mjs`, with the variables given through `startServer`'s `env`: each note present and absent; a token variable's value never in the result; `session: null` with `KUKULU_SANDBOX` set.

#### A-06 — an effort level for a runner

`runners.<name>.effort` is validated against the five levels:

```text
runners.<name>.effort must be one of low, medium, high, xhigh, max
```

and refused on `anthropic` with the other runner keys. A role on that runner gets `effort: <level>` in its generated agent file. The role's own `effort` is still dropped for a non-Anthropic model and still listed in `effortDropped`; the routing table's effort column shows the runner's level with the source `runner`.

Tests in `test/routing.mjs`: the refusal; the agent file's line; the table; a runner without the key rendering no effort, as on 0.9.0.

### U — Unattended flights

What was seen:

- A local flight waited 17,051 s at three permission prompts, all in the implementer: a compound `node --check … || node -e …` (437 s), a heredoc writing the commit message to `/tmp` (49 s), and a pipe into `xxd` (16,565 s). Auto mode's server-side check does not run through a local endpoint.
- A headless flight (`claude -p`) lost its planner: the harness stops background subagents ten minutes after the controller's last turn and exits 0. It happened twice, in two projects.
- A reviewer on a 20B model tried to read `skills/review-build/README.md`, which does not exist, then ran `kukulu:review-build` as a shell command, and gave up both times without calling a Kūkulu tool. The read was outside the project, so the headless session denied it.
- The controller then called `kukulu_agents_sync` 76 times in eight minutes, said three times that it must halt, and called `kukulu_next` each time instead. It never called `kukulu_run_halt`. Each `kukulu_next` ran a warm activation that swapped models on the host.
- In an earlier flight the controller called `kukulu_config_show` four times where the skill asks for `kukulu_agents_sync`, and then went on correctly.
- A planner wrote a `docs/kukulu.json` with no constraint rules; the plan was accepted and every `kukulu_verify` scanned for nothing.
- Nothing holds a clean-room flight before its summary while a denied call has no verdict.

#### U-01 — the permission mode and allow list, written at sync

`kukulu_agents_sync` already adds one allow rule to `.claude/settings.local.json`. It now writes, by the same read-merge-write, with every other key and entry kept:

1. the MCP allow rule, as today;
2. `Read(//<plugin root>/**)`, so an agent may read its own skill file. The rule form for an absolute path is Claude Code's ([permissions](https://code.claude.com/docs/en/permissions), read 2026-11-27);
3. every rule in the resolved `permissions.allow`;
4. `permissions.defaultMode`, set to the resolved `permissions.mode` when one is configured and the file has no `defaultMode` or has one this tool wrote.

It records what it wrote in `.claude/kukulu-permissions.json` (`{ allow: [...], defaultMode }`), which it also adds to `.git/info/exclude`. On a later sync, a rule in that record that the config no longer produces is removed from the settings file, and a `defaultMode` it wrote is removed when `permissions.mode` is no longer configured. An entry not in the record is never removed or changed.

Validation, each a refusal before anything is written:

- `permissions` is an object with only `mode` and `allow`; `allow` is an array of non-empty strings with no newline.
- `permissions.mode` is `default`, `acceptEdits` or `dontAsk`. For `auto` and `bypassPermissions`:

```text
permissions.mode "<mode>" is not written: Claude Code does not apply it from a project's local settings. Start the session with --permission-mode <mode> yourself, or choose default, acceptEdits or dontAsk
```

- A rule that allows every Bash command (`Bash`, `Bash(*)`, `Bash(:*)`, `Bash(**)`) is refused:

```text
permissions.allow[<i>] ("<rule>") allows every Bash command. Name the commands the flight needs, for example "Bash(npm test *)"
```

The result's `permissions` stays the string it is today for the MCP rule, and the result gains `settings: { allowAdded: [...], allowRemoved: [...], defaultMode: "<mode>" | "unchanged" | "removed", env: … }` (U-02 fills `env`). A settings file that is not valid JSON is never overwritten: `permissions` starts `failed:` as today and nothing in this section is written.

`docs/local-runners.md` (D-01) says which mode to choose and why. What Claude Code's documentation says, read on 2026-11-27 ([permissions](https://code.claude.com/docs/en/permissions), [sub-agents](https://code.claude.com/docs/en/sub-agents)): `dontAsk` denies a call that would otherwise prompt and still runs what an allow rule covers; when the main conversation is in `acceptEdits`, `auto` or `bypassPermissions`, a subagent runs in that mode and its own `permissionMode` is ignored; settings files are watched and most edits apply to the running session. None of the three was tried here; Phase 3 has the manual checks.

Tests in `test/routing.mjs` and `test/plugin.mjs`: the plugin-root rule written once; the configured rules and mode written and reported; a profile's `permissions` replacing the global one key by key; a rule removed from the config removed from the file, and an operator's own rule and own `defaultMode` left alone; each refusal with its text and the file byte-identical afterwards; `permissions` in `docs/kukulu.json` refused; an invalid settings file untouched; the record file excluded.

#### U-02 — the headless ceiling

Claude Code's documentation says of a headless run that it "stops whatever is still running after 10 minutes of continuous idle waiting by default", and that `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` changes the cap, with `0` meaning no cap ([headless](https://code.claude.com/docs/en/headless), read 2026-11-27).

- `scripts/sandbox.mjs` adds `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` to the fixed environment it gives the container.
- `kukulu_agents_sync` sets `env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` to `"0"` in `.claude/settings.local.json` when the file's `env` has no such key, records that it did, and reports `settings.env` as `"added"`, `"present"` or `"kept: <value>"` for a value the operator set.
- `session` (A-05) gains `headlessCeiling`: the variable's value in the server's environment, or `null`. When it is not `"0"`, `notes` gains: `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS is not 0 in this session. If it is headless (claude -p), the harness stops a stage ten minutes after the controller's last turn. It is now in .claude/settings.local.json for the next session; for this one, export it and start again`.

Whether a value in a settings file's `env` reaches a running MCP server's environment is not documented on the pages read, so the note may appear in a session where the harness itself has the value. The note says "if", and Phase 3 has the manual check.

Tests: the argument list holds the variable; the settings key added once, an operator's value kept and reported; the note present and absent.

#### U-03 — the same call, over and over

`kukulu_agents_sync` and `kukulu_config_show` change nothing when repeated. The server counts consecutive calls of one of them with identical arguments, in this process, with no other tool call between. The `REPEAT_LIMIT`-th such call, and every one after it, is refused:

```text
<tool> has been called <n> times in a row with the same arguments, and repeating it changes nothing. If you are the flight controller: call kukulu_next for the next stage, or kukulu_run_halt({ reason: "<what failed>" }) if a stage failed. The flight has been halted so that the next session starts from a clear state
```

At the first refusal, when a plan is on disk and the flight is neither halted nor summarized, the server halts it: `state.halted` is `the flight controller called <tool> <n> times in a row without calling kukulu_next or kukulu_run_halt; the session was looping`, with one feedback entry (`category: "controller-loop"`) in the same commit, and `repeatRefusals` counts every refused call. With no plan on disk the sentence about the halt is left off and nothing is written. Any other tool call resets the count. `kukulu_run_resume` clears the halt.

Tests in `test/protocol.mjs` and `test/state.mjs`: four identical calls answer, the fifth is refused with the text; a different tool between them resets; different arguments reset; the halt, the feedback entry and the counter with a plan on disk, and none of them without; `kukulu_status` and `kukulu_verify` never refused for repetition.

#### U-04 — a stage offered again with nothing done

Each time `kukulu_next` returns a stage that has an agent, it computes `progress`: the SHA-256 of `docs/PROGRESS.md`, or `-` when there is none. If `state.offer` has the same `stage`, `round` and `progress`, its `count` goes up by one; otherwise `state.offer` becomes `{ stage, round, progress, count: 1 }`. The state is saved in the commit the call already makes, or in a `chore: stage <name>` commit of its own when the call makes none.

When the count would reach `STAGE_OFFER_LIMIT`, the stage is not offered. `kukulu_next` returns a halt, recorded in `state.halted`, with `stageReoffers` incremented and one feedback entry (`category: "stage-stalled"`):

```text
the <stage> stage was offered <n> times in round <round> and nothing changed between the offers: its agent returned without finishing. Read the agent's last message in the session, fix the cause (a permission it lacks, a runner that cannot serve it, a model that cannot follow the stage's instructions), then resume: kukulu_run_resume({ reason: "<what you fixed>" })
```

- The check comes before runner activation, so a stalled flight makes no further probe and causes no further swap.
- A stage that made progress (a task done or blocked, a plan written, a review submitted) changes `progress`, the stage or the round, and the count starts again.
- `kukulu_run_resume` clears `state.offer` with the halt.
- A parallel wave counts as one offer.

`docs/operations.md` says that starting `/kukulu:go-flight` again after a crashed session counts as an offer, and that the third in a row with nothing done halts.

Tests in `test/state.mjs`: two offers of a review with nothing between them answer, the third halts with the text, the counter and the feedback entry; a task finished between offers resets the count; the halt comes before the probe (the fake probe's call log is unchanged); resume clears it; a wave.

#### U-05 — an agent that cannot find its instructions

Each stage prompt from `kukulu_next` gains one sentence, after the sentence that names the stage: `Your instructions are the <skill> skill, which is already in your context. If it is not, read the file <plugin root>/skills/<dir>/SKILL.md with the Read tool; it is a file to read, not a command to run.` The path is absolute and is the running plugin's, which is also mounted at that path inside the sandbox. U-01's rule 2 is what lets the read through.

Tests in `test/state.mjs`: each of the four prompts and the stream prompt names an existing file under the plugin root.

#### U-06 — the commit message is written inside the project

Step 6 of the implement skill says to write the commit message "to a file in your scratch space". It names no path, and implementers wrote it to `/tmp`, which prompts in a session that limits writes to the project.

- `kukulu_run_start` and `kukulu_next` add `.kukulu-scratch/` to `.git/info/exclude`, where they add `.kukulu/metrics/` today.
- The implement skill's step 6 names the path: write the message to `.kukulu-scratch/commit-<ID>.txt` with the Write tool and commit with `git commit -F .kukulu-scratch/commit-<ID>.txt`. It keeps "not `-m`" and its reason, and adds "and not on standard input: a heredoc puts the message back on the command line".
- The directory is at the project root and not under `.kukulu/`, which is read-only inside the sandbox.

Tests: the exclude line after each tool, written once; a file there leaving `kukulu_task_done`'s dirty-tree check clean; the skill names the directory and holds neither `/tmp` nor "scratch space".

#### U-07 — a plan with no constraint rules

`kukulu_plan_commit` gains a problem, `check: "constraints"`, when the candidate config's `constraints` is absent or empty and `docs/PLAN.md` has no line starting `No constraints:`, with text after the colon, under `## Decisions`:

```text
docs/kukulu.json has no constraint rules, so kukulu_verify would check nothing mechanically. Write at least one rule from the principles in SPEC section 3. If none of them can be a line pattern, add a line starting "No constraints:" with the reason under ## Decisions in docs/PLAN.md
```

A plan already committed is not re-checked. The plan-build skill says the same in one sentence. Tests in `test/state.mjs`: an absent key and an empty array each refused; the line accepted; the line with nothing after the colon refused; one rule and no line accepted.

#### U-08 — a hold before the summary ⚠️ NEW MATTER (possible)

With `policies.holdUnclassified: true`, in a clean-room flight, `kukulu_next` does not offer the summarize stage while the chain holds a denied call with no verdict. It returns:

```text
held before summarize: <n> denied call(s) have no verdict (entries #<seq>, #<seq>, …). Record each one, for example /kukulu:go-flight record verdict: #<seq>: false positive — <note>, then run /kukulu:go-flight again. Set policies.holdUnclassified to false to summarize without them
```

- It is returned as `stage: "halt"` and is not stored in `state.halted`: nothing needs resuming, and the next call decides again from the chain.
- The count is the verifier's `verdicts.unclassified`: `denied` entries with no `human` entry of `data.kind: "verdict"` whose target starts `#<seq>:` and one of the three classes. An `egress` refusal is not a `denied` entry and is not counted. One function in the server computes it, and a test feeds the verifier the same chain and compares.
- More than twenty entries are listed as the first twenty and `and <k> more`.
- General mode and a `false` value are unaffected. No chain entry kind and no gate check is added: the hold is a decision of `kukulu_next`, and the stage's `end` entry is written as for any halt.

`docs/cleanroom.md` and `docs/operations.md` describe the policy and say that without it an owner who wants a verdict on every denial has to watch the log.

**Who can record a verdict.** A hold is only worth what the verdicts are. Read in the code on 2026-11-27: `kukulu_cleanroom_record` is on the flight controller's tool list and on no stage agent's; the server checks the text and the seq and not who called; and the verifier pairs a verdict with a denial by the seq in its text and looks for no prompt entry. This release pins what exists and says what it is: a test asserts that no `agents/*.md` `tools:` line and no stage skill names the tool, and `docs/cleanroom.md` says a verdict entry's `role: "operator"` is the server's label for that tool call, that nothing in the chain ties it to the operator's own prompt entry, and that the agents' tool lists are what keep a stage agent from making one. Whether to bind a verdict to the operator more strongly is §9 question 8.

Tests in `test/cleanroom.mjs`: one denial with no verdict holds, with the text; recording the verdict releases it on the next call; the policy off never holds; general mode never holds; the count equals the verifier's for the same chain; the twenty-entry cut. In `test/plugin.mjs`: the tool-list assertion above.

### C — The comparison's rows and the carried items

#### C-01 — one rule for a repeated stop, in the metrics and in the bundle

An agent whose stop the implement guard blocks stops again later, and each stop's record covers the whole transcript so far. 0.9.0 keeps the last such record in general mode and adds them all up in clean-room mode and in the bundle manifest, so a clean-room flight that was re-blocked counts those requests twice.

- `countedRecords` in `mcp/metrics.mjs` applies one rule to both sources: among role-agent records, a record supersedes an earlier one with the same `session`, `agent` and `first`. `usage.superseded` counts the records dropped.
- `rolesUsage` takes a rule argument in both copies. `"last-stop"` applies the same supersede rule; `"sum"` is 0.9.0's.
- `kukulu_attest` writes `usageRule: "last-stop"` into the manifest and computes the roles' usage with it. Verifier check 12 recounts with the rule the manifest names and with `"sum"` when it names none. A value it does not know fails the check: `the manifest names usage rule "<x>", which this verifier does not know`.

Tests in `test/metrics.mjs` and `test/attest.mjs`, with a fixture chain whose implementer stopped twice: the metrics give the second record's sums and `usage.superseded: 1`; a bundle made now carries the marker and verifies; the committed 0.9.0 bundle, which has no marker, verifies with its recorded sums; the same chain under `"sum"` gives the first record's sums more; both copies of `rolesUsage` agree under each rule; the unknown-rule failure.

#### C-02 — a request the runner refused is not a request

A row the harness writes for an API error carries a placeholder model and no tokens, and 0.9.0 counts it in `requests`. In `rolesAndTotals`, a model entry whose `input`, `output`, `cacheRead` and `cacheWrite` are all 0 is left out of the role's `requests` and `reported` list. `apiErrors` is unchanged. `mcp/metrics.mjs` still names no harness and no transcript field. Tests: one real and one zero-token entry; a record whose only entry is zero-token (`requests: 0`, `reported: []`).

#### C-03 — how many usage entries could not be read

Pricing two archived clean-room flights of project-g left seven usage entries unread, with nothing to say so. `usage.unread` counts them by reason:

| Key | Counts |
|---|---|
| `unparsed` | Lines of `usage.jsonl` that are not JSON; `null` when the source is the chain |
| `error` | Records in the error form |
| `invalid` | Records that are not in the error form and fail `validateUsageRecord` |
| `unattributed` | Chain `usage` entries whose role is neither a role agent's nor the controller's; `null` for `usage.jsonl` |

`compare-flights.mjs` prints, for each flight whose `unparsed`, `error` and `invalid` sum is above 0: `<A|B>: <n> usage entries could not be read; its token and cost totals are a floor`. Tests: each key from a fixture; the `null` keys per source; the line present and absent; a 0.9.0 file printing `not recorded`.

#### C-04 — a cost is called an estimate, with its date

`METRICS.json` gains `rates: { asOf }`. `compare-flights.mjs` prints above the Roles section `cost: an estimate at API list prices from logged token usage (A: rates of <date>, B: rates of <date>)`, with `not recorded` for a file without `rates`, and `; the two flights were priced with different rate tables` when the dates differ. `docs/metrics.md`'s Cost section opens by saying a cost is an estimate at API list prices from logged token usage and is not an invoice. The comment "bills nothing" is reworded and `cost-is-an-estimate` activates from that task. Tests: the three texts.

#### C-05 — the rows the comparison left out

The comparison printed "input 368" beside "input 39,279,103": the first leg's prompt tokens were cache reads (13,993,317) and cache writes (837,191), and the local runner reported no cache. The Roles section gains, per role, `cache read` and `cache write` after `input`, and `tool calls` and `API errors` beside the tool-errors row. `totals` gains `cacheRead` and `cacheWrite`, printed in the totals rows. Tests: the totals; the exact text; a 0.9.0 file's totals cells.

#### C-06 — `tree.commits` counts the commit that carries the file

When `kukulu_next` or `kukulu_pr_finalize` builds the metrics to commit them in a new commit, it passes a commit count one higher than `rev-list` gives. `kukulu_metrics`, which commits nothing, reports the count as it is. `kukulu_status` gains `commits`, the same `rev-list` count, and the summarize skill takes the summary's commit figure from it and adds nothing to it: one summary said 55 where git had 60. Tests: `kukulu_status.commits` against git; the committed file's `tree.commits` equals `git rev-list --count <merge-base>..HEAD` after finalize, after a halt, and after R-02's rewrite.

#### C-07 — a reviewer on the implementer's model

One leg's reviewer was its implementer's model. It approved at the second review; a probe written from the spec then passed 156 of 185 checks on that tree and 185 of 185 on the other. General mode allows this and still does. For each flight whose `roles.reviewer.model` equals its `roles.implementer.model`, the comparison's header prints `<A|B>: the reviewer ran on the same model as the implementer (<model>)`. Tests: present, absent, absent for a `null`. A-05 says the same before the flight.

#### C-08 — `kukulu_plan_commit({ dryRun: true })`

The planner writes constraints it cannot test. Four flights in a row logged the same workaround (0.9.0's entry and project-h F-01, F-02 and F-05).

```text
kukulu_plan_commit({ dryRun: true })                  →  { dryRun: true, ok, problems, constraints, tasks, phases, waves }
kukulu_plan_commit({ dryRun: true, renumber: true })  →  the same, plus renumbered: the id map it would apply
```

- It runs every check a real call runs, U-07's included, on the files as they are on disk (with `renumber`, on the renumbered text held in memory).
- It then runs the candidate config's constraints through `checkConstraints`: each rule's fixture self-test, then the scan of the working tree, with `from` activation read from the candidate `docs/PROGRESS.md`. It runs no `verify` command.
- `constraints` is `{ ok, total, failing }`. Each failing rule also appears in `problems` with `check: "constraint"`, its `id` and one line.
- **It never refuses for something wrong with the plan**: problems are returned. It still refuses `dryRun must be a boolean`.
- **It writes nothing**: no file, no commit, no state, no counter, no feedback entry. With a config that is not valid JSON the constraint step is skipped and `constraints` is `null`.

A real call behaves as on 0.9.0, plus U-07. The plan-build skill tells the planner to call the dry run, fix what it lists, and repeat until `ok`, before the committing call.

Tests in `test/state.mjs`: a clean plan (every file byte-identical, HEAD unmoved, `git status --porcelain` unchanged); a structural problem and a failing fixture together; a scan hit with file and line; a `from` rule inactive but self-tested; `renumber` with `dryRun`; invalid JSON; the non-boolean refusal; a real call after a dry run.

#### C-09 — `kukulu_mutate` returns a constraint summary

Where `kukulu_mutate`'s result carries every constraint's result today, it carries `{ ok, total, failing }`, as `kukulu_run_finish` already does. Whether the mutant was killed is decided as before. `kukulu_verify` is unchanged (project-h F-04). Tests in `test/review.mjs`: a mutant no constraint catches; one a constraint catches, with the same kill decision; `kukulu_verify` still returning the full list.

#### C-10 — a merged or closed pull request is not this flight's

Two flights on one date both got the branch `build/<date>`, and the second reported the first's merged pull request as its own draft (project-h F-03). One helper, `openPrFor()`, runs `gh pr view --json url,state` and returns the URL only when `state` is `OPEN`. `kukulu_run_finish` uses it, and so does every lookup in `kukulu_pr_finalize` that comes before a write to the pull request; with none open, finalize refuses:

```text
the pull request for <branch> is <merged|closed>, so it is not this flight's. Call kukulu_run_finish to open a new draft, or push the branch under a new name
```

`kukulu_release` reads a merged pull request on purpose and is unchanged. Tests with `mkFakeGhBin` extended to answer a `state`: an open one reused; a merged and a closed one each leading to `gh pr create`; the refusal.

#### C-11 — `kukulu_pr_finalize` and a changelog without brackets

A changelog headed `## 0.1.0` gave "breaking is required on the first call" to the call the summarize skill prescribes. `changelogVerdict` takes the first line matching `/^## \[?(v?\d+\.\d+|Unreleased)/i` as the newest entry. When a `CHANGELOG.md` exists, no line matches and no `breaking` was passed:

```text
CHANGELOG.md has no entry heading kukulu_pr_finalize can read (## [x.y.z] or ## x.y.z), so it cannot decide whether this flight is breaking. Call kukulu_pr_finalize again with breaking: true or false, from SUMMARY.md's Breaking call
```

The summarize skill's last paragraph says the same. Tests: `## 0.1.0`, `## v0.1.0` and `## [0.1.0]` each giving a verdict with `{}`; the new text; the disagreement refusal unchanged.

#### C-12 — a profile's policies in the state

In the swapping flight the profile's `push: false, pr: "none"` reached `docs/kukulu.json`. One reading of `.kukulu/state.json` during the flight showed `push: true, pr: "draft"`; a reading after it was stopped showed the profile's values. The two disagree and neither was traced in the code. The task writes the test first: with a profile whose `policies` set `push: false` and `pr: "none"` and a project file without them, `state.policies` after `kukulu_run_start` holds the resolved values, and `kukulu_run_finish` neither pushes nor opens a pull request. If the test passes on the base tree, the task commits the test and says so; if it fails, it makes `state.policies` the resolved policies and names the function it changed.

### D — Documentation

Every statement is what was seen, with its date and versions, and does not generalize beyond them (principle 18). "The older build" is `llama-server` build 8245; "the newer build" is 1.1.0-dev, commit `ed2153e`; the harness was Claude Code 2.1.332; the dates are 2026-11-26 and 27.

#### D-01 — `docs/local-runners.md` ⚠️ NEW MATTER (possible, item 5 only)

1. **A third layout: one model for everything.** With every role and the controller on one served id, nothing swaps and no proxy is needed: set `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL` to that id.
2. **The alias variables.** The flight controller asks for `sonnet`. Through a proxy that serves no such model the session ended at once with "There's an issue with the selected model". Set `ANTHROPIC_DEFAULT_SONNET_MODEL` and `ANTHROPIC_DEFAULT_OPUS_MODEL` as well as the haiku one, and read `kukulu_config_show`'s `session.notes` (A-05).
3. **A runner with no token.** `ANTHROPIC_AUTH_TOKEN` must still be set, to any value. Setting it makes Claude Code print that claude.ai connectors are disabled; that is expected. The swapping flight also raised `API_TIMEOUT_MS` to 900000, above its slowest load; "Timeouts" says so.
4. **The context window.** For a model id it does not recognize, Claude Code printed that it assumes a 1M-token window; against a 131,072-token server the session would not compact in time, and one implementer was compacted "out of context". `CLAUDE_CODE_AUTO_COMPACT_WINDOW` sets how full the context gets before compaction; 120000 was used. The page also cites what [model-config](https://code.claude.com/docs/en/model-config) says under "Correct the window for a gateway or custom model ID", `CLAUDE_CODE_MAX_CONTEXT_TOKENS` included, as read and not tried. The task reads the page and quotes it; if it cannot be fetched it writes only what was used.
5. **Two sections on templates.** "When the runner rejects the harness's requests": the symptom with the error text of §6 A, the two-request diagnosis (`--warm` passes, `--shape` or the harness's first request fails), `/props` as where to read the template in force, the fix that was applied (a patched copy loaded with `--chat-template-file`, in which a later system message is rendered in place as its own turn), and the warning not to delete the guard, because that template's loop then skips later system messages silently. "When the runner drops a later system message": the second model's case, the patch that renders it as a developer turn, and that `--shape`'s `delivered` is what shows it. Both name `activate: "shape"`. The second template has two more faults that were read and not exercised (it raises on an assistant message with content, thinking and tool calls together, and renders only a message's first tool call); the page lists them as that. ⚠️ NEW MATTER (possible): a patched template is part of how a model was served, so pass the template file to `node scripts/model-identity.mjs` with the weight files; the digest then identifies the weights and the template together.
6. **The smoke test.** Step 1 gains `--shape <served id>` and says to load the exact model file the flight will use. Step 2 gives the full command, `claude -p … --permission-mode acceptEdits`, citing [cli-reference](https://code.claude.com/docs/en/cli-reference), and says how to tell the session reached the runner: its output carries the connectors line and the unrecognized-model line. A run that seemed to pass had gone to the Anthropic API because the variables were not set in that command. Step 3 reads `session.notes`.
7. **The model name the runner is asked for** (A-04), with the 404 that a prefixed name got from a swapping proxy after five passing probes.
8. **The controller rule, with numbers.** A flight whose controller shared a swap group with its reviewer made 22 swaps in 38 minutes, 998 s of loading, for two reviewer attempts of about five minutes. Kūkulu's own activation figure showed 112 s of it, because the load back lands in the controller's next request. In that headless flight the resident small model received no request at all. So: the controller on a model outside the stages' swap group, or both stage models resident.
9. **Permission mode** (a new section): a local flight cannot use auto mode's check; what `acceptEdits` and `dontAsk` each do, as documented and cited; `permissions` in the global file and what the sync writes (U-01); the three prompts that stopped one flight, as the kinds of command to allow or expect a denial for; a headless run denies where an interactive one would prompt; before a local flight, read the allow rules in force and remove any broader than the flight needs; in a clean-room flight the guard still checks every call and the sandbox is the boundary that does not depend on any of this.
10. **Headless flights** (U-02): the ceiling, the variable, where Kūkulu now sets it, and that a session ended this way writes no usage record for the stage it cut off.
11. **Effort** (A-06): the 400, `CLAUDE_CODE_EFFORT_LEVEL=medium` as what got past it, the runner key, and that the documentation says an agent file's effort does not override that variable.
12. **Thinking models, one slot, renamed flags, a model newer than its server**: a 32-token reply that was all reasoning, with the warm probe still at 200; `--parallel 1` and the uncounted cache evictions; `--no-mmap` rejected by the newer build in favour of `--load-mode none`; the older build refusing a newer model with `missing tensor 'blk.64.ssm_conv1d.weight'` while the newer build loaded it in 27 s, and both builds refusing one Ollama blob with `unknown model architecture: 'gptoss'`. One sentence says the newer build's router mode was seen and not tried.
13. **How long loads took**, in "Timeouts": the figures of decision 30, one machine, and that the default was not changed because of them.
14. **A table, "What has been tried"**, with a date and a version in every row:

| Server | Version | Date | What is known |
|---|---|---|---|
| `llama-server` | build 8245 | 2026-11-26 | Tried. A hand-written tool call worked. A Claude Code 2.1.332 tool loop worked with the patched template and failed without it |
| `llama-server` | 1.1.0-dev, commit `ed2153e` | 2026-11-26 | Tried, with a second model: a tool loop worked with the same patch and the effort level set |
| llama-swap in front of `llama-server` build 8245 | v272 | 2026-11-27 | Tried. Three models, one resident and two swapping; one-shot tool loops worked on all three; a flight planned and implemented on it |
| vLLM | v0.20.1 and NVIDIA 25.11 on hand | 2026-11-26 | Not tried. [Reported](https://forums.developer.nvidia.com/t/claude-code-vllm-on-nvcr-io-nvidia-vllm/374787): older builds reject fields current Claude Code sends, with a fix mentioned for v0.23.0 |

Ollama has no row, because no version was tried. One sentence says [its documentation](https://docs.ollama.com/integrations/claude-code) says it supports Claude Code and recommends a context of 64K or larger.

`docs/routing.md`'s runner table gains `"shape"` and `effort`, its served-id paragraph gains A-04, and its sentence about the dropped effort points here.

#### D-02 — `docs/sandbox.md`

1. **How a sandboxed flight starts** (S-01, S-02): the order, the `ready` file, what `run` refuses, and that `--exec` now also writes the genesis first.
2. **Signing in.** The launcher passes `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` when they are set (S-03). Without one the harness printed `Not logged in · Please run /login` and made no connection. With `CLAUDE_CODE_OAUTH_TOKEN` and Anthropic runners a headless session contacted `api.anthropic.com:443` and no other host: 3 connections for a one-prompt session, 9 through planning and five tasks, all allowed as the runner endpoint. An interactive session did not open: the chain has two refused `egress` entries for `platform.claude.com:443`, and the screen was read as a proxy tunnel error. One connection that opened before lockdown closed after it. So a sandboxed flight is run headless; the page says that, and that an API key, a local runner and what an interactive session would need allowed were not tried.
3. **`sandbox.image` is an image id**, the value `image inspect --format {{.Id}}` prints. `<name>@sha256:<id>` cannot be given to `docker run` for a local image; the launcher passes the bare id.
4. **Filling the home volume before a flight.** What worked: a plain container on the pinned image, with network, the project mounted read-only and the home volume mounted, running the package manager's fetch; for cargo the hosts were `index.crates.io:443` and `static.crates.io:443`. The other way: those hosts in `sandbox.egress` until lockdown, which also worked and puts allowed entries in the chain.
5. **What a base image needed** for a Rust project with a C-linked test oracle and fuzzing: toolchains installed outside the home directory, `CARGO_HOME` left unset so the cache lands in the home volume where the policy and the gate look, and the rest of the rehearsal's list, given as one project's case.
6. **A headless sandboxed flight** (U-02), **the plugin path** (S-05), **`stop --remove-home`** (S-04).
7. **The integration step's five markers**: the page lists three checks and the test asserts five; the page gains the refused write to `/run/kukulu` and the connection to the log socket.
8. **What was seen working**: the genesis at `container+proxy` with the engine, image id, network `none` and the mounts; `gate: ok (10 checks)`; unsigned commits inside and signed ones from the server; checks green after lockdown with the network closed.
9. **Recording a verdict in a sandboxed flight.** The form that worked, from the project directory and between passes: `node scripts/sandbox.mjs run -- -p "/kukulu:go-flight record verdict: #<seq>: offline test — <note>"`, with the permission flags the operator's setup needs. It wrote the prompt as a `human` entry from inside the boundary, then the verdict as a `human` entry with `data.kind: "verdict"` written by the server outside, and one signed `chore: clean-room record` commit. Three things the page says with it: `run` refuses while the project's container is running, so a verdict cannot be recorded during a pass, and U-08's hold is what stops the flight between passes; a command run outside the project directory fails before anything is recorded; and a denial caused by a one-off prompt carries the stage and task of whatever task `PROGRESS.md` shows in progress, so a reader should not take those labels as the denial's cause.

#### D-03 — `docs/metrics.md`

The new fields and their sources (§5.4); R-01 and R-02 and the clean-room limit of decision 6; R-03 and R-04; C-01's rule and the manifest marker; C-02 to C-04; that a session ended by the headless ceiling leaves no record for the stage it cut off; that a flight which neither ends nor halts has no `METRICS.json` and `kukulu_metrics` still answers for it; and the thinking-model sentence.

#### D-04 — `docs/cleanroom.md`

U-08's policy. S-01's order, in the section on genesis. And the R6-03 ruling owed from 0.8.1, in one sentence in the heredoc rule's text: reading `!(` as a pattern word and then a subshell decides how the line is parsed, not the verdict, and every heredoc body line is checked for a write to a protected path in every case. No fixture and no guard code changes.

#### D-05 — `docs/operations.md` and `README.md`

- The new config rows (§5.1, §5.2), covered by `test/plugin.mjs`'s "config keys documented" loop with a branch for `permissions`.
- U-03 and U-04, in troubleshooting: the two halts, what causes each, and how to resume.
- **The installed version**: the plugin a flight runs is the installed one; `kukulu_status` and `METRICS.json`'s `plugin` say which; the update command, taken from Claude Code's plugin documentation and cited. One real case without the project's name: four flights ran on 0.8.1 twelve days after 0.9.0 was released.
- **Reviewing an archived flight**: after an archive `kukulu_next` reports `done` until the spec changes. For a second opinion on a finished tree, delegate to the `kukulu-reviewer` agent with the prompt the page gives, which tells it to review `docs/flights/<slug>/` against that flight's own `SPEC.md` and `PLAN.md`, to write `docs/flights/<slug>/REVIEW-independent.md`, and not to call `kukulu_review_submit`. The page says this changes no state and is not part of the flight's record.
- **Subagents and permission modes**: both files say the generated agents carry `permissionMode: acceptEdits`, "which covers file edits". They gain what the documentation says (U-01's citation): in a session in `acceptEdits`, `auto` or `bypassPermissions` the session's mode applies and the agent file's is ignored.
- `.kukulu-scratch/` and `.claude/kukulu-permissions.json` under "What the flight leaves behind".

#### D-06 — the external links

One task fetches every `http(s)` link in `docs/local-runners.md`, `docs/routing.md`, `docs/metrics.md`, `docs/operations.md`, `docs/sandbox.md` and `templates/runners/llama-swap.example.yaml`, and writes `docs/spikes/<ID>.md`: a table of URL, the file that cites it, the status it got and the date. A link that no longer answers, or whose page no longer says what the sentence citing it says, is fixed or the sentence is removed; the task may not replace a cited fact with one from memory. A link it could not fetch is listed as not checked and named in the task's `Manual check` line.

#### D-07 — the 0.9.0 corrections

The task reads Appendix B and checks that the live documentation describes the corrected behavior, changing a document only where it states the uncorrected one. `docs/flights/v0-9-0/SPEC.md` is not edited.

### E — Release

- `docs/mcp-tools.md` describes every changed tool; each task updates it in its own commit, and the release task reads it through once. The first line keeps "Twenty-seven tools".
- `README.md` keeps "twenty-seven tools".
- `CHANGELOG.md`: the first task creates `## [Unreleased]` above `## [0.9.0] — 2026-11-14`, with `### Added`, `### Changed` and `### Fixed`; each line cites its requirement or feedback item. No "Breaking changes" heading. "Changed" carries the sentence of "What does not survive the update" and the instruction to run `kukulu_agents_sync`. The release task renames the heading.
- The version in `package.json`, `.claude-plugin/plugin.json` and `mcp/server.mjs`.
- `docs/HANDOFF.md`'s first line, in bold: **Before the sandboxed clean-room flight, run `node scripts/sandbox.mjs run` once from the working tree on Linux in a throwaway copy and see `gate: ok` with the genesis at entry 1 (SPEC §8 Phase 0).** It is not a "do not merge" line. The file lists the manual checks of §8 and the checks still owed from 0.9.0 and 0.8.1.
- If `docs/feedback/2026-11-26-project-h.md` exists (it is gitignored), the release task edits its header line and nothing else, and never stages it.

## 7. Commands

These are `docs/flights/v0-9-0/kukulu.json`'s and stay as they are:

- lint: `npm run lint`
- hooks: `pre-commit run --all-files`
- test: `npm test` (timeout 900000 ms)
- extra, by path: as in `docs/flights/v0-9-0/kukulu.json`, with `scripts/cleanroom-log.mjs` and `scripts/sandbox.mjs` added to the paths that run both guard self-tests
- targeted, for `mutation.targeted`: `node test/{filter}.mjs`

**Round caps.** The planner sets `maxRounds: 8` and `maxRoundsHard: 14` (decision 33).

`baseBranch` is `main`; build branches are `build/<date>`. The plugin running the flight is the installed 0.9.0, so `docs/kukulu.json` must not carry `policies.holdUnclassified` or any other key this spec adds: that server refuses unknown keys. It needs no `policies` block at all; 0.9.0's defaults (`archive: true`, `finalize: "ready"`, `metrics: true`) are the ones wanted.

## 8. Phases

Each phase ends with a push. Manual checks are `NOT VERIFIED (human)` and go to `docs/HANDOFF.md`.

### Phase 0 — The sandbox

The 0.9.0 bundle fixture and its test first (principle 1), then the changelog heading, then S-01 to S-05. Manual checks:

- On Linux with a real engine, in a throwaway copy of a clean-room project: `node scripts/sandbox.mjs run`, then the flight controller, passes its first gate with the genesis at entry 1.
- `KUKULU_SANDBOX_IT=1 node test/sandbox.mjs` passes and leaves no `kukulu-<id>-home` volume.
- `ps` during a run shows no credential value.

### Phase 1 — Records

R-01 to R-06. Manual check: a general-mode flight that archives ends with a summarizer row in its archived `METRICS.json` and `totals.missing` empty.

### Phase 2 — Runners

A-01 to A-06. Manual checks:

- `--shape` fails against the unpatched first template, reports `delivered: false` against the second model's own template, and passes against both patched ones.
- A capture of what the installed Claude Code sends from an interactive session with the plugin loaded has no content item type the shape lacks; if it has, `covers` and `checkedAgainst` are out of date.
- With a runner's `effort` set, does the level reach the runner's request?
- `KUKULU_RUNNER_IT=1` against a real runner: it timed out once in `initialize` and passed on the next run; the cause was not found.

### Phase 3 — Unattended flights

U-01 to U-08. Manual checks:

- A local flight with `permissions.mode: "dontAsk"` and an allow list runs to its end with no prompt, and a command outside the list is denied at once.
- Does `permissions.defaultMode` from `.claude/settings.local.json` take effect in the next session, and does the variable in its `env` reach the harness and the MCP server?
- A headless flight (`claude -p "/kukulu:go-flight"`) runs past ten minutes of one stage.
- With `policies.holdUnclassified` on, a denied call holds the flight and a recorded verdict releases it.

### Phase 4 — The comparison and the carried items

C-01 to C-12. Manual check: `kukulu_metrics` on one of project-g's archived clean-room flights reports a `usage.unread` whose `error` and `invalid` add up to the entries the earlier pricing could not read.

### Phase 5 — Documentation and release

D-01 to D-07, then E. Manual check: the commands in `docs/local-runners.md`, the smoke test included, start a fully local session on the owner's inference host and complete a tool loop.

**Owed from earlier releases**, as `docs/HANDOFF.md` states them. 0.9.0's five manual checks, after the three flights of 2026-11-26 and 27:

- Check 1 (one usage record per stage and one for the controller): failed on 0.9.0; R-01 and R-02 are the fix, and Phase 1's manual check replaces it.
- Check 2 (warm activation waits for the model): met for a swap, seven waits of 14.1 to 18.2 s that match the proxy's log. Not seen for the larger model inside a flight.
- Checks 3 and 4: met.
- Check 5 (the opt-in real-runner step): ran, with the one unexplained timeout of Phase 2.

0.8.1's manual checks for its Phases 0 to 3 (`docs/flights/v0-8-1/HANDOFF.md`) are still owed, unchanged.

## 9. Open questions

None blocks the build. The "Decided for you" list is the answered ones. These are for the owner afterwards:

1. **The shape check by default.** If `"shape"` proves itself, should `"warm"` come to mean it? A behavior change for existing configs, for a minor release.
2. **Which content item types the shape must carry.** A capture of an interactive session would settle it (Phase 2's check).
3. **The prompt wait by itself.** If the harness has an event for a permission request, the logger could time prompts exactly and R-03's `toolSeconds` would no longer hold them.
4. **A `template` field in a runner's identity**, in place of folding the template into the weight digest. It changes the genesis entry.
5. **A tool that reviews an archived flight**, and whether its review belongs in the flight's record.
6. **What a general-mode flight should require of its reviewer.** This release reports a reviewer on the implementer's model twice and requires nothing.
7. **A stage whose agent cannot follow its instructions.** U-04 halts after it has failed twice. Whether a role should be refused a model below some capability is not something this release can measure.
8. **Binding a verdict to the operator.** ⚠️ NEW MATTER (possible), if it becomes a mechanism. Today a verdict is whatever reaches `kukulu_cleanroom_record`: the server does not know who called it, and the verifier looks for no matching prompt entry (U-08). Two ways were seen and neither is built: a guard rule that denies the tool to a subagent, and a verifier check that pairs each verdict with a `human` prompt entry.
9. **The labels on a one-off prompt's entries.** A denial caused by an operator's own prompt carried the stage and task of the task left in progress. Should an entry from a session that is not running the flight loop carry no stage and no task? It would change what an entry's fields mean, so it is not done here.

## Appendix A: interpretation choices made in writing this spec

1. **"Do it all" is read as every item in the inputs**, the ones marked as possible deferrals included, and not the 0.9.0 review's own non-goals, of which only the three on the logger are taken (R-06) because that file is open anyway.
2. **"A 0.9.0 bundle still verifies" is tested with a bundle built by 0.9.0's code**, committed once. The repository had no 0.9.0-era bundle fixture.
3. **The genesis keeps `stage: "controller"` and `role: "session"`** when the launcher starts the write. A field saying who started it would be a format change, which the compatibility rule excludes. The order of entries is what shows it: under `container+proxy` nothing precedes entry 1.
4. **"Leftover volumes" is read as the integration step's**, with a flag an operator can also use. A flight's own home volume is kept on purpose.
5. **"Proving the content arrived" became a code in the later system message that the tool call must return.** A reply that calls the tool without it is the dropped-message case; a reply with no tool call proves nothing either way and stays a note.
6. **"Prefixed model names" is fixed in the agent file, not in the probe.** The probe asked for what the documentation says the runner is asked for; the agent file did not.
7. **"The alias mapping" is a report and a documentation item**, because the failure comes before any tool call.
8. **"Written at sync" is read as `.claude/settings.local.json`**, the file the sync already writes, and as taking effect in the next session where the harness does not reload it.
9. **"A guard against a controller repeating one call" became two limits**: one on the two tools that were repeated, and one on a stage offered again with nothing done, which is the same loop seen through `kukulu_next`.
10. **The hold is returned as a halt that is not stored**, so recording the verdicts is all that releases it.
11. **The seven unread entries are not classified here.** C-03 counts each reason apart and Phase 4's manual check finds out.
12. **Eight recovered tool refusals and thirteen retried commands in one flight, and ten refusals of `kukulu_task_done` in another, are not treated as defects.** Each was a refusal doing its job, and each was recovered from.
13. **Ollama is left out of the table**, because no version was tried.
14. **The load measurements go into the 0.9.0 spike file**, `docs/spikes/P1-07.md`.
15. **The Claude Code version for the MCP timeout has no task.** `docs/operations.md` already gives it (2.1.162, last checked on 2.1.325).
16. **Nothing notices a controller that shares a swap group with a stage model.** The server does not know the proxy's groups, so the rule stays documentation, now with the numbers of one flight that broke it (D-01 item 8).
17. **The probe results on the three trees are not requirements.** They are evidence about models on one small target. What they say about Kūkulu is C-07's line and A-05's note.

## Appendix B: corrections to the 0.9.0 spec

The archived spec stays as written. Where it and the code disagree, the code is right, and these are the corrected statements.

1. **B-01, sidechain rows.** `isSidechain: true` rows are skipped only for the controller's record.
2. **B-01, `activeMs`.** A "row" is a `user` or `assistant` row with a timestamp.
3. **B-01, `cost`.** Current Claude Code transcripts carry no per-row cost, so a record's `cost` is `null` and `buildMetrics` estimates it from the rate table (owner decision of 2026-11-14).
4. **B-01, the adapter has one copy.**
5. **B-01, API-error rows.** 0.9.0 counted them as requests; this release stops (C-02).
6. **B-05.** 0.9.0's two modes summed differently; this release gives the metrics and the bundle one rule (C-01).
7. **A-01.** Redaction comes before any truncation of an error body.
8. **A-02 and §5.5.** `activateTimeoutMs` is validated in `validateRunners` and defaulted in `runnerFor`. A runner with `activate: "warm"` and no endpoint is refused when the config loads.
9. **A-03.** The follow-up `--models` probe is bounded by `RUNNER_LIST_TIMEOUT_MS` (10000). Activation is skipped when `restartRequired` is true. The served id was sent by the probe only; the harness sent the model string (A-04).
10. **§5.4.** `kukulu_next` also adds the `.kukulu/metrics/` exclusion, and empties the directory at a flight's first timeline record.
11. **Principle 6.** A feedback entry for a measuring failure is written only by a call that already makes a commit.
12. **Principle 15.** Six constraints were added, not three.
13. **C-01.** The controller has no routed runner; its cost is estimated from its model names alone.
14. **B-02 and the known limits.** 0.9.0 said `kukulu_metrics` after the flight includes the summarizer's record in general mode. With the archive on it did not (R-01).

## Appendix C: what this draft was checked against

Read in full or in the relevant part: `docs/flights/v0-9-0/SPEC.md`, `SUMMARY.md`, `REVIEW.md`, `HANDOFF.md` and `feedback.jsonl`; `docs/local-runners.md`; `docs/routing.md` from "Runners" on; `skills/go-flight/SKILL.md`; `scripts/sandbox.mjs` and `scripts/cleanroom-log.mjs` in full; and in `mcp/server.mjs`: `cleanroomGenesis`, `runGate`, `boundaryCheck`, the routing functions from `validateRolesBlock` to `agentsSync`, `nextDecision`, the stage prompts, `recordTimeline`, `activateRunner`, `next`, `reviewSubmit`, `metricsInputs`, `prFinalizeCore`, `flightArchive`; in `mcp/cleanroom.mjs`: `appendEntry`, `verifyChain`, `loggingActive`; in `mcp/metrics.mjs`: `countedRecords`, `rolesAndTotals`, `buildMetrics`, `compareMetrics`. The Claude Code facts in U-01, U-02, A-06 and D-01 were read from its documentation on 2026-11-27 and are cited where used; none was tried.

Not read, so the planner should check each against the code before relying on this draft's wording, and say so under Spec issues where the code disagrees:

- whether the entry script can wait on a file in a directory mounted read-only, and how the launcher learns the container is running without polling the engine more than it must (S-01);
- whether `git commit` for the genesis works while the container holds the project mount (it did in the rehearsal, through the controller socket);
- both copies of `rolesUsage`, verifier check 12 and the manifest's writer (C-01), and whether either reads `USAGE_KEYS` strictly (R-03);
- which entries the verifier counts as denied for `verdicts.unclassified` (U-08);
- where `kukulu_mutate` decides `survived`, and whether a call that refused before running anything can reach the counter (R-05);
- how PLAN.md's `## Decisions` section is parsed today (U-07);
- whether a clean-room policy's `allow.paths` or the guard denies a write to `.kukulu-scratch/` at the project root; if so, the planner says so and the path is the owner's to choose (U-06);
- whether the guard, in clean-room mode, lets an agent read under the plugin root (U-05);
- every `gh pr view` call other than `kukulu_run_finish`'s (C-10);
- `planCommit` past its first lines, and whether its checks can run without throwing (C-08);
- how the server's unknown-key refusal for `docs/kukulu.json` is worded today, so `permissions` gets its own text and not the generic one (§5.1);
- `mkFakeProbe()`, `mkFakeGhBin` and `mkFakeDocker()` in `test/harness.mjs`;
- which suite CONTRIBUTING.md's table gives each tool named here;
- the plugin-update command D-05 takes from Claude Code's documentation.

## Appendix D: the project-h feedback

Five entries from three of four general-mode flights on plugin 0.8.1, 2026-11-24 and 2026-11-25. The fourth flight logged none. Paths, slugs and names from that project are removed.

| Item | Stage | Category | What it said | Addressed by |
|---|---|---|---|---|
| F-01 | plan | missing-tool | The planner has no `kukulu_verify`, so it cannot self-test the constraints it writes or confirm the base passes them. With 38 rules carried from an archive, that took a hand-written scan that only approximates the tool's path matching | C-08 |
| F-02 | plan | missing-tool | The same on the next flight: 38 rules carried and six added | C-08 |
| F-03 | controller | pr-lookup | Two flights on one date reused the branch name. The run reported the earlier flight's merged pull request as this flight's draft and opened none | C-10 |
| F-04 | review | verbose-output | `kukulu_mutate` returns the full 45-rule constraint list, all passing, with every targeted mutant, at several thousand tokens a call | C-09 |
| F-05 | plan | missing-tool | The third flight in a row: 44 rules carried and three added, again with a hand-written scan | C-08 |

## Appendix E: the two-runner comparison

One small spec, flown twice on plugin 0.9.0 in general mode and compared on 2026-11-27. Leg A ran on Anthropic models, leg B with every role and the controller on one local model. Both ended APPROVED. Only what bears on Kūkulu itself is listed.

| Finding | What was seen | Addressed by |
|---|---|---|
| No summarizer usage | Neither flight has a summarizer record; both list it in `totals.missing` | R-01, R-02 |
| Controller's record | It ends where summarize began | R-01 |
| Prompt time is stage time | Leg B's implement stage is 29,525 s, of which 17,051 s were three permission prompts | R-03; U-01 and U-06 remove causes |
| Round label on a usage record | A review that requested changes is labelled with the next round | R-04 |
| Finding sources | Leg B's three fix tasks for surviving mutants carry `source: "review"` | R-05 |
| No constraint rules | Leg B's `docs/kukulu.json` has no `constraints` key and its plan was committed | U-07 |
| A repeated call | Leg B's controller called `kukulu_config_show` four times before the sync | U-03, whose limit is above it |
| Compaction | Leg B's implementer was compacted twice, once as "ran out of context" | D-01 item 4 |
| Missing comparison rows | No cache, tool-call or API-error rows. Leg A's total input reads 368 beside leg B's 39,279,103 | C-05 |
| `tree.commits` | One short of git, 59 against 60 | C-06 |
| One-model profile | Leg B's reviewer was its implementer's model; a probe from the spec passed 156 of 185 checks on its tree and 185 of 185 on leg A's | C-07, A-05 |
| Finalize refusal | Leg A's `kukulu_pr_finalize({})` was refused; its changelog's entry is headed `## 0.1.0` | C-11 |
| Scratch space | The implementer wrote its commit message to `/tmp` | U-06 |

## Appendix F: the swapping flight

The same spec on plugin 0.9.0, headless, on 2026-11-27, through a swapping proxy with two stage models of different families and one resident small model. It planned and implemented all 22 tasks and stopped at its first review; it was ended by hand with no halt recorded.

| Finding | What was seen | Addressed by |
|---|---|---|
| The alias | The session exited at once: the controller's `sonnet` was not served | A-05, D-01 item 2 |
| The prefixed name | Five warm probes passed and the planner's first request got a 404 | A-04 |
| The headless ceiling | The session ended ten minutes after the controller's last turn, 17 s after the plan was committed | U-02 |
| A dropped system message | The reviewer model's own template dropped it with no error, found by a hand-written request before the flight | A-01, A-03, D-01 item 5 |
| The reviewer never reviewed | It tried to read a file that does not exist, then ran its skill's name as a shell command; both were denied | U-05, U-01 rule 2 |
| The loop | 76 identical `kukulu_agents_sync` calls, then four `kukulu_next` calls, each with a swap; no halt | U-03, U-04 |
| Swaps | 22 swaps and 998 s of loading for two short reviewer attempts; Kūkulu recorded 112 s | D-01 item 8 |
| No planner usage record | The planner's session was the one the ceiling ended | U-02, D-03 |
| Policies in the state | A profile's `push` and `pr` read differently in the state file | C-12 |
| One denied command in the implementer | A multi-line `node -e` that wrote to `/tmp`; it recovered | D-01 item 9 |
| The verdict path | Run by the owner in the rehearsal project: a denial, then a verdict recorded through a headless `run`; an interactive session did not open under the sandbox | D-02 items 2 and 9, U-08 |
| The real-runner test | One `initialize` timeout, then a pass | Phase 2's manual check |
