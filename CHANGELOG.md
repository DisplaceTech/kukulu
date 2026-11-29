# Changelog

All notable changes to this plugin. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [0.9.1] — 2026-11-28

### Added

- `node mcp/server.mjs --genesis` writes a flight's genesis entry without a session (S-01).
- `node scripts/sandbox.mjs stop --remove-home` also removes the project's home volume (S-04).
- `KUKULU_PLUGIN_ROOT` in the environment of every command the server runs for a project (S-05).
- A usage record carries `toolMs` and `longestToolMs`, the time spent waiting on tool calls and the longest single wait (R-03).
- `toolSeconds`, `longestToolSeconds`, `stageSeconds` and `otherSeconds` per role in `METRICS.json`, and their rows in the comparison (R-03).
- `mutantsRun` and `mutantsSurvived` in the counters, `kukulu_status.counters`, `METRICS.json` and the comparison (R-05).
- `runner-probe.mjs --shape` sends one request shaped like the harness's own and reports whether the runner accepted it, called the tool and returned the code (A-01).
- `activate: "shape"` is accepted on a runner and validated like `"warm"`; it warms the model as `"warm"` does (A-02).
- With `activate: "shape"`, `kukulu_next` checks once per runner and served id that the runner accepts the harness's request shape (A-03).
- A runner that rejects the harness's request shape, or drops a system message that follows a user message, halts the flight before the stage (A-03).
- `session` in `kukulu_config_show` and `kukulu_agents_sync`: the base URL's host, the model aliases and notes on what the session leaves unmapped (A-05).
- `runners.<name>.effort`: an effort level for the generated agent files of the roles on a non-Anthropic runner (A-06).
- `permissions` (a permission mode and an allow list) in the global file and its profiles, validated and resolved, and refused in `docs/kukulu.json` (U-01).
- `kukulu_agents_sync` writes the plugin-root read rule, the configured allow rules and `defaultMode` into `.claude/settings.local.json`, and removes only what it wrote (U-01).
- The headless ceiling is lifted in the sandbox and in `.claude/settings.local.json`, and `session.headlessCeiling` reports it (U-02).
- The fifth identical `kukulu_agents_sync` or `kukulu_config_show` call in a row is refused and halts the flight (U-03).
- A stage offered three times in one round with nothing done halts the flight (U-04).
- `usage.unread` counts the usage entries that could not be read, by reason, and the comparison says when totals are a floor (C-03).
- The comparison says when a flight's reviewer ran on its implementer's model (C-07).
- Cache-read, cache-write, tool-call and API-error rows in the comparison, and `totals.cacheRead` and `totals.cacheWrite` (C-05).
- `kukulu_plan_commit({ dryRun: true })` checks a plan and its constraints, fixtures and scan included, without committing anything (C-08).

### Changed

- `kukulu_mutate` returns `constraints: { ok, total, failing }` in place of every rule's result (C-09).
- A cost is called an estimate and carries the date of its rate table, in `METRICS.json` (`rates.asOf`) and in the comparison (C-04).
- The logger's active-time scan is linear in the transcript, and it excludes `.kukulu/metrics/` itself (R-06).
- `kukulu_review_submit` refuses a submission that hides surviving mutants, and accepts `survivorsReviewed` (R-05).
- A clean-room flight whose genesis was written by 0.9.0 fails gate check 3 on 0.9.1, because `scripts/cleanroom-log.mjs` and `mcp/cleanroom.mjs` change; finish or archive it before updating. General-mode flights are not affected.
- A bundle's per-role usage counts a repeated stop once and its manifest says `usageRule: "last-stop"`; the verifier applies the rule the manifest names (C-01).
- The container's entrypoint starts the harness only after the launcher's `ready` file appears (S-01).
- `node scripts/sandbox.mjs run` stops the container and returns 1 with `sandbox run: no flight to start: <why>` when there is no spec, the flight is archived or halted with no genesis, or the mode broke (S-01).
- Every stage prompt names its skill file by absolute path and says it is a file to read, not a command (U-05).
- The implementer's commit message goes to `.kukulu-scratch/commit-<ID>.txt`, excluded per clone (U-06).
- `kukulu_plan_commit` refuses a plan with no constraint rules and no stated reason (U-07).
- `policies.holdUnclassified` holds a clean-room flight before its summary until every denied call has a verdict (U-08).
- A generated agent file names the served id for a role on a configured runner, so the probe and the stage ask for one id; run `kukulu_agents_sync` after updating (A-04).
- A test pins that a profile's `push` and `pr` policies reach `state.policies` and are obeyed by `kukulu_run_finish` (C-12).
- The documentation covers what the three flights found: local-runners.md (layouts, variables, the two template faults, permission mode, headless flights, effort, what has been tried), sandbox.md (signing in, the home volume, recording a verdict), metrics.md, cleanroom.md, operations.md (the installed version, reviewing an archived flight), the README upgrade section and a link check in docs/spikes/P5-07.md (D-01 to D-07).

### Fixed

- `kukulu_pr_finalize` reads `## 0.1.0` and `## v0.1.0` changelog headings, and says how to answer when a changelog has no entry it can read (C-11).
- A merged or closed pull request on the branch is no longer taken for the flight's own: `kukulu_run_finish` opens a new draft and `kukulu_pr_finalize` refuses (C-10).
- A committed `METRICS.json`'s `tree.commits` counts the commit that carries it; `kukulu_status` reports `commits` (C-06).
- A request the runner refused, recorded with no tokens, is no longer counted as a request (C-02).
- A clean-room flight's metrics no longer count a re-blocked agent's requests twice; `usage.superseded` says how many records a later stop replaced (C-01).
- A sandboxed flight started with `node scripts/sandbox.mjs run` has its genesis as entry 1 and passes its first gate (S-01).
- Under `container+proxy` the proxy and the log socket append nothing, and let nothing out, until the genesis exists (S-02).
- The sandbox passes credentials to the engine by name, so no value is on its command line (S-03).
- A usage record's `round` is its stage's round; a review that requested changes no longer carries the next round's number (R-04).
- In general mode the summarizer's usage and the controller's last stops are recorded after the flight is archived (R-01).
- The `kukulu_next` call that follows the summarizer closes the archived flight's summarize span and rewrites its `METRICS.json`, so the committed file includes the summarizer; an archive already on the base branch is never rewritten (R-02).
- `node scripts/sandbox.mjs stop --remove-home` returns 1 and names the volume when the engine did not remove it; a volume that does not exist is still not an error (S-04).
- `kukulu_run_resume` lifts a plan-stage halt in a repository with no `docs/kukulu.json` yet, whatever its branches are called (U-04).
- A 0.9.0 attestation bundle is kept as a test fixture and verifies unchanged on 0.9.1.

## [0.9.0] — 2026-11-14

### Added

- `scripts/runner-probe.mjs` sends one request to a runner (`--models` or `--warm <id>`) and prints one JSON line, without ever printing the runner's token (A-01).
- Runner keys `activate`, `activateTimeoutMs`, `servedAs` and `tokenEnv` in the global file, and the served id in `kukulu_config_show` and the routing table (A-02).
- `kukulu_next` warms a stage's runner before the stage starts, records the wait in the timeline, the result and `kukulu_status`'s `activateSeconds`, and `go-flight` prints how long the runner took to be ready (A-03).
- A runner that does not serve the stage's model halts the flight before the stage, naming what it does serve; `kukulu_run_resume` clears it (A-03, A-04).
- In clean-room mode the stage's start entry records the model asked for, the model the runner reports and the wait (A-03, patent pending); a `runner-drift` feedback entry when the two differ or a role's served id changes mid-flight (A-03, A-04).
- The usage record: one schema for every harness, validated by `validateUsageRecord` in `mcp/metrics.mjs`, filled by one adapter per harness (Claude Code's is the one shipped) (B-01).
- Every flight records token use per role, in general mode to `.kukulu/metrics/usage.jsonl` (excluded per clone, never committed) and in clean-room mode to the signed chain, whose `usage` entry carries the full record (B-02, B-04).
- The controller session's usage is recorded on every `Stop` (B-03).
- A clean-room flight's metrics read usage only from the signed chain and record `usage.source` and `chainHead` (B-05).
- `kukulu_metrics` returns the flight's metrics object (outcome, wall time, rounds, per-role token use and model wait time, tasks, friction, tree), computed now and read-only; a role with no record is reported as missing, never zero (C-01).
- `.kukulu/metrics/counters.json` and `kukulu_status.counters`: verify runs, verify failures, reopened tasks, guard re-blocks (the implement guard's lock keeps a cumulative `total`) and activation failures (C-02).
- `docs/METRICS.json`, written when a flight ends or halts, committed by `kukulu_pr_finalize` as `chore: flight metrics` before it pushes, and `policies.metrics` to turn it off (C-03).
- The flight records the harness's name and version from the MCP `initialize` request, in `state.harness` and `kukulu_status.harness` (C-04).
- `scripts/compare-flights.mjs` prints two flights' metrics side by side in five sections, or as JSON, and with `--trees` the size and the similarity of the two result trees (D-01).
- `docs/local-runners.md`: running a fully local flight on one inference host, resident or swapping (E-01).
- The `spark` profile with `activate: "warm"` in `templates/kukulu.config.example.json`, and `templates/runners/llama-swap.example.yaml` (E-02).
- The model family `laguna` (Laguna and Poolside model strings) (E-03).
- A role's `cost` is estimated at Anthropic list prices from its token counts when the harness reports none, as current Claude Code transcripts never do; `roles.<role>.costSource` says which (`reported`, `rates`, `mixed`), the controller is priced too, and `totals.cost` sums the flight. The rates are `RATES` in `mcp/metrics.mjs`, dated by `RATES_AS_OF` (B-01, owner decision 2026-11-14).

### Changed

- `hooks/hooks.json` registers the logger on `Stop` as well, and in general mode it now writes usage. No hook script is added (B-03).
- The four runner keys are new and optional (A-02).
- `kukulu_next` can take as long as a model load when a runner has `activate: "warm"`, and it can return a `halt` for a runner that does not answer (A-03).
- New files: `docs/METRICS.json` (committed) and `.kukulu/metrics/` (excluded per clone, never committed) (C-03, B-02).
- A runner's `activateTimeoutMs` at or above the plugin's MCP tool-call limit is refused when the config loads (A-02).

### Breaking changes

- A clean-room flight started on 0.8.x cannot continue on 0.9.0. The gate pins `hooks/hooks.json` and the logger, and both changed when the logger was registered on `Stop`, so gate check 3 halts the flight. Finish an in-progress clean-room flight on 0.8.1 before upgrading, or start it again on 0.9.0. General-mode flights are not affected (B-03, gate check 3).

## [0.8.1] — 2026-11-13

### Added

- A `cargo test` targeted command with `{filter}` before `--` is refused when the config loads (project-g F-05, F-13, F-04).
- The reviewer halts the flight with `owner action needed: …` when the only open item is blocked on the owner (project-g F-07, F-03).
- Similarity pairs may carry `group`, one negative and one positive per group, in `kukulu_similarity`, `SIMILARITY.md` and `scripts/compare-bundles.mjs` (project-g F-10, E-01).
- `policies` in the global file and in each profile, layered under the project file, with `policySources` in `kukulu_config_show` (project-g F-19, D-02).
- `kukulu_plan_commit` refuses a flight slug an archive already uses (project-g F-10, C-03).
- The plugin sets its own MCP tool-call timeout of 24 hours in `.mcp.json`, so a long verify or mutate call is no longer cut off at Claude Code's 30-minute idle limit (project-g F-08, F-12, F-14, B-01).
- A `verify`, `extraVerify`, `parallel.setup` or `mutation.targeted` timeout at or above the plugin's MCP limit is refused when the config loads, and `kukulu_status` reports `mcpTimeoutMs` (B-02).

### Fixed

- The guard no longer reads a `<<` in arithmetic, `${...}`, `$[...]`, an array-subscript assignment, a compound array assignment, a backtick span, a `[[ ... ]]` conditional, an extglob group or a comment as a heredoc (a `[[` only in command position, a `!(` in command position under both readings), removes quotes from the whole delimiter word, and treats an abbreviated `sed --in-place` as in place; the sed empty-suffix and `-l` rules and the digits-only rule now have fixtures (A-01, A-02).
- `kukulu_task_next` returns the task's own log as `taskLog`, so an unblock reason reaches the implementer (project-g F-02, F-02).
- `kukulu_next` supplies the `Agent` call's `description`, which go-flight passes on, so the first stage spawn no longer fails validation (project-g F-21, F-01).
- The verifier no longer reports an alias-resolved model as a routing mismatch (project-g F-20, E-02).
- After a flight is archived, `kukulu_next` no longer writes a new clean-room genesis on the finished branch, so `git checkout <base>` needs no stash (project-g F-16, F-17, C-01).
- A heredoc body is data unless a shell reads it, so prior-art paths in a heredoc no longer refuse the call, and an apostrophe in a body no longer hides the commands after it (project-g F-11, A-02); a body piped into a shell (`cat <<EOF | bash`, also when the `|` ends the line, a backslash-newline precedes it, or the shell is grouped as `(bash)` or `{ bash; }`) is still judged as commands, and a command whose first reading skipped a `<<` is read a second time with every `<<` an operator, denied when either reading denies; in the second reading the body of an operator the first reading skipped is judged as commands (R8-01); a heredoc body or substitution is judged in the directory its owning segment runs in, after an earlier `cd`, and a shell-read body's own `cd` no longer leaks (R8-02); a body is shell-read when any later stage after a pipe runs a shell, at any grouping depth (R8-03); every line of a data body is judged for writes to protected paths, each line alone in a body-local directory, and a command nested more than four levels deep is denied instead of allowed (R9-01). A `cd` inside a substitution or a shell's `-c` string no longer moves the later segments (`eval`'s still does), a heredoc inside a substitution is owned by the segment inside it and judged where the substitution is, and a private-use marker character in a command no longer shifts which segment owns a body or substitution (A-02, principle 1, R9-02); the depth denial now counts on a data-body line too, and a Bash command holding U+E001 or U+E002 is refused instead of having them dropped (R10-01).
- The guard judges `sed` as a write only in place, so a read-only `sed -n` of a protected file is allowed (project-g F-01, F-03, F-04, F-06, F-09, F-11, F-15).

### Changed

- `policies.finalize` defaults to `"ready"`: finalize marks the PR ready and enables auto-merge only when `"auto"` is set (project-g F-19, D-01).
- `kukulu_release` reads the merged flight from `origin/<base>`, needs no checkout and reports `fastForward` and `localState`; a stale local base no longer hides behind "no numbered entry" (project-g F-16, F-17, F-18, C-02).
- sed's `w` command is listed under the `indirect` known gap (A-01).

## [0.8.0] — 2026-10-27

### Added

- Runners in the global config (`runners`), and each role's runner, endpoint and locality in `kukulu_config_show` and the routing table (G-01, A-01).
- Clean-room policy keys `runners.allow`, `runners.locality` and `roles.distinct` (G-01, G-03).
- Clean-room gate check 8, `routing`, and each role's model, runner, identity and family in the genesis entry (G-01, G-02, G-03).
- `scripts/model-identity.mjs`, which hashes a model's weight files into one reproducible digest for a runner's `identities` (G-02, A-03).
- Positive-control mode in the clean-room policy and the guard: `mode` and `control.priorArt` (G-04, B-01).
- The offline verifier reports a passing control bundle as `CONTROL (positive)` and exits 3, never as a pass; `--expect clean-room|control-positive` names the mode a bundle must have, and the genesis and manifest record `mode` (G-04, B-01).
- A verified control bundle can be the positive similarity pair by reference: `cleanroom.similarity` pairs gain `control`, which `kukulu_similarity` verifies and records in `similarity.json` (G-04, B-02).
- `scripts/publish-bundle.mjs`, which writes a publishable copy of a verified bundle with `SHA256SUMS` and `VERIFY.txt` and re-checks one, and `docs/publishing.md` (G-05, B-03).
- Clean-room policy keys `enforcement`, `sandbox.image`, `sandbox.mounts`, `sandbox.egress` and `deny.packages`, the log kinds `egress`, `stage` and `usage`, and `templates/cleanroom.local-only.example.json` (G-06, G-08).
- `mcp/relay.mjs` and the controller socket: a server started with `KUKULU_CONTROLLER_SOCKET` relays its stdio to `scripts/sandbox.mjs`, which runs the real server per connection; `kukulu_status` reports `sandbox` (G-06, C-02).
- The log socket: with `KUKULU_LOG_SOCKET` set, the clean-room hooks send every entry to `scripts/sandbox.mjs`, which appends it with `data.source: "box"`, and fail closed when the socket is unreachable; `docs/sandbox.md` describes the sockets (G-06, C-02).
- The egress proxy: a `CONNECT`-only proxy on `proxy.sock` that allows the roles' runner endpoints, `sandbox.egress` and `allow.urls` hosts (the last two until lockdown), logs every decision as an `egress` entry, and a loopback bridge in `scripts/sandbox-entry.mjs` (G-06, C-03).
- `scripts/sandbox.mjs doctor`, the exact container argument list (`containerArgs`), the plan it is built from, and `templates/sandbox/Containerfile` (G-06, C-01).
- `scripts/sandbox.mjs run` and `stop`: the three listeners and the container in the foreground, with every refusal before anything starts (G-06, C-01).
- Clean-room gate check 9, `boundary`: under `enforcement` `container+proxy` genesis records the container's image, network and mounts, and every gate proves the server is behind the sandbox, the container is as recorded and every allowed `egress` entry names a host the policy allows (G-06, C-01, C-03).
- Commands inside the boundary: behind the sandbox every verify, extraVerify, build and mutate command runs through `<engine> exec` with an inner `timeout`, every git call the server makes ignores the repository's hooks, and a stream run start refuses (G-06, C-04).
- The enforcement level in the attestation manifest, verifier check 11 (`enforcement`), `--require-enforcement <level>` and per-level known limits: twelve `{ id, text, levels }` entries, ten of them for `hook` and five for `container+proxy` (G-07, C-06 ⚠️ NEW MATTER).
- Signing under the boundary: behind the sandbox `kukulu_run_start` refuses `policies.signing: "required"` and records `off (sandbox: …)` under `auto`, finalize does not wait for signatures, and the verifier reports trailed unsigned commits under `container+proxy` as one note (G-06, C-05).
- Lockfile parsers for `Cargo.lock`, `package-lock.json`, `npm-shrinkwrap.json`, `uv.lock`, `poetry.lock` and `requirements*.txt`, gate check 10 (`packages`) against `deny.packages`, and the manifest's `packages` list (G-08, C-07).
- The clean-room guard denies `cargo add`, `npm install|i|add`, `pip install` and `uv add` of a package named in `deny.packages` (G-08, C-07).
- Stage timing: `kukulu_next` records when each stage starts and ends in `state.timeline` (every mode) and as `stage` entries in the chain (clean-room mode), committed as `chore: stage <stage>`, and `kukulu_status` reports `timeline` and `stageSeconds` (G-10, D-01).
- Token use per role: on `SubagentStop` in clean-room mode the logger reads the subagent's transcript and appends a `usage` entry with per-model token sums, first and last timestamps and cost (G-10, D-02).
- The manifest's `roles` carry `reported` models and `usage` sums, and the verifier's check 12 (`roles`) recounts them from the `usage` entries and notes a reported model that routing did not declare (G-02, G-10).
- `scripts/compare-bundles.mjs`, which compares two attestation bundles side by side and, with `--trees`, scores their result trees against each other (G-09, D-03).
- `kukulu_release`, which tags the newest archived flight's merged pull request, pushes the tag and creates a GitHub release from the CHANGELOG entry, as a draft unless asked to publish (E-01, the 2026-10-20 notes' open question 2).
- Base health before planning: after an archived flight, `kukulu_next` scans the tracked tree with the archived constraints and tells the planner which ones the base fails (E-02).

### Changed

- `kukulu_next` is no longer read-only: it records the stage timeline, committing `.kukulu/state.json` (and, in clean-room mode, the log) as `chore: stage <stage>` on whatever branch the server is on, and a flight's last call leaves one local `chore: stage end` commit (G-10, D-01).
- A clean-room flight started on 0.7.x cannot continue on 0.8.0: `hooks/hooks.json` and the hook scripts changed, and gate check 3 pins them (SPEC section 1).
- `rsync --remove-sent-files` and `pax` get the rules of their siblings, `--remove-source-files` and `tar` (the 0.7.2 known-gap candidates, C-08).

### Fixed

- `classifyChanges` reads the diff without rename detection, so a rename never pairs records wrongly; `kukulu_mutate` names both sides of a renamed residue and puts a staged new side back by unstaging and removing it (0.7.2 REVIEW note).
- The sandbox mounts its runtime directory read-only, and gate check 9 and genesis accept only the exact mount list: the project and the home volume writable, `/run/kukulu` read-only with the hooks directory's parent as its source, no extra mount, no bind-mounted home, no same-path mount with a different source (REVIEW F-01, C-01).
- The constraint scan of `kukulu_verify` never reads through a symlink, or a symlinked directory, that leaves the project: the path is listed under the rule's `skipped` instead (REVIEW F-02, C-04).
- Behind the sandbox, `kukulu_similarity` and `kukulu_attest` check a bundle with the plugin's own `scripts/verify-attestation.mjs`, never a `verify.mjs` from the project tree (REVIEW F-03, C-04).
- The offline verifier prints `CONTROL (positive)` for a passing control bundle with or without `--expect control-positive`; only the exit status differs (REVIEW F-08, B-01).
- The clean-room guard checks `deny.paths`, the signing key, the protected paths and `control.priorArt` in their real form as well as their literal one, so a project reached through a symlink (macOS `/var` and `/tmp`) neither lets a link to a denied or protected file through nor denies a control flight its own prior art.
- Gate check 10 recognizes a pre-release crate directory in the sandbox's cargo cache (`flate2-1.0.0-rc.1` is `flate2`), and `docs/mcp-tools.md` no longer calls `kukulu_next` read-only (REVIEW F-05, C-07).

## [0.7.2] — 2026-10-26

### Changed

- `kukulu_config_show` reports the resolved `archive` policy.
- `kukulu_mutate`'s `filter` also accepts a list of up to 10 test paths (project-e F-01).
- `kukulu_pr_finalize` takes its breaking verdict from `CHANGELOG.md`'s newest entry when there is one, and `breaking` is optional then (0.7.1 SUMMARY's Breaking call).
- `policies.archive` now defaults to `true`; set it to `false` to keep a finished flight in place (owner decision).
- The merge commit's subject is the PR's title and number (a beta user's request).
- The draft PR is titled `<flight>: <spec title>` (new optional key `prTitle` overrides it) instead of `Build: <branch>` (a beta user's request).
- `kukulu_pr_finalize` waits for signatures only under `required`, or `auto` with signing configured; `kukulu_run_start` returns a `signingNote` and every stage prompt carries it (owner decision; project-e F-06 to F-08, project-f F-01).
- rsync's deleting options (`--delete`, `--del`, `--delete-*`) now deny a destination that equals or contains a protected path, and `--remove-source-files` denies a protected source (0.7.1 known-gap candidate).
- `bsdtar` and `gtar` now get every guard decision `tar` gets (0.7.1 known-gap candidate).

### Fixed

- `kukulu_mutate` says whether each restored file differed in mode, content or by deletion (`restoredChanges`; project-f F-02).
- `kukulu_status`'s `prChecks` works on a gh without `pr checks --json` (gh 2.45.0) through the REST API (kukulu F-01; project-e F-02, F-04, F-05).
- A round cap changed through `kukulu_flight_options` is recorded in PLAN.md's Decisions, so the plan no longer claims the default (0.7.1 SUMMARY note).
- Under `policies.signing: "required"`, `kukulu_next` reports a broken signer before the plan stage instead of after the planner's work (project-e F-03).
- The local `commit.gpgsign false` an `auto` fallback writes is lifted at the next `kukulu_run_start`, so a recovered signing agent signs again and the next flight no longer runs unsigned without warning (project-f F-01, F-03; project-e F-06 to F-08).
- A commit whose signer printed its own error (an SSH agent without the key) is now recognized as a signing failure, so `auto` falls back instead of failing the commit (project-e F-03).
- The recursive rsync denial now names the protected path it reaches, not the destination (0.7.1 REVIEW note).

## [0.7.1] — 2026-10-20

### Changed

- `rsync` into a protected path, a recursive `rsync` into a directory that contains one, an `rsync` remote operand (under `deny.network`), a `tar` extraction into a directory that equals, contains or lies under a protected path (the repository root included), and `tar c|r|u` onto a protected archive path are now denied.
- `git add docs/*`, `git add docs/cleanroom.json` and the other index-only git forms (`add`, `commit`, `diff`, `status`, `log`, `show`, `blame`, `ls-files`, `grep`) are now allowed; `git diff --output=<protected path>` is still denied.

### Fixed

- `docs/cleanroom.md` now says that a bundle's `SUMMARY.md` is the summary as attested, and that the Attestation section added afterwards, which cites the manifest's SHA-256, lives only in the repository's copy (0.7.0 SUMMARY spec issue on E-03 and F-05).
- Every description of `maxRoundsHard` now says what `kukulu_review_submit` does: a review numbered above it that requests changes halts the flight, and an approving review ends it. The caps worked as designed; the words were wrong (kukulu F-04 and F-05, and the 0.7.0 REVIEW note that the hard cap passed at round 11 with no halt).
- `kukulu_run_start` on an existing build branch and a serial `kukulu_task_next` merge new local base-branch commits into the build branch (new optional key `policies.syncBase`, default `true`; `false` keeps the old behavior). A conflict refuses without leaving a merge behind (kukulu F-03).
- `kukulu_task_done`, `kukulu_task_block`, `kukulu_task_reopen` and `kukulu_run_halt` refuse text that would break an active constraint covering `docs/PROGRESS.md`, before anything is written, instead of letting the log commit break the tree (kukulu F-02).
- `kukulu_plan_commit` with `renumber: true` now also rewrites the renumbered ids inside CLAUDE.md's `## Flight <slug> notes` section, and only there; a missing section or flight slug is reported in `notes` (kukulu F-01).
- Gate check 3 now pins `mcp/cleanroom.mjs`: genesis records its hash as `cleanroomHash`, the manifest carries `plugin.cleanroomHash`, and the verifier compares it with genesis. A flight started on 0.7.0 passes with `unpinned` in its gate entry (0.7.0 REVIEW spec issue "D-08 check 3 does not pin `mcp/cleanroom.mjs`").
- The denial for `install -S` landing a source on a protected path under its BSD-only reading named `null` as its directory; it now names the directory it was given (0.7.0 REVIEW Notes).
- The guard judges a bare read-family operand by the word clause like the same operand written `./x`: `cat zlib.txt` is now denied like `cat ./zlib.txt` (0.7.0 REVIEW spec issue).
- The review-build skill now says when a guard finding becomes a fix task (a regression against the merge base, a protected-path write or denied read with a spelling already named, or a missing command word) and sends every other unmodelled spelling to `Known-gap candidates`; the summarize skill carries them into SUMMARY.md. This addresses the root cause of kukulu F-04 and F-05, the eleven review rounds of 0.7.0.
- The known-limits list is now one list of eight in the code, the docs and the bundle manifest, and it names shell expansion and option parsing; this closes the 0.7.0 review spec issues "D-03 option parsing is best-effort" and "known gaps omit shell expansion".

## [0.7.0] — 2026-10-20

### Summary

Ends the compatibility period for the pre-0.6.0 names, closes the friction logged against 0.6.x, and adds clean-room mode: an opt-in policy that checks and records every tool call, scores the result against prior art, and ships a signed bundle that anyone with Node can verify offline.

### Added

- Clean-room mode, on when `docs/cleanroom.json` exists (a `cleanroom` object in `docs/kukulu.json` moves the path; `templates/cleanroom.example.json` is a starting policy). `mcp/cleanroom.mjs` holds the pure functions: the policy loader, the SHA-256 hash chain, Ed25519 keys and signed checkpoints, the Bash splitter and path canonicalizer, the guard's rules, the lexical scorer and the coverage-gap definitions. `scripts/cleanroom-guard.mjs` (a `PreToolUse` hook, with a `--self-test`) denies a call the policy forbids; `scripts/cleanroom-log.mjs` (`PostToolUse` and `UserPromptSubmit`) appends every allowed call and every prompt to `.kukulu/cleanroom/log.jsonl`. Both are inert without a policy and are registered in `hooks/hooks.json`.
- Genesis and sticky mode: the first `kukulu_next` in a clean-room project writes the genesis entry and pins the policy and hook hashes; changing the policy, the hooks or the mode afterwards is a gate failure. Every bookkeeping tool appends a signed checkpoint and commits the log with its own files. The key is created by `kukulu_run_start` at `cleanroom.signingKey` (or `KUKULU_CLEANROOM_KEY`).
- The gate: before a stage starts, seven checks (mode, policy, guard, self-test, lockdown, chain, liveness) prove the machinery is the one the flight began with. A failing gate writes its own entry and halts. `kukulu_next` reports it as `gate`, and `kukulu_status` reports `cleanroom`.
- Every commit the server makes in clean-room mode ends with `Kukulu-Stage` and `Kukulu-Task` trailers, added by the commit helper and not by a git hook.
- `kukulu_cleanroom_record` and `human` chain entries: every prompt typed in a clean-room project, every operator record (an instruction, an intervention or a verdict on a denial), and `kukulu_flight_options`, `kukulu_run_resume` and a re-signing `kukulu_pr_finalize`.
- `kukulu_similarity` and the `cleanroom.similarity` key: a lexical contamination score against user-supplied control pairs, in nine languages, written to `docs/SIMILARITY.md`, with every byte read hashed into the chain.
- `kukulu_attest`, `scripts/verify-attestation.mjs` and the `cleanroom.idleGapHours` key: a signed bundle in `docs/attestation/` with a copy of the verifier inside it. The verifier runs ten checks with only `node:` modules, recomputes the denial counts and the coverage gaps from the log, and reads pre-0.6.0 tool logs with `--legacy-log`. `kukulu_flight_archive` moves the bundle with the rest of the flight.
- `kukulu_run_resume({ reason })` clears a halt that is not a round-cap halt with a `chore: run resumed` commit, so no operator edits `.kukulu/state.json` by hand.
- `kukulu_status` reports the pull request's CI checks as `prChecks`, and the review-build skill reads them from round 2 on.
- `kukulu_mutate` runs the active constraints over the mutated tree and reports them as `constraints`.
- The `review.mutationFixRounds` key, and a `source` on every review fix task.
- `kukulu_plan_commit` returns `notes`.
- `scripts/check-names.mjs` reads the gitignored `docs/feedback/.private-names` and fails on any listed project name in a file outside `docs/feedback/` and `test/fixtures/`, citing the entry's number and never the name.
- The kukulu.tech landing page in `site/`, with the hosted `marketplace.json` that `claude plugin marketplace add https://kukulu.tech/marketplace.json` reads.
- `scripts/check-site.mjs`, `scripts/check-site-browser.mjs` and `scripts/serve-site.mjs`, with the `check:site`, `check:site:browser` and `site:serve` npm scripts.
- A `site` CI workflow that runs the static and browser checks.
- Two test suites, `cleanroom` and `attest`, making thirteen.

### Changed

- `kukulu_flight_archive` also moves `docs/SIMILARITY.md`, the clean-room log and `docs/attestation/` into the flight's directory.
- The global config path is read on every call and never cached (Appendix A item 4).
- The archive tests compute the hashes of an archived flight at test start instead of pinning them, so a redaction in an archive does not break a test (Appendix A item 7).
- The `merge: "unavailable: …"` message of `kukulu_pr_finalize` ends with how to stop asking: set `policies.finalize` to `"ready"` (Appendix A item 8).
- The summarize skill calls `kukulu_attest` after `kukulu_similarity` and before `kukulu_flight_archive`, and the summary gains `## Attestation`.
- `docs/writing-specs.md` replaces its commit-msg hook advice with a "Clean-room flights" section.
- Halts are documented around `kukulu_run_resume`, and go-flight maps "resume: …" to it.

### Fixed

- Every heading the server writes into `docs/PROGRESS.md` and `docs/PLAN.md` is followed by a blank line (kukulu-tech F-01).
- `**Depends on:**` is matched only at the start of a line, so the literal inside a task's prose is not a dependency (kukulu-tech F-02).
- The review reads the pull request's CI checks, and a failing check is a finding (kukulu-tech F-03 and F-04).
- `kukulu_mutate` no longer skips the constraint scan: a rule with hits counts as a kill (kukulu-tech F-05).
- A halt that is not a round-cap halt is cleared by `kukulu_run_resume`, not a hand edit of `state.json` (kukulu-tech F-07, Appendix A item 2).
- `kukulu_plan_commit` refuses a plan committed on a branch that is neither `baseBranch` nor a `branchPrefix` branch, and `kukulu_run_start`'s foreign-branch refusal names both ways out (Appendix A item 1).
- A mutation-only review loop converges: `kukulu_review_submit` refuses a `mutation` fix task once the round is past `review.mutationFixRounds` (Appendix A item 3).
- The pull-feedback skill never commits the file it writes, and no longer links an untracked README (Appendix A item 5).
- The documentation link and orphan checks read `git ls-files`, so a gitignored file can no longer make a broken link pass (Appendix A item 6).
- The plan-build skill derives the flight slug from the spec's title without a trailing `specification` or `spec`, and `kukulu_plan_commit` notes a configured slug that still ends in one (Appendix A item 9).

### Breaking changes

- `kukulu_review_submit` requires a `source` (`review`, `mutation` or `blocked`) on every fix task.
- `kukulu_plan_commit` refuses a plan committed on a branch that is neither `baseBranch` nor a `branchPrefix*` branch.
- The `FOUNDRY_*` environment variables and the `foundry/` global config directory are no longer read; use `KUKULU_*` and `kukulu/config.json`.
- `kukulu_migrate` is removed, and a project on the pre-0.6.0 Foundry layout is refused. Migrate by hand: move `.foundry/state.json` and `.foundry/feedback.jsonl` to `.kukulu/`, `docs/foundry.json` to `docs/kukulu.json`, and the `.foundry/` lines of `.gitignore` to `.kukulu/`, then commit.
- The docs and skills no longer describe the old names or layout, except that archives of flights from before 0.6.0 keep `foundry.json`.
- The `deprecations` field is gone from `kukulu_status` and `kukulu_next`.

## [0.6.1] — 2026-10-16

Documentation only. No code or behavior change.

- Joined hard-wrapped lines in the README, `docs/`, `CONTRIBUTING.md`, the agents and the skills so the Markdown renders and diffs cleanly.
- Reworded the user-facing docs in plainer language and removed internal feedback IDs from prose.
- Corrected the README: go-flight takes several options, four conditions halt a flight, and the suite has about 2,200 assertions.
- Updated the wrapping rule in `CONTRIBUTING.md`.

## [0.6.0] — 2026-10-15

### Summary

Foundry is renamed Kūkulu, and the repository moved from `ericmann/foundry` to `DisplaceTech/kukulu`.

### Breaking changes

Plugin, marketplace and repository:

| Old | New |
|---|---|
| plugin id `foundry` | `kukulu` |
| marketplace `ericmann` | `displacetech` |
| `claude plugin install foundry@ericmann` | `claude plugin install kukulu@displacetech` |
| `claude plugin marketplace add ericmann/foundry` | `claude plugin marketplace add DisplaceTech/kukulu` |
| `https://github.com/ericmann/foundry` | `https://github.com/DisplaceTech/kukulu` |
| npm package `foundry-claude-plugin` | `kukulu-claude-plugin` |

Commands, agents and MCP:

| Old | New |
|---|---|
| `/foundry:go-flight`, `/foundry:plan-build`, `/foundry:implement`, `/foundry:review-build`, `/foundry:summarize`, `/foundry:pull-feedback` | `/kukulu:go-flight`, `/kukulu:plan-build`, `/kukulu:implement`, `/kukulu:review-build`, `/kukulu:summarize`, `/kukulu:pull-feedback` |
| plugin agents `foundry:planner`, `foundry:implementer`, `foundry:reviewer`, `foundry:summarizer` | `kukulu:planner`, `kukulu:implementer`, `kukulu:reviewer`, `kukulu:summarizer` |
| generated agents `.claude/agents/foundry-<role>.md` | `.claude/agents/kukulu-<role>.md` |
| MCP server `foundry` | `kukulu` |
| MCP tools `foundry_<name>` (all 21) | `kukulu_<name>` |
| allow rule `mcp__plugin_foundry_foundry` | `mcp__plugin_kukulu_kukulu` |
| restart line `FOUNDRY: RESTART REQUIRED` | `KUKULU: RESTART REQUIRED` |

Environment variables, paths and files:

| Old | New |
|---|---|
| `FOUNDRY_PROJECT_DIR`, `FOUNDRY_CONFIG`, `FOUNDRY_PROFILE`, `FOUNDRY_GUARD_CAP` | `KUKULU_PROJECT_DIR`, `KUKULU_CONFIG`, `KUKULU_PROFILE`, `KUKULU_GUARD_CAP` |
| `FOUNDRY_TEST_TIMEOUT_MS` (tests only) | `KUKULU_TEST_TIMEOUT_MS` |
| `.foundry/` (`state.json`, `feedback.jsonl`, `implement.lock`, `mutation.json`, `worktrees/`) | `.kukulu/` |
| `docs/foundry.json` | `docs/kukulu.json` |
| `~/.config/foundry/config.json`, `$XDG_CONFIG_HOME/foundry/config.json` | `~/.config/kukulu/config.json`, `$XDG_CONFIG_HOME/kukulu/config.json` |
| `templates/foundry.config.example.json` | `templates/kukulu.config.example.json` |

The plugin id is the slash-command and agent namespace, so the old `/foundry:*` commands, the `foundry_*` tools and the `foundry:*` agents stop resolving when `foundry` is uninstalled. They cannot be aliased.

### Migration

1. Install the new plugin and remove the old one:

   ```bash
   claude plugin marketplace add DisplaceTech/kukulu
   claude plugin install kukulu@displacetech
   claude plugin uninstall foundry@ericmann
   ```

2. In each project that has `.foundry/` or `docs/foundry.json`, run `/kukulu:go-flight migrate`. It calls `kukulu_migrate`, which moves the state, feedback and config files, rewrites the `.gitignore` lines, deletes the generated `foundry-<role>` agents, adds the new allow rule, and commits `chore: migrate .foundry layout to .kukulu`. It refuses unless the tree is clean and no run, mutation or stream worktree is in progress, and it restores every path if the commit fails.
3. Rename `FOUNDRY_*` variables in your shell and `.mcp.json` overrides to `KUKULU_*`, and move the global routing config to `~/.config/kukulu/config.json`.
4. Remove the old `mcp__plugin_foundry_foundry` entry from `.claude/settings.local.json`; `kukulu_migrate` leaves it in place.

Compatibility shims, removed in 0.7.0:

- A project that has `.foundry/` or `docs/foundry.json` and none of `.kukulu/` or `docs/kukulu.json` is read and written in place under the old names. A project that has both is refused by every tool.
- A non-empty `FOUNDRY_PROJECT_DIR`, `FOUNDRY_CONFIG`, `FOUNDRY_PROFILE` or `FOUNDRY_GUARD_CAP` is used when its `KUKULU_*` counterpart is unset or empty. The global routing config is read from the `foundry/` directory when `kukulu/config.json` does not exist.
- The Stop and SubagentStop guard still recognizes the agents `foundry-implementer` and `foundry:implementer` and the tool `foundry_run_start` in transcripts.
- Each of the server's shims (layout, environment variables, global config) adds a line to the `deprecations` array returned by `kukulu_status` and `kukulu_next`, and `/kukulu:go-flight` prints it; the guard hook reports nothing. A `KUKULU_*` value always wins over its `FOUNDRY_*` counterpart.
- An old-layout project whose next stage is `plan` halts with an instruction to run `/kukulu:go-flight migrate`, because planning would create `docs/kukulu.json` beside `.foundry/`.

### Compatibility

Archives, logs and feedback produced by earlier versions remain readable and are not modified. A flight archived as `docs/flights/<slug>/foundry.json` is still read by `kukulu_pr_finalize`, and `/kukulu:pull-feedback` reads `.foundry/feedback.jsonl` as well as `.kukulu/feedback.jsonl`. The record formats (`state.json`, `feedback.jsonl`) did not change and contain no product name. The test suite pins the SHA-256 of every file in `docs/flights/v0-5-0/` and loads that archive on the old layout. Git tags, commits and past changelog entries are unchanged.

### Licensing

Copyright in this project was assigned by Eric Mann to Displace Technologies LLC, effective October 15, 2026. Releases from 0.6.0 onward are published by Displace Technologies LLC under the Apache License 2.0. Licenses granted with earlier releases are unaffected.

### Other changes

- New tool `kukulu_migrate` (22 tools in total).
- `kukulu_status` and `kukulu_next` return a `deprecations` array.
- The secret-scan workflow runs the pinned gitleaks 8.28.0 binary, verified against the release checksum, instead of `gitleaks-action`, which requires a license key in an organization-owned repository.
- `scripts/check-names.mjs` runs in `npm run lint`: it fails on a macron letter outside the standalone name, on an ASCII spelling of the name in Markdown prose, and on an apostrophe where the ʻokina belongs.

## [0.5.0] — 2026-10-07

The end of a flight, finished: three new tools, new config keys, and the fixes
from the first flights on 0.4.0. **Breaking changes** are listed last.

The 0.4.0 flights were two project-c batches and two project-d
flights. Their friction is in
`docs/feedback/2026-10-07-project-c.md`
and
`docs/feedback/2026-10-07-project-d.md`,
and every item is mapped to what closed it in Appendix A of
[`docs/SPEC.md`](./docs/SPEC.md).

This is a minor version and not a patch: the server goes from eighteen tools
to twenty-one, `docs/foundry.json` gains keys (`flight`, `mutation.targeted`,
`policies.archive`, `policies.finalize`, `policies.mergeMethod`, and `from` on
constraints and commands), a flight now has an end-of-flight lifecycle
(archive, finalize, awaiting signing), and the default model for three roles
changes.

### Added

- **`foundry_plan_commit`** validates `PLAN.md`, `PROGRESS.md`, `foundry.json`
  and `CLAUDE.md` together, lists every problem at once (also as
  `structuredContent.problems`), and commits the plan; `renumber: true`
  rewrites a split task's temporary id (`P1-02a`) everywhere. The planner no
  longer runs `git commit` (project-d F-03, project-c F-07).
- **`foundry_flight_archive`** moves a summarized flight into
  `docs/flights/<slug>/`, keeps the live `SPEC.md`, and writes a fresh state,
  so the repository can run its next flight; `foundry_next` stays `done` until
  the spec is edited. `flight` names the flight and `policies.archive`
  (a ⚠️ ASSUMPTION, default `false`) makes the summarizer call it
  (project-c F-20, cleanflate F-12 and F-27).
- **`foundry_pr_finalize`** ends a flight. It checks that every commit is
  signed, from the commits and not from state (`%G?`: `N` and `B` are
  unsigned, `E` is signed). A signed flight's draft PR is marked ready and, unless
  `breaking`, set to auto-merge; an unsigned one stays a draft, records
  `awaitingSigning`, and `foundry_next` reports `done` until a human unlocks
  the signing agent and says so (`resign: true`, human-initiated only).
  `policies.finalize` and `policies.mergeMethod` shape it (operator request;
  project-d F-03).
- **`foundry_summary_commit` takes `content`** and writes `docs/SUMMARY.md`
  itself, and reports `archive` (project-c F-03, F-05, F-06, F-10, F-11,
  F-14, F-15, F-19, F-23; project-d F-02, F-06).
- **`from` on a constraint or a `verify`/`extraVerify` command** keeps it
  inactive until a named task starts, and it still self-tests its fixtures
  (project-d F-01, project-c F-21).
- **`mutation.targeted`** names filterable test commands; `foundry_mutate`
  takes `targeted` and `filter` and runs one instead of the whole suite
  (project-c F-12, F-17, F-22).
- **`foundry_mutate` names `failedCommands` and takes `confirmKill`**, which
  re-runs a kill on the unmutated tree and reports a test that fails anyway as
  `inconclusive` (project-c F-02).
- **`foundry_status` reports `artifacts`, `strayArtifacts` and
  `lastReviewCommit`** (project-c F-04, F-16).
- **`foundry_flight_options({ ..., resume: true })`** lifts a round-cap halt
  in one call; the halt message names it, with a correct ordinal
  (project-c F-13, F-18).

### Changed

- **Every commit the server makes goes through one helper** that cannot hang on
  a pinentry: no terminal prompt, a 30-second bound, and under
  `policies.signing: "auto"` one retry unsigned, recorded in `state.signing`
  and `state.signingOverride` (project-d F-03, F-05).
- **A tool whose commit fails leaves the tree as it found it.**
  `foundry_review_submit` in particular is now all-or-nothing and safe to call
  again (project-d F-04).
- **The reviewer prefers targeted mutants, confirms suspicious kills, and
  scopes rounds after the first** to the diff since the last review, with
  survivors outside it as advisory notes (project-c F-16).
- **The summarizer lifts `## Codebase notes`** into the summary, and the
  implementer keeps project lessons out of the feedback log (project-c
  F-08, F-09).
- **The planner edits one `## Flight <slug> notes` section** of an existing
  `CLAUDE.md` instead of re-capping the file, and quotes `foundry.json` with
  constraints listed by id (project-c F-01, F-20).
- **The plugin's own checks skip flight artifacts**, so this repository's
  `docs/SPEC.md` and `docs/PLAN.md` no longer fail `npm test` or
  `pre-commit run --all-files`.
- Documentation: the tool reference, README, operations (new "Running flight
  after flight" and "Signing" sections), architecture, writing-specs
  (rules that become true at a task, targeted test commands, provenance
  logging with a `commit-msg` hook; cleanflate F-01) and the templates.

### Fixed

- A planner commit, or any server commit, whose signing agent wants a pinentry
  no longer hangs the flight (project-d F-03).
- `foundry_review_submit` no longer leaves PLAN, PROGRESS and state half
  applied when its commit fails (project-d F-04).

### Breaking changes

- **The default planner, reviewer and summarizer are `opus`** (the implementer
  stays `sonnet`), where 0.4.0 used `fable`. `fable` is still a legal alias in
  any routing config. Operator request.
- **The summarizer no longer writes `docs/SUMMARY.md` itself.** It passes the
  text as `content` to `foundry_summary_commit`, and the skill forbids a
  `Write` or heredoc. A custom summarize prompt that wrote the file still works
  with a file on disk, but the shipped skill does not.
- **`policies.finalize` defaults to `"auto"`: a signed, non-breaking flight's
  pull request is now marked ready and set to auto-merge once CI is green.**
  Foundry still never merges synchronously (`gh pr merge` only ever runs with
  `--auto`). Set `policies.finalize` to `"ready"` or `"draft"`, or
  `policies.pr` to `"none"`, to keep the 0.4.0 behavior. Operator request.

## [0.4.0] — 2026-09-30

Parallel workstreams, the fixes from the first real flights on 0.3.2, and a
new license.

The 0.3.2 flights were three cleanflate flights: a build, then two
performance phases. Their thirty friction items are in
`docs/feedback/2026-09-30-cleanflate.md`
and triaged in [`docs/plans/v0.4.md`](./docs/plans/v0.4.md#addendum-the-cleanflate-flights-032-feedback).
They are listed under "From the cleanflate flights" below. **Breaking
changes** are listed last, after the license.

Parallel workstreams change how a flight flows, which is why this is a
minor version and not a patch: `go-flight` now spawns more than one stage
agent at once, `PLAN.md` gains a field, and `foundry_next` gains a shape.
The motivating flight ran 26 tasks on one implementer for about 68 minutes
though many had disjoint file sets (F-05 of
`docs/feedback/2026-09-23-project-b.md`).
A plan with no streams behaves exactly as it did in 0.3.2: every existing
suite passes unchanged.

### Added

- **Streams and waves.** A task may carry `**Stream:** <slug>` in `PLAN.md`
  and a `{stream: <slug>}` suffix on its `PROGRESS.md` line. A **wave** is a
  run of consecutive streamed tasks; any untagged task is a barrier. Within a
  wave, tasks of one stream run in order on one implementer and different
  streams run concurrently. `foundry_status` reports `waves`.
- **Partition validation that never halts.** A wave runs in parallel only if
  its partition is provably safe: `PLAN.md` and `PROGRESS.md` agree, every
  task lists concrete backticked `Files touched`, no two streams overlap (a
  trailing `/` is a directory), no task depends on another stream of the
  same wave, no task triggers an `exclusive` command, and there are at least
  two streams. Otherwise the wave runs serially and one `stream-partition`
  feedback entry says why.
- **`foundry_stream_finish`**: merges a finished
  stream's branch into the build branch (`--no-ff`) and removes its worktree
  and branch. A merge conflict is the one stream failure that halts:
  Foundry aborts the merge, keeps the stream, and records the paths and the
  manual steps.
- **Stream-scoped tools.** `foundry_run_start`, `foundry_task_next`,
  `foundry_task_done`, `foundry_task_block` and `foundry_verify` take
  `stream`. `foundry_run_start({ stream })` creates
  `.foundry/worktrees/<stream>` on `<build-branch>--<stream>` and runs
  `parallel.setup` in it. `PROGRESS.md`, `PLAN.md` and `state.json` live only
  in the main checkout, so merging a stream can never conflict on
  bookkeeping.
- **`foundry_next` hands out waves.** An implement result may carry
  `streams`, one entry per stream; `go-flight` spawns them all in a single
  message and waits for all before asking again. A stream that stopped early
  is simply handed out again.
- **`parallel.maxStreams`** (default 3; `1` turns parallelism off, silently),
  **`parallel.setup`** (commands run once in each new worktree — a fresh
  checkout has no installed dependencies) and **`exclusive: true`** on a
  command entry (wp-env and anything bound to a port or directory only ever
  runs from the main checkout, and its tasks stay out of waves).
- **`paused` at a wave boundary.** A serial implementer that has finished
  everything before a wave gets `{ done: true, paused: true, … }` from
  `foundry_task_next` and is told not to write a handoff; the lock is flagged
  so the guard lets it stop.
- **`foundry_status`'s `longestCommandTimeoutMs`**, because tool calls are
  handled one at a time (see below).

### Changed

- **"Exactly one stage at a time" is now "exactly one `foundry_next` result
  at a time."** A wave's streams count as one result.
- **The implement guard is stream-aware.** A stream's implementer is blocked
  only while its own stream has open tasks, and a stream that cannot be
  identified while a wave is in flight is allowed (the controller re-hands
  it out).
- **Verification is serialized, deliberately.** Every tool handler is
  synchronous, so the server handles one call at a time — which is what makes
  concurrent implementers safe with one `PROGRESS.md` and one `state.json`.
  Suites often share ports, containers or databases, and most of a stream's
  wall clock is model time. The consequence is that a stream's bookkeeping
  call can wait behind another stream's longest verify, so Claude Code's
  `MCP_TOOL_TIMEOUT` must exceed the longest command timeout plus headroom
  (documented in [`docs/operations.md`](./docs/operations.md#parallel-streams)).
- The `plan-build` skill teaches the planner when streams are safe and when
  not to use them; the `implement` skill gains a Stream mode section.
- **Review-fix tasks are serial.** The reviewer does not assign streams, so
  `R<N>-<nn>` tasks always run serially. A task the reviewer *unblocks* keeps
  its `{stream}` tag, so a fix round re-runs just that stream in its own
  worktree before the serial fix tasks.

### From the cleanflate flights

Added:

- **`foundry_task_reopen`** reopens a blocked or skipped task once its
  blocker is fixed, together with every task skipped because of it
  (transitively), and commits `PROGRESS.md` (F-03, F-18). Before this, one
  blocked download left 17 tasks skipped with no sanctioned way back.
- **`foundry_flight_options`** and go-flight arguments:
  `/foundry:go-flight max review rounds 6` sets `maxRounds` and
  `maxRoundsHard` in `docs/foundry.json` and commits them, so the
  controller never hand-edits the config (F-20). There are eighteen tools
  now.
- **`foundry_mutate` takes `timeoutMs`**, which caps every command's timeout
  for one call and never raises a configured one (F-06).
- **`foundry_summary_commit` reports the branch's PR** as `pr: { url,
  state, draft, base }`, with `expectedBase` when the PR targets the wrong
  branch. Otherwise `pr` is `"none"`, `"skipped: policy"` or
  `"unknown: <why>"` (F-25).
- **`foundry_run_finish` reports a whole-tree constraint scan** as
  `constraints: { ok, failing }` and in its ready line, without refusing the
  handoff (F-26).

Fixed:

- **A runaway command can no longer hang or crash the MCP server** (F-04,
  F-09, F-11, F-15, F-16). Every `verify`, `foundry_mutate` and
  `parallel.setup` command now runs under `mcp/run-command.mjs`, in its own
  process group:
  - a timeout kills the whole tree, so a test binary spinning under `make
    test` no longer survives as an orphan;
  - more than 64 MiB of output kills the command;
  - a leftover child still holding the pipes after the shell exits is
    killed after two seconds;
  - each tail is capped at 60 lines and 4000 characters.

  Results gain `outputLimitExceeded`, `orphansKilled` and `truncated`.
- **`foundry_mutate` cleans up after its commands** (F-10, F-14, F-17).
  Tracked files that were clean before the call are restored, new untracked
  files (proptest regression seeds, say) are removed, and both are reported
  as `restored` and `removed`.
- **A reviewer's `unblock` reopens the skipped dependents too**, reported as
  `reopenedDependents` (F-05).
- **Draft PRs target `baseBranch`.** `gh pr create` now always gets
  `--base`; before, a flight on `feature/perf` opened its PR against `main`
  (F-24).
- **Round numbering is consistent** (F-21): an approval returns the round
  `REVIEW.md` was stamped with, `done` counts reviews and fix rounds
  separately, and `foundry_status.reviewVerdictInFile` reads `**Verdict:**
  X`, a verdict under its own heading, and list items.
- **The constraint scan covers new, uncommitted files**, so a regression
  cannot slip past a verify run made before its commit (F-26). It still
  skips ignored files and files untracked before the run started.
- **No more "agent type not found" on a first flight** (F-22). Under
  fallback, `foundry_next` names the plugin agent outright.

Changed (skills):

- plan-build keeps `Depends on` narrow (F-19). It puts shared per-task
  protocols in `CLAUDE.md` under `## Task protocols`, where the implementer
  reads them (F-08), and routes long verification steps through
  `foundry_verify` with their own `timeoutMs` (F-28).
- The implementer commits with `git commit -F <file>`, so a project hook
  that scans whole Bash commands does not deny a message that merely
  mentions a forbidden word (F-07, F-29).
- The reviewer is told about `timeoutMs`, mutate's residue cleanup and the
  unblock cascade. The summarizer reports the PR.

Deferred, with a scoped plan in the triage: a flight identifier and an
archive command for multi-phase projects (F-12, F-27), background jobs for
very long verify steps (F-13, F-28), and spec guidance for provenance
logging (F-01).

### License

- Relicensed from MIT to Apache License 2.0. Releases 0.3.x and earlier
  remain available under MIT. A `NOTICE` file is added, and
  `package.json`, `.claude-plugin/plugin.json` and the marketplace entry
  carry `"license": "Apache-2.0"`. Contributions are accepted under Apache
  2.0 (inbound = outbound; see `CONTRIBUTING.md`).

### Breaking changes

These matter to anything that reads tool results or relies on the old
behavior. The skills shipped with this release are already updated.

- **`foundry_summary_commit` no longer returns `rounds`.** It was the
  fix-round count, which read as a review count. Use `reviews` and
  `fixRounds` instead.
- **`foundry_review_submit` with `APPROVED` returns `round: N`**, the number
  `REVIEW.md` is stamped with. It used to return the fix-round count, one
  less. The count is now `fixRounds`.
- **`foundry_next`'s `done` reason now reads "after K reviews (F fix
  rounds)"** instead of "after N review round(s)".
- **Under agent fallback, `foundry_next`'s `agent` is the plugin agent**
  (`foundry:<role>`) rather than the generated `foundry-<role>`, including
  on the first flight in a project. A controller that relied on trying the
  generated name first and retrying on "not found" still works, but no
  longer needs to.
- **An unblock reopens skipped dependents.** `foundry_review_submit`'s
  `counts` and the next fix round include them. Convergence still counts
  only explicit fix tasks and unblocks.
- **The constraint scan now covers untracked files that are not ignored.**
  A verify run can fail on a file that is not committed yet, which is the
  point. Files untracked before the run started are still exempt.
- **Commands are supervised.** A verify, mutate or setup command that
  leaves a background child holding its output open has that child killed
  two seconds after the shell exits. Previously the call would have hung.
  A command that writes more than 64 MiB in total is killed and fails, and
  output tails are capped at 4000 characters as well as 60 lines.
- **The license changes from MIT to Apache 2.0** (see above).

## [0.3.2] — 2026-09-23

Fixes from the first real flight on 0.3.1
(`docs/feedback/2026-09-23-project-b.md`),
whose friction the new feedback channel captured by itself. No pipeline
behavior change: no stage gained judgment, no `foundry_next` transition
moved, and nothing about rounds, verdicts or policies changed.

### Fixed

- **The implement guard no longer blocks the flight controller** (F-01).
  The guard treated a `Stop` as the implementer's when the session
  transcript contained the text `foundry_run_start`, and a controller's
  always does — the implement prompt it relays says "Call
  foundry_run_start" — so every controller turn end was blocked and each
  block spent a re-block from `guardCap`. The guard now parses the
  transcript and matches only an actual `foundry_run_start` `tool_use`.
- **Fallback spawns pass a model the `Agent` tool accepts** (F-02). The
  tool's `model` parameter takes only `sonnet`/`opus`/`haiku`/`fable`, but
  the controller passed the routed value, so a role routed to a full id
  such as `claude-opus-5-5` failed with `InputValidationError` on the
  fallback path. `foundry_next` now returns `agentModel` (the alias to pass,
  or `null`) and `agentModelExact` (false when a full id was mapped to its
  family, in which case the controller prints a one-line note). A
  `claude-*` id of an unknown family counts as unreachable and needs a
  restart, like a non-Anthropic model; generated agent files still carry
  the full id verbatim.
- **`foundry_review_submit`'s `counts` include the fix tasks it just
  queued** (F-03). They were taken before the new `R<N>-<nn>` lines were
  appended, so a submit that queued three tasks reported `open: 0`.

### Added

- **`foundry_mutate`** (F-04): the reviewer's mutation check as an MCP
  tool. It applies one exact find/replace to one clean tracked file, runs
  the verify commands that file triggers (`verify` plus matching
  `extraVerify`, so root-bound suites such as wp-env run), always restores
  the file, and commits nothing. A sentinel lets `foundry_mutate`,
  `foundry_verify` and `foundry_review_submit` repair a file left mutated
  by a crash, reported as `recoveredMutation`. Fifteen tools now.

### Changed

- **`review-build` uses `foundry_mutate` instead of hand edits.** The
  reviewer is told never to edit source in the working tree, even
  temporarily; a surviving mutation is a category-3 finding. The reviewer
  agent gains the tool.

Parallel workstreams (F-05 of the same file) change how a flight flows and
are planned for 0.4.0 in [`docs/plans/v0.4.md`](./docs/plans/v0.4.md).

## [0.3.1] — 2026-09-21

Bookkeeping, not a pipeline behavior change: no stage gained judgment, no
transition changed. This release automates the one manual step the
compound-engineering loop still had — writing down what Foundry itself
cost a flight time.

### Added

- **`foundry_feedback_log` and `.foundry/feedback.jsonl`**: a durable,
  append-only, self-committing log of pipeline friction. Any stage calls
  it the moment something is Foundry's own fault — a tool refused, a
  prompt was ambiguous, a stall needed a workaround — and the entry
  survives even a flight that never reaches `summarize`, since the tool
  commits on every call rather than waiting for a later stage to notice
  and transcribe it. `foundry_status` reports `feedbackCount`. Fourteen
  tools now.
- **Three MCP-internal auto-log points**: `foundry_run_halt` records why a
  run stopped; `foundry_review_submit` records a round-cap halt
  (non-converging or hard-cap); `foundry_run_start` records an `auto`
  signing-policy fallback. None of these call the tool itself — they
  append directly, in the same commit as the state change that triggered
  them, so no extra commit appears. An explicit `signing: "off"` or an
  unconfigured `"none"` is the operator's own choice, not friction, and
  logs nothing.
- **Every stage skill logs friction directly**: `implement`, `review-build`
  and `plan-build` now call `foundry_feedback_log` the moment something
  costs them time, instead of writing it into a document a later stage
  might read. `go-flight` logs a failed permission sync and every
  `RESTART REQUIRED` branch before it stops.
- **`policies.feedback`** (default `true`): set `false` in
  `docs/foundry.json` to disable `foundry_feedback_log` and every internal
  auto-log point in one place.
- **`/foundry:pull-feedback`**: a standalone, model-invocable maintainer
  skill that reads another project's `.foundry/feedback.jsonl` and writes
  it into this repo's `docs/feedback/` as a new, properly numbered file,
  deduping against every existing file by each entry's exact timestamp so
  a repeat pull never duplicates an entry.

### Changed

- **The `## Pipeline friction` heading convention is retired.** The
  `implement` and `review-build` skills no longer write a "Pipeline
  friction" section into `docs/HANDOFF.md` or `docs/REVIEW.md` — that
  material now lives in `.foundry/feedback.jsonl` from the moment it
  happens, not collected after the fact from a heading only the
  summarizer read. The `summarize` skill's own "Pipeline friction" section
  in `docs/SUMMARY.md` still exists, but now reads `foundry_status`'s
  `feedbackCount` and `.foundry/feedback.jsonl` directly instead of
  scanning headings across `HANDOFF.md` and every round's `REVIEW.md`.

## [0.3.0] — 2026-09-21

### Added

- `foundry_next` and `foundry_agents_sync` report `agentFallback`,
  `fallbackAgent` and `restartRequired`. Claude Code hot-reloads a routing
  change to an already-populated `.claude/agents/` directory within
  seconds; only a project's very first sync, and only for a role routed to
  a model the `Agent` tool cannot name directly, still needs
  `FOUNDRY: RESTART REQUIRED` (F-02, F-04, F-06). Every other case falls
  back to the plugin's own agent with the resolved `model` and proceeds
  without stopping.
- **`foundry_agents_sync` sets up the MCP allow rule** (F-03): without
  `{ "permissions": { "allow": ["mcp__plugin_foundry_foundry"] } }`, the
  first `foundry_status` call in a subagent is denied under every
  permission mode and the flight stalls silently. The sync now read-merges
  this rule into `.claude/settings.local.json`, unless it is already
  covered there or in the committed `.claude/settings.json`, preserving
  every other key and allow entry; a `settings.local.json` that fails to
  parse is reported (`permissions: "failed: ..."`) rather than overwritten.
  `foundry_config_show` reports `permissionRule: "present" | "missing"`.
  Both `settings.local.json` and the generated agent files are excluded
  from git per clone via `.git/info/exclude`.
- **Run policies and `foundry_run_halt`** (F-05): after 14 tasks a signing
  agent stopped responding mid-flight, and the implementer had no way to
  learn the operator had already authorized unsigned commits, nor a clean
  way to stop. `docs/foundry.json` gains a `policies` block —
  `signing: "auto" | "off" | "required"`, `push: boolean`, `pr: "draft" |
  "none"` — resolved and recorded by `foundry_run_start`, which also probes
  signing for real (`git commit-tree -S`, never a dry run): `off` disables
  it locally; `required` refuses to start unless a genuine signed commit
  succeeds; `auto` falls back to disabling it and records why. Every stage
  prompt from `foundry_next` states the run's policies in one sentence. The
  new `foundry_run_halt` tool lets a run stop cleanly for an operator-level
  problem — a dead signing agent, a full disk, a vanished base branch —
  without resetting or cleaning the tree; `foundry_status` and
  `foundry_next` report the halt like any other. The implement skill
  documents when to disable signing mid-run versus when to halt. The server
  now defines thirteen tools.
- **The compound step: feedback in, friction out.** `FEEDBACK.md` — the
  untracked notes from the flight this release was built to fix — moves to
  `docs/feedback/2026-09-21-project-a.md`, the first entry in a tracked
  convention (`docs/feedback/README.md`) for collecting what a real flight
  hits. `docs/SUMMARY.md` gains a "Pipeline friction" section: anything the
  pipeline itself cost time on, not the project it built, collected from a
  new `## Pipeline friction` heading the implement and review-build skills
  now record in `HANDOFF.md` and each round's `REVIEW.md`. "None" is a
  valid entry. README's Contributing section explains the loop: a flight's
  friction feeds a feedback file, and a release plan works through it.
- **Documentation pass for 0.3.** `docs/operations.md` gains a
  "Calibrating" section with the real per-stage timings and token counts a
  76-task flight produced, and what each tuned default (`guardCap: 60`,
  `commandTimeoutMs: 600000`, `maxRounds: 3` / `maxRoundsHard: 6`) was set
  from. Every key `cfg()` returns now has a row in the config table (a new
  `plugin` suite assertion enforces it going forward). The symptom table
  gains rows for a `Round:` refusal, a non-converging or hard-cap halt, a
  missing permission rule, and states plainly that the controller itself
  should never be blocked by the guard after 0.3.0. Two claims 0.3 itself
  had made false were caught and fixed: `docs/architecture.md`'s decision
  order still listed the round-cap check `foundry_next` no longer makes
  (V3-10 removed it from `next()` but not from the doc), and its tool count
  still said twelve. `docs/plans/` joins the documentation map.
- **Stage agents declare their tools explicitly** (F-16): all four
  plugin agents (and the generated `foundry-<role>` files, which copy it
  verbatim) now carry a `tools:` frontmatter list — the six general tools
  plus exactly the `foundry` MCP tools that role actually calls, in the
  plugin-prefixed form, never `Agent` (a stage never spawns). The
  summarize, plan-build and implement skills also state a shell-heredoc
  fallback for writing their deliverable file if the harness refuses the
  `Write` tool, so a refusal costs no turn and the file is never returned
  as text instead of being written. The plan-build skill's report must now
  quote `docs/foundry.json` from disk (`cat docs/foundry.json`), not from
  memory, and the planner sets `baseBranch` to the branch it is actually on
  when it commits — closing the gap where a planner's report and the file
  it wrote once disagreed (F-06).
- **Constraints as data, checked mechanically** (F-14): three consecutive
  review rounds found a hard-coded tunable that `CLAUDE.md`'s own grep
  missed — array `=>` syntax only, then an allow-list left in place, then
  plain `= N;` — because the rule lived only in prose and had to be
  re-checked by hand each round. `docs/foundry.json` gains a `constraints`
  array: `{ id, description, paths, exclude?, pattern, flags?, shouldMatch,
  shouldNotMatch }`. `foundry_verify` self-tests every rule against its own
  fixtures before scanning a single file — a fixture that disagrees fails
  the rule outright, reported as `fixture` in the result — then scans every
  *tracked* file (untracked and gitignored files are never touched) under
  `paths` minus `exclude`, reporting each hit as `{ file, line, text }`.
  Line-based only. This runs whole-repo on every `foundry_verify` call,
  regardless of `files`. `templates/constraints.example.json` ships three
  fully worked rules with fixtures covering multiple syntactic shapes. The
  plan-build skill requires a `constraints` entry for every mechanically
  checkable `CLAUDE.md` rule; the review-build skill treats a rule that
  missed a real violation as a defect in the rule, closed by adding the
  missed shape to `shouldMatch`; the implement skill treats a constraint
  hit as a failing test. New `constraints` test suite.
- **Per-command verify timeouts.** A `verify`, `extraVerify` or `build`
  entry in `docs/foundry.json` may now be `{ "cmd": "...", "timeoutMs": N }`
  instead of a bare string, so one slow end-to-end command can get a longer
  timeout without raising `commandTimeoutMs` for every other command. A
  malformed entry (missing `cmd`, a non-positive or non-integer
  `timeoutMs`) refuses with the offending entry named. `foundry_verify`'s
  per-result `timeoutMs` reports which timeout each command actually ran
  with. The plan-build skill's `docs/foundry.json` template documents the
  form and every key introduced since 0.2.0 (`guardCap`, `policies`,
  `maxRoundsHard`), which had gone undocumented there.

### Changed

- **Converging review rounds no longer halt the flight** (F-13, F-15): every
  round used to count against `maxRounds` regardless of whether findings
  were shrinking, so a flight whose findings went 15 → 3 → 2 could halt on
  a round that was, by every measure, converging. `maxRounds` (default 3)
  now bounds *non-converging* rounds only — a round whose fix-task count
  did not shrink from the round before it; round 1 is always allowed. A
  new `maxRoundsHard` (default 6) is the absolute ceiling regardless of
  convergence. `state.rounds` records every submission
  (`{ round, fixTasks, unblocked, verdict, nonConverging, at }`), and the
  halt message shows the trail of counts. The summarize skill's review
  history now reads it directly instead of reconstructing it from git.
- **The MCP owns the review round number** (F-10, F-11): `foundry_status`
  and `foundry_next` expose `reviewRound` (always `round + 1`), and the
  review prompt states it explicitly ("This review is round N") instead of
  leaving a reviewer to derive it from `round` and risk being off by one.
  `foundry_review_submit` now reads `docs/REVIEW.md`'s `Round:` line and
  refuses, for either verdict, when it is missing or does not equal
  `reviewRound`. It also validates every fix task's `dependsOn`: each must
  name an existing task or one of the same submission's own new ids.
  Approval now commits as `review: round N approved` (was `review:
  approved`), so `git log --grep '^review:'` lists every round uniformly.
- **Every push-worthy commit is actually pushed** (F-18): after a flight,
  the `review:` commit from `foundry_review_submit` and the `chore: build
  summary` commit from `foundry_summary_commit` used to stay local, and the
  base branch never received the planner's commits at all, so a PR
  silently included `PLAN.md`/`PROGRESS.md`/`foundry.json` as if they were
  build work. Both tools now push after their commit, `foundry_run_start`
  pushes the base branch before cutting the first build branch, and all
  three honour `policies.push`. A shared helper makes every push report the
  same shape: `"pushed"`, `"skipped: policy"`, `"skipped: no origin
  remote"`, or `"failed: <git's first line>"`.
- Pre-existing untracked files are invisible to a run (F-09, F-17):
  `foundry_run_start` records every path already untracked before it arms
  the lock. `foundry_task_done` and `foundry_run_finish` ignore those paths
  in their dirty-tree checks, and `foundry_task_block`'s `git clean` now
  excludes them instead of deleting them outright. `foundry_run_start`'s own
  "working tree is dirty" gate on the base branch also now considers only
  *tracked* changes, since an untracked file blocking a run from starting at
  all defeated the purpose. `foundry_status` exposes the recorded list as
  `preexistingUntracked`. The implement and review-build skills say so:
  never move, delete, rename, or gitignore a file you did not create, and an
  unexplained edit to `.gitignore` or similar is a review finding.
- The implement guard's cap counts stalls, not stops (F-08): `foundry_task_done`,
  `foundry_task_block` and `foundry_run_start` all reset the re-block counter
  to zero, so the cap bounds re-blocks since the last time work actually
  moved, not the whole run. The default drops from 500 to 60 — at the
  ~6 blocked stops per healthy task observed in practice, 60 is ten tasks'
  worth of blocking with no progress. A new `guardCap` key in
  `docs/foundry.json` overrides the default per project, carried into
  `.foundry/implement.lock` at `foundry_run_start` and taking precedence
  over the `FOUNDRY_GUARD_CAP` environment variable. The trip message now
  names the stalled task. `foundry_task_done`'s return gains `guardReset`.
- The implement guard is a Node script (`scripts/implement-guard.mjs`,
  replacing `implement-guard.sh`) scoped to the implementer, not to every
  `Stop`/`SubagentStop` in the project (F-07). `hooks/hooks.json` matches
  `SubagentStop` to the implementer's agent type at the hook-registration
  level; the script itself also checks `agent_type`, and for a bare `Stop`
  checks whether the stopping session's own transcript called
  `foundry_run_start`. A controller session merely waiting on a background
  implementer is never blocked and never spends the re-block counter.
  `foundry_run_start` now writes `.foundry/implement.lock` as JSON
  (`{ count, armedAt, round }`); a legacy bare-number lock from a 0.2.x run
  still reads back correctly. `foundry_status` gains `lockCounter`.
- `go-flight` is model-invocable (F-01): `disable-model-invocation` is gone,
  so asking Claude to run the flight works alongside the literal
  `/foundry:go-flight` command. The loop section now describes an `Agent`
  call as event-driven rather than a blocking wait, since some harnesses
  return immediately and deliver the result as a later notification (F-04).

## [0.2.0] — 2026-09-19

### Added

- **Per-role model routing.** Each of the four stage roles can be pointed at
  a different model — an Anthropic alias or id, or a model reached through
  a local router such as claude-code-router — from a global config file
  (`$FOUNDRY_CONFIG`, else `$XDG_CONFIG_HOME/foundry/config.json`, else
  `~/.config/foundry/config.json`), an optional named profile inside it
  (`FOUNDRY_PROFILE`, or the file's own `"profile"` key), and an optional
  per-project override in `docs/foundry.json`'s new `roles` and
  `permissionMode` keys. See `docs/routing.md`.
- **`foundry_agents_sync`** generates `.claude/agents/foundry-<role>.md`
  from the merged config, writing only files whose content changed, and
  excludes them from git via `.git/info/exclude`. `/foundry:go-flight` calls
  it once before its loop and prints the resolved table.
- **`foundry_config_show`** shows the merged routing config, read-only,
  with the source of every value (`default` | `global` | `profile:<name>` |
  `project`) and which generated agents are stale.
- **`foundry_next`** gains a `model` field and now names the generated
  `foundry-<role>` agent once one exists, instead of the plugin's own
  `foundry:<role>`. **`foundry_status`** gains `agentsGenerated`.
- **Templates**: `templates/foundry.config.example.json` and two
  claude-code-router provider manifests under `templates/ccr/`.
- **Test suite**: an eighth suite, `routing` (194 assertions), covering the
  config merge, both new tools and every refusal.

### Changed

- Project-level agents accept `permissionMode`, which every generated agent
  now carries (default `acceptEdits`) — once `/foundry:go-flight` has run
  once in a project, launching with `--permission-mode acceptEdits` is no
  longer required for the implementer's file edits. MCP tool calls inside a
  subagent still need a `permissions.allow` rule for
  `mcp__plugin_foundry_foundry`; the README shows it.
- `go-flight`'s `allowed-tools` now names the MCP tools the way a
  plugin-shipped server actually exposes them
  (`mcp__plugin_foundry_foundry__<tool>`), alongside the bare
  `mcp__foundry__<tool>` form a project `.mcp.json` gives. The bare form
  alone never matched a plugin install.
- Claude Code does not load an agent file written or edited after a session
  starts, so a routing config change (including the very first sync in a
  project) makes `/foundry:go-flight` print `FOUNDRY: RESTART REQUIRED` and
  stop, rather than risk spawning a stage against a model the session
  cannot actually reach.
- The server now defines twelve tools.

### Fixed

- The four stage skills (`implement`, `plan-build`, `review-build`,
  `summarize`) set `disable-model-invocation: true`, which — per Claude
  Code's own docs — also blocks a skill from being preloaded into a
  subagent. Every stage agent's `skills:` preload had therefore never
  actually taken effect. The four skills now set neither that flag nor
  their own `model`/`effort` (`model: inherit`), so the agent — plugin
  default or generated — is the sole owner of both, and preloading works.

## [0.1.0] — 2026-09-18

First release.

### Added

- **The pipeline.** `/foundry:go-flight` drives plan → implement → review →
  fix → summarize unattended, delegating each stage to its own subagent and
  stopping only at `done` or `halt`.
- **Four stage agents**, each pinned to a model and effort level: `planner`
  (fable, high), `implementer` (sonnet, medium), `reviewer` (fable, high),
  `summarizer` (fable, medium). Five skills back them, all invocable by hand.
- **The `foundry` MCP server** — zero dependencies, Node ≥ 22 — with ten tools
  covering stage selection, task selection, dependency skipping, checkbox
  edits, log entries, verification runs and every bookkeeping commit.
- **The implement guard**, a `Stop` / `SubagentStop` hook that refuses to let
  the implementer stop while tasks are open and gives up at
  `FOUNDRY_GUARD_CAP` (default 500) so a wedged run ends instead of spinning.
- **Blocked-task handling**: a task that cannot be finished is reset, logged
  and left for the reviewer, and its dependents are skipped transitively
  rather than attempted.
- **Review rounds**: findings become `R<N>-<nn>` tasks in `PLAN.md` and
  `PROGRESS.md`, bounded by `maxRounds`, each round one commit.
- **`templates/SPEC.md`**, the spec skeleton the planner reads by heading.
- **Test suite**: a shared harness plus seven suites (`plugin`, `protocol`,
  `state`, `implement`, `review`, `guard`, `drive`), about 480 assertions,
  covering every tool's success and refusal paths, the JSON-RPC transport, the
  guard hook's environment handling, and the plugin's own manifests,
  cross-references and documentation links.
- **CI**: the suite on every Node line still supported upstream (22, 24, 26),
  again on macOS, and again with the GitHub CLI removed to prove
  `foundry_run_finish` treats `gh` as optional. Separate `lint` workflow
  (pre-commit, actionlint, and a Mermaid parse of every diagram) and
  `secret-scan` workflow (gitleaks per push and over history weekly).
- **Documentation**: `README.md`, `docs/architecture.md`, `docs/mcp-tools.md`,
  `docs/writing-specs.md`, `docs/operations.md` and `CONTRIBUTING.md`.
