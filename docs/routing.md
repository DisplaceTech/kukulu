# Model routing

The plugin does not fix which model and effort level run each of Kūkulu's four stages (`planner`, `implementer`, `reviewer`, `summarizer`). They are resolved per role and per key from four layers, and turned into project-level agent files that Claude Code spawns.

## How routing works

Precedence, highest first:

1. `docs/kukulu.json` → `"roles": { ... }` and `"permissionMode"` (project override, committed with the rest of the plan).
2. A named profile inside the global file, selected by `KUKULU_PROFILE` or, when that environment variable is unset, by the global file's own top-level `"profile"` key.
3. The global file itself: `$KUKULU_CONFIG` if set, else `$XDG_CONFIG_HOME/kukulu/config.json`, else `~/.config/kukulu/config.json`.
4. The plugin's own defaults, in `agents/*.md`.

A profile or a project override is a *partial* overlay: it can set a role's `model` without touching its `effort`, or vice versa. The merge happens per role and per key, and `kukulu_config_show` reports, for every field, which of the four layers it came from (`default`, `global`, `profile:<name>`, or `project`).

Calling `kukulu_agents_sync` (which `/kukulu:go-flight` does automatically, before its loop) turns the merged result into `.claude/agents/kukulu-<role>.md`, one project-level Claude Code subagent file per role. Whenever that generated agent exists, `kukulu_next` names it instead of the plugin's own `kukulu:<role>` agent. Project-level agents accept any `model:` string, including a router-specific `provider,model` or `provider/model` form. They also accept `permissionMode`, which every generated file sets (default `acceptEdits`), so once agents have been generated at least once you no longer need to launch a session with `--permission-mode acceptEdits` for the implementer's file edits. That does not cover MCP tool calls. Tested directly, a generated agent's `kukulu_status` call is denied under both `acceptEdits` and `bypassPermissions` unless the session carries an allow rule, and the rule that works (and reaches subagents) is the scoped server name `mcp__plugin_kukulu_kukulu` in `permissions.allow`. `kukulu_agents_sync` writes it for you; see [operations.md](./operations.md#running-a-flight). Plugin-shipped agents can do neither of these things. [Claude Code's subagent reference](https://code.claude.com/docs/en/sub-agents) states that "plugin subagents don't support the `hooks`, `mcpServers`, or `permissionMode` frontmatter fields", which is why routing generates files instead of editing `agents/*.md` in place.

`effort` is only meaningful for an Anthropic model: a known alias (`fable`, `opus`, `sonnet`, `haiku`, `inherit`) or a full `claude-*` id. [Claude Code's subagent reference](https://code.claude.com/docs/en/sub-agents) documents `model` as accepting exactly those forms, "or `inherit`", with no mention of `effort` applying to anything else. When a role resolves to any other model string, Kūkulu drops its `effort` silently from the generated file and reports the drop in `effortDropped`, instead of emitting a key the far end would not understand.

Routing has one limit inside a single session. Claude Code hot-reloads a project-level agent file from `.claude/agents/` within seconds of it changing, with one documented exception: the first agent file created in a new `.claude/agents/` directory is not picked up until the session restarts. A routing edit to an already-populated directory is picked up live. Through 0.2.0 this plugin relied on the stricter, conservative assumption; the actual behaviour was confirmed for 0.3.0.

So the only case `kukulu_agents_sync` cannot make usable immediately is a project's very first sync, and then only when the routed model is not one the `Agent` tool can name. For a model it can name (a family alias, or a `claude-<family>-…` id that maps to one), `kukulu_next` falls back to the plugin's own `kukulu:<role>` agent with the resolved model until this session's next launch, and the flight proceeds without stopping. `kukulu_next` reports this per stage as `agentFallback` and `fallbackAgent`. `kukulu_agents_sync` and `kukulu_next` both report the one case that needs a restart as `restartRequired`. `/kukulu:go-flight` checks it before the loop and, when true, prints the table and this line, then stops:

```text
KUKULU: RESTART REQUIRED — agent definitions were (re)generated; start a new session and run /kukulu:go-flight again.
```

In practice this costs at most one extra launch per project: the first time, and only for a role routed off-platform before that first sync. It never happens again, and never mid-flight. See [docs/operations.md](./operations.md#routing) for a two-line headless wrapper that handles the restart itself.

While `agentFallback` is in effect, the controller spawns the plugin's own `kukulu:<role>` agent with `agentModel` passed as the `Agent` tool's `model` argument. The tool takes only the aliases `sonnet`, `opus`, `haiku` and `fable`, so a role routed to a full id such as `claude-opus-5-5` is handed `opus`, the latest of that family, which may not be the pinned version. `kukulu_next` reports that as `agentModelExact: false`, and the controller prints a one-line note. Full ids are fine in routing config and are exact once the generated agent loads; only this first-population fallback is approximated. `effort` is lost on the fallback path too, because it lives only in the generated agent's own frontmatter and the `Agent` tool has no `effort` parameter to carry it. This costs at most one stage's worth of effort, since the generated file is usable from the next session.

A `claude-*` id of a family Kūkulu does not know is treated like a non-Anthropic model: no fallback, so a restart.

The generated files are excluded from git per clone, through `.git/info/exclude` rather than `.gitignore`. They encode one person's routing, not the project's, and excluding them this way needs no commit on the base branch before a run can start.

## The global file

`templates/kukulu.config.example.json` is the shape:

```json
{
  "roles": {
    "planner":     { "model": "opus",    "effort": "high" },
    "implementer": { "model": "sonnet", "effort": "medium" },
    "reviewer":    { "model": "opus",    "effort": "high" },
    "summarizer":  { "model": "opus",    "effort": "medium" }
  },
  "profiles": {
    "local": {
      "implementer": { "model": "Ollama/qwen3.6:35b-a3b" },
      "reviewer":    { "model": "OpenRouter/deepseek/deepseek-v4-pro" }
    },
    "cheap": {
      "implementer": { "model": "haiku", "effort": "medium" },
      "summarizer":  { "model": "haiku", "effort": "low" }
    },
    "spark": {
      "planner":     { "model": "spark/qwen38-27b" },
      "implementer": { "model": "spark/qwen38-27b" },
      "reviewer":    { "model": "spark/nemotron-3.5-super-nvfp4" },
      "summarizer":  { "model": "spark/nemotron-3.5-super-nvfp4" }
    }
  },
  "permissionMode": "acceptEdits"
}
```

The global file and each profile may also carry `policies` (the keys of `docs/kukulu.json`'s `policies`, layered per key as default < global < profile < project; a profile may hold only `policies`):

```json
{ "policies": { "finalize": "ready" }, "profiles": { "solo": { "policies": { "finalize": "auto" } } } }
```

See [operations.md](./operations.md#configuration) for the layers and `kukulu_config_show`'s `policySources`.

Copy it to `~/.config/kukulu/config.json` (or point `$KUKULU_CONFIG` somewhere else) and edit it there. It applies to every project on the machine unless a project's own `docs/kukulu.json` overrides a role.

`"Ollama"` and `"OpenRouter"` above are the provider names you give claude-code-router when you add each provider (see below); Kūkulu attaches no meaning to them. The model string is whatever that router expects for "this provider, this model", and Kūkulu copies it into `model:` verbatim without parsing it.

To pick a profile without setting an environment variable (the common case on a machine that always uses the same router setup), add `"profile": "local"` to the global file itself. `KUKULU_PROFILE`, when set, always wins over the file's own choice.

A project can still override any role for itself, in `docs/kukulu.json`:

```json
{
  "verify": ["npm test"],
  "roles": { "reviewer": { "model": "haiku" } }
}
```

Only the keys you name change; everything else keeps coming from the profile or the defaults. Run `kukulu_config_show` in any Kūkulu-enabled session to see the resolved table and where each value came from.

**Permissions.** The global file, and each profile beside its roles, may carry `permissions: { "mode": "dontAsk", "allow": ["Bash(npm test *)"] }`: the permission mode a flight asks Claude Code for, and the rules it may use without asking. `mode` is `default`, `acceptEdits` or `dontAsk` (`auto` and `bypassPermissions` are refused: Claude Code does not apply them from a project's local settings, so start the session with `--permission-mode` yourself), and `allow` is an array of rule strings, none of them a bare `Bash` rule. A profile's `permissions` replace the global ones key by key. The key is read only from the global file: `docs/kukulu.json` carrying it is refused, because the planner writes that file and an agent must not grant its own permissions. `kukulu_config_show` reports the resolved `permissions` with the source of each key. It is not the same as `permissionMode`, which sets the mode of the generated agent files. `kukulu_agents_sync` writes them: the rules into `permissions.allow` and the mode as `permissions.defaultMode` of the project's `.claude/settings.local.json`, together with a read rule for the plugin's own directory, and records what it wrote in `.claude/kukulu-permissions.json` so a later sync removes only that. A rule or a `defaultMode` you put there yourself is left alone, and a file that is not valid JSON is never overwritten. A session reads a settings file at its start where the harness does not reload it, so a change may need the next session.

## Runners

A runner is a place a model is served from. Runners live in the global file under `runners`, because endpoints are facts about one person's machines. The template shows two:

| Key | Type | Meaning |
|---|---|---|
| `runners.<name>` | object | `<name>` is a slug (`/^[a-z0-9][a-z0-9-]{0,39}$/`); `anthropic` is reserved and refused |
| `.endpoint` | `http(s)://host[:port]` | Where the runner serves. A path, query or credentials in it are refused |
| `.locality` | `"local"` or `"remote"` | Whether the endpoint is the operator's own hardware |
| `.match` | non-empty array of strings | Prefixes of a role's model string. Two runners sharing a prefix are refused |
| `.identities` | object | Optional. Exact model string to `{ weights, image? }`, each `sha256:<64 hex>` |
| `.activate` | `"none"`, `"warm"` or `"shape"` | Optional, default `"none"`. `"warm"` makes `kukulu_next` ask the runner to load the model before a stage that needs it; the runner must have an `endpoint`. `"shape"` does everything `"warm"` does and adds the shape check (the request shape of the harness itself, see `--shape` below) |
| `.activateTimeoutMs` | integer | Optional, at least 1000, default 1800000 ms (30 minutes, ⚠️ ASSUMPTION). How long a warm-up may take; refused when it is at or above the plugin's MCP tool-call limit (24 hours, set in `.mcp.json`) |
| `.servedAs` | object | Optional. Model string to the non-empty id the runner is asked for |
| `.tokenEnv` | string | Optional. The name of an environment variable (`/^[A-Z][A-Z0-9_]*$/`) holding the runner's token; only the name is ever read from config |
| `.effort` | `low`, `medium`, `high`, `xhigh` or `max` | Optional. The effort level the generated agent files of every role on this runner carry (`effort:` in the file, `effort:runner` in the routing table's source column). A role's own `effort` is still dropped for a non-Anthropic model and listed in `effortDropped`; the runner's level replaces it. Without the key a role on the runner has no effort line. Not valid on the built-in runner |

Resolution: a role's model is served by the built-in `anthropic` runner (endpoint `https://api.anthropic.com`, locality `remote`) when it is an Anthropic alias or a `claude-*` id. Otherwise the configured runner whose `match` entry is the longest prefix of the model string wins. To pin a model's identity, run `node scripts/model-identity.mjs <weights dir or files> [--image sha256:<digest>]` on the inference host, where the weights are, and paste its `weights:` line (and the image digest) into that runner's `identities` entry under the exact model string. The controller usually cannot read the weights, and hashing tens of gigabytes at every genesis would stall the server, so the digest is measured once, there. The script sorts the files by relative path, so the argument order does not matter, and it writes nothing.

A model no runner matches resolves to runner `null`, endpoint `null` and locality `unknown`; `kukulu_config_show` and the routing table show runner `–` for it. A policy that requires a local runner fails closed on locality `unknown`.

The `spark` profile in the template runs a whole flight on the `spark` runner, which the template sets to `activate: "warm"` so `kukulu_next` waits for each stage's model to answer. Two models that cannot be resident together need a model-swapping proxy on the inference host: `templates/runners/llama-swap.example.yaml` is one commented llama-swap configuration with a resident group and a swapping group, and it names the llama-swap release it was checked against. Its model ids are the served ids of the profile (`qwen38-27b` and `nemotron-3.5-super-nvfp4`).

**The served id.** A role's model string names the runner and the model together, as in `spark/qwen38-27b`; the runner itself is asked for a shorter id. The served id is the runner's `servedAs` entry for the model string when there is one, else the model string with its longest matching `match` prefix removed (`qwen38-27b` for `spark/qwen38-27b` under the prefix `spark/`). A `match` entry equal to a whole model string leaves nothing to ask for and is refused until a `servedAs` entry names the id. `kukulu_config_show` and the routing table show `served` and `activate` for every role on a configured runner, and `–` for the built-in runner and for no runner. The generated agent file for a role on a configured runner carries the served id as its `model`, so the warm probe, the shape probe and the stage's first request all ask for the same id; a role on the built-in runner or on no runner keeps its model string as given. Files written by 0.9.0 name the model string, so `kukulu_config_show` reports them as stale until `kukulu_agents_sync` rewrites them.

**A whole flight on local models.** [local-runners.md](./local-runners.md) walks through running every role on one inference host, resident or swapping, with the variables Claude Code needs and the timeouts that matter.

**Checking a runner by hand.** `node scripts/runner-probe.mjs --endpoint <url> --models` sends `GET /v1/models` and prints the served ids; `--warm <served id>` sends a one-token message (`POST /v1/messages`) and prints the model the runner reports. Add `--timeout-ms N` to bound the whole request and `--token-env NAME` to send the token held in the environment variable `NAME` as `x-api-key` and as a Bearer authorization (the value is never an argument, and it is redacted from the output). It prints exactly one JSON line, `{ ok, status, ms, served }` or `{ ok, status, ms, reported }` on success and `{ ok: false, status, ms, error }` on failure, and exits 0 when `ok`, 1 when not, and 2 for a usage error, with the usage text on stderr.

The third form, `node scripts/runner-probe.mjs --endpoint <url> --shape <served id>`, sends one `POST /v1/messages` shaped like the harness's own request: a top-level system prompt, a system-role message after a user message, content given as a list of text items, and one tool definition (the readiness tool the request defines). The later system message carries a code of eight hex characters drawn for that request, and the reply is asked to call the tool with it. The output line has `ok`, `status`, `ms`, `reported` and, on a 2xx, `toolUse` (`true`, `false`, or `null` when the reply was cut off at the token limit), `delivered` (`true` when the tool call carried the code, `false` when it did not, `null` with no tool call), `stop`, `checkedAgainst` and `covers`; on failure `ok: false`, `status` and `error`, with the token redacted. `ok` says only that the runner accepted the request: a runner can accept it and still drop the later system message (`delivered` false) or call no tool (`toolUse` false). The shape is a copy of what Claude Code 2.1.332 sent on 2026-11-27, with text items only; the request shape changes between harness releases, and `HARNESS_SHAPE` in the script is the one place to update.

## Routing through claude-code-router (v3)

The model string Kūkulu writes reaches Claude Code unchanged, and Claude Code sends it to whatever `ANTHROPIC_BASE_URL` the session is running under. A `provider/model` string therefore only means something when the session is launched through a router that understands that syntax; plain Claude Code cannot do anything with `Ollama/qwen3.6:35b-a3b`. [claude-code-router](https://github.com/musistudio/claude-code-router) (CCR) is one such router. This section covers its current release line (v3.x: v3.1.1 was the latest release when this section was written, and v3.1.6 on 2026-11-28, when the quotations below were found on the pages cited). All facts below are cited to CCR's own docs at [ccrdesk.top](https://ccrdesk.top/); read them yourself before relying on any of this in an unattended flight.

For a role on a configured runner the agent file names the served id (see [the served id](#runners)), not the model string. A router that needs the prefixed string, such as `Ollama/qwen3.6:35b-a3b`, keeps it with `servedAs: { "<model string>": "<model string>" }` on that runner. What the 404 looked like when the harness sent the prefixed string is in [local-runners.md](./local-runners.md#the-model-name-the-runner-is-asked-for).

1. **Install and start it.**

   ```bash
   npm install -g @musistudio/claude-code-router
   ccr ui
   ```

   `ccr ui` "[reuses or starts the background service and opens a browser](https://ccrdesk.top/en/guides/cli/)" at its management UI. The model gateway itself listens on `127.0.0.1:3456`.

2. **Add your providers.** Under *Providers → Add Provider*, each provider has a *Name* ("also used by routing, model selectors, logs, and config references"), an *API endpoint*, an *API key*, and *Models* ("Model IDs exposed by CCR") ([source](https://ccrdesk.top/en/configuration/providers/)). For Ollama and OpenRouter, pick a built-in preset if the UI offers one for your endpoint, or fill in `templates/ccr/ollama.provider.json` / `templates/ccr/openrouter.provider.json` by hand; both use the `anthropic_messages` protocol, one of the four protocols CCR documents. You can also import either file directly once it is hosted somewhere CCR can fetch over HTTPS, via `ccr://provider?manifest=<url-encoded-https-url>`. CCR "fetches the manifest inside the app, shows a confirmation dialog, and writes config only after user approval" ([source](https://ccrdesk.top/en/provider-import/)). Manifests must be HTTPS, JSON, under 128 KB, and must not point at a local or private host, so a `localhost` Ollama manifest may need the UI form instead of the deeplink.

   For any role that should keep running on your Anthropic subscription through the router (rather than bypassing the router for that stage; see below), use *Providers → Import local agent login → Claude Code*, which "reads local Claude Code OAuth credentials. When a usable access token is available, CCR can import it as a `Claude Code API` provider" using the `anthropic_messages` protocol ([source](https://ccrdesk.top/en/configuration/providers/)). This reuses your own Claude Code sign-in through a third-party local proxy; that is a choice about your own credentials, and Kūkulu takes no position on it.

3. **Create a Claude Code Agent Config profile.** Under *Agent Config → Claude Code*, add a profile (call it `kukulu`). Set **Effect scope** to *"Only opened from CCR"*. CCR documents the alternative, *"System default"*, as making the profile "the system-default Claude Code profile," which is the opposite of what you want here: only Kūkulu sessions should go through the router ([source](https://ccrdesk.top/en/configuration/agents/claude-code/)). Leave the profile's own **Model** field and its per-tier **Fable / Opus / Sonnet / Haiku** overrides empty. Those are a second routing layer CCR offers, and Kūkulu does not need it, because Kūkulu's own routing config already picks each role's model.

4. **Launch through the profile.**

   ```bash
   ccr kukulu
   ```

   which "[launches an enabled Agent Config profile](https://ccrdesk.top/en/guides/cli/)". A plain `claude` launch, outside `ccr`, is not affected.

5. **Verify before trusting a long flight.** CCR's *Logs and observability* page shows which provider actually served each request. Check it after the planner's first call, not after the whole flight.

On what happens to a plain Anthropic model name (`fable`, `sonnet`, `claude-fable-5-1`, …) sent through the router, CCR's own routing docs say:

> "The built-in Claude Code route detects requests from Claude Code and routes main requests to the Claude Code Agent Config model when the client has not selected a recognized model."
>
> "Claude Code main requests prefer an explicit client-selected model that CCR recognizes."
>
> "The Agent Config model is only the default when the client model is missing or unrecognized; if it is unset, the built-in route remains inactive."
>
> — [ccrdesk.top/en/routing](https://ccrdesk.top/en/routing/)

As of this writing, those three sentences are all CCR's documentation says on the subject, and none of them defines what "recognized" means for a bare alias like `fable` or a bare id like `claude-fable-5-1`. An explicit `provider/model` string, by contrast, is unambiguous. Do not assume a bare Anthropic name will reach Anthropic through the router on your subscription; verify it in the log the first time, as step 5 above says. If a role must stay on Anthropic through the router, give it the explicit form, `<the name you gave the imported provider>/<model id>`, instead of relying on unspecified fallback behaviour.

CCR also supports routing a subagent's request independently of the main session, via a literal `<CCR-SUBAGENT-MODEL>provider/model</CCR-SUBAGENT-MODEL>` tag CCR "extracts and removes ... from the system prompt or the first two user messages" before routing that one request ([source](https://ccrdesk.top/en/routing/)). Kūkulu does not use this, because its design keeps to one routing mechanism, but it is there if you want to wire something CCR-specific by hand outside Kūkulu.

**What the session will send.** `kukulu_config_show` and `kukulu_agents_sync` also return `session`, read from the environment of the session that started the server: the host of `ANTHROPIC_BASE_URL`, the three `ANTHROPIC_DEFAULT_<ALIAS>_MODEL` variables and `ANTHROPIC_MODEL` (never a token). `go-flight` prints its `notes` before the loop. Three things get a note: a session behind a base URL other than `api.anthropic.com` that leaves an alias unmapped (the flight controller asks for `sonnet`, and a runner that does not serve it ends the session at once); a role routed to the `anthropic` runner when the session sends every request elsewhere; and a reviewer on the implementer's model. A note never refuses and never halts. Under the sandbox the server cannot see the harness's environment, so `session` is `null` and the check is run outside, where the launcher starts the session.

## Caching and effort

Ollama's Anthropic-compatible endpoint (`/v1/messages`) does not support prompt caching: Ollama's own docs list "prompt caching/`cache_control`" under "not supported" ([source](https://docs.ollama.com/api/anthropic-compatibility)). Routing the `implementer` role to a local Ollama model therefore means every turn re-sends the full prompt, so keep the model's context window and your task sizes in mind. OpenRouter's Anthropic-compatible endpoint does support `cache_control` breakpoints for several backing providers ([source](https://openrouter.ai/docs/features/prompt-caching)).

Prefix caching is off in some vLLM recipes, so a long flight against a vLLM runner can re-read its whole prompt every turn unless the recipe turns it on. Either way, prefill dominates long flights on a local runner, so keep task sizes small and the context window no larger than the work needs. The context cap belongs to the runner: set it there (vLLM's `--max-model-len`, Ollama's `num_ctx`); Kūkulu cannot set it from the client.

`effort` is dropped for any model that is not a known Anthropic alias or a `claude-*` id (see "How routing works" above). A configured runner can carry its own level in its `effort` key (see [Runners](#runners)), and [local-runners.md](./local-runners.md) says what a local runner does with it.

## Starting points

As of this writing, for a 48 GB Apple Silicon machine running Ollama locally:

| Role | Suggestion | Why |
|---|---|---|
| `implementer` | Qwen 3.6-35B-A3B, or Qwen 3.6-27B (Q6) with a 64K context cap | The stage that runs for hours; a mixture-of-experts model this size fits comfortably and the implement loop's tasks are bounded and well-specified |
| `reviewer` | DeepSeek V4 Pro or GLM-5.2, via OpenRouter | Review needs the stronger judgment a hosted model gives, at a fraction of a flagship Anthropic model's cost |
| `planner` | `opus` (the default) | The plan is the whole product; everything downstream inherits its mistakes |

Set the context cap in Ollama itself (`num_ctx` on the model, or a Modelfile); the client side of the connection does not control it.

For a flight that runs entirely on one inference host, see [local-runners.md](./local-runners.md). For a clean-room flight that must stay on your own hardware, name the machines as [runners](#runners) and route the roles to them. A common split is to plan and review on a laptop-class model and implement on a larger one served from a dedicated host (profile B in `docs/sandbox.md`'s worked flight); `roles.distinct` in the policy then keeps the implementer and the reviewer from being the same model or family.

## Running a stage by hand

Each stage also runs on its own, outside `/kukulu:go-flight`, by delegating to its agent: `kukulu-planner`, `kukulu-implementer`, `kukulu-reviewer`, `kukulu-summarizer` once `kukulu_agents_sync` has run, or `kukulu:planner` and so on before it has. That keeps whatever model routing assigned to that role. Invoking `/kukulu:plan-build`, `/kukulu:implement`, `/kukulu:review-build` or `/kukulu:summarize` directly, instead of through the agent, runs the stage on your session's current model, because the stage skills carry `model: inherit` and no model of their own.
