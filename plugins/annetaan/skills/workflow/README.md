# workflow

This skill runs one implementation as **design and a plan of tasks, then each task implemented with review rounds and committed once the
review approves, then a finish step**, with each role in a session of its own. The review rounds run through Markdown files
in the run's work report directory, one per round and one reply to each, so the whole review stays readable after the
run. A run from an issue works in a worktree of its own under `.claude/worktrees/`, so your own working tree stays free
and may be dirty. It ends in a pull request, which it merges only when you put [`auto`](#the-option-auto) in front of the request, and in an issue labelled `decision` for each design decision a
person should read, or, with `decisions: pr` in the settings file, in a section of the pull request body for them, or,
with `decisions: ask`, in your approval of each one before the pull request.

workflow is the plugin's core skill for one implementation. You run it yourself for a change that fits one pull
request, or for a planned issue that [plan-issues](../../README.md#how-the-skills-fit-together) filed.

## Install

```
/plugin marketplace add annetaan/claude-plugins
/plugin install annetaan@annetaan
```

## Use it

Name the skill, or invoke `/annetaan:workflow`. It never starts on its own. You name it, or you ask it to resolve the conflicts of a pull request (see [Conflicts](#conflicts)) or to resume a run whose session ended, because it spawns
several sessions and adds commits.

```
/annetaan:workflow add filter conditions to the search form
```

Every run works from one issue. Name one issue of the repository as what to implement, by its number or its URL, and the
run takes it. Otherwise the run files your request as a new issue, in the repository's language, without asking, and
shows you its URL before the design starts. Either way the issue is assigned to you, labelled `doing`, or `driving` when
a drive started the run, and is the request from then on: the design session and the review read it there. The pull
request body starts with `Closes #<n>`, so the merge into the default branch closes it. The run stops before anything
else when the issue you name is closed, a pull request, of another repository, assigned to someone
else, or labelled `ask` and assigned to nobody. Such an `ask` issue waits on an answer: remove the label once it is
answered, then start the run again. An issue already assigned to you and labelled `doing` is taken without writing
anything to it. An issue your own drive of the [drive-issues](../../../drive-issues/README.md) plugin runs gets `doing`
too, and the drive then ends its own run on it. Take such an issue over without `auto`: a run with [`auto`](#the-option-auto) on an
issue that is assigned to you alone and labelled `driving`, not `doing`, counts as the run the drive started. That run
writes no label and no assignee, and merges nothing once the issue is closed or the drive no longer holds it. A run
with `auto` on any other issue is yours, and labels it `doing`. The run's pull request is assigned to you.

The design is drawn as if the request had always been required and moves existing code, contracts included, where
that gives the better shape, and the design on the issue says what moves.

The settled design is posted on the issue as one `**[workflow]** Design` comment, rewritten in place whenever the design
changes later in the run.

**It asks for no approval.** It asks you only what it cannot go on without: the design's open questions, each
saying what only you know, your pick where it compared approaches, a design that says the request cannot be done as asked, and a change that does not settle
in five review rounds. A question about how something looks or feels can carry the option `Try it before deciding`,
which has [try-it](../../README.md#try-it) build each option for you to try, and your pick is the answer. With no
open question, it asks nothing and runs to the pull request. Before any code it shows
a start message with the tasks, what it compared or that there was nothing to compare, the model decisions and the new branch, and goes on without waiting. Say "stop" to end the
run, and ask again to overturn a decision.

### Comparing approaches

**A decision that is hard to reverse is compared before the design is written**: where state lives, which process owns
a job, a store, a protocol, a public contract, an outside service. The design session looks for one first. Without one,
the design says why in one `No fork:` line, which you see in the start message and in the pull request body, and no
extra agent starts. With one:

1. Two agents name the options from the same prompt, one on Claude and one on a Gemini model through `agy`. Neither
   evaluates anything or sees the other's list. When `agy` is missing or its
   [runner](../../README.md#the-settings-file) is `claude`, the run says that it goes on with Claude alone.
2. The design session keeps 2 to 4 options per decision, and writes down why it dropped the others.
3. One agent per option works it out against the code, in parallel: its shape, what it gives, what it costs, when it
   breaks, when to choose it.
4. The design session compares them and recommends one. The measure is the burden of keeping the result over its life,
   not the effort of this change.
5. A new agent that chose nothing doubts the choice with five questions, and the design session corrects it.
6. You are shown the comparison and pick. In an auto run the model takes the recommended option and reports it like
   every other question it answered.

The comparison stands in the design on the issue and in the pull request body, under `## Approaches`.

### The plan and the review

**A run is an ordered plan of tasks.** The design splits the request only where a reviewer can judge each task
without reading the others, and writes that reason beside each task; a request with nothing to gain from a split is
one task. One implementation session implements the tasks one at a time, the review rounds read each task on its own
with the earlier ones committed, and each approved task becomes one commit. The tests pass at the end of every task.
Before each task from the second on, the design session writes what has to hold for it against the code the earlier
tasks left; when a boundary of the plan no longer holds, it redraws the tasks left and the run tells you and goes on.
The start message lists the tasks, so you can say stop. The last task's evidence holds every acceptance criterion of
the design, because its tree is the whole change.

Given an issue labelled `planned`, the run carries the whole issue: its goal, design and
out of scope are the request, its decisions become the design's questions, ticked ones answered, by you or, where the box says `(by model)`, by a model,
and a `Roadmap:` line gets a last task that takes the roadmap entry out.

The design writes each acceptance criterion before any code as a runnable check, a command, a test name or a script
path, with the output that means pass, and labels it `changes` for behaviour the change makes new or different or
`keeps` for behaviour that has to survive it. The implementation session may run the checks before it changes code: a
`changes` check that already passes, or a `keeps` check that already fails, goes back to the design session before
any code is written. After the change it runs every criterion on the tree under review and writes the runs to an
evidence file, and `flow.sh lint` holds each entry to its label and its run after the change. A bug fix with a cheap
test path starts with a failing test. Review seats judge the change against those checks first, then try to break it
and prove every finding by a run of a probe they wrote: a command, what it printed, and what the design requires. A repository has one seat or two, by its
[level](../../README.md#the-settings-file). `flow.sh verify` reruns each command, the open findings of earlier rounds included, sorts the findings by the
probe's exit and writes the draft of the round. The main session judges the verified findings and keeps only a
failure that breaks the design, and `flow.sh round` writes the round and its verdict from the draft and that judgement.
A round with nothing to judge, no new finding and no earlier one standing, `flow.sh verify` judges itself. From round 2 on, each seat attacks
only what changed since the tree it reviewed last. What no seat could run is listed in the pull
request under its own heading. Each session lints the seat file, reply or evidence file it writes with `flow.sh lint` before it
reports, so one that drifts from the format is fixed where it is written, and nobody edits a file after its writer
linted it, so `review/` reads back as the whole review, in order. `flow.sh lint` has no round file to check.

The roles follow [the judgement rules](../../shared/judgement.md) across the run. The design session settles what it
can from the code, the history or a throwaway experiment, and the implementation session walks the flows the change
touches. A fix that only guards the symptom comes back when a probe reaches the bad state past the guard. The design
removes what the request makes unnecessary before it adds anything, and draws a new requirement as if it had always
been there, down to the types, documents and examples that state the old shape. The review sends back a document that
a search still finds stating the old shape, and never one whose wording or format is the only fault in what it says. A
new layer needs a named second user and state lives in the narrowest place, and the code a run writes answers where a
value comes from and what can change it. Where nothing settles the language, the code is TypeScript, run under Bun or
Node.js with a type check of its own, and a new project starts with oxlint, oxfmt and strict compiler options. Logic
sits in pure functions with I/O, time and randomness at the edges, no function mutates its arguments, and a review
proves a break of either by a lint run, the type check or a test. A finding whose command still shows the failure
after a second answer is marked `stands again`, and is answered with `assumed:`, what both answers took for granted,
and one observation that would come out differently if it were false, before the next fix. A lesson that turns up a
second time becomes the strongest check that can hold it inside the change, a type before a lint rule before a test
before a runtime assertion. A check that belongs outside the change is reported as `check wanted:`, and those lines get
a heading of their own in `log.md`, so they reach the pull request body. Code carries no comment beyond a licence
header, a note in a configuration file, an instruction to a tool and a doc comment on a published library's public
API, and the comments in a file a change touches leave with it. `scripts/comments.sh` fails a change that
adds one or silences a check, and both sessions run it. A silenced check is a guard. An existing workaround is never a
pattern to copy, and a change adds no explaining document the request did not ask for. A change never keeps an old
path, an adapter or a shim so that the tests stay green.

The start message names the new branch and `base: <branch>`. To start from another base, name it in the request.

The base is the branch your request names, otherwise the repository's default branch. A base that is missing on origin
stops the run. GitHub closes the issue only on a merge into the default branch, so after a merge into another one, close
it by hand. If you want to be asked every time, put a line like this in `CLAUDE.md`:

```
Confirm the base branch with me before every workflow run.
```

With that line, the run asks you to confirm the base every time. It offers the branch named in the request, the
default branch and the branch checked out in your clone.

Each task goes through implementation and review rounds, and once the review approves it is committed. Then the run
pushes the branch and opens a pull request into the base.

**The design says what has to hold, as runnable checks, and never which files to edit**: the implementation session
picks those.

**Five review rounds per task, fixed.** A task that does not settle in five comes back to you with the open points laid
out, the tasks before it committed and its changes uncommitted in the run's worktree. Saying "stop" partway through the rounds works too.

The implementation session and the review seats **live for the whole run**. A new session starts only when a live one
runs short of context or is lost, and it starts from the design and the evidence files of the review. When the
implementation session's context runs out, the run notes it in `<WORKDIR>/restarts.md`, and the work report
says so.

**A run outlives its session.** When Claude Code closes, or you come back in a new session, ask to resume the
workflow run ("resume the workflow run", "ワークフローを再開して"). The run's worktree holds where it stands:
`flow.sh status` reads the design, the commits since the start, the review files, the work report, the push,
the pull request and the commit it was recorded at, the commit every decision was delivered at, and the working tree, and names the exact step that
comes next, such as the open questions, the seats of a review round, the commit, the push, the pull request or the
decisions. The run shows you that in one message and asks once whether to go on as
designed or change the design first. A change goes to the design session, resumed on `agy` or started fresh, which
rewrites the design. Then every session starts fresh and picks the run up at that step, uncommitted changes and
review rounds included. A context summary in the middle of a run comes back the same way.

**A finished run takes more commits.** Resume it with a change, and once its commits are in, the finish runs again over
the whole branch: the base, the work report, the push, the pull request and the decisions. An open pull request gets
the commits and a new body. When it was merged or closed meanwhile, the run opens a new one from the same branch, and
the work report names the first. A decision that was filed already is not filed again.

## How a run goes

```mermaid
flowchart TD
    req(["your request"]) --> wt["worktree on the tip of the base<br/>work-reports/ and .claude/worktrees/ added to .git/info/exclude<br/>ignored files .worktreeinclude names copied"] --> issue["the issue you named taken, or your request filed as one<br/>labelled doing, or driving when a drive started the run,<br/>assigned to you"] --> begin["flow.sh begin: the work directory and run.json<br/>START, the start commit, and every value an entry hands on:<br/>the entry, the base, the head, the level and its source,<br/>the issue, the pull request, the mode and the decisions"] --> design["design session<br/>boundaries, acceptance criteria and files in design.md,<br/>the tasks in plan.md, task 1's detail"]
    design -->|"a decision that is<br/>hard to reverse"| compare["comparing approaches<br/>options from two models, one agent per option,<br/>a choice and a new agent that doubts it"]
    compare -->|"designed for the choice"| design
    design --> ask["open questions and your pick, only when there are any<br/>the design posted on the issue<br/>start message, no approval<br/>branch and base named, tasks named"]
    ask --> setup["branch in the worktree"]
    setup --> impl

    subgraph tasks["each task of the plan"]
        direction TB
        impl["implementation session<br/>alive for the run<br/>writes the task, evidence file,<br/>commits nothing"]
        review["review seats<br/>alive for the run<br/>read the tree in the run's worktree,<br/>prove each finding by a probe run,<br/>flow.sh reruns and writes the round from the main session's judgement"]
        respond["implementation session<br/>fixes, then writes a reply file"]
        commit["one commit per task<br/>the next task's detail written meanwhile"]
        commit -->|"tasks left"| impl
        impl --> review
        review -->|"changes requested<br/>5 rounds, fixed"| respond
        respond --> review
        review -->|approve| commit
    end

    commit -->|"last task"| sync["base merged in, only on a conflict<br/>settled by the repository's merge-resolver<br/>or resolved under review as a merge"]
    sync --> report["work report<br/>work-reports/2026-09-19-1346-a1b2c3d/"]
    report --> pr["push, then pull request<br/>log.md becomes the body"]
    pr --> decisions["review seat a judges the decisions<br/>one issue labelled decision each,<br/>or the body's ## Run decisions"] --> clean(["you merge it, then<br/>cleanup"])

    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class req,clean human
```

The tasks run one at a time, because there is one worktree.

## Conflicts

**When the pull request would conflict from the start**, the finish step settles it before the push. The base may have
moved while the run went on. When the branch merges into it cleanly, nothing happens and GitHub merges it later. When it
conflicts, the run merges the base into the branch and, unless the repository's merge-resolver below settles them,
resolves the conflicts under review, with the live
implementation session and review seats and the same five-round cap, and its commit is the merge commit. The
review rounds are `merge-round-<r>.md` in the work report.

**When an open pull request conflicts later**, ask for it in plain words, such as "resolve the conflicts on #12" or
"コンフリクト解消して". That request starts this skill, and it asks no approval. A new worktree takes the pull request's
branch, the same merge task resolves the conflicts under review, the merge commit is pushed to the branch as a
fast-forward, and the worktree is removed, with its review files moved into your clone's `work-reports/`. With no
number named, it takes the one conflicting pull request of yours that GitHub reports, or asks which.

**A repository can settle its own mechanical conflicts** with a merge-resolver, such as a version line both sides
bumped or numbers a tool writes from the tree. Every merge this skill starts (the finish step and a pull
request that conflicts later) runs it first, before any merge task:

- It is the `merge-resolver` line in the front matter of `.claude/annetaan-settings.md`, the file that also holds the
  level, and its value is a shell command line. Without the line, or with an empty value, every merge behaves as
  described above:

  ```yaml
  merge-resolver: bash scripts/merge-resolve.sh
  ```

- When a merge stops on conflicts, the line is read from the worktree as the merge left it, so a resolver the base
  brings in already runs. It runs as `bash -c '<value> "$@"' merge-resolver <file>...` from the root of the worktree,
  with the merge in progress and the conflicted files of `git diff --name-only --diff-filter=U` as its arguments, in
  that order. It does not run when `.claude/annetaan-settings.md` is itself among them.
- It may change and `git add` any tracked file. It must not commit, abort or reset.
- It succeeds when it exits 0 and no conflicted file is left. Then `git commit --no-edit` records the merge, through
  the repository's commit hooks, and no merge task runs. The finish step prints how many files it settled, and the report of a
  pull request that conflicted later names them.
- Anything else, a non-zero exit, a conflict left, or the commit or a hook failing, puts the worktree back exactly as
  `git merge` left it, whatever the resolver wrote, and the merge task resolves every conflict under review as above.
  So a resolver settles all of a merge's conflicts or none of them.
- The [drive-issues](../../../drive-issues/README.md#the-settings-file) plugin has a key `settled-files` in its
  own `.claude/drive-issues-settings.md`, which lists the files the resolver settles, such as
  `settled-files: [package-lock.json, packages/*/version.json]`. Its `deps` and `drive` read it:
  the first lists no likely conflict over such a file, and the second holds no issue back for another over one. List
  only files the resolver settles: two runs that change any other file at once end in a conflict it
  leaves to the merge task.

## Decisions

A run makes decisions of its own along the way, and some of them deserve a person's eye. Once the pull request is
open, review seat a reads the whole change once more, the design and the diff, and names each design decision in
technology, infrastructure, database or delivery: a library, service or major version added or swapped, hosting,
queues, caches or secrets, a store, a table or a migration, a deploy or release pipeline. The implementation session
does not judge its own decisions. Decisions you settled yourself, an answered question, an approach you picked, a box you ticked in an issue or
what your request named, are not filed. Neither is a decision that applies once: nothing later builds on it, it
touches nothing released and no data anyone keeps, and knowing it would change nothing you do, such as recreating an
empty table before the first release to reorder its columns. When that is in doubt, it is filed. A question a model
answered for you, the choice between compared approaches among them, in a run with [`auto`](#the-option-auto) or in a box of a planned issue marked `(by model)`, is filed
whatever its subject.

Each decision it names becomes one issue labelled `decision`, written so that you can accept or overturn the decision
from the issue alone. Its title starts with its scope, and it has seven parts: the background, the place and size (what
it affects, what it does not and how far it reaches), what was decided, a table that compares the options, what follows
if it stays or is overturned, where it landed (the pull request and the files), and how to overturn it. The label is
created when the repository lacks it. Close the issue once you have read it. To overturn the decision, run
the request under "To overturn it" as it stands: it is a full `/annetaan:workflow` request. The pull request body
lists every issue filed for it under `## Decision issues`, right after its first line. Filing never holds the pull
request back, and a run that could not file says why in its final message.

An entry can show up to three figures, small pictures of the place in the product, of before and after, or of the
options. Seat a writes each one as HTML, and the run draws it with Google Chrome or Chromium and attaches it. Without a
browser, or when drawing or the upload fails, the decision is filed all the same: a line says which figure is missing,
and the final message names it. Its HTML stands beside that line in a hidden comment, and the line names the command
that draws it later on a machine with a browser, `/annetaan:explain-decision add-image #<n>`. A body that would be too
long for GitHub goes without both. The text is enough to decide without any figure.

With `decisions: pr` in the [settings file](../../README.md#the-settings-file), the run judges the same decisions but
files no issue and creates no label. It writes each of them in full into the pull request body under
`## Run decisions`, right after its first line: one `### <title>` each, with the same seven parts folded under it. A
second run rewrites the section in place. You read them in the pull request, and overturn one the same way, by
running its "To overturn it" request.

With `decisions: ask` in the [settings file](../../README.md#the-settings-file), nothing is filed: you settle the
decisions before the pull request. The design session asks each fork in technology, infrastructure, database or
delivery that your request and the code leave open, as an open question. During review, every seat raises each such
decision the change makes that the design does not settle, except one that applies once, as a finding titled
`Decision:`, and the run asks you to approve or reject it. A rejected one goes back to the implementation session to
be taken out, and the pull request body lists the approved ones under `## Approved decisions`. Resolving the
conflicts of an open pull request judges no decision, so it asks for no such approval.

## The option auto

```
/annetaan:workflow auto #12
```

`auto` in front of the request runs the same flow with fewer stops, then merges the pull request into the default branch
once every check on it passes, and cleans up as `/annetaan:cleanup` would. It works in a
repository whose settings file says `auto: true` and `decisions: issue`, the default, or `decisions: pr` ([The settings file](../../README.md#the-settings-file)); elsewhere the run stops before
it makes a worktree.

It is an option only as a word of its own before the request, on either side of `level=<level>`. In `auto save drafts in the
editor` or `#12 auto` it is none, and neither is it in any doubt: the run then says that it merges nothing.

The design session answers each open question you could take back with its recommended option, marked
`(by model)`, and only a question that cannot be taken back, such as one about data, money or a contract, is asked.
Each answer it took is filed as a decision. The base is always the default branch. At the round cap of a task, the
run asks nothing: it commits that task as it stands, starts none after it, and opens a draft pull request headed
`## Not approved` with the findings still open and the tasks not started. No draft is merged.

When the pull request conflicts with the default branch, also because that branch moved while the checks ran, the run
resolves the conflict in a worktree of its own, as for [any open pull request](#conflicts), and tries the merge again, up
to 3 times. After that, or when a resolution pushes nothing or a check fails, the pull request stays open for you, and so
does the run's worktree.

`auto` with a request to resolve the conflicts of a pull request changes nothing: they are resolved, and nothing is
merged. A resumed run keeps what it began with: one begun with `auto` merges, which it says before it goes on, and one
begun without never does.

A run that a drive of the [drive-issues](../../../drive-issues/README.md) plugin started may also hand its issue over.
When the design session finds
parts that can run in parallel and are unlikely to conflict, the planner of [plan-issues](../plan-issues/SKILL.md) cuts them into planned issues, the run files these without an approval,
the issue waits for them, and the run ends with nothing to merge. The next run on the issue, once they are merged,
builds what is left, or closes the issue with the evidence when nothing is. A run you start
yourself on an issue no drive holds never cuts it.

## The worktree and cleaning up

The run creates `.claude/worktrees/run-<stamp>` on the tip of the base before the design starts, and never touches your
clone. The run copies the ignored files that `.worktreeinclude` in your clone names, such as `.env.local` or
`mise.local.toml`, into the worktree and into the review seats. It is the same file Claude Code's own `--worktree`
reads. You write the list, in `.gitignore` syntax, and no run changes it. An ignored file it does not name stays out of the
worktree. The implementation session prepares what remains, such as
dependencies. A run that ends before its branch exists removes its worktree. Every other run leaves it, whether it opened a pull request
or stopped midway. `settings` makes its worktree the same way, with the same
copied files and the same `.git/info/exclude` lines.

The review seats are git worktrees of their own, `seat-run-<stamp>-<seat>` beside the run's. No session works
inside one: a seat writes its probes under `seats/` in the work report, and `flow.sh run` snapshots the run's working
tree, puts the seat's worktree at it and runs the probe there. A seat gets the files `.worktreeinclude` lists when it
is created. A seat lives as long as the run's worktree, so the
dependencies a probe installed in it serve every later round. The cleanup removes it.

After you merge or close the pull request, `/annetaan:cleanup` moves the work report into `work-reports/` in
your clone, removes the worktree, the review seats and the branch, fast-forwards your local base after a merge, and deletes the old reports there, as [cleanup](../../README.md#cleanup) says. Details are in
[cleanup](../cleanup/SKILL.md).

```
/annetaan:cleanup 57
```

## What it leaves behind

Every run writes a work report. It lives under the worktree's `work-reports/` until the cleanup.

```
work-reports/2026-09-19-1346-a1b2c3d/
  log.md         on a run from an issue first `Closes #<n>`, then what changed, how it was verified, the checks wanted,
                 what the review changed, the screenshots, then on a run from an issue `## Approaches` of the design, then one `Phase:` line per phase with its start and end,
                 and last one `Level:` line with the level, its source, the design session's runner and the review
                 counts, the head, `## Approaches` and those lines written by flow.sh record
  changes.diff   the diff the pull request shows, git diff origin/<base>...HEAD, written by flow.sh record
  run.json       every value an entry hands on, written once by flow.sh begin: the start commit, the entry, the
                 base, the level and its source, and the mode (who the run asks), then on a run from an issue
                 the issue and the decisions (issue or pr, null in mode ask), and on a run from a pull request
                 the pull request and its head. The mode is ask, normal, auto or driven on a run from an
                 issue, and normal or auto on one from a pull request. A run from an issue also holds
                 designSession, the design session's runner and on agy its conversation, null until
                 flow.sh design-session writes it, and pullRequest, the number of the pull request it opened
                 and the commit it was recorded at, null until flow.sh pull-request writes it. Every run holds
                 phases, when each phase of the run started and ended, written by flow.sh begin, design-session,
                 approaches, prompt, seats, round and record
  design.md      the design, written by the design session of a run from an issue;
                 issue.sh design posts it on the run's issue, and refuses a design with no `## Files` line or with
                 one that names no part; the drive-issues plugin compares the posted `## Files` with the other
                 issues' files
  approaches/    in a run that compares approaches: fork.md, the decisions that are hard to reverse, options.md, the
                 options kept and dropped, and comparison.md, written by the design session; widen-claude.md and
                 widen-agy.md, the options each model named, option-<f>-<o>.md, each option worked out, and doubt.md,
                 written by the agents
  plan.md        the ordered tasks of the run, each with its Reason: line, written by the design session and linted
                 by flow.sh lint
  detail/        task-<k>.md, what has to hold for task k against the code the earlier tasks left, written by the
                 design session: task 1 with the design, each later one while the task before it is committed
  cut/           in a run that cuts its issue: PI<j>.md, the body of each planned issue, and cut.json, the plan
                 issue.sh cut reads, and on agy prompt.md and reply-<i>.md, the turns to the planner, written by the
                 main session
  checks.md      the check wanted: lines of the commit reports, written by the main session
  restarts.md    one line each time the implementation session's context ran out, written by the main session
  merge.md       the design of a merge task, written by the main session
  merges/        <n>/, the merge.md and the merge files of review/ and drafts/ of each earlier merge of the run, moved
                 there by worktree.sh sync before the next merge starts
  stopped.md     what an auto run last posted on the issue with issue.sh stopped: the questions still unanswered, or
                 why it stopped with no pull request, written by the main session
  prompts/       the prompt of each sub-agent call, written by flow.sh prompt, approaches, seats and round, and the design-reply-<n>.md
                 turns, written by the main session
  decisions.md   the design decisions seat a judged at the finish, or `None.`
  figures/       the figures of those decisions: <name>.html, written by seat a, and <name>.png, drawn from it by
                 flow.sh decisions
  decisions.json filed, the decision issues flow.sh decisions filed, each with the figures it is missing, so that a
                 second run files none twice, and delivered, the commit at which every decision was delivered, null while
                 a delivery is unfinished: each one filed and listed in the pull request body, or with decisions: pr
                 written there under ## Run decisions, with filed empty
  review/        one file per review round, the reply to each, and the evidence files
    task-1-evidence.md          the evidence of task 1, and `task-<k>-` for each task of the plan
    task-1-round-1-a.md         what seat a proved in round 1 of task 1, and `-b` for seat b at `high`
    task-1-round-1.md           the round, written by flow.sh round from the draft and the judgement
    task-1-round-1-reply.md
    task-1-round-1-evidence.md  after a round that changed code
    merge-round-1.md            the rounds of the latest merge, the same names under `merge`
  seats/         the probes of the review seats, `a/<name>/run.sh` and its `tree/`
  drafts/        the draft of each round file, under the round file's name, written by flow.sh verify from the reruns,
                 and the judgement of each round, `<scope>-round-<r>-judgement.md`, written by the main session, or by
                 flow.sh verify when the round holds nothing to judge
  scratch/       throwaway files: design/ of the design session, work/ of the implementation session,
                 plan/ of the planner of a cut
  before.png     before and after, when the change shows on screen
  after.png
```

The directory name is the local time the run started, plus the short SHA of the commit it started from, and `-2` and
on when another worktree of your clone, or your clone's own `work-reports/`, already holds that name. One worktree
holds one run: a second `flow.sh begin` there stops with `begun`, and `flow.sh status` reads that run.

**These live inside the repository so that you see them.** A cleanup deletes the old ones in your clone's
`work-reports/`. When a report moves into your clone's
`work-reports/`, it leaves out every `node_modules` and every nested git repository under `scratch/` and `seats/`, so a
kept report holds the review, the prompts and the experiments' own files, not the dependencies or the clones a session
made there. In a temp directory somewhere else they eat
disk where nobody looks. In exchange, the run adds `.claude/worktrees/` and `work-reports/` to `.git/info/exclude`
when that file has no line for them, without asking, and stops only when a `.gitignore` rule negates one of them. That file
stays in your clone, so nothing is committed and `.gitignore` is never edited.

`log.md` has no fixed headings. If the repository has `.github/PULL_REQUEST_TEMPLATE.md`, the report follows it.
Otherwise it follows how recent merged pull requests are written. With nothing to go on, the implementation session
picks a structure. Whatever it picks, the report has to answer what changed, how it was verified with the commands
that were actually run, and what the review changed.

`log.md` becomes the pull request body. On a run from an issue it starts with `Closes #<n>`, so the merge closes the issue. After the report comes `## Approaches`, the comparison or the `No fork:` line of the design. Before its last line come the `Phase:` lines,
one per phase of the run that ended, as `Phase: task-1-round-1 2026-12-03T01:20:00Z..2026-12-03T01:31:00Z`. It ends with one `Level:` line: the level the run used, its source, the runner of the design session (`agy`, `claude`, or `none` for a run without one), the tasks of the plan, the review rounds and the findings, as
`Level: standard (file) · design claude · tasks 2 · rounds 3 · findings 4`. `flow.sh record` writes all four, the
head from the issue, `## Approaches` from the design, the `Phase:` lines from the phases in `run.json`, and the line from the level and source that `flow.sh begin` stored in `run.json` and the runner `flow.sh design-session` stored there last.
`/annetaan:settings` reads these lines from the merged pull requests when it researches the level. `review/` holds how each finding was raised and answered.

A run that stops with no pull request says why in its final report, and an auto run also posts it on the issue.

## Screenshots

When the change shows on screen, the run takes screenshots.

- **A new piece of UI**: one shot of the finished state.
- **A change on an existing screen**: **before and after, both.**
- **A change that never reaches a screen**: none.

A before shot cannot be taken after the fact, so the implementation session is told to **shoot the current state
before it touches anything**.

In the pull request the before and after sit side by side, and a portrait shot is 300px wide.

## What you need

- to be inside a `git` repository with an `origin` remote on GitHub
- `gh` 2.99.0 or later, logged in, because every run ends in a pull request, and it also creates the `decision` issues and their label
- your working tree may be dirty
- optional: Google Chrome or Chromium, to draw the figures of the decisions, see [What it needs](../../README.md#what-it-needs)

**gh 2.99.0** added `gh pr create --attach`, which uploads the screenshots into the pull request body.

## What is in here

| File | What it is |
| --- | --- |
| `SKILL.md` | the procedure for the orchestrator, which is the main session: which file each of the three entries reads, who the run asks in each of its four modes, **Begin**, the run's files, the agents, the prompts and the rules every entry shares |
| `from-issue.md` | the run from an issue: design, the open questions and the start message, the branch, the round cap, bringing the base in, saying why an auto run stopped and the report |
| `auto.md` | how an auto run from an issue merges its pull request, tries again after a conflict, cleans up and reports |
| `cut.md` | how a run in mode `driven`, one that a drive started, has its issue cut into planned issues and files them, with no approval |
| `approaches.md` | how a run from an issue compares several approaches when the design session finds a decision that is hard to reverse |
| `approve-decisions.md` | how a run in mode `ask` has the user approve or reject each `Decision:` finding of a review round |
| `loop.md` | the loop every entry runs: implement, review, respond, commit, a broken design and the round cap |
| `from-pr.md` | resolving the conflicts of a pull request that is already open |
| `from-run.md` | resuming a run from an issue or a run from a pull request in a new session: finding its worktree, the check-in and a change to the design |
| `recover.md` | bringing a run back after a context summary or on a resume: the values `flow.sh status` gives, which sessions are alive, and the section each step `flow.sh status` names runs |
| `merge-task.md` | the merge task, which resolves conflicts under review, for the finish of a run from an issue and for from-pr |
| `worktree.md` | the start check and the run's worktree, for a run from an issue and for from-pr |
| `finish.md` | the work report, the pull request and the decision issues or the body's `## Run decisions` |
| `prompts/` | the templates `flow.sh prompt` fills into the prompt of each sub-agent call, one per kind, and `worktree-line.md`, the line every prompt ends with |
| `roles/design.md` | the role for the design session, which writes the design into the work directory |
| `roles/approach.md` | the role for the agents that name the options, work one out or doubt the choice |
| `roles/work.md` | the role for the implementation session |
| `roles/review.md` | the role for a review seat |
| `review-files.md` | the names of the review files and the evidence files and the rules that take judgement, each section read by the role that writes or judges that file; `flow.sh --help` gives their shape |

Workflow runs these from the plugin's `scripts/`:

- [start.sh](../../scripts/start.sh): checks the clone, `gh` and the repository before anything is made, for this skill, `plan-issues`, `settings` and `pr-humans`
- [start.ts](../../scripts/start.ts): the code `start.sh` runs
- [worktree.sh](../../scripts/worktree.sh): creates the run's worktree and adds its ignore rules, and merges the base in on a conflict
- [worktree.ts](../../scripts/worktree.ts): the code `worktree.sh` runs. Every fetch from origin goes through `fetch.ts`, under a lock in the clone's common git directory that every worktree shares
- [worktrees.ts](../../scripts/worktrees.ts): the one module that makes a worktree, merges a ref into it and removes it, for `worktree.ts`, `cleanup.ts` and `proposal.sh remove` of `settings`. Only the clean-up of a drive after a lost run removes one without it
- [include-copy.ts](../../scripts/include-copy.ts): the one place that copies the ignored files `.worktreeinclude` names into a new worktree. `worktree.ts` and `seats.ts` import it
- [settings.sh](../../scripts/settings.sh): reads the repository's settings from origin's default branch and prints them with the line a skill prints, the model and effort the level gives the design session, the agents that compare approaches, the implementation session, the review seats and the planner of plan-issues, each with the model and effort to fall back to when that agent cannot start, and the runner, `agy` or `claude`, of each agent that can run on `agy`
- [settings.ts](../../scripts/settings.ts): the code `settings.sh` runs
- [flow-run.ts](../../scripts/flow-run.ts): the run's work directory and `run.json`, for `flow.sh begin`, `status`, `design-session` and `record`, and the files of a finished merge set aside for `worktree.sh sync`
- [decision-figures.ts](../../scripts/decision-figures.ts): draws the figures of the decisions and publishes a decision with them, or without those that cannot be made, for `flow-finish.ts`, and draws one figure for the `add-image` of `explain-decision`
- [browser.ts](../../scripts/browser.ts): finds Google Chrome or Chromium and turns a page into a picture, for this skill and `explain-decision`
- [temporary.ts](../../scripts/temporary.ts): a temporary directory that is removed after its use, for the same two
- [seats.ts](../../scripts/seats.ts): the git worktrees of the review seats. It runs a probe in the worktree of a seat, at a snapshot of the working tree, and removes the seats of a run. `worktrees.ts` imports its `closeSeats`
- [agy-agent.sh](../../scripts/agy-agent.sh): runs the design session's turns and the second widening on the Antigravity CLI
- [scripts/pure/](../../scripts/pure/): the logic of these scripts, with no I/O

And these from its own `scripts/`:

- [flow.sh](scripts/flow.sh): makes the run's work directory and reads it back, with the state of the working tree and the next step of the run, reports a scope's round, cap, open findings and the seat and evidence files of its next round, runs a review seat's probe in a git worktree beside the run's, at a snapshot of the working tree, runs every probe of a round again and writes the draft of the round, writes the round file from the draft and the main session's judgement, or its own for a round with nothing to judge, lints a review file, writes `changes.diff`, the pull request head, the `Phase:` lines and the `Level:` line into `log.md`, records when each phase of the run starts and ends, writes the prompt of each sub-agent call, names the next step of a comparison of approaches, records the design session's runner, looks up the run's pull request and records its number, draws the figures of `decisions.md`, files its decision issues and lists them in the pull request body, or writes them into the body under `## Run decisions`, and merges an auto run's pull request once its checks pass
- [flow.ts](scripts/flow.ts): the command line of `flow.sh`, its subcommands, their arguments and the help text. The agent table of the levels, which holds the agents and the seats of each level, lives in the plugin's `scripts/pure/agent-table.ts`, which `settings.ts` reads through `pure/settings-show.ts`
- [flow-prompts.ts](scripts/flow-prompts.ts): the prompt of each sub-agent call, for `flow.sh prompt`, `approaches` and `seats`
- [flow-review.ts](scripts/flow-review.ts): the review rounds and the checks on the files a session writes, for `flow.sh find`, `mentions`, `lint`, `verify` and `round`
- [flow-finish.ts](scripts/flow-finish.ts): the record of the run's pull request, the decision issues and the merge, for `flow.sh pull-request`, `decisions` and `merge`
- [pr-merge.ts](scripts/pr-merge.ts): waits for the checks on a pull request and merges it with the first method the repository allows, for `flow.sh merge`
- [comments.sh](scripts/comments.sh): fails on a comment outside the four kinds, or a silenced check the change adds, in the files a change touches. The implementation session and the review seats run it
- [comments.ts](scripts/comments.ts): the code `comments.sh` runs. Its scanners and verdicts live in `pure/comment-check.ts`
- [pr.sh](scripts/pr.sh): reads the open pull request a run from a pull request takes, or lists the user's open pull requests that conflict
- [pr.ts](scripts/pr.ts): the code `pr.sh` runs
- [scripts/pure/](scripts/pure/): the logic of these scripts, with no I/O

The roles read the judgement rules in [shared/judgement.md](../../shared/judgement.md), which open with one list per role of
the sections that role applies, and what only a TypeScript change needs in
[shared/typescript.md](../../shared/typescript.md). `plan-issues`'s planner reads them too.

The design session, the agents that compare approaches, the implementation session and the review seats run on agents that ship with the plugin (`../../agents/`). Design is
`annetaan:workflow-design`. The design session runs on `agy` when its [runner](../../README.md#the-settings-file) is `agy` and
`agy` can take its first turn, and on `annetaan:workflow-design` otherwise. A later turn that fails on `agy` stops
the run. Comparing approaches is `annetaan:workflow-approach`, a new session per call. Implementation is `annetaan:workflow-worker`
and review is `annetaan:workflow-reviewer`, one session per seat: seat a, joined at `high` by seat b on another model. The models and efforts are in the agent table of [the plugin README](../../README.md), and those of the design session, the agents that compare approaches, the implementation session and the review seats at each level of the repository in its table under **The settings file**.
