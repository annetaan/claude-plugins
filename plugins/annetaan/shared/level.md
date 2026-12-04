# Reading the level

This file holds how a skill reads the repository's level and what it does with it. The main sessions of `workflow`,
`pj-plan`, `pj-auto` and `level` read it, each from the paragraph in its own
files that names the directory `level.sh` runs in and whether `<level>` comes from the args.

1. Run `<plugin>/scripts/level.sh show <dir> [<level>]` with the `<dir>` the skill names. `<level>` is the value of
   `level=<level>` in the args, `standard` or `high`, and is left out when the args carry none. The level and the
   runners are read from `.claude/annetaan-level.md` on origin's default branch, and from nowhere else.
2. It prints `status: ok` with `level`, `source` (`file`, `override` or `default`), `ref`, `evaluated`, `reviewBy`,
   `runners`, `warning`, `line`, `agents` and `seats`. `runners.<role>` is `agy` or `claude` for each of
   `workflow-design`, `workflow-design-reviewer`, `pj-planner` and `pj-reviewer`: what the file's `runners:` block
   says for the role, and otherwise its default, `claude` for `workflow-design` and `agy` for the other three. A
   missing or ignored file gives every role its default. `<level>` overrides the level only, and nothing overrides
   the runners for one run. `agents.<name>` is `{model, effort, fallback}` for each of `workflow-design`,
   `workflow-design-reviewer`, `workflow-worker`, `pj-planner`, `pj-reviewer` and `pj-issue-writer` the level runs.
   `seats.<seat>` is `{model, effort, fallback}` for each review seat the level runs. `fallback` is `{model, effort}`
   or null. Keep the JSON.
3. Print `line` once, and `warning` on a line of its own when it is set. A warning never stops the skill.
4. A non-zero exit, such as `level=<level>` other than `standard` or `high`, is a usage error or an unexpected
   failure: quote its message and stop.
5. Every `Agent` call to an agent the level picks passes the `model` and the `effort` of its entry: `agents.<name>`,
   `seats.<seat>` for a review seat, and in a workflow run what `flow.sh prompt` prints for the call.
6. When such an agent cannot start (a weekly limit, a rate limit, the model is unavailable) and the `fallback` of the
   entry it was spawned from is not null, spawn it again with the same prompt and `fallback`'s `model` and `effort`.
   With a null `fallback`, the failure is handled as the skill says for that agent.
7. **Running an agent on agy.**
   - A skill names which of its agents can run on `agy`. In this project those are `workflow-design` in `workflow`
     and in `pj-auto`'s issue step, `workflow-design-reviewer` in `workflow`'s standalone design review,
     `pj-planner` in `pj-plan` and in `pj-auto`'s split step, and `pj-reviewer` in `pj-auto`'s doctor step.
   - When `runners.<role>` of the agent is `agy`, the skill writes the prompt the `Agent` call would carry to a file and runs
     `<plugin>/scripts/agy-agent.sh start --cwd <dir> --prompt-file <file>` in place of the `Agent` call, with the
     `<dir>` the skill names. On `ok`, `text` is the agent's report, and the skill keeps `conversationId` for as long
     as it would keep the agent alive. `workflow` also records the design session's, or that it runs on Claude, in its
     `run.json` with `flow.sh design-session`, so a context summary does not lose it. Each later turn it would send with `SendMessage` goes to a file of its own and
     through `<plugin>/scripts/agy-agent.sh resume --id <conversationId> --cwd <dir> --prompt-file <file>`.
   - On `unavailable` or `error` from `start`, the skill prints one line, `<agent>: agy <status>: <reason>`, then
     spawns the agent with `Agent` as steps 5 and 6 say, and the rest of the run talks to that agent with
     `SendMessage`.
   - On `unavailable` or `error` from `resume`, the skill does what it says for a failed command at that point,
     quoting `reason`.
   - A non-zero exit of `agy-agent.sh` is a usage error or an unexpected failure: quote its message and stop, as
     step 4 says for `level.sh`.
   - When `runners.<role>` of the agent is `claude`, the skill spawns the agent with `Agent` as steps 5 and 6 say and runs nothing of
     `agy`.
   - The level's `model` and `effort` are not passed to `agy`.
