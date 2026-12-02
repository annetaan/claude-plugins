# Reading the level

This file holds how a skill reads the repository's level and what it does with it. The main sessions of `workflow`,
`pj-plan`, `pj-auto` and `level` read it, each from the paragraph in its own
files that names the directory `level.sh` runs in and whether `<level>` comes from the args.

1. Run `<plugin>/scripts/level.sh show <dir> [<level>]` with the `<dir>` the skill names. `<level>` is the value of
   `level=<level>` in the args, `standard` or `high`, and is left out when the args carry none. The level and the
   runner are read from `.claude/annetaan-level.md` on origin's default branch, and from nowhere else.
2. It prints `status: ok` with `level`, `source` (`file`, `override` or `default`), `ref`, `evaluated`, `reviewBy`,
   `runner`, `warning`, `line`, `agents` and `seats`. `runner` is `agy` or `claude`: `claude` only when the file is
   valid and says so, and `agy` otherwise. `<level>` overrides the level only, and nothing overrides the runner for
   one run. `agents.<name>` is `{model, effort, fallback}` for each of
   `workflow-design`, `workflow-worker`, `pj-planner`, `pj-reviewer` and `pj-issue-writer` the level runs.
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
