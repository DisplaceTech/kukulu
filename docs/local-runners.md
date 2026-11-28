# Running a flight on local models

This page is for an operator who wants a whole flight to run on models served from one inference host, with no model call leaving the network. Kūkulu starts, stops and swaps nothing: it routes each role to a model string, asks the runner to be ready and records how long that took. Everything on the inference host, the proxy included, is yours to set up. Anthropic [does not support routing Claude Code to non-Claude models through any gateway](https://code.claude.com/docs/en/llm-gateway), so a local flight is your own setup, and what is written here about other software was read from the pages cited on the dates given.

## Direct mode

Direct mode has no router on the workstation: the harness talks to the runner's proxy itself. Launch Claude Code with these variables.

- `ANTHROPIC_BASE_URL` overrides the API endpoint to route requests through a proxy or gateway ([env-vars](https://code.claude.com/docs/en/env-vars)). Point it at the runner.
- `ANTHROPIC_AUTH_TOKEN` is the value of the `Authorization` header, sent with a `Bearer` prefix ([env-vars](https://code.claude.com/docs/en/env-vars)). Use it when the proxy checks a bearer token.
- `ANTHROPIC_API_KEY` is sent as the `X-Api-Key` header ([env-vars](https://code.claude.com/docs/en/env-vars)). Use it when the proxy checks that header instead.
- `ANTHROPIC_MODEL` is the model setting to use ([model-config](https://code.claude.com/docs/en/model-config)). Set it to the model the controller session runs on; see [The controller rule](#the-controller-rule).
- `ANTHROPIC_DEFAULT_HAIKU_MODEL` is the model id the `haiku` alias resolves to, and is also used for background functionality ([env-vars](https://code.claude.com/docs/en/env-vars)). `ANTHROPIC_DEFAULT_SONNET_MODEL` and `ANTHROPIC_DEFAULT_OPUS_MODEL` are the ids the other two aliases resolve to ([env-vars](https://code.claude.com/docs/en/env-vars)).
- `ANTHROPIC_SMALL_FAST_MODEL` is deprecated in favor of the haiku variable ([env-vars](https://code.claude.com/docs/en/env-vars)).
- `CLAUDE_CODE_SUBAGENT_MODEL` is the default model for subagents not assigned one another way, and an agent definition's own `model` wins over it ([env-vars](https://code.claude.com/docs/en/env-vars)). Kūkulu writes each role's model into the generated agent file, so the routing config decides the stage models, not this variable.
- `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, set to any non-empty value, disables auto-updates, telemetry and error reporting ([env-vars](https://code.claude.com/docs/en/env-vars)). Set it for a flight that must not call out.

Then route the roles to model strings the runner's proxy accepts. `templates/kukulu.config.example.json` has a `spark` runner (the host, `locality: "local"`, `activate: "warm"`, the prefix `spark/`) and a `spark` profile that routes all four roles to it. Copy the file to `~/.config/kukulu/config.json`, set the runner's endpoint to your host, and start the session with the profile:

```bash
export ANTHROPIC_BASE_URL=http://spark.example:8000
export ANTHROPIC_AUTH_TOKEN=...
KUKULU_PROFILE=spark claude
```

A role's model string is `spark/qwen38-27b`; the runner is asked for `qwen38-27b`, the string without its prefix, unless `servedAs` names another id (see [routing.md](./routing.md#runners)). `kukulu_config_show` prints the served id of every role, and `node scripts/runner-probe.mjs --endpoint <url> --models` lists what the runner serves.

## Resident and swapping layouts

Two models that fit on the host together can both stay resident, and then there is nothing to swap. Two that cannot be resident together need a model-swapping proxy on the inference host, so that a request for the other model unloads this one first. llama-swap is one: it serves the Anthropic endpoint `v1/messages`, lists models at `v1/models`, and a group's `swap`, `exclusive` and `persistent` fields decide what stays loaded ([llama-swap](https://github.com/mostlygeek/llama-swap), release v272). `templates/runners/llama-swap.example.yaml` is a commented example with a resident group and a swapping group for the `spark` profile's two stage models, and it says which release it was checked against.

### One model for everything

A third layout needs no proxy. With every role and the controller on one served id, nothing swaps: set `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL` to that id ([model-config](https://code.claude.com/docs/en/model-config), [env-vars](https://code.claude.com/docs/en/env-vars)), and route all four roles to it. The two other layouts above exist because two models did not fit on the host together.

## The controller rule

With a swapping layout there is one thing to watch. The probe makes the proxy load the stage's model. The controller's next request goes to the controller's own model. If that is a different model in the same swapping group, the proxy swaps back, and every stage pays for two loads.

Keep the controller and the harness's small-model calls on a model that stays resident: put it in a persistent group, then set the session's model (`ANTHROPIC_MODEL`) and the haiku variable (`ANTHROPIC_DEFAULT_HAIKU_MODEL`) to it, which also covers the background calls ([env-vars](https://code.claude.com/docs/en/env-vars)). The template's `resident-small` model is that model.

## Timeouts

Three limits must all be longer than the slowest load.

- `API_TIMEOUT_MS` is how long each API request attempt has to receive its response headers; the default is 600000 ms, 10 minutes ([env-vars](https://code.claude.com/docs/en/env-vars)). A request that waits behind a cold load needs more. The swapping flight of 2026-11-27 raised it to 900000, above its slowest load.
- `MCP_TOOL_TIMEOUT` and the per-server `timeout` of `.mcp.json` bound a tool call ([env-vars](https://code.claude.com/docs/en/env-vars)). The plugin sets its own, 24 hours, so `kukulu_next`, which waits for the warm-up, is not cut off.
- `activateTimeoutMs`, on the runner, bounds the warm-up request. It must be below the plugin's tool-call limit, and Kūkulu refuses a config where it is not.

The proxy's own readiness timeout (llama-swap's `healthCheckTimeout`, the seconds to wait for a model to be ready) must exceed the load too, or the proxy gives up before the model answers.

## What activation measures

With `activate: "warm"`, `kukulu_next` sends one one-token request before the stage and waits for the answer. The wait is recorded in the timeline, in the result's `activation`, in `kukulu_status`'s `activateSeconds` and in `METRICS.json`'s `wall.activateSeconds`, and `go-flight` prints `runner <name>: <served> ready in <seconds> s`. With `activate: "none"` the load hides inside the first request of the stage, and that request's time inflates the role's `activeMs`.

With `activate: "shape"` the call also sends, once per runner and served id in a flight, one request shaped like the harness's own (a system prompt, a system-role message after a user message, list content and one tool) and checks that the runner accepted it and, when it called the tool, returned the value it was given. Its wait is part of the activation. The limit that check cannot remove is that the shape is a copy of what one harness release sent, with text items only; the smoke test with the real harness below is what proves a runner.

One limit this cannot remove: the warm-up proves the runner answered the request it was sent, not that no other model was loaded between that answer and the stage's first request. In a clean-room flight the chain records both the id asked for and the id the runner reported.

## The alias variables

On 2026-11-27, with Claude Code 2.1.332, a session pointed at a swapping proxy ended at once with "There's an issue with the selected model". The flight controller (the go-flight skill) asks for the alias `sonnet`, and that proxy served no model of that name. Set `ANTHROPIC_DEFAULT_SONNET_MODEL` and `ANTHROPIC_DEFAULT_OPUS_MODEL` as well as the haiku variable, each to an id the runner serves ([env-vars](https://code.claude.com/docs/en/env-vars)).

`kukulu_config_show` and `kukulu_agents_sync` return `session`, read from the environment of the session that started the server: the host of `ANTHROPIC_BASE_URL`, which of the three aliases are mapped, and `ANTHROPIC_MODEL` ([env-vars](https://code.claude.com/docs/en/env-vars)), by name and never by a token's value. Its `notes` holds one line for each problem it can see: a session that sends its requests to a host other than `api.anthropic.com` with an alias unmapped, a role routed to the built-in `anthropic` runner while the session sends everything to another host, and a reviewer on the same model as the implementer. Read them before a flight; `go-flight` prints them after the routing table. Behind the sandbox's controller socket the server cannot see the harness's environment, and `session` is `null`.

## A runner with no token

`ANTHROPIC_AUTH_TOKEN` must still be set, to any value, when the runner checks none ([env-vars](https://code.claude.com/docs/en/env-vars)). Setting it makes Claude Code print that claude.ai connectors are disabled; that line is expected and means the session is using the token variable rather than a login.

## The context window

On 2026-11-26 and 27 Claude Code 2.1.332 printed, for a model id it did not recognize, that it assumed a context window of 1M tokens. The server behind it had 131,072 tokens, so the session would not compact in time, and one implementer was compacted "out of context". `CLAUDE_CODE_AUTO_COMPACT_WINDOW` sets how full the context gets before it compacts ([env-vars](https://code.claude.com/docs/en/env-vars)); 120000 was used.

What the documentation says, read on 2026-11-28 and not tried: under "Correct the window for a gateway or custom model ID" ([model-config](https://code.claude.com/docs/en/model-config#correct-the-window-for-a-gateway-or-custom-model-id)), either warning means Claude Code does not recognize the session's model id and assumes the window the warning names, and it auto-compacts to fit that window, "so if the warning names the model's real context window, there is nothing to correct." Otherwise the page lists four ways to give it the real window: run `claude update` for a model newer than the version; add a `modelOverrides` entry that maps an Anthropic model id to the gateway's id; append `[1m]` to the id for a model with a 1M window; or, for any other window, "set `CLAUDE_CODE_MAX_CONTEXT_TOKENS` to the window size in tokens in the environment that starts Claude Code", and for an unrecognized id that does not start with `claude-` and has no `[1m]` suffix the variable "takes effect on its own". The page has a further section on which ids the variable applies to.

## The model name the runner is asked for

A role's model string, such as `spark/qwen38-27b`, names the runner and the model together; the runner is asked for the served id, `qwen38-27b`. Through a swapping proxy on 2026-11-27 five warm probes passed in a row and the stage's first request got a 404: the probe asked for the served id, and the harness sent the agent file's model string, prefix included. A single `llama-server` ignores the model field, which is why the earlier flight on one did not see it. The generated agent file now names the served id, so the warm probe, the shape probe and the stage's first request ask for the same name; files written before that are reported stale by `kukulu_config_show` until `kukulu_agents_sync` rewrites them. A router that needs the prefixed string keeps it with `servedAs: { "<model string>": "<model string>" }` on the runner (see [routing.md](./routing.md#runners)).

## When the runner rejects the harness's requests

What was seen on 2026-11-26 with Claude Code 2.1.332 and `llama-server` build 8245 serving one GGUF model with `--jinja`: the warm probe got a 200 and the first real request failed with `400 Unable to generate parser for this template`, ending `Jinja Exception: System message must be at the beginning.` The model's chat template raises on a system-role message that is not first, and the harness's request has one. On the newer build (1.1.0-dev, commit `ed2153e`) the same fault did not come back as a 400 that was visible: the harness retried it.

The diagnosis takes two requests. `node scripts/runner-probe.mjs --endpoint <url> --warm <served id>` passes, because it sends one user message. `--shape <served id>` (or the harness's first request) fails, because its request has a system prompt, a system-role message after a user message, list content and a tool. A runner with `activate: "shape"` runs the second probe before every stage's first request, once per served id in a flight, and halts the flight with the error text when it fails, so the failure is found before a stage starts.

To read the template in force, ask the server: its `GET /props` answers with the model's `chat_template` ([llama.cpp server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)). The fix that was applied was a patched copy of the template, loaded with `--chat-template-file` (same README), in which a later system message is rendered in place as its own turn instead of raising. Do not delete the guard and leave it at that: without it that template's loop skips later system messages silently, and no error says so.

A patched template is part of how a model was served. Pass the template file to `node scripts/model-identity.mjs` with the weight files, so the digest identifies the weights and the template together; the `weights:` line it prints goes into the runner's `identities` as before.

## When the runner drops a later system message

The second model, on the same date, had a template with no guard: its message loop handles only assistant, tool and user turns, so a later system message was dropped with no error. Asked for a tool call whose argument was given in that message, the model answered "which city?". Nothing in the request failed, so only a request that carries something in a later system message can show it, which is what `--shape` does: its reply carries the code the later message holds, and `delivered` in the probe's line is `true` when it does, `false` when the model called the tool without it, and `null` when it made no tool call. With `activate: "shape"` a `delivered` of `false` halts the flight before the stage.

The patch for that template renders the later system message as a developer turn, in place, so the model sees it; load it with `--chat-template-file` and pass the file to `node scripts/model-identity.mjs` as above. The same template has two more faults that were read in its source and not exercised: it raises on an assistant message that has content, thinking and tool calls together, and it renders only a message's first tool call. A flight that depends on either has not been tried.

## A smoke test before a flight

Before a long flight, check the chain end to end.

1. `node scripts/runner-probe.mjs --endpoint <url> --models` lists the models the runner serves. Load the exact model file the flight will use, not a stand-in with the same name, then run `--warm <served id>`, which prints how long the load took, and `--shape <served id>`, which sends a request shaped like the harness's and prints `delivered`.
2. Start a headless session on the profile with every variable set in that command, and run a small task that makes a tool loop, so you know the model can call tools:

   ```bash
   ANTHROPIC_BASE_URL=http://spark.example:8000 ANTHROPIC_AUTH_TOKEN=x \
   ANTHROPIC_MODEL=qwen38-27b ANTHROPIC_DEFAULT_HAIKU_MODEL=qwen38-27b \
   ANTHROPIC_DEFAULT_SONNET_MODEL=qwen38-27b ANTHROPIC_DEFAULT_OPUS_MODEL=qwen38-27b \
   claude -p "list the files in this directory, then say done" --permission-mode acceptEdits
   ```

   `--permission-mode` is a documented flag of the command line ([cli-reference](https://code.claude.com/docs/en/cli-reference)). The session reached the runner when its output carries the connectors line and, for a model id Claude Code does not know, the line saying the model is not recognized and the window it assumed (see [The context window](#the-context-window)). A run that seemed to pass on 2026-11-26 had gone to the Anthropic API, because the variables were set in another shell and not in that command; a smoke test whose output has neither line has not tested the runner.
3. Call one Kūkulu tool, such as `kukulu_config_show`, to see that the MCP server answers, that the routing table shows the served ids, and that `session.notes` is empty or says only what you intend.
4. During a stage, look at the proxy's log for the model ids the harness asks for. Anything other than the stage's model and the resident one is a variable above that is still unset.
