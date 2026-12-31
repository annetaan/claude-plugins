# How the skills work together on GitHub

This file holds what the skills that work on GitHub agree on between them: the labels, the comments, how they name an
issue to the user, the commands and how they write to GitHub. It also holds how `plan-issues`, `workflow` and `try-it`
agree to ask a question the user can try before deciding. The skills read the sections their files name.
The planned issue and its body are in `format.md`, next to this file.

## The skills

| Skill | What it does |
| --- | --- |
| `plan-issues` | designs one initiative or other large request in broad strokes, cuts it into planned issues, and files them, with blocked-by relationships between them, and, for a request that is a roadmap entry, the `Roadmap:` line on one planned issue of the last stage |
| `workflow` | carries one issue, planned or any other, in one run and one pull request that closes it; a run that a drive started may cut the issue instead, into planned issues that can run in parallel, with no approval |
| `ex-workflow` | runs `workflow` in express mode, merges its pull request and cleans up |
| `cleanup` | runs once the user has merged a run's pull request, and tidies up what the run left behind |

## Principle

**GitHub holds the state.** The issues, their labels, their relationships, their comments and the pull requests say
which work is open, who has it and what it waits on. A run's own progress is in its worktree, on the machine that
started it, until its pull request opens.

## Requirements

- `gh` 2.99.0 or later, the version the whole plugin needs for `gh pr create --attach`. It carries `--blocked-by` and
  the `blockedBy` field of `gh issue` that these skills use. Stop reason `gh`.
- `gh` logged in. Stop reason `gh-auth`.
- Issues turned on in the repository. Stop reason `issues-off`.

`start.sh check --issues` checks all three and the clone:

```bash
start.sh check --issues
```

## The drive-issues plugin

"A drive" in these files is the `drive` of the plugin `drive-issues`. It starts the skill its settings file maps an
issue's label to on open issues that wait on nothing and that a person marked with the label `auto`, and on the planned
issues a run cut such an issue into. No skill adds `auto`. Its `deps` keeps the blocked-by relationships of these issues
true.

## Labels

| Label | What it means |
| --- | --- |
| `planned` | Planned before it was filed. Its body holds the goal, the design and the decisions. |
| `doing` | Work has started: a person's run took this issue. |
| `driving` | A drive of the drive-issues plugin runs this issue. It adds and removes this label. |
| `ask` | A decision only you can make. The issues it blocks wait until you close it. |
| `auto` | A drive of the drive-issues plugin may start this issue. Only a person adds this label. |
| `decision` | A design decision a workflow run made on its own. Read it, then close it. |

`deps-dashboard`, `drive-dashboard` and `queue-dashboard` issues are no work: skills reading open issues leave them out.

**`issue.sh take`, `open`, `planned` and `cut`, and `flow.sh decisions`, make sure a label exists before they first add
it**, with the color and the description from the table both scripts share, `<plugin>/scripts/pure/github-issue.ts`. A
label the repository already has is reused as it is and never overwritten.

A `workflow` run from an issue adds `doing` to its one issue: with `issue.sh take` on the issue its request names, which also assigns that issue to the person running it and
takes a planned issue as any other; or with `issue.sh open`, which files the request as a new issue labelled `doing`
and assigned to that person. `take` assigns the issue first, reads it again, and only then adds `doing`. It stops
`assigned` on an issue someone else is assigned to, stops `ask` on one labelled `ask` that is assigned to nobody, and
writes nothing on one the person is assigned to that already carries `doing`. A person may add it by hand. Nothing else
adds it, no skill takes it off, and it stays on a closed issue. It means a person took the issue.

A run learns from GitHub alone that a drive started it: `take --express`, on an issue that is assigned to the login
alone and carries `driving` and no `doing`, writes nothing and prints `driven` true. On any other issue it goes on as a
person's run, as `take` without `--express` always does, and prints `driven` false. `flow.sh begin` keeps the
answer in `run.json`, as the `mode` `driven`. Right before the merge of such a run, `flow.sh merge` reads
the issue again. It stops `closed` when the issue is closed, unless the pull request is already merged, and
`not-driven` when the issue is open and the drive no longer holds it that way. The drive takes `driving` and the
assignee off when it gives the issue back, after a stop with `ask` and a comment, and it never runs an issue labelled
`doing`.

`ask` means an issue waits on the user: one that asks a decision, one a drive gave back, or a planned issue whose filing
by `issue.sh cut` is not complete. No drive starts such an issue. `cut` files each planned issue with `ask` and takes it
off once each is a sub-issue of the issue that was cut and blocks it. After a cut that failed halfway it stays until the
user removes it.

## Comments

Every comment a skill's main session posts starts with a bold marker, then the text.

| Marker | Posted by |
| --- | --- |
| `**[workflow]**` | `workflow`, on the issue its run carries: its design, as one comment starting with `**[workflow]** Design` that `issue.sh design` posts and rewrites in place; and one starting with `**[workflow]** Nothing left` that `issue.sh nothing-left` posts before it closes an issue that was cut and has nothing left to build |
| `**[plan-issues]**` | `workflow`, on an issue that a run a drive started cut: one comment starting with `**[plan-issues]** Cut` that lists the planned issues, which `issue.sh cut` posts and rewrites in place |
| `**[stopped]**` | any skill that carries an issue, `workflow` in an express run, through `issue.sh stopped`: why the run stops without a merge, or what it asks. The return comment of a drive links the latest one of the run |
| `**[explain-decision]**` | `explain-decision`, one comment with a picture per open `decision` issue, whose last line `annetaan <plugin version> / explain-decision <version>` names the plugin version and the version of the explanations; one of a newer version replaces it, and the user who runs the skill then has their own older ones deleted |
| `**[pr-humans]**` | `pr-humans`, on a pull request: how people took part in it, as one comment that `pr-humans.sh post` posts and rewrites in place |

A comment whose first line starts with another bold `**[<name>]**` marker is from a skill of another plugin, such as
drive-issues. **One with no marker is from a human**, and a skill reads it as one.

`issue.sh design` takes a file whose last `## Files` section holds one line per part of a file the change touches,
``- `<path>`: append``, ``- `<path>`: section <name>`` or ``- `<path>`: wide``. Only
`issue.sh design` writes the design comment. It puts `Issue text: ` and the fingerprint of the issue on line 3, so that a
drive can compare the files with those of other issues while the issue's text stays as it was. The README of drive-issues
has the recipe
([What a skill must do for the drive to run it](../../drive-issues/README.md#what-a-skill-must-do-for-the-drive-to-run-it)).

An issue that carries the `**[plan-issues]** Cut` comment, `filing <k> of <total>` or `complete`, is never cut again.
Only `issue.sh cut` writes that comment, and nothing deletes it.

The review of a pull request lives in the review files
of its work report (the `workflow` skill), so a pull request carries no review-thread markers.

## Issues in a report

Every report to the user names an issue or a pull request by its full URL, such as
`https://github.com/<owner>/<repo>/issues/<n>`, never by a bare `#<n>`. The terminal turns a URL into a link that ends
at the first space, so the user reaches a decision to tick in one click. A report format in a skill that writes `#<n>`
means that URL. A decision is `<issue URL> D<n> <question>`.

**A URL stands between spaces.** Nothing but a plain ASCII space or a line break touches either end of a URL in a
report: no bracket, comma, full stop, colon or quote, and, in a language written without spaces between words, no
particle or full-width punctuation either. Write the URL bare, never inside backticks, quotes or a Markdown link. The
backticks around a report format in a skill are notation and never reach the output. Whatever touches the URL becomes
part of that link, and the click opens the wrong page. Write `https://github.com/<owner>/<repo>/pull/466 (fix/212 into
main)`, never `https://github.com/<owner>/<repo>/pull/466(fix/212 into main)` or
`https://github.com/<owner>/<repo>/pull/466.`
The rule also holds where a report format in a skill puts punctuation right after `#<n>` or a URL: the output puts a
space between them, as in `(waits on https://github.com/<owner>/<repo>/issues/7 , closed without a merge)`.

Every URL comes from `planned-issue.sh` or from the command that names the issue, never from one put together by hand:

- `url` of the planned issue and of each entry of `waitsOn` in `planned-issue.sh show <issue>` (`planned-issue.sh --help`)
- the `url` that each write of `issue.sh` prints
- `pr.url` of an entry of `cleanup.sh`

The progress lines a run prints, such as `run <name>` or `conflict try 1 of 3 on #<m>`, the headers of
`AskUserQuestion` and everything written to GitHub keep `#<n>`. GitHub draws a link from `#<n>` on its own pages.

## A question to try

A `workflow` run from an issue and `plan-issues`'s phase 1 ask their open questions in the conversation. A question that
carries a `Try it: <what would be built for each option>` line is asked as any other, with one more option,
`Try it before deciding`, whose description is the `Try it:` text.

- **A question with a `Try it:` line and four options** goes back to its writer, the design session or the planner,
  to drop one, the way a question with no `Only you know:` line goes back. With the added option it would not fit
  one `AskUserQuestion`, which holds four options at most.
- **When the user picks `Try it before deciding`**, Write the question, as the writer gave it, to
  `<dir>/question.md`, then load `Skill(skill: "annetaan:try-it", args: "<dir>")` and follow it. `<dir>` is
  `<WORKDIR>/scratch/try-it/<n>` in `workflow` and `$TMP/scratch/try-it/<n>` in `plan-issues`, `<n>` the question's place
  in the order the writer gave, from 1.
- **The `Picked: <answer>` line the skill prints is that question's answer.** It goes back to the writer with the
  answers to the other questions, the way those are sent. The run does not stop and starts nothing new.

## Commands

Claude Code asks before it runs a command no rule matches, and the run waits on the user. The skills therefore keep to
single commands, which a rule can match.

- **One command per Bash call.** Each Bash call runs one command as the skill shows it, with every path and value
  written out in full.
- **What a call never holds.** Shell variables, `$(...)` or `<(...)`; loops or heredoc scripts; chaining with `;`,
  `&&`, `||` or `|`. The exception is an allowlisted script reading a quoted heredoc, such as
  `planned-issue.sh lint - <<'EOF'`. A `|` inside the quoted `--jq` expression of a `gh` command is part of that one
  command.
- **Reading output.** Read a command's output whole. Never filter it with `jq`, `awk`, `sed`, `grep` or `python`.
  When the output is too long and saved to a file, read that file with Read.
- **Writing files.** With Write, or with one command's own redirect (`> "$TMP/<name>"`).
- **Reading plugin files.** With Read, not `cat`.

## Writing to GitHub

**Every write you make yourself to an issue, a relationship, a label or a comment goes through `issue.sh`**, which is
`<plugin>/scripts/issue.sh`, next to `planned-issue.sh`. A script that writes as part of its own work, such as
`flow.sh decisions` or the script of `explain-decision`, writes by itself. Reads stay with `gh` and `planned-issue.sh`. `issue.sh --help` gives each
subcommand, the output of each write, each stop with what it adds, and the order of the checks.

**`planned-issue.sh` and `issue.sh` stay two scripts, one that only reads and one that writes.** Claude Code allows a
command by the path it starts with, so a user can allow `planned-issue.sh` without allowing the writes of `issue.sh`.

**What a stop asks of the model.** A stop prints `status` `stop` with a `reason`; exit 1 is handled as a command that
failed.

- `malformed` of `design`: the `## Files` section its `lines` belong to goes back to the design session, and the call runs again.
- `malformed` of `cut`: the plan goes back to the planner with the problems in `lines`, and the call runs again.
- `lint`: the body goes back to the planner, and the call runs again with the body that
  comes back.

**A stop that a skill's step does not name is a failure of that step**, reported with what was written, as for a
command that fails halfway.
