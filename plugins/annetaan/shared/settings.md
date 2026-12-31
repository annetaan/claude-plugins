# Reading the settings

This file holds how a skill reads the repository's settings and what it does with them. The main sessions of `workflow`
and `plan-issues` read it, each from the paragraph in its own files that names the directory `settings.sh` runs in and
whether `<level>` comes from the args.

1. Run `<plugin>/scripts/settings.sh show <dir> [<level>]` with the `<dir>` the skill names. `<level>` is the value of
   `level=<level>` in the args, `standard` or `high`, and is left out when the args carry none. The level and the
   runners are read from `.claude/annetaan-settings.md` on origin's default branch, and from nowhere else.
2. It prints `status: ok` with `level`, `source` (`file`, `override` or `default`), `ref`, `evaluated`, `reviewBy`,
   `runners`, `auto`, `decisions`, `warning`, `kept`, `line`, `agents` and `seats`. `decisions` is `issue`, `pr` or `ask`,
   what the file's `decisions:` line says, and `issue` without one: `issue` files each decision a run makes on its own
   as an issue labelled `decision`, `decisions: pr` writes each one into the pull request body under
   `## Run decisions` and files no issue, `ask` asks the user instead. `auto` says whether a run with the option `auto` may
   start: it is `true` only when the file says `auto: true` and `decisions: issue` or `decisions: pr`.
   `runners.<role>` is `agy` or `claude` for each of `workflow-design`, `workflow-approach` and `issue-planner`: what the file's `runners:`
   block says for the role, and otherwise its default, `claude` for `workflow-design` and `agy` for the other two. A
   missing or ignored file gives every role its default. `<level>` overrides the level only, and nothing overrides
   the runners for one run. `agents.<name>` is `{model, effort, fallback}` for each of `workflow-design`, `workflow-approach`,
   `workflow-worker` and `issue-planner` the level runs.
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
7. **Running an agent on agy.** `workflow-design` in `workflow`, and `issue-planner` in `plan-issues` and in the cut of a
   `workflow` run start by their runner, `runners.<role>`, as `<plugin>/scripts/agy-agent.sh --help` says, with the `<dir>` the skill names.
   `runners.workflow-approach` moves one call alone, the second widening when a `workflow` run compares approaches, and
   `<plugin>/skills/workflow/approaches.md` says how it starts and what follows when `agy` cannot take it.
