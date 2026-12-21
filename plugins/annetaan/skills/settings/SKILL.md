---
name: settings
description: Proposes the repository's settings - the level, which sets the model and effort that workflow's design, implementation and review and the pj planner, project reviewer and issue writer get, the runners, whether express mode is on and how a run settles the decisions it makes on its own (`decisions`, `issue`, `pr` or `ask`). Reads the `Level:` lines of the pull requests merged since the last evaluation and has an evaluator read the code, asks four questions in one call, the level (`standard` or `high`), which of the agents that can run on `agy` run there (the runners), whether express mode is on and `decisions`, then writes them into `.claude/annetaan-settings.md` in a git worktree of its own, commits it on a new branch, pushes it and opens a pull request into the default branch, and leaves its merge to the user. /annetaan:cleanup removes the worktree and the branch afterwards. Use it only when the user names this skill or invokes /annetaan:settings, because it pushes a branch and opens a pull request on GitHub.
---

# settings

`settings` proposes the repository's settings, the level, the runners, whether express mode is on and `decisions`, which
`.claude/annetaan-settings.md` on origin's default branch holds, and re-evaluates the level.
**The level** in `<skills>/workflow/SKILL.md` says what the level picks. Every workflow run ends its pull request body
with a `Level:` line that records the level it ran at and how its review went, after `Phase:` lines that record when
each phase started and ended. This skill reads those lines from the pull requests merged since the last evaluation,
with which of those pull requests were reverted or fixed on the same lines within 14 days and how long pj-auto waited
on a person's decision, has an evaluator read the code, and lets the user choose the level, the runners, whether express mode is on and
`decisions`, whether a run files the decisions it makes on its own as issues (`issue`), writes them into the pull
request body (`pr`) or asks the user (`ask`).
The choice lands as a pull request that the user merges. It also lists the runs `<MAIN>/IMPOSSIBLE.md` holds, the
ones that stopped with no pull request, that ran on other models than the chosen level and runners give, so the user
can try them again.

## Paths: `$SETTINGS`

**`$SETTINGS` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$SETTINGS` is not a shell variable. Replace it with the real absolute path whenever you run bash or write a path for the
user. Collapse the `..` in a path, so that the command text names
`<plugin>/scripts/level.sh` and not `$SETTINGS/../../scripts/level.sh`. `<skills>` is `$SETTINGS/..`.

**`<plugin>` below means `$SETTINGS/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed, as `<skills>` is.

This skill uses these files:

- the script `<plugin>/scripts/level.sh`, written `level.sh` below, for `show`, and `history` with its `--since <YYYY-MM-DD>`
- the script `<plugin>/scripts/worktree.sh`, written `worktree.sh` below, for `start`, `create`, `proposal` and
  `propose`
- the script `<plugin>/scripts/include.sh`, for `remember` and `share` through steps 3 and 4 of **The worktree**
- the script `<plugin>/scripts/cleanup.sh`, for `run` in **Ending with nothing changed**
- `<skills>/workflow/worktree.md`, which you read for **The start check**, steps 3 and 4 of **The worktree** and
  **Ending with nothing changed**
- `<plugin>/shared/between-skills.md`: **Issues in a report**, for how a URL stands in a report
- `$SETTINGS/roles/evaluate.md`, the role of the evaluator

**Language**: talk to the user in the user's language. Write the body of the settings file, the commit message and the
pull request in the repository's language.

## Before you start

This skill pushes a branch and opens a pull request on GitHub. **Start it only when the user names it or invokes
`/annetaan:settings`.**

Run `worktree.sh start` as **The start check** in `<skills>/workflow/worktree.md` says. A `stop` ends the skill. Keep
`main` as `<MAIN>` and `defaultBranch` for **Sharing `.worktreeinclude`**. Run `mktemp -d` once. Its directory is `$TMP`.

## 1. The current level

```bash
<plugin>/scripts/level.sh show <MAIN>
```

- A null `ref` means origin's default branch could not be read: quote `warning` and stop, before anything is printed.
- Otherwise `<base>` is `ref` without `origin/`, and the level is read as `<plugin>/shared/level.md` says.

The level is read from origin's default branch and from nowhere else, so this skill takes no branch argument.

## 2. An open pull request

In `<MAIN>`, before any worktree exists, run:

```bash
<plugin>/scripts/worktree.sh proposal settings <base>
```

A non-null `pr`: give its `url`, say that merging or closing it is the user's job and that either lets this skill run
again, and stop. Exit 1: quote the error and stop.

## 3. The worktree

Run steps 3 and 4 of **The worktree** in `<skills>/workflow/worktree.md` with `<base>`: `worktree.sh create <base> --kind propose`
with the question of **Files `.worktreeinclude` does not name** when it reports `unlisted` and **Sharing `.worktreeinclude`**, then enter `<WT>`. Print `worktree <WT> base <base>` once.

## 4. The history

```bash
<plugin>/scripts/level.sh history <WT>
```

It reads the pull requests merged after the settings file's `evaluated` date. When the user names another start date,
add `--since <YYYY-MM-DD>`, and that date takes the place of `evaluated`. Beside `groups` and `unread`, the JSON holds
`reverts`, the revert rate and the rate of fix pull requests that change the same lines within 14 days across every
pull request it read, `phases`, the time per phase from the `Phase:` lines, and `decisionWaits`, the time pj-auto waited
for a person to tick a decision. `designRunners` gives the same two rates per runner of the design session (`agy`,
`claude`, `none`), with `reviewed`, the runs whose issue holds a design comment with a `## Design review` section, and
the `taken`, `rejected` and `missed` answers of those reviews; each run carries `designRunner`, `issue` and
`designReview`, where `missed` lists each rejected finding a fix pull request changed a named path of within 14 days.
Each group, `reverts`, each entry of `designRunners`, each phase and `decisionWaits` carry a `sampleNote` when ten or
fewer runs or waits stand behind them, and `null` otherwise.

`impossible` holds the runs that stopped with no pull request: `path`, the clone's `<MAIN>/IMPOSSIBLE.md` that
`flow.sh impossible` writes and `.git/info/exclude` keeps out of git as `/IMPOSSIBLE.md`, `entries`, one per run with
`date`, `request`, `level`, `source`, `runner`, `model`, `reason`, `check`, `missing` and `report`, empty when the file
is missing, and `signatures`, the `model` a run would carry now, per level and per runner, as
`signatures.<level>.<runner>`, where `<runner>` is that of `workflow-design`. An entry whose `model` differs from
the signature of a level and runner ran on other models than that pair gives, and may go through now.

A `stop` with `gh`: quote `message` and take **Ending with nothing changed** in `<skills>/workflow/worktree.md`.

## 5. The evaluator

First read what each level gives, from the one place that holds it:

```bash
<plugin>/scripts/level.sh show <WT> standard
<plugin>/scripts/level.sh show <WT> high
```

```
Agent(subagent_type: "annetaan:settings-evaluator", description: "evaluate the level",
      prompt: "Read $SETTINGS/roles/evaluate.md first and follow the role it describes.\n\nlevel.sh show:\n<the JSON of step 1>\n\nThe agents and seats at each level:\nstandard: <agents and seats of show standard>\nhigh: <agents and seats of show high>\n\nThe settings file now:\n<the output of git show <ref>:.claude/annetaan-settings.md, or none>\n\nlevel.sh history:\n<the JSON of step 4>\n\nToday: <YYYY-MM-DD>\n\n<the worktree line>")
```

`<the worktree line>` is the text of `<skills>/workflow/prompts/worktree-line.md`, with the real paths for `<WT>` and
`<MAIN>`. The evaluator runs as its frontmatter says, so the call passes no `model` and no `effort`.

When it cannot start, say why and take **Ending with nothing changed**. There is no fallback, because the evaluation is the
whole skill. Keep the session alive until step 7.

## 6. The question

Show, before you ask:

- the current level, its source, `evaluated`, `express`, `decisions` and the current `runners` of step 1's JSON, one
  line per role
- `since`, and one line per group of `history`: the level, the source, the runs, the send-backs per run,
  the findings per run, `reverted` with `revertRate`, `fixWithin14d` with `fixRate`, and its `sampleNote` when it is
  not null
- one line for `reverts`: the pull requests, `reverted` with `revertRate`, `fixWithin14d` with `fixRate`, and its
  `sampleNote` when it is not null
- one line per entry of `designRunners`: the runner, the runs, `reverted` with `revertRate`, `fixWithin14d` with
  `fixRate`, `reviewed`, `taken`, `rejected` and `missed`, and its `sampleNote` when it is not null. Nothing when the
  list is empty
- one line per run whose `designReview` is not null: `#<pr>`, its `taken` and `rejected`, and each `missed` entry as
  `DR<finding> fixed by #<fixedBy>`
- one line per entry of `phases`: the phase, the runs, the median and the mean in minutes, and its `sampleNote` when it
  is not null. Nothing when the list is empty
- one line for `decisionWaits`: `count` waits over `projects` projects, the median and the mean in hours, `open`
  waits still running, and its `sampleNote` when it is not null
- the proposal and its three reasons
- the `unread` entries of `history`, one line each as `#<pr>: <line>`, saying that no level reads them. Nothing when the list is empty
- the entries of `impossible.entries` whose `model` differs from `impossible.signatures.<proposed level>.<current
  runners.workflow-design>`, one line each with `date`, `request`, `reason`, `check`, `missing` and `report`, under a line saying that
  these runs stopped on other models than the proposal gives. Nothing when there is none
- the file `.claude/annetaan-settings.md` as it will be written: the front matter with `level`, the `runners:` block
  with one line per role from the answer, `express:` and `decisions:` from the answers, `evaluated: <today>` and
  `review-by: <today + 90 days>`, then each line of `kept` of step 1's JSON as it is, and the body
- the branch `settings/<stamp>`, where `<stamp>` is `<name>` without `propose-`, and `base: <base>`
- when `git -C <WT> check-ignore -q .claude/annetaan-settings.md` exits 0, that the path is ignored in this repository and
  that the commit adds it all the same

```
AskUserQuestion:
  1. Which level should this repository run at?
     - standard
     - high
  2. Which agents should run on agy? (multiSelect)
     - workflow-design - the design session of workflow
     - workflow-design-reviewer - the design review of a standalone workflow run
     - pj-planner - the planner of pj-plan and pj-auto's split step
     - pj-reviewer - the project reviewer of pj-auto's doctor step
  3. Turn on express mode in this repository?
     - Keep off
     - Turn on
  4. How should a run settle the decisions it makes on its own?
     - issue - file each one as an issue labelled decision, and let pj-auto go ahead on a reversible one
     - pr - write each one into the pull request body, and let pj-auto go ahead on a reversible one
     - ask - ask you before the pull request, and have pj-auto wait for your tick; express mode cannot run
```

The proposed level carries `(Recommended)`, and so does each role whose current `runners.<role>` of step 1's JSON is
`agy`. A role picked in the second question runs on `agy`, on the Antigravity CLI when it can take the run and on
Claude otherwise, and a role left out runs on `claude`, always on Claude. In the third, the option that keeps
`express` of step 1's JSON carries `(Recommended)`: `Turn on` lets `/annetaan:ex-workflow` run here, which asks only
a question that cannot be taken back and merges its pull request once the checks pass, and `/annetaan:ex-pj-auto`,
which drives a project asking nothing and merges the project's pull request once its checks pass, and
`/annetaan:ex-drive`, which keeps starting `/annetaan:ex-workflow` in Herdr.app tabs and looks at GitHub again every 2 minutes. In the
fourth, the option that keeps `decisions` of step 1's JSON carries `(Recommended)`. Other on any question means stop:
take **Ending with nothing changed**.

**Express mode and `decisions: ask` do not go together**: `level.sh show` prints `express` `false` with `ask`. When
the answers are `Turn on` and `ask`, ask once more, and write the file from that answer, so it never holds
`express: true` with `decisions: ask`:

```
AskUserQuestion: Express mode and decisions: ask do not go together. Which one?
  - Keep decisions: ask, express off
  - Turn on express, decisions: issue
  - Turn on express, decisions: pr
```

Other means stop, as above. These are the only questions.

## 7. Write

When the level answer differs from the proposal, `SendMessage` the evaluator "the user chose <level>" and take its new
`Body:`.

Write `<WT>/.claude/annetaan-settings.md`:

```markdown
---
level: <level>
runners:
  workflow-design: <agy or claude>
  workflow-design-reviewer: <agy or claude>
  pj-planner: <agy or claude>
  pj-reviewer: <agy or claude>
express: <true or false>
decisions: <issue, pr or ask>
evaluated: <today>
review-by: <today + 90 days>
<each line of kept>
---
<the body>
```

`<each line of kept>` is every line of `kept` of step 1's JSON, verbatim and in its order, nothing when it is empty.
They are the keys this skill does not set, such as `exclude-labels` and `merge-resolver`, and the file keeps them.

Claude Code asks before it writes under `.claude/`. That is expected. Then show `git -C <WT> diff --stat`, or
`git -C <WT> status --short` when the file is new.

## 8. The pull request

Write the body to `$TMP/pr.md`, in the repository's language: the chosen level and the proposed one, the chosen
runners and the current ones when they differ, the chosen `express` and `decisions` and the current ones when they differ, the three reasons, the groups of `history` as a table with the columns
step 6 shows, the lines of step 6 for `reverts`, `designRunners`, the runs' design reviews, `phases` and `decisionWaits`, each `sampleNote` that is not null, and
`since`. No line of it starts with `Level: ` or `Phase: `, because those prefixes
mark a workflow run's record. Write the subject in the repository's commit style, as `git log` shows it.

```bash
<plugin>/scripts/worktree.sh propose <name> <base> --prefix settings --path .claude/annetaan-settings.md --subject "<subject>" --title "<subject>" --body "$TMP/pr.md"
```

It commits the settings file alone on `settings/<stamp>`, pushes it and opens a pull request that is never a draft. Act on
what it prints:

- `opened`: go on to **Report to the user** with `url`.
- `unchanged`: say that the file is the same as on `<base>`, and take **Ending with nothing changed** in
  `<skills>/workflow/worktree.md`.
- `exists`: give `url`, say that merging or closing it is the user's job, that the commit is on `branch` in `<WT>` and
  was not pushed, and that `/annetaan:cleanup` removes both.
- `push-failed`: quote `message`, and say that the commit is on `branch` in `<WT>` and that `/annetaan:cleanup` removes
  both.
- `create-failed`: quote `message`, and say that `branch` is pushed with no pull request, and that `/annetaan:cleanup`
  removes the worktree and the branch on both sides.
- Exit 1: quote the error and stop, saying where `<WT>` is.

## Report to the user

Leave the worktree first: `ExitWorktree(action: "keep")`, or `cd <MAIN>` where that tool is not available. Then report:

- the pull request URL, standing between spaces as **Issues in a report** says
- the chosen level, and the proposed one when they differ
- the chosen runners, one line per role, `express` and `decisions`
- the next steps, in order: merge the pull request, after which the next run of `workflow`, `pj-plan`
  or `pj-auto` reads the new level and runners from the default branch; then
  `/annetaan:cleanup <PR number>`, which removes the worktree and the branch
- the `.worktreeinclude` pull request URL, when **Sharing `.worktreeinclude`** opened or updated one. It is a second
  pull request for the user to merge, and `/annetaan:cleanup <its number>` removes its worktree
- the entries of `impossible.entries` whose `model` differs from `impossible.signatures.<chosen level>.<chosen
  runners.workflow-design>`, one line each with `date`, `request`, `reason`, `missing` and `report`, and that after the merge the user
  can pick any of them to run again with `/annetaan:workflow`. Nothing when there is none. Nothing reruns on its own,
  and no entry leaves `IMPOSSIBLE.md`

## Rules

- Write the settings file only, and never in `<MAIN>`, except the `.git/info/exclude` lines `create` adds, the `<MAIN>/.worktreeinclude` lines below, and the pull request **Sharing `.worktreeinclude`** opens or updates.
- Write nothing before the answers of step 6, the four questions it asks in one call and the follow-up, except the `.git/info/exclude` lines `create` adds and the `<MAIN>/.worktreeinclude` lines the answers of step 3 add, as
  **Files `.worktreeinclude` does not name** in `<skills>/workflow/worktree.md` says, and the pull request
  **Sharing `.worktreeinclude`** opens or updates. A stop from step 3 up to the
  answers of step 6 takes **Ending with nothing changed** in `<skills>/workflow/worktree.md`, because `<WT>` exists by
  then. Steps 1 and 2 stop before any worktree exists, and need nothing removed.
- Never merge, and never update an open pull request, other than the `.worktreeinclude` one that **Sharing `.worktreeinclude`** updates.
- After a context summary, take `<WT>` again from the `worktree` line.
