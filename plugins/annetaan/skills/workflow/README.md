# workflow

This skill runs one implementation as **design, then per task (implement, review rounds, one commit), then an integration review when the plan has more than
one task, then a finish step**, with each role in a session of its own. The review rounds run through Markdown files
in the run's work report directory, one per round and one reply to each, so the whole review stays readable after the
run. A standalone run works in a worktree of its own under `.claude/worktrees/`, so your own working tree stays free
and may be dirty. It always ends in a pull request, and in an issue labelled `decision` for each design decision a
person should read.

workflow is the plugin's core skill for one implementation. You run it yourself for a change that fits one pull
request. For larger work, pj-auto's issue step runs it once per sub-issue of a project (see [Driven from an issue](#driven-from-an-issue) and
[How the skills fit together](../../README.md#how-the-skills-fit-together)).

## Install

```
/plugin marketplace add annetaan/claude-plugins
/plugin install annetaan@annetaan
```

## Use it

Name the skill, or invoke `/annetaan:workflow`. It never starts on its own. You name it, pj-auto's issue step runs its task loop for one sub-issue of a project, or you ask it to resolve the conflicts of a pull request (see [Conflicts](#conflicts)) or to resume a run whose session ended, because it spawns
several sessions and adds commits.

```
/annetaan:workflow add filter conditions to the search form
```

Name one issue of the repository as what to implement, by its number or its URL, and the run labels it `doing`,
assigns it to you, and starts the pull request body with `Closes #<n>`, so the merge into the default branch closes
it. An issue of a pj project is left as it is. The run's pull request is assigned to you, with or without an issue.

The design is drawn as if the request had always been required and moves existing code, contracts included, where
that gives the better shape, and what moves is in the start message the run shows you.

**It asks for no approval.** It asks you only what it cannot go on without: the design's open questions, each
saying what only you know, a design that says the request cannot be done as asked, and a task that does not settle
in five review rounds. With no open question, it asks nothing and runs to the pull request. Before the first task it
shows a start message with the design summary, the **plan**, an ordered list of tasks, and the model decisions, and
goes on without waiting. Say "stop" to end the run, and ask again to overturn a decision.

The design writes each acceptance criterion before any code as a runnable check, a command, a test name or a script
path, with the output that means pass, and labels it `changes` for behaviour the change makes new or different or
`keeps` for behaviour that has to survive it. The implementation session may run the checks before it changes code: a
`changes` check that already passes, or a `keeps` check that already fails, goes back to the design session before
any code is written. After the change it runs every criterion on the tree under review and writes the runs to an
evidence file, and `flow.sh lint` holds each entry to its label and its run after the change. A bug fix with a cheap
test path starts with a failing test. Review seats judge the change against those checks first, then try to break it
and prove every finding by a run of a probe they wrote: a command, what it printed, and what the design requires. A repository has one seat or two, by its
[level](../../README.md#levels). `flow.sh verify` reruns each command, the open findings of earlier rounds included, sorts the findings by the
probe's exit and writes the draft of the round. The main session judges the verified findings and keeps only a
failure that breaks the design, and `flow.sh round` writes the round and its verdict from the draft and that judgement. From round 2 on, each seat attacks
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
new layer needs a named second user and state lives in the narrowest place, and the code a task writes answers where a
value comes from and what can change it. Where nothing settles the language, the code is TypeScript, run under Bun or
Node.js with a type check of its own, and a new project starts with oxlint, oxfmt and strict compiler options. Logic
sits in pure functions with I/O, time and randomness at the edges, no function mutates its arguments, and a review
proves a break of either by a lint run, the type check or a test. A finding whose command still shows the failure
after a second answer is marked `stands again`, and is answered with `assumed:`, what both answers took for granted,
and one observation that would come out differently if it were false, before the next fix. A lesson that turns up a
second time becomes the strongest check that can hold it inside the task, a type before a lint rule before a test
before a runtime assertion. A check that belongs outside the task is reported as `check wanted:`, and those lines get
a heading of their own in `log.md`, so they reach the pull request body. Code carries no comment beyond a licence
header, a note in a configuration file, an instruction to a tool and a doc comment on a published library's public
API, and the comments in a file a task changes leave with it. The plugin's `scripts/comments.sh` fails a task that adds
one or silences a check, and both sessions run it. A silenced check is a guard. An existing workaround is never a
pattern to copy, and a change adds no explaining document the request did not ask for. A task never keeps an old path,
an adapter or a shim so that the tests stay green until a later task, and a split that passes only with one is one
task.

The start message names the new branch and `base: <branch>`. To start from another base, name it in the request.

The base is the branch your request names, otherwise the repository's default branch. A base that is missing on origin
stops the run. If you want to be asked every time, put a line like this in `CLAUDE.md`:

```
Confirm the base branch with me before every workflow run.
```

With that line, the run asks you to confirm the base every time. It offers the branch named in the request, the
default branch and the branch checked out in your clone.

Each task goes through implementation and review rounds, and a task that
passes review becomes one commit. When the plan has two or more tasks, one integration review over the whole diff
comes after the last task. A plan of one task skips it, because its task review already read the whole diff. Then it
pushes the branch and opens a pull request into the base.

**The design settles the boundaries. The tasks get detailed one at a time.** What the design fixes up front is what
crosses from one task into the next: the contracts, the types, the names, and the order things have to land in. A
task's detail says what has to hold when it is done, as runnable checks, and never which files to edit: the
implementation session picks those. Every task after the first is detailed by the same design session while the task
before it is committed, against the code the earlier tasks actually produced. A plan that turns out to be wrong
surfaces there, before anybody writes code against it.

**Five review rounds per task, fixed.** A task that does not settle in five comes back to you with the open points
laid out, and its changes stay uncommitted in the run's worktree. Saying "stop" partway through the rounds works too.

The implementation session and the review seats **live for the whole run**, so what one task learned about the
repository carries into the next. A new session starts only when a live one runs short of context or is lost, and it
starts from **handover notes**: five lines from each commit, folded together into `<WORKDIR>/notes.md`, where
`<WORKDIR>` is the run's work report directory, capped at fifteen.

**A run outlives its session.** When Claude Code closes, or you come back in a new session, ask to resume the
workflow run ("resume the workflow run", "ワークフローを再開して"). The run's worktree holds where it stands:
`flow.sh status` reads the plan's tasks from the `### <k>. <name>` headings under `## Tasks` in `<WORKDIR>/plan.md`,
the commits since the start, the review files and the working tree, and names what comes next (the design, a task,
the integration review, the merge, or the finish). The run shows you that in one message and asks once whether to go
on as planned or change the plan first. A change goes to the design session, resumed on `agy` or started fresh, which
redraws the plan for the tasks no commit closes yet. Then every session starts fresh and picks the run up where it
stopped, uncommitted changes and review rounds included. A run of pj-auto is handed to `/annetaan:pj-auto`.

## How a run goes

```mermaid
flowchart TD
    req(["your request"]) --> wt["worktree on the tip of the base<br/>work-reports/ and .claude/worktrees/ added to .git/info/exclude<br/>ignored files .worktreeinclude names copied"] --> begin["flow.sh begin: the work directory and run.json<br/>START, the start commit, and every value an entry hands on:<br/>the entry, the base, the head, the level and its source,<br/>the issue, the parent, the pull request, from and tmp"] --> design["design session<br/>boundaries, acceptance criteria,<br/>plan of tasks, as files of the run"]
    design --> ask["open questions, only when there are any<br/>start message, no approval<br/>branch and base named"]
    ask --> setup["branch in the worktree"]
    setup --> detail

    subgraph task["per task"]
        direction TB
        detail["design session<br/>details this task against the code<br/>the task before left, while it commits"]
        impl["implementation session<br/>alive for the run<br/>writes it, evidence file,<br/>commits nothing"]
        review["review seats<br/>alive for the run<br/>read the tree in the run's worktree,<br/>prove each finding by a probe run,<br/>flow.sh reruns and writes the round from the main session's judgement"]
        respond["implementation session<br/>fixes, then writes a reply file"]
        commit["one commit<br/>plus 5 lines of handover notes"]
        detail --> impl --> review
        review -->|"changes requested<br/>5 rounds per task, fixed"| respond
        respond --> review
        review -->|approve| commit
        commit -->|tasks left| detail
    end

    commit -->|"last task, two or more"| integ["integration review<br/>working tree vs START"]
    commit -->|"last task, plan of one"| sync
    integ -->|changes requested| integfix["fix, then one more commit"]
    integfix --> integ
    integ -->|approve| sync["base merged in, only on a conflict<br/>resolved as one more reviewed task"]
    sync --> report["work report<br/>work-reports/2026-09-19-1346-a1b2c3d/"]
    report --> pr["push, then pull request<br/>log.md becomes the body"]
    pr --> decisions["review seat a judges the decisions<br/>one issue labelled decision each"] --> clean(["you merge it, then<br/>cleanup"])

    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class req,clean human
```

The "per task" block repeats for every task in the plan, and nothing inside it runs in parallel, because there is one
worktree. A task that passes review becomes one commit, so the commit list reads back as the plan.

## Driven from an issue

pj-auto's issue step takes the sub-issues of a project that wait on no other open one side by side, each in a
worktree of its own, and runs each one through this skill's task loop,
review rounds and finish from its own `pj-auto/steps/run-issue.md`, without loading the skill. The issue's text
is the design in its goal, its boundary and its decisions you ticked. A design session first **checks once that the
issue's premises still hold on the project's base branch**, which earlier issues have changed since the issue was
drawn, writes no second design, and may redraw the issue's body and the order of the issues left. It stays for the
whole run. That run has no approval and no questions. The plan is one task, since the split already cut the project into
issues for a decision, a risk or parallel work, unless the design session writes why it needs more. When only you can settle what the detail found, the run
adds that decision to the issue, stops, and leaves the box for you to tick.

The pull request body is `log.md`, which begins with a head of `Implements` and `Part of`. The run pushes and opens
the pull request as a draft against the project's base branch. pj-auto merges it.

Each issue runs in a worktree pj-auto made for it, so your own working tree is left alone. A `.worktreeinclude` that differs from the default branch's goes there in a pull request of its own.

A stop before every commit of the plan has passed review pushes nothing. pj-auto keeps that worktree, its commits
on a detached HEAD, until `/annetaan:cleanup`, and the next issue step redoes the issue in a new one. A stop once the last commit and its integration review are done can only come during the
finish step, so the run finishes it: the report, the push and the draft pull request. A pull request exists only for
commits that passed review. The shape of the issues is in [shared/format.md](../../shared/format.md), and the shape
of the pull requests in [shared/between-skills.md](../../shared/between-skills.md).

pj-auto's issue step merges the branch the project came from into the project's branch before its issue when that branch
has moved, and its project-pr step does it again once every sub-issue is closed, before it opens the project's pull request. When that merge stops on conflicts, pj-auto runs this skill's
merge task from `pj-auto/steps/run-sync.md`, as one task that resolves them with its review rounds. Its commit is the merge commit, and pj-auto
pushes it. A stop before that commit leaves the merge in progress in the worktree, and the next sync redoes it.

## Conflicts

**When the pull request would conflict from the start**, the finish step settles it before the push. The base may have
moved while the tasks ran. When the branch merges into it cleanly, nothing happens and GitHub merges it later. When it
conflicts, the run merges the base into the branch and resolves the conflicts as one more task, with the live
implementation session and review seats and the same five-round cap, and its commit is the merge commit. The
review rounds are `merge-round-<r>.md` in the work report.

**When an open pull request conflicts later**, ask for it in plain words, such as "resolve the conflicts on #12" or
"コンフリクト解消して". That request starts this skill, and it asks no approval. A new worktree takes the pull request's
branch, the same merge task resolves the conflicts under review, the merge commit is pushed to the branch as a
fast-forward, and the worktree is removed, with its review files moved into your clone's `work-reports/`. With no
number named, it takes the one conflicting pull request of yours that GitHub reports, or asks which. A project's pull
request from `pj/<n>` goes to `pj-auto`, which brings the source branch into the project's branch again.

## Decisions

A run makes decisions of its own along the way, and some of them deserve a person's eye. Once the pull request is
open, review seat a reads the whole change once more, the design and the diff, and names each design decision in
technology, infrastructure, database or delivery: a library, service or major version added or swapped, hosting,
queues, caches or secrets, a store, a table or a migration, a deploy or release pipeline. The implementation session
does not judge its own decisions. Decisions you settled yourself, an answered question, a ticked box in an issue or
what your request named, are not filed.

Each decision becomes one issue labelled `decision`, with four parts: what was decided, the other options and why this
one, where it landed (the pull request and the files), and how to overturn it. The label is created when the
repository lacks it. Close the issue once you have read it. To overturn the decision, run the request under "To
overturn it" as it stands: it is a full `/annetaan:workflow` request. Filing never holds the pull request back, and a
run that could not file says why in its final message.

## The worktree and cleaning up

The run creates `.claude/worktrees/run-<stamp>` on the tip of the base before the design starts, and never touches your
clone, except for adding your answers to its `.worktreeinclude`. The run copies the ignored files that `.worktreeinclude` in your clone names, such as `.env.local` or
`mise.local.toml`, into the worktree and into the review seats. It is the same file Claude Code's own `--worktree`
reads. For an ignored file the list does not name, the run asks once whether to copy it, and writes the answer to the
list as `/<path>` or `!/<path>`, so it is never asked again. You can edit the file by hand, and commit it or keep it
out of git. When your `.worktreeinclude` differs from the default
branch's, the run opens a pull request that holds only that file, or pushes onto the one already open, and goes on. A
pull request you closed without merging is not opened again for the same content, and a repository that ignores the
file keeps it local. `/annetaan:cleanup` removes that pull request's worktree after the merge. The first worker prepares what remains, such as
dependencies. A run that ends before its first task removes its worktree. Every other run leaves it, whether it opened a pull request
or stopped midway. `level`, `pj-roadmap` and `pj-auto` make their worktrees the same way, with the same
`.worktreeinclude` and `.git/info/exclude` lines.

The review seats are git worktrees of their own, `review-run-<stamp>-<seat>` beside the run's. No session works
inside one: a seat writes its probes under `seats/` in the work report, and `flow.sh run` snapshots the run's working
tree, puts the seat's worktree at it and runs the probe there. A seat gets the files `.worktreeinclude` lists when it
is created. A seat lives as long as the run's worktree, so the
dependencies a probe installed in it serve every later task and round. The cleanup removes it.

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
  log.md         on a run from an issue first the `Implements` and `Part of` head, or, on a standalone run given
                 an issue, `Closes #<n>`, then what changed, how it was verified, the checks wanted, what the review
                 changed, the screenshots, then one `Phase:` line per phase with its start and end, and last one
                 `Level:` line with the level, its source and the review counts, the head and those lines written by
                 flow.sh record
  changes.diff   the diff from the start commit to HEAD
  run.json       every value an entry hands on: the start commit, the entry, the base, the head, the level and its
                 source, the issue, the parent, the pull request, from and tmp, written once by flow.sh begin, and
                 designSession, the design session's runner and on agy its conversation, written by
                 flow.sh design-session, and phases, when each phase of the run started and ended, written by
                 flow.sh begin, design-session, prompt, round and record
  design.md      the design: the design session's in a standalone run, project.sh --design on a run from an issue
  plan.md        the plan of tasks, the flows to walk and the forks settled, written by the design session
  detail/        task-1.md and up, the detail of each task, written by the design session
  notes.md       the handover notes, folded by the main session after each commit
  adaptations.md the adaptations of a run from an issue, written by the main session
  checks.md      the check wanted: lines of the commit reports, written by the main session
  merge.md       the design, plan and detail of a merge task, written by the main session
  prompts/       the prompt of each sub-agent call, written by flow.sh prompt, and on agy the design prompt and
                 the design-reply-<n>.md turns, written by the main session
  decisions.md   the design decisions seat a judged at the finish, or `None.`
  decisions.json the decision issues flow.sh decisions filed, so that a second run files none twice
  review/        one file per review round, the reply to each, and the evidence files
    task-1-evidence.md
    task-1-round-1-a.md         what seat a proved in round 1, and `-b` for seat b at `high`
    task-1-round-1.md           the round, written by flow.sh round from the draft and the judgement
    task-1-round-1-reply.md
    task-1-round-1-evidence.md  after a round that changed code
    integration-round-1.md      plans of two or more tasks, with one file per seat
  seats/         the probes of the review seats, `a/<name>/run.sh` and its `tree/`
  drafts/        the draft of each round file, under the round file's name, written by flow.sh verify from the reruns,
                 and the judgement of each round, `<scope>-round-<r>-judgement.md`, written by the main session
  scratch/       throwaway files: design/ of the design session, work/ of the implementation session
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
that were actually run, what the review changed, and which commit answers which task in the plan.

`log.md` becomes the pull request body. On a run from an issue it starts with the head `Implements #<n>` and
`Part of #<P>`, and on a standalone run given an issue with `Closes #<n>`. Before its last line come the `Phase:` lines,
one per phase of the run that ended, as `Phase: task-1-round-1 2026-12-03T01:20:00Z..2026-12-03T01:31:00Z`. It ends with one `Level:` line: the level the run used, its source, the tasks, the task rounds, the
integration rounds and the findings, as
`Level: standard (file) · tasks 2 · task rounds 3 · integration rounds 1 · findings 4`. `flow.sh record` writes all three, the
head from the issue (and the parent), the `Phase:` lines from the phases in `run.json`, and the line from the level and source that `flow.sh begin` stored in `run.json`.
`/annetaan:level` reads these lines from the merged pull requests. `review/` holds how each finding was raised and answered.

**A run that stops with no pull request also leaves one entry in `IMPOSSIBLE.md`** at the root of your clone, beside
`work-reports/`: a stopped round cap, a design that did not hold, a merge or a finish that failed, your stop, and on
pj-auto an issue that stopped. `flow.sh impossible` writes it, and adds `/IMPOSSIBLE.md` to `.git/info/exclude`, so it is
never committed and no cleanup removes it. A standalone run first asks what was missing (the goal was vague, a check
was missing, the model could not do it, or skip). A second stop of the same run replaces its entry.

```markdown
## 2026-12-03 · #390 Design: Keep an IMPOSSIBLE.md

- Level: standard (file)
- Runner: agy
- Model: design=agy, worker=opus/medium, review=opus/high
- Reason: round-cap
- Check: task-1 round 5 left open R5.1 the cache keeps a stale value
- Missing: a check was missing
- Report: work-reports/2026-12-03-1202-4d67fa4
```

`Model:` names what the run ran on. When the level, the runner or the models change, `/annetaan:level` lists the
entries whose `Model:` differs from what the new choice gives, and you pick which to run again. Notes you add to the
file stay.

## Screenshots

When the change shows on screen, the run takes screenshots.

- **A new piece of UI**: one shot of the finished state.
- **A change on an existing screen**: **before and after, both.**
- **A change that never reaches a screen**: none.

A before shot cannot be taken after the fact, so the implementation session is told to **shoot the current state
before it touches anything**.

## What you need

- to be inside a `git` repository with an `origin` remote on GitHub
- `gh` 2.99.0 or later, logged in, because every run ends in a pull request, and it also creates the `decision` issues and their label
- your working tree may be dirty

**gh 2.99.0** added `gh pr create --attach`, which uploads the screenshots into the pull request body.

## What is in here

| File | What it is |
| --- | --- |
| `SKILL.md` | the procedure for the orchestrator, which is the main session: which file each of the three entries reads, **Begin**, the run's files, the agents, the prompts and the rules every entry shares |
| `standalone.md` | the standalone run: design, the open questions and the start message, the branch, bringing the base in, recording a stop in `IMPOSSIBLE.md` and the report |
| `loop.md` | the task loop every entry and pj-auto's run of an issue runs: detail and implement, review, respond, commit, a broken plan and the round cap |
| `integration.md` | the review of the whole diff once every task of a plan of two or more is committed |
| `from-pr.md` | resolving the conflicts of a pull request that is already open |
| `from-resume.md` | resuming a standalone run or a run from a pull request in a new session: finding its worktree, the check-in, a change to the plan, and going on from where `flow.sh status` says it stands |
| `merge-task.md` | the merge task, which resolves conflicts under review, for the standalone finish, from-pr and pj-auto's run of a sync |
| `worktree.md` | the start check and the run's worktree, for the standalone run and from-pr |
| `finish.md` | the work report, the pull request and the decision issues, for the standalone run and pj-auto's run of an issue |
| `prompts/` | the templates `flow.sh prompt` fills into the prompt of each sub-agent call, one per kind, and `worktree-line.md`, the line every prompt ends with |
| `roles/design.md` | the role for the design session, which writes the design and the plan into the work directory |
| `roles/work.md` | the role for the implementation session |
| `roles/review.md` | the role for a review seat |
| `review-files.md` | the names of the review files and the evidence files and the rules that take judgement, read by the seats, the main session and the implementation session; `flow.sh --help` gives their shape |

Workflow runs these from the plugin's `scripts/`:

- [worktree.sh](../../scripts/worktree.sh): creates the run's worktree and adds its ignore rules, merges the base in on a conflict, reads pull requests, and finds an open `level` or `pj-roadmap` proposal or commits, pushes and opens a new one
- [worktree.ts](../../scripts/worktree.ts): the code `worktree.sh` runs. Every fetch from origin goes through `fetch.ts`, under a lock in the clone's common git directory that every worktree shares
- [worktrees.ts](../../scripts/worktrees.ts): the one module that makes a worktree, merges a ref into it and removes it, for `worktree.ts` and `cleanup.ts`
- [include.sh](../../scripts/include.sh): appends the answers about ignored files to `<MAIN>/.worktreeinclude` and copies the files to copy into the worktree (`remember`), and proposes the file to the default branch in a pull request of its own (`share`)
- [include.ts](../../scripts/include.ts): the code `include.sh` runs
- [include-copy.ts](../../scripts/include-copy.ts): the one place that copies the ignored files `.worktreeinclude` names into a new worktree. `worktree.ts`, `flow.ts`, pj-auto's `run.ts` and `include.ts` import it
- [proposals.ts](../../scripts/proposals.ts): commits one file on a `<prefix>/<stamp>` branch in a `propose-*` worktree, pushes it and opens the pull request, for `worktree.sh propose` and `include.sh share`
- [level.sh](../../scripts/level.sh): reads the repository's level from origin's default branch and prints the line a skill prints, and the model and effort it gives the design session, the implementation session, the review seats and pj's planner, project reviewer and issue writer, each with the model and effort to fall back to when that agent cannot start
- [level.ts](../../scripts/level.ts): the code `level.sh` runs
- [comments.sh](../../scripts/comments.sh): fails on a comment outside the four kinds, or a silenced check the change adds, in the files a change touches. The implementation and review sessions run it
- [comments.ts](../../scripts/comments.ts): the code `comments.sh` runs. Its scanners and verdicts live in `pure/comment-check.ts`
- [flow.sh](../../scripts/flow.sh): makes the run's work directory and reads it back, with the plan's tasks, the state of the working tree and the next step of the run, reports a scope's round, cap, open findings and the seat and evidence files of its next round, runs a review seat's probe in a git worktree beside the run's, at a snapshot of the working tree, runs every probe of a round again and writes the draft of the round, writes the round file from the draft and the main session's judgement, removes the seats at cleanup, lints a review file, writes the pull request head, the `Phase:` lines and the `Level:` line into `log.md`, records when each phase of the run starts and ends, writes the prompt of each sub-agent call, records the design session's runner, files the decision issues of `decisions.md`, and records a run that stopped with no pull request in `IMPOSSIBLE.md`
- [flow.ts](../../scripts/flow.ts): the code `flow.sh` runs. The agent table of the levels, which holds the agents and the seats of each level, lives in `pure/agent-table.ts`, which `level.ts` imports. `worktrees.ts` imports its `closeSeats`
- [agy-agent.sh](../../scripts/agy-agent.sh): runs the design session's turns on the Antigravity CLI
- [scripts/pure/](../../scripts/pure/): the logic of these scripts, with no I/O

The roles read the judgement rules in [shared/judgement.md](../../shared/judgement.md), which open with a table that maps each
section to the roles that apply it, and what only a TypeScript change needs in
[shared/typescript.md](../../shared/typescript.md). Both are shared with the pj skills.

The design, implementation and review sessions run on agents that ship with the plugin (`../../agents/`). Design is
`annetaan:workflow-design`. The design session runs on `agy` when the repository's [runner](../../README.md#levels) is
`agy`, and on `annetaan:workflow-design` when `agy` cannot take its first turn. A later turn that fails on `agy` stops
the run. Implementation is `annetaan:workflow-worker`
and review is `annetaan:workflow-reviewer`, one session per seat: seat a, joined at `high` by seat b on another model. The models and efforts are in the agent table of [the plugin README](../../README.md), and those of the design session, the implementation session and the review seats at each level of the repository in its level table.
