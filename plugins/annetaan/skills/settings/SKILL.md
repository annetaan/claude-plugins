---
name: settings
description: Proposes the repository's settings - the level, which sets the model and effort that workflow's design, implementation and review and the planner of plan-issues get, the runners, whether express mode is on and how a run settles the decisions it makes on its own (`decisions`, `issue`, `pr` or `ask`), and how many runs ex-drive starts at once (`drive-runs`). With a valid settings file it first asks, in one call, whether to keep the level or research a recommendation, which of the agents that can run on `agy` run there (the runners), whether express mode is on and `decisions`, and then, when the answers leave express mode on, `drive-runs`. Only when the user asks for research, or when there is no valid file, does it read the `Level:` lines of the pull requests merged since the last evaluation and have an evaluator read the code, and then it asks which level to use, `standard` or `high`. It writes the answers into `.claude/annetaan-settings.md` in a git worktree of its own, commits it on a new branch, pushes it and opens a pull request into the default branch, and leaves its merge to the user. /annetaan:cleanup removes the worktree and the branch afterwards. Use it only when the user names this skill or invokes /annetaan:settings, because it pushes a branch and opens a pull request on GitHub.
---

# settings

`settings` proposes the repository's settings, the level, the runners, whether express mode is on, `decisions` and
`drive-runs`, which `.claude/annetaan-settings.md` on origin's default branch holds. `decisions` says whether a run files
the decisions it makes on its own as issues (`issue`), writes them into the pull request body (`pr`) or asks the user
(`ask`). `drive-runs` says how many runs a new drive of `/annetaan:ex-drive` starts at once.
**The settings** in `<skills>/workflow/SKILL.md` says what the level picks.

A repository with a valid settings file gets the questions first, and one of them is whether to keep the level or
research a recommendation. Without a valid file, the research comes first.

**The research** has two parts. Every workflow run ends its pull request body with a `Level:` line that records the
level it ran at and how its review went, after `Phase:` lines that record when each phase started and ended. This skill
reads those lines from the pull requests merged since the last evaluation, with which of those pull requests were
reverted or fixed on the same lines within 14 days, and has an evaluator read the code. It also lists the runs
`<MAIN>/IMPOSSIBLE.md` holds, the ones that stopped with no pull request, that ran on other models than the chosen
level and runners give, so the user can try them again.

The choice lands as a pull request that the user merges.

## Paths: `$SETTINGS`

**`$SETTINGS` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$SETTINGS` is not a shell variable. Replace it with the real absolute path whenever you run bash or write a path for the
user. Collapse the `..` in a path, so that the command text names
`<plugin>/scripts/settings.sh` and not `$SETTINGS/../../scripts/settings.sh`. `<skills>` is `$SETTINGS/..`.

**`<plugin>` below means `$SETTINGS/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed, as `<skills>` is.

This skill uses these files:

- the script `<plugin>/scripts/settings.sh`, written `settings.sh` below, for `show`, and `history` with its `--since <YYYY-MM-DD>`
- the script `<plugin>/scripts/worktree.sh`, written `worktree.sh` below, for `start`, `create`, `proposal` and
  `propose`
- the script `<plugin>/scripts/include.sh`, for `remember` and `share` through steps 3 and 4 of **The worktree**
- the script `<plugin>/scripts/cleanup.sh`, for `run` in **Ending with nothing changed**
- `<skills>/workflow/worktree.md`, which you read when **The worktree** below starts and not before, for steps 3 and 4 of
  its **The worktree** and for **Ending with nothing changed**
- `<plugin>/shared/between-skills.md`: **Issues in a report**, for how a URL stands in a report
- `$SETTINGS/roles/evaluate.md`, the role of the evaluator

**Language**: talk to the user in the user's language. Write the body of the settings file, the commit message and the
pull request in the repository's language.

## The order

`source` of the `show` JSON (**The current settings**) picks the case, and nothing else does. `file` means that the
settings file is there and valid. `default` means that there is none, or that it was ignored, and `warning` then says why.

| Case | Order |
| --- | --- |
| `file`, level kept, nothing changes | The current settings, The questions, end |
| `file`, level kept, something changes | The current settings, The questions, The worktree, Write, The pull request |
| `file`, research | The current settings, The questions, The worktree, The history, The evaluator, The proposal with the level question, Write, The pull request |
| `default` | The current settings, The worktree, The history, The evaluator, The proposal, The questions, Write, The pull request |

## Before you start

This skill pushes a branch and opens a pull request on GitHub. **Start it only when the user names it or invokes
`/annetaan:settings`.**

**The `file` case answers fast.** Before its questions, run the three commands of **The current settings** and nothing
else, and read no other file.

## The current settings

Run these two in parallel, in one turn:

```bash
<plugin>/scripts/worktree.sh start
<plugin>/scripts/settings.sh show .
```

`start` prints `main`, which is `<MAIN>`, and `defaultBranch`, which **Sharing `.worktreeinclude`** needs.

- A `stop`: quote `message` and end.
- A null `defaultBranch`: say that origin's default branch cannot be read, and end.

`show` prints **the `show` JSON**. Keep it. It is read from origin's default branch and from nowhere else, so this skill
takes no branch argument.

- A null `ref` means origin's default branch could not be read: quote `warning` and end.
- Otherwise `<base>` is `ref` without `origin/`.

Then look for an open settings pull request:

```bash
<plugin>/scripts/worktree.sh proposal settings <base>
```

A non-null `pr`: give its `url`, say that merging or closing it is the user's job and that either lets this skill run
again, and end.

A non-zero exit of any of the three: quote the error and end. No worktree exists yet, so nothing is removed.

In the `file` case, show the current values in a few lines: `level` with `evaluated` and `reviewBy`, the roles of
`runners` on `agy` and those on `claude`, `express`, `decisions`, and `warning` when it is set. Then take **The questions**.

In the `default` case, print `line`, and `warning` when it is set, say that the research starts, and take **The
worktree**. **The proposal** shows the current values.

## The questions

Ask these four in one `AskUserQuestion` call. The first one depends on the case. Up to two more calls follow it, the
follow-up on `decisions: ask` and the question on `drive-runs`.

```
AskUserQuestion:
  1. file:    Keep the level at <level>, or research a recommendation?
     - Keep <level>
     - Research a recommendation - reads the merged pull requests and has an evaluator read the code, which takes minutes
     default: Which level should this repository run at?
     - standard
     - high
  2. Which agents should run on agy? Now on agy: <the roles on agy, or none>. Every agent left out runs on Claude. (multiSelect)
     - workflow-design - the design session of workflow
     - workflow-design-reviewer - the design review of a standalone workflow run
     - issue-planner - the planner of plan-issues
  3. Run express mode in this repository?
     - On
     - Off
  4. How should a run settle the decisions it makes on its own?
     - issue - file each one as an issue labelled decision
     - pr - write each one into the pull request body
     - ask - ask you before the pull request; express mode cannot run
```

What is current is what the `show` JSON says.

1. In the `file` case, `Keep <level>` comes first and carries `(Recommended)`. When `reviewBy` is before today,
   `Research a recommendation` comes first and carries it instead. In the `default` case, the proposed level carries it.
2. Each role that `runners` has on `agy` carries `(Recommended)`. A picked role runs on `agy`, on the Antigravity CLI
   when it can take the run and on Claude otherwise. A role left out runs on `claude`, always on Claude.
3. The option that keeps `express` comes first and carries `(Recommended)`. `On` lets `/annetaan:ex-workflow` run here,
   which asks only a question that cannot be taken back and merges its pull request once the checks pass, and
   `/annetaan:ex-drive`, which keeps starting `/annetaan:ex-workflow` in Herdr.app tabs and looks at GitHub again every
   2 minutes.
4. The option that keeps `decisions` carries `(Recommended)`.

**Express mode and `decisions: ask` do not go together**: `settings.sh show` prints `express` `false` with `ask`. When
the answers are `On` and `ask`, ask once more, straight after the call, and take both answers from that one:

```
AskUserQuestion: Express mode and decisions: ask do not go together. Which one?
  - Keep decisions: ask, express off
  - Turn on express, decisions: issue
  - Turn on express, decisions: pr
```

**When express mode is on by these answers, the follow-up's included, ask for `drive-runs`** in a call of its own, before
anything below. With express mode off, do not ask it.

```
AskUserQuestion: How many runs should ex-drive start at once?
  - 1
  - 2
  - 3
  - <the current value> - only when it is above 3
```

The current value is `driveRuns.runs` of the `show` JSON, or 2 when that is null, and its option carries `(Recommended)`.
When `driveRuns.problem` is not null, quote it before the question. Other takes any other whole number from 1.

**Other on any question of this section, or on the level question of The proposal, means stop**, except on the question on
`drive-runs`. There, Other that asks to stop means stop, a whole number from 1 is the answer, and any other text gets the
question asked again.

On a stop, while `<WT>` does not exist, end: there is nothing to remove. Once it exists, take **Ending with nothing
changed** in `<skills>/workflow/worktree.md`.

Then go on by the case:

- `file`, `Keep <level>`: hold the answers, after the follow-up, against `runners`, `express` and `decisions` of the
  `show` JSON. When `drive-runs` was asked, it is a change too when the answer differs from the current value above, or
  when `driveRuns.problem` is not null, whatever the answer. When it was not asked, nothing about it is a change. With no
  change at all, say in one line that nothing changes, and end. Otherwise take **The worktree**, then **Write**.
- `file`, `Research a recommendation`: take **The worktree**, then **The history**. The answers to 2 to 4 and on
  `drive-runs` stand and are not asked again.
- `default`: take **Write**.

## The worktree

Read `<skills>/workflow/worktree.md` now. Run steps 3 and 4 of **The worktree** in it with `<base>`: `worktree.sh create <base> --kind propose`
with the question of **Files `.worktreeinclude` does not name** when it reports `unlisted` and **Sharing `.worktreeinclude`**, then enter `<WT>`. Print `worktree <WT> base <base>` once.

## The history

```bash
<plugin>/scripts/settings.sh history <WT>
```

It reads the pull requests merged after the settings file's `evaluated` date. When the user names another start date,
add `--since <YYYY-MM-DD>`, and that date takes the place of `evaluated`. Beside `groups` and `unread`, the JSON holds
`reverts`, the revert rate and the rate of fix pull requests that change the same lines within 14 days across every
pull request it read, and `phases`, the time per phase from the `Phase:` lines. `designRunners` gives the same two rates per runner of the design session (`agy`,
`claude`, `none`), with `reviewed`, the runs whose issue holds a design comment with a `## Design review` section, and
the `taken`, `rejected` and `missed` answers of those reviews; each run carries `designRunner`, `issue` and
`designReview`, where `missed` lists each rejected finding a fix pull request changed a named path of within 14 days.
Each group, `reverts`, each entry of `designRunners` and each phase carry a `sampleNote` when ten or
fewer runs stand behind them, and `null` otherwise.

`impossible` holds the runs that stopped with no pull request: `path`, the clone's `<MAIN>/IMPOSSIBLE.md` that
`flow.sh impossible` writes and `.git/info/exclude` keeps out of git as `/IMPOSSIBLE.md`, `entries`, one per run with
`date`, `request`, `level`, `source`, `runner`, `model`, `reason`, `check`, `missing` and `report`, empty when the file
is missing, and `signatures`, the `model` a run would carry now, per level and per runner, as
`signatures.<level>.<runner>`, where `<runner>` is that of `workflow-design`. An entry whose `model` differs from
the signature of a level and runner ran on other models than that pair gives, and may go through now.

A `stop` with `gh`: quote `message` and take **When the research cannot finish** under **The evaluator**.

## The evaluator

First read what each level gives, from the one place that holds it:

```bash
<plugin>/scripts/settings.sh show <WT> standard
<plugin>/scripts/settings.sh show <WT> high
```

```
Agent(subagent_type: "annetaan:settings-evaluator", description: "evaluate the level",
      prompt: "Read $SETTINGS/roles/evaluate.md first and follow the role it describes.\n\nsettings.sh show:\n<the show JSON>\n\nThe agents and seats at each level:\nstandard: <agents and seats of show standard>\nhigh: <agents and seats of show high>\n\nThe settings file now:\n<the output of git show <ref>:.claude/annetaan-settings.md, or none>\n\nsettings.sh history:\n<the JSON of history>\n\nToday: <YYYY-MM-DD>\n\n<the worktree line>")
```

`<the worktree line>` is the text of `<skills>/workflow/prompts/worktree-line.md`, with the real paths for `<WT>` and
`<MAIN>`. The evaluator runs as its frontmatter says, so the call passes no `model` and no `effort`.

Keep the session alive until **Write** has its body. When it cannot start, say why and take the next paragraph.

**When the research cannot finish**, take **Ending with nothing changed** in `<skills>/workflow/worktree.md`, and write
nothing. In the `file` case, add that running this skill again and keeping the level writes the other answers.

## The proposal

Show:

- in the `default` case, the current values of the `show` JSON: the level, its source, `evaluated`, `express`,
  `decisions` and `runners`, one line per role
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
- the proposal and its three reasons
- the `unread` entries of `history`, one line each as `#<pr>: <line>`, saying that no level reads them. Nothing when the list is empty
- the entries of `impossible.entries` whose `model` differs from `impossible.signatures.<proposed level>.<runner of
  workflow-design>`, one line each with `date`, `request`, `reason`, `check`, `missing` and `report`, under a line saying that
  these runs stopped on other models than the proposal gives. The runner is the answered one in the `file` case and the
  current one in the `default` case. Nothing when there is none
- the file `.claude/annetaan-settings.md` as **Write** gives it after research, with the proposed level. `runners`,
  `express` and `decisions` hold the answers in the `file` case and the current values in the `default` case, where
  nothing is asked yet and `<the drive-runs lines>` is `driveRuns.lines`
- the branch `settings/<stamp>`, where `<stamp>` is `<name>` without `propose-`, and `base: <base>`

In the `default` case, take **The questions** next. In the `file` case, ask for the level alone, with the proposed one
`(Recommended)`, then take **Write**:

```
AskUserQuestion: Which level should this repository run at?
  - standard
  - high
```

## Write

Write `<WT>/.claude/annetaan-settings.md` in one of two forms.

**After research**, in either case, write the whole file, also when the level comes out the same, because the dates
move. When the level answer differs from the proposal, first `SendMessage` the evaluator "the user chose <level>" and
take its new `Body:`.

```markdown
---
level: <level>
runners:
  workflow-design: <agy or claude>
  workflow-design-reviewer: <agy or claude>
  issue-planner: <agy or claude>
express: <true or false>
decisions: <issue, pr or ask>
<the drive-runs lines>
evaluated: <today>
review-by: <today + 90 days>
<each line of kept>
---
<the body>
```

`<the drive-runs lines>` is `drive-runs: <answer>` with express mode on. With it off, it is every line of
`driveRuns.lines` of the `show` JSON, verbatim and in its order, a bad one too, and nothing when that is empty.

`<each line of kept>` is every line of `kept` of the `show` JSON, verbatim and in its order, nothing when it is empty.
They are the keys this skill does not set, such as `exclude-labels` and `merge-resolver`, and the file keeps them.

**With the level kept**, edit the file in place. Change only what makes `runners`, `express` and `decisions` hold the
answers, and add a line that is missing only where its default is not the answer. The defaults are `claude` for
`workflow-design`, `agy` for the other two roles, `express: false` and `decisions: issue`. Every other front matter line
stays as it is and where it is, `level`, `evaluated` and `review-by` among them. Hold the answers against the lines of
the file, not against the `show` JSON: a file with `express: true` and `decisions: ask` shows `express` `false`, so
moving `decisions` to `issue` with express `Off` also has to write `express: false`.

`drive-runs` changes in place too, and only when it was asked:

- one good line with another number than the answer: change the number where it is
- no line: add `drive-runs: <answer>` after `decisions:`, or after `express:` when there is no such line, and only when the
  answer is not 2, its default
- `driveRuns.problem` not null: put the one line `drive-runs: <answer>` where the first of `driveRuns.lines` stands, and
  remove the others, the indented ones included

With express mode off, touch no `drive-runs` line.

**In both forms**:

- The file never holds `express: true` with `decisions: ask`.
- Correct each statement in the body that the answers make wrong, such as a section on express mode. Nothing else in the
  body changes: the reasons for the level and what is told as history stay.
- When `git -C <WT> check-ignore -q .claude/annetaan-settings.md` exits 0, say that the path is ignored in this
  repository and that the commit adds it all the same.

Claude Code asks before it writes under `.claude/`. That is expected. Then show `git -C <WT> diff --stat`, or
`git -C <WT> status --short` when the file is new.

## The pull request

Run `mktemp -d` once. Its directory is `$TMP`. Write the body to `$TMP/pr.md`, in the repository's language:

- **After research**: the chosen level and the proposed one, the chosen runners and the current ones when they differ,
  the chosen `express` and `decisions` and the current ones when they differ, `drive-runs` the same way when it was
  asked, the three reasons, the groups of `history` as a table with the columns **The proposal** shows, its lines for
  `reverts`, `designRunners`, the runs' design reviews and `phases`, each `sampleNote` that is not null, and `since`.
- **With the level kept**: one line per changed setting, `drive-runs` among them and a runner per role, with its old and
  its new value, and a line saying that the level was not evaluated and stays at `<level>`, with `evaluated` and
  `review-by` unchanged.

The old value of `drive-runs` is the current value of **The questions**, and `driveRuns.lines` as the file has them when
`driveRuns.problem` is not null.

No line of it starts with `Level: ` or `Phase: `, because those prefixes mark a workflow run's record. Write the subject
in the repository's commit style, as `git log` shows it.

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
- after research, the chosen level, and the proposed one when they differ, then the chosen runners, one line per role,
  `express`, `decisions` and, when it was asked, `drive-runs`
- with the level kept, each changed setting, `drive-runs` among them, with its old and its new value, as the pull request
  body gives them, and that the level was not evaluated
- the next steps, in order: merge the pull request, after which the next run of `workflow` or `plan-issues`
  reads the new settings from the default branch; then
  `/annetaan:cleanup <PR number>`, which removes the worktree and the branch
- the `.worktreeinclude` pull request URL, when **Sharing `.worktreeinclude`** opened or updated one. It is a second
  pull request for the user to merge, and `/annetaan:cleanup <its number>` removes its worktree
- after research, the entries of `impossible.entries` whose `model` differs from `impossible.signatures.<chosen level>.<chosen
  runners.workflow-design>`, one line each with `date`, `request`, `reason`, `missing` and `report`, and that after the merge the user
  can pick any of them to run again with `/annetaan:workflow`. Nothing when there is none. Nothing reruns on its own,
  and no entry leaves `IMPOSSIBLE.md`

## Rules

- Write the settings file only, and never in `<MAIN>`, except the `.git/info/exclude` lines `create` adds, the `<MAIN>/.worktreeinclude` lines below, and the pull request **Sharing `.worktreeinclude`** opens or updates.
- Write nothing before the answers, except the `.git/info/exclude` lines `create` adds, the `<MAIN>/.worktreeinclude` lines
  the answers of **The worktree** add, as **Files `.worktreeinclude` does not name** in `<skills>/workflow/worktree.md`
  says, and the pull request **Sharing `.worktreeinclude`** opens or updates. The answers are those of **The questions**
  and, after research in the `file` case, that of the level question in **The proposal**. In the `file` case nothing at
  all is written before **The questions** are answered.
- A stop before the pull request step takes **Ending with nothing changed** in `<skills>/workflow/worktree.md` when
  `<WT>` exists, and removes nothing when it does not.
- Never merge, and never update an open pull request, other than the `.worktreeinclude` one that **Sharing `.worktreeinclude`** updates.
- After a context summary, take `<WT>` again from the `worktree` line.
