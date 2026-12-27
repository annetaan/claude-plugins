# Contributing

## Adding a skill

Create `plugins/<name>/skills/<skill>/SKILL.md`. Everything under a plugin's `skills/` is picked up on its own.

Every change under `plugins/<name>/` needs a new version of that plugin:
[The plugin version](CLAUDE.md#the-plugin-version) says how it is written and checked.

`bash tests/run.sh` installs the dev dependencies when `node_modules` lacks them, then runs the type check, oxlint,
oxfmt and the tests in parallel. With no argument, as before a push, it runs the `quick` and `slow` tiers, plus the
`race` tier when the branch changes a plugin's lock, clock, fetch or worktree scripts, and the model check and the
replay, each when the branch changes what it reads. `bash tests/run.sh commit` runs the `quick` tier, plus the model
check under the same condition. `bash tests/run.sh pull-request` runs what `commit` runs, plus the replay under its
condition. `bash tests/run.sh runtime` runs what no argument runs but never the model check or the replay, and
`bash tests/run.sh main` runs the `quick`, `slow` and `race` tiers whatever the branch changes. `pnpm exec oxfmt`
formats the `.ts` files. The tests run through `plugins/annetaan/scripts/ts.sh --test`, which gives each test 600 s
under Bun (`bun test --timeout 600000`). A test file sets no timeout of its own.

A test of a plugin's code stands in `tests/<plugin>/`, with the fakes and fixtures only that plugin's tests use. A test
that spans plugins, or tests a tool, the runner or a test helper, stands in `tests/repository/`. `tests/helpers/` holds
the modules that tests of more than one of these directories import, and no test. The name of a test gives its tier:

| Name | Tier | Holds |
| --- | --- | --- |
| `<name>.test.ts` | `quick` | tests that finish in seconds |
| `<name>.slow.test.ts` | `slow` | tests that run whole scripts or real git |
| `<name>.race.test.ts` | `race` | tests that start scripts at the same moment |
| `<name>.model.test.ts` | `model` | the test of the model check |
| `<name>.ffmpeg.test.ts` | `ffmpeg` | tests that need ffmpeg and a browser, which `tests/run.sh` never runs |

The run fails and names a test that stands anywhere else or has another infix.

`tools/` holds the scripts a person or the runner starts with arguments, and the modules only those use. No test stands
in it. A script the runner starts is a line of `COMMANDS` in `tests/tiers.ts`.

The model check, `bash tools/model-check.sh`, searches the Quint models (`*.qnt`), and the replay,
`bash tools/drive-replay.sh`, compares the traces of one with the code. The README of the `drive-issues` plugin says
what each reads ([The model and the replay](plugins/drive-issues/README.md#the-model-and-the-replay)). The first search
downloads Quint's evaluator into `~/.quint`.

Test a decision as a pure function. A test that runs the whole script is for the calls it makes and their order, for
what it writes, and for a call that fails. Getting it wrong: a new rule for which issue goes first gets another tick in
`tests/drive-issues/drive.slow.test.ts`. It belongs in `tests/drive-issues/drive-pick.test.ts`. The fake commands of a
script test go through `tests/helpers/fake-commands.ts`, which answers them in the process that calls them. A test takes
its temporary directory, git environment and `git` from `tests/helpers/git-repository.ts`.

On each pull request, CI runs `bash tests/run.sh pull-request` under Node.js, `bash tests/run.sh runtime` on Linux under
Bun, and the `old-node` check. On each push to `main`, it runs `bash tests/run.sh main` on Linux and macOS under Node.js
and Bun. A pull request that changes `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `ts.sh`,
the workflows or the test runner also runs `bash tests/run.sh runtime` on Linux under Node.js. Only the `ci` job can
select the model check and the replay. It fetches Quint's evaluator before the tests with the workflow run's token,
because Quint's own download sends none.

mise is optional, and neither a plugin nor `tests/run.sh` calls it. With mise, `mise install` at the repository root
installs lefthook and the Node.js that `mise.toml` pins, the version CI's jobs set up, which
`tests/repository/mise-node.test.ts` checks. `node` then runs that version in the repository and in every worktree under
it. Without mise, install lefthook another way. `lefthook install`, run once per clone, sets the git hooks for every
worktree of the clone: pre-commit runs `bash tests/run.sh commit`, and pre-push runs `bash tests/run.sh` and skips a
push that only deletes branches. With `bun` on the `PATH`, `ts.sh` runs the tests under Bun, locally and in the hooks.
pnpm takes its version from `packageManager` in `package.json`. For mise to provide it as well, set
`idiomatic_version_file_enable_tools = ["pnpm"]` under `[settings]` in your global mise config.

The slash form is `/<plugin>:<directory name>`, such as `/annetaan:workflow`. The plugin name is prefixed for you, so a
directory never needs it in front of its own name.

Agent names share one namespace across every skill in a plugin. Prefix an agent with the skill that owns it
(`workflow-design`, `workflow-worker`) and the second skill will not have to rename anything. `issue-planner` is the one
exception: two skills start it, and its name is also a key of `runners` in the settings files of users.
`tests/annetaan/agent-pins.test.ts` holds the prefix. A role file, `skills/<skill>/roles/<role>.md`, is named after what
the role does, a verb such as `design`, `review` or `write`.

### Where a script goes

`skills/<skill>/scripts/` holds what that skill alone uses, and the plugin's `scripts/` what more than one of its skills
uses, or more than one plugin.

An installed plugin reads nothing outside its own directory, so a file that stands at the same path under `scripts/` in
two plugins is one file, kept in copies: change it in one and copy it whole to the others, and give a file that holds
something else another name.

`tests/repository/plugin-scripts.test.ts` holds both. In either directory, the modules with no I/O sit in `pure/`.

The renderer of `experience-video`, `plugins/annetaan/skills/experience-video/renderer/`, stands outside these rules. It
is a JavaScript package of its own, for two reasons: it installs npm packages and a browser, which no other script of
the plugins does, and part of it runs in a browser page. So it starts with `node` and not `ts.sh`, and oxlint and the
type check leave it out. It prints one JSON object, and exits 1 for an error in the story and 2 for one in the
environment. Its tests are `tests/annetaan/experience-video.ffmpeg.test.ts`, which `tests/run.sh` does not run. CI's
`video` job runs them when the skill changes.

### Pointing at a bundled file

Never write an absolute path like `~/.claude/skills/...` when a skill reads a script or a document it ships with.
Installed as a plugin, the real location is under `~/.claude/plugins/cache/annetaan/<plugin>/<version>/...`.

Write `${CLAUDE_SKILL_DIR}` instead. Claude Code replaces it in the body of a SKILL.md with the absolute path of
the skill's directory. Each skill here gives that path a short name near the top (`workflow` calls it `$FLOW`) and
uses the name from there on.

The replacement happens only in SKILL.md. A file the skill hands to a sub-agent, such as `workflow/roles/*.md`, is
read as plain text. It has to work the path out from where it was read, or take it from the prompt.

A file the main session reads on the skill's behalf, such as `workflow/from-issue.md`, has
no replacement either. Its SKILL.md names it with its full path, and the file uses the short name SKILL.md
gives. A file that uses that name says so in one line at its top.

A skill that reads another skill's file goes through its own directory, as `settings` of annetaan reads
`$SETTINGS/../workflow/worktree.md`.

The documents several skills of a plugin read sit in `plugins/<name>/shared/`. A SKILL.md that names one declares
`<plugin>` in its Paths section as `$<NAME>/../..`, beside `<skills>` when it also names another skill's file, writes it
as the real absolute path, and names the file `<plugin>/shared/<file>` with the `..` collapsed. A role file, or a file
the main session reads, takes the path from its prompt or from the name its SKILL.md declares, and writes
`shared/<file>` when it only labels it. `tests/repository/references.test.ts` resolves `<plugin>/` and `shared/` and
checks that the target exists.

A skill names an entry of the plugin's `scripts/` as `<plugin>/scripts/<entry>`, such as
`<plugin>/scripts/planned-issue.sh` in annetaan, and one of its own as `$<NAME>/scripts/<entry>`.
