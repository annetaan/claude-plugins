# How the pj skills work together

This file holds what `pj-plan`, `pj-auto`, `cleanup` and `pj-roadmap` agree on between them: who creates
the base branch, the labels, the comments, the pull requests, how they name an issue to the user, the commands
and how they write to GitHub. It also holds how `pj-plan`, `workflow` and `try-it` agree to ask a question the user
can try before deciding. The skills and the project reviewer read the sections their files name.
The issues and their bodies are in `format.md`, and how `project.sh` judges a project is in `state.md`, both next to
this file.

## The skills

| Skill | What it does |
| --- | --- |
| `pj-plan` | designs one initiative or other large request in broad strokes, cuts it into projects, and files one parent issue per project, with blocked-by relationships between the parents, and, for a request that is a roadmap entry, the `Roadmap:` line on one parent of the last stage |
| `pj-auto` | carries one project from its split to its pull request, one step at a time, each step the one `project.sh <P> --next` names |
| `pj-auto`'s split step | draws the split of one project into tasks once every issue it waits on is merged and files its sub-issues in the same step, with the decisions they need, the blocked-by relationships inside the project, the run order and the titles; or writes into the parent a decision only the user can settle that cannot be taken back, or a wait on a project the split needs |
| `pj-auto`'s doctor step | reviews a whole project against the boxes the user ticked and the code, has the issue writers redraw what no longer holds, draws the stubs, resolves the blockers, rewrites the run order and the titles, labels an issue `ready`, and, under a parent with a `Roadmap:` line, files the roadmap task once every other sub-issue is closed |
| `pj-auto`'s issue step | creates a project's base branch when it first starts on the project, merges the branch it was made from into the base branch when that branch has moved, then takes every workable sub-issue that waits on no other, side by side, each in a worktree of its own, checks once per issue that its premises hold on the base branch (redrawing its body and the order of the issues left when the code asks for it), runs each through workflow's task loop and merges them into the base branch one at a time |
| `pj-auto`'s project-pr step | once every sub-issue is closed, merges the branch the base branch was made from into it again and opens the pull request from the base branch into that branch, and resolves the conflicts of that pull request |
| `ex-pj-auto` | runs `pj-auto` in express mode (`pj-auto/express.md`), which asks nothing and holds back only the issues that wait on an open decision, then, once every sub-issue is closed and the project's pull request is open, merges that pull request into `<from>` when its checks pass and runs `cleanup`'s steps for the project |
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
next**). This holds under `decisions: issue` and `decisions: pr` alike. With `decisions: ask` in
`.claude/annetaan-settings.md`, none can be taken back: every decision waits for the
tick, and the model ticks none. What a model can settle that is no question, it settles and records under
`### Model decisions` in `## Design`, and the user overturns one with a comment on the issue (on an issue that carries `ready`, also taking `ready` off,
because the issue step never reads comments). No step asks a task's decision in the conversation, except the
approvals of `decisions: ask` below. The issue step may add
a decision to an issue and stop, when its detail pass finds one only the user can settle that cannot be taken back. `pj-plan` asks only the
questions that change the cut into projects or a parent's `## Design`. `pj-auto` asks one approval per drive, and its
steps ask nothing else but the one question **The start** in `pj-auto/steps/issue.md` raises before a merge with no
review and, with `decisions: ask`, the approval of each decision a run makes that its issue does not settle
(`workflow/ask.md`); an express drive (`pj-auto/express.md`) asks neither, nor which project to take: the split's decisions are boxes in the parent's `## Decisions`, written by the split step before it files
anything (`format.md`, **The split**), and a ticked option the code rules out becomes a decision appended to the issue. A split the doctor step finds
becomes such a decision only with `decisions: ask`; otherwise that step files it or records why the issue stays one. Two boxes ticked in one decision are reported for the user to leave one.

## Principle

**GitHub holds all the state.** The issues, their labels, their relationships, their comments and the pull requests
are the whole project. A project can stop anywhere and pick up again from another session, another day or another
machine.

Two things live outside GitHub, and only these two:

- **the user's approval within a drive.** An approval covers the drive it was given in. The next drive asks again.
- **the work a stopped run leaves in its own worktree** `<MAIN>/.claude/worktrees/pj-<P>-<k>-<stamp>` (or
  `pj-<P>-sync-<stamp>`), where `<MAIN>` is the main working tree. That is a run that stopped before every commit passed
  review, a process killed mid-run, or a stopped merge of `<from>`. It is local. It stays there, with its commits on a
  detached HEAD, until `/annetaan:cleanup <P>` removes it, which asks first when it holds work nothing else holds. No
  later run uses it, and the work is redone.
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

`project.sh --start` checks all three and the clone (`project.sh --help`):

```bash
project.sh --start
```

## The base branch

Only `pj-auto`'s issue step creates `pj/<P>`. It does so when it starts on the project, the base branch does not exist yet,
and every entry of `waitsOn` is `merged` (`state.md`, **When a project is merged**), which always holds for a
project that waits on none. It cuts the base branch from the tip of `<from>`, the branch the parent's `From:` line
names (`format.md`, **The parent issue body**), through the GitHub API, in `run.sh start`
(`pj-auto/scripts/run.sh`).

A base branch cut later starts from a newer `<from>`, and conflicts less when it is merged back at the end.

When `<from>` has commits the base branch lacks, the issue step merges `<from>` into the base branch before its
issue, so that a fix that lands on `<from>` reaches the project's work. Once every sub-issue is closed, the
project-pr step merges `<from>` into the base branch again, then opens the pull request from the base branch into `<from>`
(see **Pull requests**). These merges of `<from>` are the only commits that reach the base branch outside a pull
request. Each is pushed to the base branch directly, as a fast-forward, and a conflict is resolved by the `workflow`
skill, under review, before that push. Merging the pull request is a human's job, or `ex-pj-auto`'s once its checks
pass. No other skill merges it.

**Closing a parent** as completed means its project is merged. Only `cleanup` closes a merged project's parent, with
`**[cleanup]**` and `--reason completed`, through `cleanup.sh close`, which refuses a project `project.sh` does not read
as `merged`. `run.sh close` refuses a parent. A human may also close it after merging. Until then `--next` reads the
open merged parent as `user` / `cleanup`, and `startable` and the base branch of a project that waits on it read
`merged`, which the open parent already is. A human merges it, or, after an express drive, `ex-pj-auto`
does, and then closes the parent through `cleanup.sh close` as `cleanup` does.

## Labels

| Label | What it means |
| --- | --- |
| `ready` | Every decision is settled and the body is complete for its day. pj-auto can work on it. |
| `blocker` | pj-auto stopped on this. Settle it before anything else. |
| `project` | The parent issue of a pj project. Its sub-issues are the project's tasks. |
| `doing` | Work has started: a pj parent split into sub-issues, or an issue or a project a person's run took. |
| `driving` | An ex-drive machine runs this issue. Its drive adds and removes this label. |

`deps-dashboard` and `drive-dashboard` issues are no work: skills reading open issues leave them out.

**`issue.sh label`, `take`, `open`, `sub --label` and `parent` make sure a label exists before they first add it**, with the color
and the description `issue.ts` holds. A label the repository already has is reused as it is and never overwritten.

Only the doctor step adds `ready`, after its project review, to an issue that meets the bar
for it (`state.md`, **When an issue is ready**). Ticking boxes on GitHub settles decisions and leaves the label
alone, so the user runs `/annetaan:pj-auto <P>` after ticking, and `--next` names the doctor step.

The parent never gets `ready` and is never worked on.

The split step adds `doing` to the parent once its sub-issues are filed. A standalone `workflow` run adds it to its one
issue: with `issue.sh take` on the issue its request names, which also assigns that issue to the person running it and
takes a project issue that has no sub-issue as any other, carried in one run as a plan of tasks; it stops `project` on a project issue that has a sub-issue and on a sub-issue of a project, because pj-auto drives those; or with `issue.sh open`, which
files the request as a new issue labelled `doing` and assigned to that person. `take` assigns the issue first, reads it
again, and only then adds `doing`. It stops `assigned` on an issue someone else is assigned to, stops `ask` on one
labelled `ask` that is assigned to nobody, and writes nothing on one the person is assigned to that already carries
`doing`. A person may add it by hand. Nothing else adds it, no skill takes it off, and it stays on a closed issue. On a
plain issue it means a person took it, so `ex-drive` neither starts nor goes on running it.

`ex-drive` adds `driving` to a plain issue or a parent before it starts a run on it, after it assigned the drive's login
and read that the issue carries no `ask` and, when plain, no `doing`. In that run `take` writes nothing, and stops
`not-driven` when the drive no longer holds the issue. Right before a merge, `flow.sh merge`, `run.sh merge` and
`run.sh merge-project` read that issue again, which for a project is the parent, and stop `not-driven` unless it is
assigned to the drive's login alone, carries `driving` and, when plain, no `doing`. While the run goes on, the drive
puts a missing `driving` back, and takes off an `ask` that another drive's late return added. The drive takes `driving`
off with its assignee when it returns a stopped run to a human, adding `ask` and a comment, and when the user closes a
run's tab by hand, adding nothing.
`doing` outranks it: the drive takes `driving` alone off a plain issue that carries both. It stays on a closed issue
too.

A project counts as split by having a sub-issue (**Picking the project**), not by `doing`.

**A stub never carries `ready`.** The doctor step has the writer draw it into a full body first.

`ready` comes off when something changes what the body says, such as a decision elsewhere. **Whoever takes it off
leaves a comment** on the issue saying what changed and where. A skill marks that comment (see **Comments**).

An issue loses `blocker` when it gets `ready`. The doctor step adds the one and removes the other in one `issue.sh
label` call. It removes `blocker` alone when only an open decision keeps `ready` off, because the user comes first
there, as after a `decision` stop.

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
| `**[workflow]**` | `workflow`, on the issue of a standalone run: its design, as one comment starting with `**[workflow]** Design` that `issue.sh design` posts and rewrites in place |
| `**[ex-deps]**` | `ex-deps`: one `**[ex-deps]** Dependencies` comment per issue it judges, a parent included, a duplicate dashboard's closing comment, and the `**[ex-deps]** Lock: <login>` on `deps-dashboard`, lapsing 10 minutes after its last refresh |
| `**[explain-decisions]**` | `explain-decision`, one comment with a picture per open `decision` issue |
| `**[ex-drive]**` | `ex-drive`: the comment that returns a stopped run on its issue, a duplicate dashboard's closing comment, and on the `drive-dashboard` issue one `**[ex-drive]** Machine: <login>` heartbeat per machine, with its runs, issues, announced takeover or give-back, weekly usage reading and issues left or overtaken |

**A comment with no marker is from a human.** A skill reads it as one.

`issue.sh comment`, `close` and `handover` refuse a file that does not start with one of these markers, with the stop
`no-marker`. `handover` takes only a file that starts with `**[pj-auto]** Handover notes`, and `design` only one that
starts with `**[workflow]** Design` and whose last `## Design review` section holds `None.` alone or one
`- DR<k> taken|rejected (<path>, <path>): <title> — <reason>` line per finding.

The parent carries a second comment of `pj-auto`'s next to **The handover comment**, one that starts with
`**[pj-auto]** Decision waits`. `issue.sh decision-wait` writes it and nothing else does. Each line below the marker
is one wait on the user's ticks, `- #<issue> <start>..<end>`, with `<end>` empty while the wait is open and both times
in UTC as `YYYY-MM-DDTHH:MM:SSZ` (**The decision wait** in `pj-auto/SKILL.md`).

An express drive adds one comment per drive to the parent, starting with `**[pj-auto]** Drive digest`, posted with
`issue.sh comment` (**The digest** in `pj-auto/express.md`). It is for the user to read: what merged in the drive,
the decisions a model ticked `(by model)`, and what waits on the user. No skill reads it back, and its first line
differs from the markers `issue.sh handover` and `issue.sh decision-wait` look for.

`pj-plan` files issues and posts no comments. The review of a pull request lives in the review files
of its work report (the `workflow` skill), so a pull request carries no review-thread markers.

## Pull requests

**One pull request per sub-issue.**

- Title: the issue's title. It carries no count, because `ready` needs every decision settled and the doctor step
  syncs the title before it adds `ready` (see **Titles**).
- Base: the base branch.
- Branch: follows the repository's naming and contains the issue number.
- **The pull request of an issue** is the one `project.sh` reports as `pr` (`project.sh --help`).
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
closed and the base branch contains `<from>`, and never merges it. The user merges it, or `ex-pj-auto` does, through
`run.sh merge-project` once its checks pass.

- Title: the parent's title.
- Base: `<from>`. Head: the base branch.
- The body's first line is `Part of #<P>`. Below it go the sub-issues closed as completed, each with its pull request,
  then each standing entry of `parent.modelDecisions` as `#<P> D<n> <question>: <option>`, for the user to overturn on
  the parent before merging (`project.sh --help`).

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

- `url` on the parent, on each issue and on each entry of `parent.waitsOn` in `project.sh <P>` (`project.sh --help`)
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
`<plugin>/scripts/issue.sh`, next to `project.sh`. Reads stay with `gh` and `project.sh`. `issue.sh --help` gives each
subcommand, the `--since` rule, the output of each write, each stop with what it adds, and the order of the checks.

**What a stop asks of the model.** A stop prints `status` `stop` with a `reason`; exit 1 is handled as a command that
failed.

- `moved`: merge the human's change from the `github` file and write again with the new value, except where a skill
  takes the stop `user`.
- `no-marker`: fix the file (**Comments**) and run the call again.
- `malformed`: the `## Design review` section goes back to the design session, and the call runs again.
- `lint`: the body goes back to the writer that drew it, or to the planner, and the call runs again with the body that
  comes back.
- `cycle`: after `sub`, `relate` and `order` the step reports the edge as a split error, says what was written, and
  stops. After `redraw` the issue step sends the stop back to the design session once, as **A redrawn issue** in
  `pj-auto/steps/issue.md` says.
- `kept`: the body goes back to whoever drew it.

**A `moved` stop from `order` or `decisions`** names no file. Read `project.sh <P>` again and run the same call again
with its `parent.updatedAt`, once: both build the body from GitHub's current text, so the human's change is kept. A
second `moved` is reported, and the next doctor step rewrites the order.

**A stop that a skill's step does not name is a failure of that step**, reported with what was written, as for a
command that fails halfway.
