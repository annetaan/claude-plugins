# How the pj skills work together

This file holds what `pj-plan`, `pj-auto`, `cleanup` and `pj-roadmap` agree on between them: who creates
the base branch, the labels, the comments, the pull requests, how they name an issue to the user, the commands
and how they write to GitHub. It also holds how `pj-plan`, `workflow` and `try-it` agree to ask a question the user
can try before deciding. `pj-plan` reads it first. The other skills and the project
reviewer read the sections their files name.
The issues and their bodies are in `format.md`, and how `project.sh` judges a project is in `state.md`, both next to
this file.

## The skills

| Skill | What it does |
| --- | --- |
| `pj-plan` | designs one initiative or other large request in broad strokes, cuts it into projects, and files one parent issue per project, with blocked-by relationships between the parents, and, for a request that is a roadmap entry, the `Roadmap:` line on one parent of the last stage |
| `pj-auto` | carries one project from its split to its pull request, one step at a time, each step the one `project.sh <P> --next` names |
| `pj-auto`'s split step | draws the split of one project into tasks once every project it waits on is merged and files its sub-issues in the same step, with the decisions they need, the blocked-by relationships inside the project, the run order and the titles; or writes into the parent a decision only the user can settle that cannot be taken back, or a wait on a project the split needs |
| `pj-auto`'s doctor step | reviews a whole project against the boxes the user ticked and the code, has the issue writers redraw what no longer holds, draws the stubs, resolves the blockers, rewrites the run order and the titles, labels an issue `ready`, and, under a parent with a `Roadmap:` line, files the roadmap task once every other sub-issue is closed |
| `pj-auto`'s issue step | creates a project's base branch when it first starts on the project, merges the branch it was made from into the base branch when that branch has moved, then takes every workable sub-issue that waits on no other, side by side, each in a worktree of its own, checks once per issue that its premises hold on the base branch (redrawing its body and the order of the issues left when the code asks for it), runs each through workflow's task loop and merges them into the base branch one at a time |
| `pj-auto`'s project-pr step | once every sub-issue is closed, merges the branch the base branch was made from into it again and opens the pull request from the base branch into that branch, and resolves the conflicts of that pull request |
| `cleanup` | runs once the user has merged a project's pull request: it closes the parent, removes every worktree of the project after moving its work reports into the main working tree, deletes the base branch on origin and locally, fast-forwards the local `<from>`, and deletes the old work reports in the main working tree |
| `pj-roadmap` | brings the repository's roadmap file into the format (`format.md`, **The roadmap file**) on a branch of its own and opens a pull request that the user merges. `cleanup` tidies up after it |

The roadmap file, its line and its task are in **The roadmap file** in `format.md`, **The parent issue body** in
`format.md` and **The roadmap task** in `format.md`.

**The user decides by ticking boxes on GitHub.** Every question a task raises that only the user can answer is a
decision (`format.md`, **Decisions**), and **What a human is asked** in `judgement.md` sorts it by whether it can be
taken back. An irreversible one is left open, in the parent from the split step or in its sub-issue otherwise, and
the project waits for the tick. A reversible one goes ahead on its recommendation: the model ticks the `(recommended)`
option with `(by model)` and writes it into the parent's `## Decisions`, from the split or with `issue.sh decisions`,
so a project's model-ticked decisions stand on one page. The user overturns one by ticking another option there
until the project's pull request merges, and the next `--next` names the doctor step (`state.md`, **What comes
next**). What a model can settle that is no question, it settles and records under
`### Model decisions` in `## Design`, and the user overturns one with a comment on the issue (on an issue that carries `ready`, also taking `ready` off,
because the issue step never reads comments). No step asks a task's decision in the conversation. The issue step may add
a decision to an issue and stop, when its detail pass finds one only the user can settle that cannot be taken back. `pj-plan` asks only the
questions that change the cut into projects or a parent's `## Design`. `pj-auto` asks one approval per drive, and its
steps ask nothing else but the one question **The start** in `pj-auto/steps/issue.md` raises before a merge with no
review: the split's decisions are boxes in the parent's `## Decisions`, written by the split step before it files
anything (`format.md`, **The split**), and a split the doctor step finds and a ticked option the code rules out become decisions appended to the issue, while
two boxes ticked in one decision are reported for the user to leave one.

## Principle

**GitHub holds all the state.** The issues, their labels, their relationships, their comments and the pull requests
are the whole project. A project can stop anywhere and pick up again from another session, another day or another
machine.

Two things live outside GitHub, and only these two:

- **the user's approval within a drive.** An approval covers the drive it was given in. The next drive asks again.
- **the work a stopped run leaves in its own worktree** `<MAIN>/.claude/worktrees/pj-<P>-<k>-<stamp>` (or
  `pj-<P>-sync-<stamp>`), where `<MAIN>` is the main working tree. That is a run that stopped before every commit passed
  review, a process killed mid-run, or a stopped merge of `<from>`. It is local. It stays there, with its commits on a
  detached HEAD, until `/annetaan:cleanup <P>` asks before removing it. No later run uses it, and the work is redone.
  A process killed before `run.sh end`, or before a `finish` stop's detach, leaves its branch checked out there, and
  the next `run.sh worktree` of that issue ends the worktree the way `run.sh end` does, whatever it committed, before
  it makes a new one.

The conversation supplies which project a drive goes on with when no number is given, and never anything about that
project (**Picking the project**).

The worktree itself is a place to work, not state. Each run makes its own.

## Requirements

- `gh` 2.99.0 or later, the version the whole plugin needs for `gh pr create --attach`. It carries `--parent`,
  `--blocked-by`, `--blocking` and the `parent`, `subIssues`, `blockedBy` and `blocking` fields of `gh issue` that
  these skills use. Stop reason `gh`.
- `gh` logged in. Stop reason `gh-auth`.
- Issues turned on in the repository. Stop reason `issues-off`.

`project.sh --start` checks all three and the clone (`state.md`, **Reading a project**):

```bash
project.sh --start
```

## The base branch

Only `pj-auto`'s issue step creates `pj/<P>`. It does so when it starts on the project, the base branch does not exist yet,
and every project in `waitsOn` is `merged` (`state.md`, **When a project is merged**), which always holds for a
project that waits on none. It cuts the base branch from the tip of `<from>`, the branch the parent's `From:` line
names (`format.md`, **The parent issue body**), through the GitHub API, in `run.sh start`
(`pj-auto/scripts/run.sh`).

A base branch cut later starts from a newer `<from>`, and conflicts less when it is merged back at the end.

When `<from>` has commits the base branch lacks, the issue step merges `<from>` into the base branch before its
issue, so that a fix that lands on `<from>` reaches the project's work. Once every sub-issue is closed, the
project-pr step merges `<from>` into the base branch again, then opens the pull request from the base branch into `<from>`
(see **Pull requests**). These merges of `<from>` are the only commits that reach the base branch outside a pull
request. Each is pushed to the base branch directly, as a fast-forward, and a conflict is resolved by the `workflow`
skill, under review, before that push. Merging the pull request is a human's job. No skill merges it.

**Closing a parent** as completed means its project is merged. Only `cleanup` closes a merged project's parent, with
`**[cleanup]**` and `--reason completed`, through `cleanup.sh close`, which refuses a project `project.sh` does not read
as `merged`. `run.sh close` refuses a parent. A human may also close it after merging. Until then `--next` reads the
open merged parent as `user` / `cleanup`, and `startable` and the base branch of a project that waits on it read
`merged`, which the open parent already is. The merge itself is the human's job.

## Labels

| Label | What it means |
| --- | --- |
| `ready` | Every decision is settled and the body is complete for its day. pj-auto can work on it. |
| `blocker` | pj-auto stopped on this. Settle it before anything else. |
| `project` | The parent issue of a pj project. Its sub-issues are the project's tasks. |
| `doing` | Work has started: a pj parent whose sub-issues are filed, or an issue a workflow run took up. |

**`issue.sh label`, `take`, `open`, `sub --label` and `parent` make sure a label exists before they first add it**, with the color
and the description `issue.ts` holds. A label the repository already has is reused as it is and never overwritten.

Only the doctor step adds `ready`, after its project review, to an issue that meets the bar
for it (`state.md`, **When an issue is ready**). Ticking boxes on GitHub settles decisions and leaves the label
alone, so the user runs `/annetaan:pj-auto <P>` after ticking, and `--next` names the doctor step.

The parent never gets `ready` and is never worked on.

The split step adds `doing` to the parent once its sub-issues are filed. A standalone `workflow` run adds it to its one
issue: with `issue.sh take` on the issue its request names, which also assigns that issue to the person running it and
refuses a parent or a sub-issue of one (`project`), because the pj skills own those, or with `issue.sh open`, which
files the request as a new issue labelled `doing` and assigned to that person. Nothing else adds it. Nothing takes it
off, and it stays on a closed issue. Nothing reads it to decide anything: a project counts as split when it has a
sub-issue (**Picking the project**), and `doing` is there for a human to filter by. No comment goes with it.

**A stub never carries `ready`.** The doctor step has the writer draw it into a full body first.

`ready` comes off when something changes what the body says, such as a decision elsewhere. **Whoever takes it off
leaves a comment** on the issue saying what changed and where. A skill marks that comment (see **Comments**).

An issue loses `blocker` when it gets `ready`. The doctor step adds the one and removes the other in one `issue.sh
label` call.

**Whenever the issue step takes `ready` off an issue, it adds `blocker`**, except on a `decision` stop. There the issue
holds a decision only the user can settle, so the user comes first, and the doctor step after the tick. Any other issue it
stopped on is then always the first thing the doctor step takes up.

## Picking the project

`pj-auto` first gathers the candidates, then decides the project in this order. Read the number it was given, if any.

```bash
gh issue list --label project --state open --limit 100 --json number,title,url,subIssuesSummary --jq 'sort_by(.number)'
gh issue view <n> --json number,state,labels,parent
```

- **`pj-auto`**: every open parent labelled `project`. The line of a candidate is
  `#<P> <title> (<completed> of <total> sub-issues closed)`, or `#<P> <title> (not split)` when
  `subIssuesSummary.total` is 0. The recommended project is the lowest-numbered candidate. A number given that points
  at no candidate (closed, not a project) gets one line saying so, and the question has no recommendation. The
  free-text answer accepts any `#<P>` from the list.
- **`cleanup`** names its candidates and
  options in its own SKILL.md, takes any number given, stops as its SKILL.md says when no entry is merged, and decides by the rules below
  when none was.

Then decide, the first rule that fits:

1. **A number was given and it points at an option.** Take that project and ask nothing. A sub-issue's number points
   at its parent and a number labelled `project` at itself.
2. **No number was given and the project of this conversation is an option.** Take it and ask nothing. The project of
   this conversation is the `<P>` of the most recent `project #<P>` line that `pj-auto` printed earlier in this
   conversation, before this drive, and whose project is an option now. Whether a project is an option is read from the candidates gathered now, never from the conversation.
3. **No number was given and there is exactly one option.** Take it and ask nothing.
4. **Otherwise** print every candidate in its line form, then ask, as below.

When a rule decides without asking, say why on the line of the project picked: `#<P> <title> (the number given)`,
`#<P> <title> (the project of this conversation)` or `#<P> <title> (the only candidate)`. Print no candidate list. The
conversation supplies the project of rule 2 and nothing else. A candidate list, an option or a recommendation
remembered from an earlier drive is never used.

Once the project is decided, `pj-auto` prints `project #<P>` on a line of its own, once per drive. The line
has two readers: rule 2 of a later drive or cleanup in this conversation, and the drive's own rule for after a context summary.

The question has the header `Project` and at most 4 options: the recommended project first, marked `(Recommended)`,
then the rest by number. With one option only, the second option is `Stop`. When the list of candidates is empty, stop.

## Titles

The count in a sub-issue title (`format.md`, **The title**) is written only by the split step and the doctor step,
each with one title sync after its bodies are on GitHub. The sync is this command, run once per parent. It brings the title
of each open sub-issue to its `wantedTitle` and prints the numbers it retitled as `changed`.

```bash
issue.sh titles <P>
```

- A closed issue is never retitled.
- A sync that fails partway leaves a stale count, and the next doctor step fixes it. Nothing reads the count to
  decide anything.
- The issue step writes a title only on a `decision` stop, to bring it to `wantedTitle` after it appended a decision.

## The handover comment

The parent carries one comment that starts with `**[pj-auto]** Handover notes`, fifteen lines at most below that
line. It holds what the workflow sessions learnt about working in this repository: the commands that run the tests,
the conventions kept, the traps hit.

The issue step reads it at the start of a run and rewrites it in place after every merge. The read is this command.

```bash
gh api "repos/{owner}/{repo}/issues/<P>/comments" --paginate --jq '.[] | select(.body | startswith("**[pj-auto]** Handover notes")) | {id, updated_at, body}'
```

The rewrite passes the `updated_at` of that read as `--since`. When the read found no comment, the first one is
posted without it.

```bash
issue.sh handover <P> --since <updated_at> --body <file>
issue.sh handover <P> --body <file>
```

A `moved` stop means a human changed the comment, removed it or posted one since the read. Read it again and work
their change in.

## Blockers

`blocker` marks what the issue step stopped on. It goes in one of two places. A `decision` stop leaves no `blocker`: the
issue holds an open decision, and the user ticks it first.

1. **On a stub that blocks the stopped issue.** The work found lies outside the task in hand, and the task cannot be
   finished without it. The stub (`format.md`, **Stubs**) is a sub-issue of the same parent, and the stopped issue is
   blocked by it.

   ```bash
   run.sh stop <P> <n> blocking --comment <file> --stub <file> --title "<title>"
   ```

   `run.sh` (`pj-auto/scripts/run.sh`) files the stub labelled `blocker`, blocking `<n>`, then posts the marked
   comment on `<n>`.
2. **On the stopped issue itself, with `ready` taken off.** Its own body no longer holds: the detail
   pass could not draw a body that passes the checks.

   ```bash
   run.sh stop <P> <n> detail --comment <file>
   ```

   It puts `blocker` on, takes `ready` off, then posts the marked comment.

Either way a marked comment on the stopped issue says what diverged.

The doctor step resolves both. A blocker that needs no code of its own is resolved by rewriting the issue in
question. A stub blocker resolved that way is then closed with a marked comment that points at the rewrite, in one
call.

```bash
issue.sh close <m> --reason completed --comment <file>
```

## Comments

Every comment a skill's main session posts starts with a bold marker, then the text.

| Marker | Posted by |
| --- | --- |
| `**[pj-auto]**` | every step of `pj-auto` |
| `**[cleanup]**` | `cleanup` |
| `**[workflow]**` | `workflow`, on the issue of a standalone run: its design, as one comment starting with `**[workflow]** Design` that `issue.sh design` posts and rewrites in place, and the parts of a design that stopped with `Split: pj-plan` |

**A comment with no marker is from a human.** A skill reads it as one.

`issue.sh comment`, `close` and `handover` refuse a file that does not start with one of these markers, with the stop
`no-marker`. `handover` takes only a file that starts with `**[pj-auto]** Handover notes`, and `design` only one that
starts with `**[workflow]** Design` and whose last `## Design review` section holds `None.` alone or one
`- DR<k> taken|rejected (<path>, <path>): <title> — <reason>` line per finding.

The parent carries a second comment of `pj-auto`'s next to **The handover comment**, one that starts with
`**[pj-auto]** Decision waits`. `issue.sh decision-wait` writes it and nothing else does. Each line below the marker
is one wait on the user's ticks, `- #<issue> <start>..<end>`, with `<end>` empty while the wait is open and both times
in UTC as `YYYY-MM-DDTHH:MM:SSZ` (**The decision wait** in `pj-auto/SKILL.md`).

`pj-plan` files issues and posts no comments. The review of a pull request lives in the review files
of its work report (the `workflow` skill), so a pull request carries no review-thread markers.

## Pull requests

**One pull request per sub-issue.**

- Title: the issue's title. It carries no count, because `ready` needs every decision settled and the doctor step
  syncs the title before it adds `ready` (see **Titles**).
- Base: the base branch.
- Branch: follows the repository's naming and contains the issue number.
- **The pull request of an issue** is the one `project.sh` reports as `pr` (`state.md`, **Reading a project**).
- A pull request exists only once every commit of the issue's plan has passed review, so an open one has only the merge left. The next
  issue step merges it. It stays a draft until just before the merge.
- Merge with squash, else a merge commit, else rebase, the first one the repository allows. After the merge, delete
  the head branch on origin and locally. Never `--admin`.

The body begins with this head:

```markdown
Implements #<n>
Part of #<P>
```

`workflow`'s `flow.sh record` writes the head at the top of `log.md`, and the work report follows it.

The head is the first line with any text on it. GitHub ignores closing keywords such as `Closes` in a pull request
into a branch other than the default branch, so the merge closes nothing. The issue step closes the issue itself after
the merge. An open issue whose `pr` is merged is a merge whose close never happened, and the next issue step
closes it.

### The project's pull request

**One pull request per project**, from the base branch into `<from>`. The project-pr step opens it once every sub-issue is
closed and the base branch contains `<from>`, and never merges it.

- Title: the parent's title.
- Base: `<from>`. Head: the base branch.
- The body's first line is `Part of #<P>`. Below it go the sub-issues closed as completed, each with its pull request,
  then each standing entry of `parent.modelDecisions` as `#<P> D<n> <question>: <option>`, for the user to overturn on
  the parent before merging (`state.md`, **Reading a project**).

When it merges, the project is `merged` (`state.md`, **When a project is merged**).

## Issues in a report

Every report to the user names an issue or a pull request by its full URL, such as
`https://github.com/<owner>/<repo>/issues/<n>`, never by a bare `#<n>`. The terminal turns a URL into a link that ends
at the first space, so the user reaches a decision to tick in one click. A report format in a skill that writes `#<n>`
means that URL. A decision is `<issue URL> D<n> <question>`.

**A URL stands between spaces.** Nothing but a plain ASCII space or a line break touches either end of a URL in a
report: no bracket, comma, full stop, colon or quote, and, in a language written without spaces between words, no
particle or full-width punctuation either. Write the URL bare, never inside backticks, quotes or a Markdown link. The
backticks around a report format in a skill are notation and never reach the output. Whatever touches the URL becomes
part of that link, and the click opens the wrong page. Write `https://github.com/<owner>/<repo>/pull/466 (pj/212 into
main)`, never `https://github.com/<owner>/<repo>/pull/466(pj/212 into main)` or
`https://github.com/<owner>/<repo>/pull/466.`
The rule also holds where a report format in a skill puts punctuation right after `#<n>` or a URL: the output puts a
space between them, as in `(waits on https://github.com/<owner>/<repo>/issues/7 , closed without a merge)`.

Every URL comes from `project.sh` or from the command that names the issue, never from one put together by hand:

- `url` on the parent, on each issue and on each entry of `parent.waitsOn` in `project.sh <P>` (`state.md`,
  **Reading a project**)
- `pr.url` on an issue's pull request, and `projectPr.url` on the parent
- the `url` that `issue.sh parent` and `issue.sh sub` print
- for a candidate whose `project.sh <P>` failed, the `url` of the `gh issue list` in **Picking the project**

The progress lines a run prints, such as `project #<P>` or `#<k> rewritten`, the headers of
`AskUserQuestion` and everything written to GitHub keep `#<n>`. GitHub draws a link from `#<n>` on its own pages.

## A question to try

`workflow`'s standalone flow and `pj-plan`'s phase 1 ask their open questions in the conversation. A question that
carries a `Try it: <what would be built for each option>` line is asked as any other, with one more option,
`Try it before deciding`, whose description is the `Try it:` text.

- **A question with a `Try it:` line and four options** goes back to its writer, the design session or the planner,
  to drop one, the way a question with no `Only you know:` line goes back. With the added option it would not fit
  one `AskUserQuestion`, which holds four options at most.
- **When the user picks `Try it before deciding`**, Write the question, as the writer gave it, to
  `<dir>/question.md`, then load `Skill(skill: "annetaan:try-it", args: "<dir>")` and follow it. `<dir>` is
  `<WORKDIR>/scratch/try-it/<n>` in `workflow` and `$TMP/scratch/try-it/<n>` in `pj-plan`, `<n>` the question's place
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
  `project.sh --lint - <<'EOF'`. A `|` inside the quoted `--jq` expression of a `gh` command is part of that one
  command.
- **Reading output.** Read a command's output whole. Never filter it with `jq`, `awk`, `sed`, `grep` or `python`.
  When the output is too long and saved to a file, read that file with Read.
- **Writing files.** With Write, or with one command's own redirect (`> "$TMP/<name>"`).
- **Reading plugin files.** With Read, not `cat`.

## Writing to GitHub

**Every write to an issue, a relationship, a label or a comment goes through `issue.sh`**, which is
`<plugin>/scripts/issue.sh`, next to `project.sh`. Reads stay with `gh` and `project.sh`. Each subcommand reads a body or a comment from a file
written with Write, so a call is one command.

| Subcommand | What it does |
| --- | --- |
| `label <n> [--add <name>,...] [--remove <name>,...]` | adds and removes labels on `#<n>` in one call, at least one of the two, and makes sure each label it adds exists (**Labels**) |
| `take <n>\|<url>` | labels `#<n>` `doing` and assigns it to `@me` in one write, after making sure `doing` exists; refuses an issue of another repository, a pull request, a closed issue, and an issue labelled `project` or whose parent is |
| `open --title <t> --body <file>` | files an issue labelled `doing` and assigned to `@me` in one write, after making sure `doing` exists, and prints its `number` and `url`; refuses an empty title |
| `parent --title <t> --from <branch> [--blocked-by <Q>,<R>] [--roadmap <path> <heading>] --body <file>` | lints the body with its `From:` line and, given `--roadmap`, its `Roadmap:` line, and files the parent labelled `project`, blocked by the parents named, with those lines above the body, in one write |
| `sub <P> --title <t> [--blocked-by <n>,<m>] [--blocking <k>] [--label <name>] --body <file>` | files a sub-issue of `#<P>` with its edges and label, refuses a body whose lint fails on anything but `decisions-open` and `stub`, and, with edges, reads `project.sh <P> --order` before it writes anything, writes nothing when that read fails, and runs the cycle check again after its edges |
| `relate <n> add\|remove <m>` | adds or removes "`#<n>` blocked by `#<m>`", between two sub-issues or two parents; on an add it reads `project.sh --order` of the project of `#<n>` before it writes, writes nothing when that read fails, runs the cycle check again after the edge, and takes the edge back off when it made a cycle |
| `order <P> --since <updatedAt>` | writes the parent body that `project.sh <P> --order-body` prints (`state.md`, **Reading a project**) |
| `titles <P>` | brings each open sub-issue's title to `wantedTitle` and skips the closed ones (**Titles**) |
| `edit <n> --since <updatedAt> --body <file> [--title <t>]` | writes a body, and the title when one is given; refuses a parent body that fails `project.sh --parent-lint`, except `decisions-open` while the parent has no sub-issue, and lints no sub-issue body |
| `decisions <P> --since <updatedAt> --body <file>` | appends the decisions in `<file>` to the parent's `## Decisions`: each one a model settled, ticked on its `(recommended)` option with `(by model)` (`format.md`, **Decisions**), renumbered after the parent's highest `D<n>` and put in place of `None.` or after the parent's own; refuses a file with any other decision, and a result that fails `project.sh --parent-lint` on a code the parent did not fail before; exits 1 on an issue not labelled `project` |
| `redraw <P> <k> --since <updatedAt> --body <file> [--edges <file>] [--ask]` | lints the redrawn body of `#<k>` (no reason allowed, and with `--ask` only `decisions-open`), keeps `## Goal` and every existing decision byte for byte (with `--ask`, exactly one open decision appended after the highest `D<n>`), writes the body, applies the `--edges` lines, `<a> add <b>` or `<a> remove <b>` for "`#<a>` blocked by `#<b>`" between open sub-issues of `#<P>`, checks for a cycle once and rewrites the parent's `## Order` with no `--since`, then runs `project.sh <P> --check <k>` |
| `comment <n> --body <file>` | posts a marked comment (**Comments**) |
| `handover <P> [--since <updated_at>] --body <file>` | rewrites the parent's handover comment; without `--since`, posts it only when the parent has none (**The handover comment**) |
| `design <n> --body <file>` | posts the issue's design comment, the one that starts with `**[workflow]** Design`, or rewrites it in place when `#<n>` already has one, and adds `action`, `created` or `updated` (**Comments**) |
| `close <n> --reason completed\|not-planned --comment <file>` | posts the marked comment and closes `#<n>` in one write; on an issue already closed, writes nothing |
| `decision-wait <P> start <issue>\|end` | `start` opens a wait for `#<issue>` in the parent's decision waits comment, posting the comment when there is none, and writes nothing when `#<issue>` already has an open wait; `end` closes each open wait whose issue has no open decision left, at the last edit on GitHub that ticked a box since the wait started, or at the issue's `updatedAt`, or now, and writes nothing when no wait closes (**Comments**) |

**`--since` goes on the writes that replace text**: `edit`, `order`, `decisions`, `redraw` and `handover`. It is the `updatedAt` of the
issue, or the `updated_at` of the handover comment, from the read the text was drawn against. Labels, titles,
relationships and new comments replace no text a human wrote, and take none.

**The output** is one JSON object, and the exit is 0 on a write and on a refusal.

- A write prints `status` `ok`. `take`, `open`, `parent` and `sub` add `number` and `url`, `titles` adds `changed`, the numbers
  it retitled, `decisions` adds `numbers`, the `D<n>` numbers it gave the decisions in order, `redraw` adds `reordered`, true when `#<k>` has an open blocker after the edges, and `design` adds `action`, `created` or `updated`. `decision-wait
  start` adds `started` and `issue`, and `decision-wait end` adds `closed`, one `parent`, `issue`, `start`, `end` and
  `seconds` per wait it closed.
- A refusal prints `status` `stop`, with a `reason` and a `message`.
- Exit 1 is a usage error or an unexpected failure, with `issue: <message>` on stderr. It is handled as a command that
  failed.

**The eleven stops.** Each changes nothing on GitHub, except `cycle`, which undoes its own edges (after `redraw` the
body is already written), and `check`.

- `moved`: the issue's `updatedAt`, or the handover comment's `updated_at`, changed since the `--since` given. The
  stop adds the new value under that name and, when the call names a file, `github`, the path of `<file>.github`,
  which holds GitHub's text. The model merges the human's change and writes again with the new value, except where a
  skill takes the stop `user`. A first `handover` stops `moved` when a handover comment already exists, and one with
  `--since` stops `moved` when the comment is gone.
- `closed`: the issue written to is closed. For `label`, `relate`, `edit`, `comment`, `design` and `take` that is `#<n>`, for
  `sub`, `order`, `decisions`, `handover` and `decision-wait` `#<P>`, and for `redraw` `#<k>` or `#<P>`. `close` and `titles` never stop
  on it.
- `no-marker`: the comment file does not start with a marker (**Comments**). The model fixes the file and runs the
  call again.
- `malformed`: `design` found no `## Design review` section, or a line in it that is not an answer line or `None.`
  alone. The stop adds `lines`, those lines. The section goes back to the design session, and the call runs again.
- `lint`: `parent`, `sub`, `redraw`, `decisions`, or `edit` on a parent refused the body, and the stop adds `reasons`, each `{"code", "fix"}` `project.sh`
  printed. The body goes back to the writer that drew it, or to the planner, and the call runs again with the body that
  comes back.
- `cycle`: an edge made a cycle and was taken back off. After `sub` the issue stays filed without its edges, and the
  stop adds its `number` and `url`. After `redraw` every edge of the call is taken back off in reverse order, and the
  stop adds `cycle`, the message of `project.sh --order`. After `sub`, `relate` and `order` the step reports the edge as
  a split error, says what was written, and stops. After `redraw` the issue step sends the stop back to the design session
  once, as **A redrawn issue** in `pj-auto/steps/issue.md` says.
- `kept`: `redraw` found `## Goal` or an existing decision changed, or under `--ask` not exactly one open decision
  appended after the highest `D<n>`. The stop adds `changed`, a list of `goal`, `D<n>` and `append`. The body goes back
  to whoever drew it.
- `check`: `redraw` wrote the body, the edges and the order, and the `--check` of `#<k>` fails: its lint beyond what
  `redraw`'s own lint allows, a premise, or `breakage.unclosed`. The stop adds `check`, the whole `--check` object. It
  leaves the body, the edges and the order on GitHub.
- `other-repo`: `take` was given the URL of an issue of another repository than the one `gh repo view` reads in the
  current directory, compared case-insensitively. No issue is read.
- `not-an-issue`: `take` was given the number of a pull request. `gh issue view` answers one with a `/pull/` URL.
- `project`: `take` was given an issue labelled `project`, or a sub-issue whose parent is. The pj skills own the labels
  and the closing of those issues.

**The checks run in this order**, all before the first write: usage, `no-marker`, `malformed`, `lint`, `closed`, then for `sub` with edges and `relate add` the read of the project, which exits 1 with nothing written when it fails, then `moved`. `order`
checks `cycle` between `closed` and `moved`, and the `cycle` of `sub` and `relate` comes after the write it takes back.
`redraw` checks `lint`, `closed`, `moved` and `kept` before its first write, so a human's edit on GitHub, the Goal or
a decision included, reads as `moved`. Its `cycle` comes after its edges, and `check` last. `edit` on a parent body
whose only lint failure is `decisions-open` reads the parent within `lint`, which exits 1 with nothing written when it
fails. `decisions` reads the parent once, then checks `lint`, `closed`, the `project` label, which exits 1 with nothing
written when it is missing, and `moved`. `take` checks
usage, `other-repo`, `not-an-issue`, `closed` and `project`, all before its one write.

**A `moved` stop from `order` or `decisions`** names no file. Read `project.sh <P>` again and run the same call again
with its `parent.updatedAt`, once: both build the body from GitHub's current text, so the human's change is kept. A
second `moved` is reported, and the next doctor step rewrites the order.

**A stop that a skill's step does not name is a failure of that step**, reported with what was written, as for a
command that fails halfway.
