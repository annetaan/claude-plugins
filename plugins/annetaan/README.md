# annetaan

Claude Code skills from Annetaan Inc., packaged as one plugin.

```
/plugin marketplace add annetaan/claude-plugins
/plugin install annetaan@annetaan
```

Install it once. As skills get added, run `claude plugin marketplace update annetaan` and
`claude plugin update annetaan@annetaan` in a shell to keep up, or turn on auto-update for the `annetaan`
marketplace in `/plugin`.

## What it needs

The plugin needs `git`, `gh` 2.99.0 or later, and Bun or Node.js 24 or later. Without either runtime, a script
stops with `annetaan: needs Bun, or Node.js 24 or later`.

The Antigravity CLI `agy` is optional. Each agent that can run on it has a [runner](#levels), `agy` or `claude`. By
default `workflow`'s design review, `pj-plan` and `pj-auto`'s split step their planner, and `pj-auto`'s doctor step
its reviewer run on `agy` when it is on `PATH` and signed in, and on Claude otherwise. The design session of
`workflow` and of `pj-auto`'s issue step runs on Claude by default, and on `agy` when its runner says so.

[ex-drive](#ex-drive) also needs Herdr.app, with its command `herdr-app` and herdr-core's `hc` on `PATH`. No other
skill uses them.

[explain-decision](#explain-decision) runs on macOS only, and also needs Google Chrome and the `eli5` plugin. No
other skill uses them.

## How the skills fit together

### workflow is the core

`workflow` runs one implementation for one request: a design and a plan of tasks, then each task implemented, reviewed and committed, and
at the end a pull request. Everything in this plugin that writes code goes through it. While it runs, its state lives in
the session and in its work report under `work-reports/` on disk. Nothing reaches GitHub until the finish step pushes
and opens a pull request, apart from the run's one issue: the one the request names, or the request filed as a new one,
assigned to you and labelled `doing`, or `driving` when an [ex-drive](#ex-drive) drive started the run. It works in a
worktree of its own.

### The pj skills drive workflow

The pj skills are for work a reviewer cannot judge as one pull request, and they write no code themselves. Three
skills carry a project. `pj-plan` cuts the work into projects, each a parent issue. A parent is blocked by the
parents of the projects it waits on. `pj-auto` then carries one project to its pull request, one step at a time: it
splits the project into sub-issues once every issue it waits on is merged, stopping only for a decision only you
can make that cannot be taken back, and going ahead on its recommendation for one that can; it reviews the project and labels the issues ready; its issue step runs `workflow`
once per sub-issue, side by side for the ones that wait on no other, merges each pull request into the project's branch and closes the issue; and at the end it opens
the pull request that takes the project's branch back. `cleanup` tidies up after a merged project. The pj skills pass
one thing through the conversation, which project it is on, so a drive started without a number goes on with that
project. Everything else each one reads from GitHub afresh.
`cleanup` also tidies up after a workflow run, or a `settings`, `pj-roadmap` or `.worktreeinclude` proposal.
`pj-roadmap` brings an existing roadmap file into the format the pj skills read, through a pull request.

Which skill to start with:

- A change a reviewer can judge as one pull request: `/annetaan:workflow`, or `/annetaan:ex-workflow` to have it
  merged once its checks pass, in a repository that turned [express mode](#ex-workflow) on.
- Anything that needs several pull requests, usually one initiative from your roadmap file ([Task, project, initiative](#task-project-initiative)): `/annetaan:pj-plan`,
  then `/annetaan:pj-auto` per project, or `/annetaan:ex-pj-auto` to have it run without questions and the project
  merged once its checks pass, in a repository that turned [express mode](#ex-pj-auto) on.
- Everything open on GitHub, run without you, in a repository that turned express mode on: `/annetaan:ex-drive`
  from a session in Herdr.app. It starts `ex-deps`, then `ex-workflow` or `ex-pj-auto` on each issue that nothing
  blocks, and keeps looking every 2 minutes; each member can run one on their own machine.

`try-it` serves the questions of workflow and the pj skills: when a question is about how something looks or feels,
it builds each option as a small page or command you try before you choose.
`experience-video` stands apart from workflow and the pj skills. It touches neither GitHub nor your code. `pr-humans` looks back at pull requests that workflow or the pj skills opened, or any other, and records on each how people took part.
`explain-decision` reads the `decision` issues that `workflow` files and posts a picture explanation on each, so that
you can go through them quickly.
`spare-run` waits for spare usage and then starts any one of these, such as `explain-decision`.

### Task, project, initiative

The pj skills split work at three levels, from fine to coarse.

| Level | What it is | Where it lives |
| --- | --- | --- |
| task | one implement, review and commit unit | a sub-issue, which becomes one pull request into the project's branch |
| project | tasks on the base branch `pj/<n>`, which reaches the branch it was made from in one pull request | a parent issue labelled `project` |
| initiative | the input of one `pj-plan` run, which cuts it into one or more projects | an entry in the roadmap file, a `## ` section. On GitHub only as the `Roadmap:` line of one of its projects |

A standalone `workflow` run is one pull request. Its design splits the request into tasks, each one a reviewer can judge
on its own, and each task becomes one commit; a request with nothing to gain from a split is one task.

An issue is the GitHub container, not a level: a parent issue holds a project, and a sub-issue holds a task. Stages
and the run order are orders, not levels. A stage groups the projects of one `pj-plan` run that can run in
parallel, and the run order is the order of the tasks inside one project.

Keep your initiatives in a roadmap file, and put on GitHub only the projects of the initiatives you are working on.

- The file is `roadmap.md` or `ROADMAP.md`, at the root of the repository or under `doc/` or `docs/`, and there is
  exactly one.
- Each initiative is one `## ` section with a unique heading, and the rest is free
  ([format.md](shared/format.md), The roadmap file).
- The pj skills check the file with a script. When it is not in that shape, `pj-plan` stops and points to
  `/annetaan:pj-roadmap`, which rewrites it through a pull request.
- When you start an initiative, hand its entry to `/annetaan:pj-plan`, quoted or by its heading.
- You do not edit the roadmap when the initiative is done. The last task of one of its projects deletes the entry and
  fixes the names in other entries that the initiative renamed or removed, and that reaches your branch in the
  project's pull request.
- A repository with no roadmap file, or a request that is no entry of it, is planned the same way, with nothing
  written to a roadmap.

### GitHub holds the state

In short, from [format.md](shared/format.md)'s The parts:

| What | On GitHub |
| --- | --- |
| a project | parent issue, label `project` |
| the initiative's roadmap entry | the `Roadmap:` line on one parent |
| work started: split into sub-issues, or taken whole by a workflow run | `doing` label on the parent |
| a drive runs it | `driving` label on the parent |
| a task | a sub-issue |
| your decisions | ticked checkboxes |
| an order between projects, or a project waiting on an issue outside projects | blocked-by on the parent |
| an order between tasks | blocked-by inside one project |
| the run order | the parent's `## Order` |
| can run | `ready` label |
| stopped on | `blocker` label |
| where the work lands | branch `pj/12` |
| one sub-issue, run as a plan of one or more commits | one pull request |
| what sessions learnt | the parent's handover comment |

Only two pieces of a project's state live outside GitHub: your approval within one drive of `pj-auto`, which the next
drive asks for again, and the work a stopped run leaves in its own worktree under `.claude/worktrees/`, which stays there until
`/annetaan:cleanup <P>`, while the next run redoes the issue in a new worktree.
Because of this, a project can stop anywhere and resume in another session or on another machine.

The work report of each run is a record, not state. It stays local and no later run reads it. Only its `log.md`
reaches GitHub, as the pull request's body.

```mermaid
flowchart TB
    you(["you"])
    subgraph gh["GitHub: the whole state"]
        direction LR
        project["project"] --- subs["sub-issues"]
    end
    subgraph pj["pj skills"]
        direction LR
        plan["pj-plan"] --> auto["pj-auto"]
    end
    wf["workflow"]
    you -.->|"tick decisions"| gh
    gh <-->|"read and write"| pj
    pj -->|"pj-auto's issue step, once per sub-issue"| wf
    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class you human
```

The pj skills keep nothing between runs. Each one reads the project from GitHub and writes back to it, and you make
your decisions there too.

## Skills

A skill whose `description` matches a request normally starts without being named. The ones here do not. Each one
writes to your clone, git or GitHub, as its own section says, so each skill here starts only when you name it or invoke its slash form. One request is the exception: asking to resolve the conflicts of a pull request, in any words, starts
`workflow`, or `pj-auto` for a project's pull request, because the request itself says what to do
([Conflicts](skills/workflow/README.md#conflicts)).

### workflow

`/annetaan:workflow` ([details](skills/workflow/README.md))

Runs one implementation: a design and a plan of tasks, then each task implemented, reviewed and committed, then a pull request, and an
issue labelled `decision` for each design decision a person should read, with `decisions: pr` in the
[settings file](#levels) each one written into the pull request body instead, or with `decisions: ask` your approval
of each one before the pull request
([How a run goes](skills/workflow/README.md#how-a-run-goes), [Decisions](skills/workflow/README.md#decisions)). Use it
for a change that fits one pull request, however many tasks it takes, and `pj-plan` for more. It asks for no approval, only what it
cannot go on without. It works in `.claude/worktrees/run-<stamp>`, so your clone may be dirty, and it leaves a work
report that `/annetaan:cleanup` moves into your clone
([The worktree and cleaning up](skills/workflow/README.md#the-worktree-and-cleaning-up)). The design session runs on
`annetaan:workflow-design`, or on `agy` when its [runner](#levels) is `agy` and `agy` can take its first turn. A later
turn that fails on `agy` stops the run. Once the design is written, one design reviewer reads the issue, then the
design and the code, and the design session answers each finding once, taking it or rejecting it with a reason. The
reviewer runs on `agy` by default, and on `annetaan:workflow-design-reviewer` when its runner is `claude` or `agy`
cannot take the turn. The settled design, with how it answered the review, is posted on the issue as one comment,
rewritten in place when the design changes later, and the start message lists the findings it rejected.

Every run works from one issue. Given one, the run takes it, and stops when the issue is assigned to someone else, or is
labelled `ask` and assigned to nobody. Otherwise it files your request as a new issue, in the repository's language,
without asking. The run labels the issue `doing`, assigns it to you and closes it from the pull request, which is
assigned to you too. In a run that [ex-drive](#ex-drive) started, the drive has assigned the issue and labelled it
`driving` before, and the run changes neither. Given a `project` issue with no sub-issue, the run takes it the same way,
starts from the branch on its `From:` line, and carries the project in one run, one commit per task.

A run that stops with no pull request leaves one entry in `IMPOSSIBLE.md` at the root of your clone, kept out of git
through `/IMPOSSIBLE.md` in `.git/info/exclude`: what it tried, why it stopped, what was missing, and the models it ran
on ([What it leaves behind](skills/workflow/README.md#what-it-leaves-behind)). `/annetaan:settings` lists those entries
again when the level, the runners or the models change.

A run whose session ended goes on in a new one: ask to resume the workflow run, and it reads where the run stands
from its worktree, asks once whether to go on as planned or change the plan, and picks it up there.

What it needs: a clone with an `origin` remote on GitHub, and `gh` 2.99.0 or later, logged in
([What you need](skills/workflow/README.md#what-you-need)).

```
/annetaan:workflow add filter conditions to the search form
```

### ex-workflow

`/annetaan:ex-workflow` ([details](skills/ex-workflow/SKILL.md)) runs `workflow` in express mode, then merges its pull
request into the default branch once every check on it passes, and cleans up as `/annetaan:cleanup` would. Express
mode asks you only a question that cannot be taken back, such as one about data, money or a contract. Every other
question takes its recommended answer, marked `(by model)` in the design, and each one becomes an issue labelled
`decision`, linked from the pull request under `## Decision issues`, so you read them afterwards. With
`decisions: pr` each one is written in full into the pull request body under `## Run decisions` instead. An express run
always starts from the default branch. When the review does not approve within its round cap, the change goes up as
a draft pull request headed `## Not approved`, and nothing merges it. A repository turns express mode on with
`express: true` and `decisions: issue`, the default, or `decisions: pr` in its [settings file](#levels), which `/annetaan:settings` asks about. Without them, `ex-workflow` stops
before it makes a worktree. When the pull request conflicts with the default branch, also because that branch moved
while the checks ran, `ex-workflow` resolves the conflict as `/annetaan:workflow` does for an open pull request, then
tries the merge again, up to 3 times. After that, or when a resolution pushes nothing, the pull request stays open for
you. `mode=express` in the args of `/annetaan:workflow` runs express mode without the merge.

What it needs: what `workflow` needs, and push access to the default branch.

```
/annetaan:ex-workflow add filter conditions to the search form
```

### pj-plan and pj-auto

These two skills run an initiative, a piece of work a reviewer cannot judge as one pull request, as one or more projects on GitHub. A project is
a parent issue labelled `project`, which holds that project's design and its run order, plus one sub-issue per task.
No count of tasks is a limit. A task holds what is coupled in code, however many files that is. A project that waits on another is blocked by it, parent to parent, through GitHub's
own blocked-by relationship. Blocked-by between sub-issues stays inside one project. Projects that wait on nothing
between them run in parallel, and `pj-plan` shows them as stages. The run order is a numbered list in the parent,
`1. #12`, `2. #13`, and GitHub shows each line with the issue's title and whether it is closed, so the list doubles as
the progress. You may reorder it by hand.

You decide by ticking boxes on GitHub. Every question only you can answer is a decision, a few options as checkboxes
with one recommended, and each option says what it changes. Each decision says what only you know. A decision about
how something looks or feels may also say what would be built to try each option, on a `Try it:` line, and
`/annetaan:try-it <issue URL> D<n>` builds them on your machine before you tick ([try-it](#try-it)). A decision that
cannot be taken back, because it touches data, a contract or money, or people outside the work, waits unticked in its
sub-issue or in the parent until you tick it. Any other decision goes ahead on its recommendation: the model ticks it
and marks it `(by model)`, and every such decision of a project stands in the parent's Decisions. With
`decisions: ask` in the [settings file](#levels), no decision goes ahead: each one waits for your tick. You overturn one by
ticking another option there until the project's pull request merges, and the next drive's doctor step works your
answer into the project, filing rework issues for what is already merged. The drive's report and the project's pull
request list them. What a
model can settle from the code, the history or an experiment is recorded under `### Model decisions` in the issue's
design instead. You overturn one with a comment, and on an issue already labelled `ready` you also take `ready` off,
because `pj-auto`'s issue step does not read comments. No step asks you a task's decision in the
conversation, except under `decisions: ask`, where the drive asks you to approve each decision a run makes that its
issue does not settle. While a decision is open, the sub-issue's title ends with how many are settled, such as `(1/3)`, and the
count goes away once every one is. Ticking a box leaves the title as it is until the next doctor step.

Each project's work lands on a branch of its own, `pj/` and the parent's number. `pj-auto` creates it on the
project's first issue step, from a branch you pick when the projects are filed, the default branch unless you name another.
A project that waits on another is split into tasks, and gets its branch, only after the other one is merged into
that branch. Every
sub-issue's pull request merges into its project's branch. When the branch it came from has moved, an issue step
merges that branch into it before its issue, so that a fix that lands there reaches the project's
work. Once every sub-issue is closed, `pj-auto` merges the branch it came from into it again, with `workflow` resolving any conflict under review, then opens the pull request that
takes that branch back into the branch it came from, and merging it is left to you. A sub-issue may leave a named check failing on the project's branch when a later one closes it, and `pj-auto` runs every such check before it opens the project's pull request. After that the parent is closed, by `cleanup` or by you, and
a closed parent means its project is merged. [How the skills fit together](#how-the-skills-fit-together) says where
the state lives. [format.md](shared/format.md) describes the issues and their bodies,
[state.md](shared/state.md) how the state of a project is read, and
[between-skills.md](shared/between-skills.md) how the pj skills work together.

`/annetaan:pj-plan` ([details](skills/pj-plan/SKILL.md)) starts with a planner session. The planner runs on `agy` when its [runner](#levels) is `agy`, the default, and on `annetaan:pj-planner` when `agy` cannot take its first turn. A later turn that fails on `agy` stops the run, and before the approval nothing is filed. Its input is usually one initiative from your roadmap file, by heading or quoted. It draws the whole in
broad strokes and cuts it into projects, with the dependencies between them. It cuts for three reasons only: a decision only you can make sits between the
parts, the parts carry different risk and one should reach users first, or the projects can run in parallel. So a chain of work that can only go one way stays one project unless a decision or a risk sits in it. Size alone is never a reason, and each project shows its reason when you approve, where you can still ask for one to be cut smaller. The design is
drawn as if the request had always been required and moves existing code, contracts included, where that gives the
better shape, and what moves is in the design you approve. You answer the plan-level questions and see the projects in stages, with the reason for each wait. You approve them and
pick the branch the projects start from. Nothing reaches GitHub before that. Then one parent issue per project is
filed, blocked by the parents it waits on. When the request is a roadmap entry, one project of the last stage, the one with the lowest number, carries a `Roadmap:` line naming the file and the entry. No sub-issue and no branch is created yet, and no issue is `ready` yet.

`/annetaan:pj-auto` ([details](skills/pj-auto/SKILL.md)) takes the project from a number given, a sub-issue's number
naming its parent, the project this conversation is on or the only open project, and otherwise asks. It reads what
comes next from the project on GitHub, asks you once whether to start the drive, then runs one step at a time until
it needs you. `/annetaan:pj-auto <P> once` runs one step. The project moves through these states:

- **The split.** On a project with no sub-issue, whose waited-on issues are all merged, a planner splits it against
  the code, and the same step files it: one issue writer per task, in parallel, draws its task against the code, picks
  out what you have to decide and records what it decided itself, then the parent body, its blocked-by, the
  sub-issues and the run order are written. The planner runs on `agy` when its runner is `agy`, the default, and on
  `annetaan:pj-planner` when `agy` cannot take its first turn. A later turn that fails on `agy` stops the step with
  nothing filed. A decision only you can make that can be taken back goes into the parent's `## Decisions` ticked
  `(by model)` and the split is filed. One that cannot goes there unticked instead, nothing is filed, and the drive
  stops until you tick it on GitHub; the next drive draws the split again from your answer. What the
  planner settled itself, the cut included, is under the parent's `### Model decisions`, and a comment on the parent
  overturns one. When a writer finds that the split or the parent's design does not hold, the planner redraws once in
  the same step. A wait on a project closed without a merge is removed, and a project the
  split needs that is not merged yet is added as a wait, with nothing else filed. A planner that cannot split the
  project stops the drive with why, and your answer goes on the parent.
- **Decisions to tick.** A reviewer session reads the whole project against the boxes you ticked, the code, and each
  issue in it, and one issue writer per issue with a finding redraws it. The reviewer runs on `agy` when its
  runner is `agy`, the default, and on `annetaan:pj-reviewer` when `agy` cannot take its first turn. A later turn
  that fails on `agy` stops the step with nothing written. A question only you can answer
  and a ticked option the code rules out become new decisions to tick, a question that can be taken back
  going to the parent ticked `(by model)` instead, and two boxes ticked in one decision
  are listed for you to leave one. An issue that turns out to be two tasks is split in the same step when the parts
  can run in parallel, carry different risk or wait on a decision that cannot be taken back, and stays one otherwise.
  With `decisions: ask` the split is a decision to tick too. Then it rewrites the run order and labels `ready` every issue that came out clear.
  The drive stops while a decision is open, and you run `/annetaan:pj-auto <P>` again after ticking.
- **Issues run and merged.** Each `ready` issue of the run order goes through workflow in a git worktree of its own
  under `.claude/worktrees/`, so you can keep working in your clone. The `ready` issues that wait on no other open
  issue run side by side in one step, and their pull requests merge into the project's branch one at a time. On the first one it creates the project's branch
  and assigns you to the parent, and it stops when someone else is assigned. [workflow](skills/workflow/README.md#driven-from-an-issue)
  first has a design session check once that the issue's premises hold on the project's branch. The design session runs on
  `annetaan:workflow-design`, or on `agy` when its runner is `agy` and `agy` can take its first turn. There is no
  design review here: the issue was already reviewed in the doctor step. A later turn that fails on `agy` stops the issue step with nothing pushed and no pull request opened, and the
  next issue step redoes the issue in a new worktree. It may redraw the issue's
  body and the order of the issues left, and when it finds a decision only you can make that cannot be taken back,
  the drive adds it to the issue and stops, so you tick it. One that can goes to the parent ticked `(by model)`, and
  the issue runs on. Then the issue runs as one reviewed commit by default, a draft pull request, and the
  merge into the project's branch once every check on the pull request passes, required or not. `pj-auto` then closes
  the issue itself, because GitHub closes nothing on a merge into a branch other than the default. Work nobody
  planned becomes a new issue, and work that has to come first stops the drive with the `blocker` label.
- **The project's pull request.** Once every sub-issue is closed, and the roadmap task is filed when the project
  carries the `Roadmap:` line, it brings the branch the project came from in and opens the pull request back into
  it. The drive stops there for you to merge it.
- **Its conflicts.** When that pull request conflicts later, asking to resolve them starts `pj-auto` on the project,
  and it asks nothing.

The one approval covers every step of the drive, the merges into the project's branch included, and it never merges
the project's pull request; [ex-pj-auto](#ex-pj-auto) asks no approval and merges it. It stops when you are needed, when a step stops, when a step makes no progress, or when
you say stop, and its report gives the next thing to do.

```
/annetaan:pj-plan add CSV export to every report screen
/annetaan:pj-auto <P>
/annetaan:cleanup <P>
```

Run `/annetaan:pj-auto <P>` again after each thing you tick on GitHub. Each later project starts with
`/annetaan:pj-auto <P>` once the issues it waits on are merged, and `/annetaan:cleanup <P>` names those projects.

```mermaid
flowchart TD
    req(["your request"]) --> plan["pj-plan<br/>planner cuts the work into<br/>projects, cut only for a decision,<br/>a risk or parallel work,<br/>with the waits between them"]
    plan --> approve(["you approve the projects and their stages"]) --> filed["a parent issue per project,<br/>labelled project,<br/>blocked-by between parents"]
    filed --> split["pj-auto split step, per project<br/>once what it waits on is merged"]
    split --> file["planner splits it,<br/>issue writers draw each task,<br/>sub-issues, run order"]
    split -.->|"a decision only you can make<br/>that cannot be taken back,<br/>in the parent"| you
    you -.->|"after ticking"| split
    file --> doctor["pj-auto doctor step<br/>reviewer reads the whole project,<br/>writers redraw what does not hold,<br/>run order rewritten, ready on what is clear"]
    doctor --> run["pj-auto issue step, independent issues side by side<br/>makes the project's branch on the first one,<br/>brings the branch it came from in when it moved,<br/>then branch, premise check against the code, workflow,<br/>draft pull request, merge<br/>into the project's branch"]
    run -->|"stub, blocker or detail failed"| doctor
    run -->|"all merged"| pr["pj-auto project-pr step merges the branch it came from<br/>into the project's branch, then opens<br/>the pull request back into it"]
    pr --> done(["you merge it"]) --> cleanup["cleanup<br/>closes the parent,<br/>removes the project's worktrees and branch,<br/>brings your branch up to date"]
    cleanup -.->|"a project that waits on it"| split

    you(["you, on GitHub"]) -.->|"tick a box, overturn a (by model) one,<br/>reorder the run order"| file
    run -->|"a decision only you can make<br/>that cannot be taken back"| you
    file -.->|"after ticking"| doctor

    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class req,approve,you,done human
```

After you merge a project's pull request, `/annetaan:cleanup <P>` tidies up.

What they need:

- `gh` 2.99.0 or later, logged in.
- Issues turned on in the repository.
- The commands run from a clone of the repository.
- For `pj-auto`'s issue step: write access and a project branch that accepts a merge with no approving review. Your own
  working tree may be dirty, because the drive works in worktrees of its own.

A skill stops instead of writing over an issue someone changed since it read it.

The `ready`, `blocker`, `project`, `doing` and `driving` labels are created when missing, and a label that already
exists is reused as it is.

`pj-auto` runs each issue in a worktree of its own, and the merge of the branch the project came from in another,
made as [the workflow README](skills/workflow/README.md#the-worktree-and-cleaning-up) says. A stopped issue's worktree is kept, with its work, for the cleanup, and the next issue step redoes the issue
in a new one. Run one drive per project, because two drives would merge into the same branch.

### ex-pj-auto

`/annetaan:ex-pj-auto [<P>]` ([details](skills/ex-pj-auto/SKILL.md)) runs `pj-auto` in express mode, then merges the
project's pull request into the branch the project came from once every check on it passes, closes the parent and
cleans up as `/annetaan:cleanup` would. Express mode asks nothing, not even the drive's approval: with no number it
takes the lowest-numbered project. A decision only you can make that cannot be taken back still waits for your tick,
but it holds back only its own issue and the issues that wait on it, and the drive goes on with every other ready
one. Each drive posts one `**[pj-auto]** Drive digest` comment on the parent: what merged, the decisions a model
ticked `(by model)`, which you can still overturn on the parent, and what waits on you. When something waits on you,
nothing is merged: tick it on GitHub and run `/annetaan:ex-pj-auto <P>` again. A parent's open decision, the round
cap and a stopped step still stop the drive. A repository turns express mode on with `express: true` and
`decisions: issue` or `decisions: pr` in its [settings file](#levels), as for [ex-workflow](#ex-workflow). `mode=express` in the args of `/annetaan:pj-auto` runs
express mode without the merge.

What it needs: what `pj-auto` needs, and push access to the branch the project came from.

```
/annetaan:ex-pj-auto <P>
```

### pj-roadmap

`/annetaan:pj-roadmap` ([details](skills/pj-roadmap/SKILL.md)) brings your roadmap file into the format the pj skills
read. It checks the file on the branch you pick. It does nothing when the file is in the format and, where it could be
read two ways (`###` items under a `## `, or initiatives that are not `## ` sections), you confirm that each `## ` is
an initiative. When the file is not in the format, or you ask for a regroup, it works in a [worktree of its own](skills/workflow/README.md#the-worktree-and-cleaning-up), draws the rewrite in the
format [Task, project, initiative](#task-project-initiative) describes, and shows
where every piece came from. It asks once. Then it commits the rewritten file on a new branch, pushes it and opens a
pull request into the branch you picked. `/annetaan:cleanup` removes the worktree and the branch after you
merge it.

It changes the structure and keeps every sentence. It never merges, never touches your working tree except for adding your answers to `.worktreeinclude`, and never
updates a pull request that is already open, other than the one that proposes `.worktreeinclude`.

What it needs: push access to origin, and gh logged in.

```
/annetaan:pj-roadmap
```

### settings

`/annetaan:settings` ([details](skills/settings/SKILL.md)) proposes your repository's settings: the level it runs at, the
runners, whether express mode is on and `decisions` (see **Levels** under **Agents**). It reads the `Level:` and `Phase:` lines of the pull requests merged since the settings file's `evaluated`
date, which of those pull requests were reverted or fixed on the same lines within 14 days, both also per runner of the
design session, how each standalone run's design answered its design review and which rejected findings a fix pull
request proved right within 14 days, and how long pj-auto waited on your decisions, and an evaluator reads the code for how tidy the design is and how hard the problems are. Each
number comes with a note when ten or fewer runs stand behind it, since ten runs is not enough to compare two designs. It shows the proposal with its
reasons and asks, in one call, which level to use, which agents run on `agy`, whether express mode is on and whether a
run files its decisions as issues, writes them into the pull request body or asks you, then once more when you picked both express mode and asking, and lists the runs in your clone's `IMPOSSIBLE.md`
that stopped on other models than the choice gives, so you can pick some to run again. Then it works in a
[worktree of its own](skills/workflow/README.md#the-worktree-and-cleaning-up), writes `.claude/annetaan-settings.md`,
commits it on a new branch, pushes it and opens a pull request into the default branch. It never merges, and never touches your working tree
except for adding your answers to `.worktreeinclude`, which it proposes in a pull request of its own.
`/annetaan:cleanup` removes the worktree and the branch after you merge it.

What it needs: push access to origin, and gh logged in.

```
/annetaan:settings
```

### cleanup

`/annetaan:cleanup` ([details](skills/cleanup/SKILL.md)) cleans up after a merged project, a workflow run, or a `settings`, `pj-roadmap` or `.worktreeinclude` proposal.
It takes a pull request number or a project's parent number. Without a number, it lists the `run-*` and `propose-*`
worktrees whose pull request is merged or closed, and those that have none, which is a run that stopped or one still
going in another session, and one `#<P>` entry per project with `pj-<P>-*` worktrees in your clone, of which only the
merged ones are offered. A merged project of this conversation is taken without asking. When the only candidate has a merged or closed pull request, it takes that one. Otherwise, with several candidates or one with no pull request, it asks which, because a run with no pull request may still be going and is cleaned up only when you pick it. It shows what it will do and goes on without asking. Then it moves the work
reports into `work-reports/` in your clone, removes the worktree and the review seats beside it, deletes the branch locally and on origin,
fast-forwards your local base after a merge, and deletes the work reports in `work-reports/` beyond the 100 newest, by
the time stamp in their name.

For a project, it closes the parent when it is still open, removes every `pj-<P>-*` worktree of the project, deletes
the project's branch locally and on origin, and fast-forwards your local copy of the branch the project merged into,
usually `main`. A local project branch with commits nowhere on origin, or one checked out elsewhere, is kept and named
in the report, and so is a run's branch with commits origin does not have. A branch kept for its commits also keeps
its copy on origin, for a run as for a project. It names the projects that can be split now that this one is merged.

It never switches your branch, stashes or resets. When your copy of the base holds an uncommitted file whose content is already what the merge brings, it stages that file so the fast-forward goes through and the file ends clean, and any other uncommitted change still stops the fast-forward. Work that nothing else holds is removed only when you choose to
discard it. That means uncommitted changes, unless the pull request merged and the branch it merged into already holds them, compared change by change, what a submodule in the worktree holds on its own (its uncommitted changes and the commits no remote of the submodule has), commits that are on no other branch on origin, the commits on a detached HEAD that no ref on origin holds, and the branch of a closed
pull request. An open pull request is never touched.

What it needs: beyond [What it needs](#what-it-needs), git 2.43 or later to tell that the merged branch already holds a
change to a file it also changed elsewhere. With an older git the skill asks about that change as about any other.

```
/annetaan:cleanup 57
/annetaan:cleanup 12
```

### experience-video

`/annetaan:experience-video` ([details](skills/experience-video/SKILL.md))

Makes a video of under one minute about what your service is like to use. It follows one customer through a bad
evening, the first meeting with the service, the moment they say "wow", and the better evening after. The idea is
"sell the experience, not the product", from Carmine Gallo's *The Presentation Secrets of Steve Jobs*. You need no
pictures, no footage and no music to start.

It runs in four steps and asks you twice.

1. **Interview.** A few rounds of numbered questions, each with a recommended answer. They end in a Brief and a list
   of scenes. You approve both.
2. **Story.** The skill writes `story.md`, which holds the Brief and one section per scene. A producer agent adds
   the cuts, the fragments and the music.
3. **Preview.** The producer renders a half-size preview, looks at the key frames of every scene, and fixes
   overflowing text and weak timing. You watch the preview and approve a full render, or ask for changes.
4. **Full render.** `out.mp4` lands next to `story.md`.

`story.md` is the whole video, as text. Edit it, or ask for a change in words. Only the cuts that changed are
rendered again. A picture or a clip you have not supplied shows as a placeholder card with its prompt and the path
to drop a file at. The next render uses the file.

The music is your own track, when you give a file and its BPM, or a track the producer synthesizes from a script
and lands its peak on the peak of the story.

```
/annetaan:experience-video
```

Give the path of an existing `story.md` after it, and the skill skips the interview and starts from rendering.

What it needs: node 20 or later, `ffmpeg` and `ffprobe` on the PATH, and the network on the first run, for the
packages and a headless browser. Narration uses the macOS `say` command and works on macOS only. It is tested on
macOS.

The formats are in [`story-format.md`](skills/experience-video/story-format.md),
[`scenes.md`](skills/experience-video/scenes.md) and [`music.md`](skills/experience-video/music.md).

### pr-humans

`/annetaan:pr-humans` ([details](skills/pr-humans/SKILL.md)) records how people took part in a pull request, open,
merged or closed, as one comment on it. The comment has three parts: where the work came from, what a person decided
(boxes ticked in a pj sub-issue's Decisions, a design approved, a question answered) and what a person edited or
reviewed by hand. Each line says whether it is confirmed or inferred and from what, and a part with nothing to go on
says it does not know.

It reads the pull request and the issues it works on from GitHub, with the edit history of their bodies, the Claude
Code conversation logs on your machine that opened it or name it, and workflow's work reports. Claude acts through your
GitHub account, so a login alone counts for nothing: a box-only edit of an issue, a commit without a
`Co-Authored-By: Claude` trailer, or a turn in a conversation log does. The comment summarises and never quotes, and
holds no local path, session id or mention.

Without a number it records the pull request of the current session or branch. It also takes several numbers, a
range, a project's parent issue, a GitHub search, or every pull request not yet recorded, and asks once when
there are two or more. Run again, it rewrites its own comment and keeps the lines whose conversation log or work
report has since gone. A pull request that another account has recorded is left out.

What it needs: gh logged in, with access to comment on the pull requests.

```
/annetaan:pr-humans
/annetaan:pr-humans #60-#73
/annetaan:pr-humans every PR of project #17 that is not recorded yet
```

### try-it

`/annetaan:try-it` ([details](skills/try-it/SKILL.md)) lets you try the options of a question about how something
looks or feels before you choose one. One builder agent per option builds the smallest thing that shows it, such as
an HTML page with the draft screen that opens from a file, or a command to run, and the skill lists where each one
is.

A question that can be tried carries a `Try it:` line, which says what would be built for each option. When a
`workflow` run or `pj-plan` asks you such a question, it adds the option `Try it before deciding`, and your pick after
trying is the answer. For a decision of a pj project that waits on GitHub, run it yourself with the issue and the
decision, as in `/annetaan:try-it 42 D1` for D1 of issue #42, try the options, and tick the box there. It writes nothing to GitHub, and nothing it builds is committed:
it stays in the run's work report, or in a temporary directory.

```
/annetaan:try-it 42 D1
```

### ex-deps

`/annetaan:ex-deps` ([details](skills/ex-deps/SKILL.md)) keeps the blocked-by relationships between your open issues
true to what each one needs merged first, and records the files each one changes. One command does it all. It starts a
judge, a Claude session of its own on opus, that reads each issue whose text changed since its last judgement, and the
code at origin's default branch. The command checks the answer, such as that each section the judge names is in the
file, and sends what is wrong back once. It records what the judge found in one
`**[ex-deps]** Dependencies` comment per issue, draws the edges that follow from the needs, and lists what it added
and removed and the issues that wait on you. An issue it could not judge keeps its old record and is named with the
reason, and the others are written all the same. Run again with nothing changed, it starts no judge and changes no
edge or record.

Two issues whose changes are likely to conflict get no edge. Changes are likely to conflict when both issues change
the same section of a file, or one changes it widely, and not when they only add to it or change different sections.
[ex-drive](#ex-drive) compares the records and does not run such a pair at once, and the dashboard lists the pairs for
you when you pick by hand. The list is a prediction from the issues' texts, so it can miss a conflict.

The skill keeps one open issue labelled `deps-dashboard`, `ex-deps dashboard`, which it creates when it is missing.
Its body shows the state the last run that ended well left: what each issue needs, what waits on you, the edges it
held back, the pairs likely to conflict, and the issues not judged yet with how often a run tried and what went wrong
the last time, as far as the body has room. A run holds a lock there, one `**[ex-deps]** Lock: <login>` comment, from
its read to its last write, so one ex-deps run works at a time, whether you started it or a drive did. A run that
finds the lock held stops, naming who holds it and when it lapses, and writes nothing. A run deletes its lock when it
ends; the lock of a run whose machine stopped lapses 10 minutes after its last refresh. The judge gets 8 minutes: one
that takes longer counts as failed, and the issues it was asked about stay unjudged.

It judges every open issue except those labelled `decision` or `ask`, the two dashboards (its own `deps-dashboard` and
the `drive-dashboard` of [ex-drive](#ex-drive)), and the sub-issues of a pj project, which `pj-auto` orders. A
project's parent counts as one issue. To hold an issue back, block it by an issue labelled `ask`, which the skill
creates when the repository lacks it, and close that issue once you have answered it. It removes only the edges it
drew itself, keeps off an edge you removed until either issue changes, and never changes an edge on a parent whose
base branch exists.

To leave issues out by label, add an `exclude-labels` line to the front matter of `.claude/annetaan-settings.md`, the
file that also holds the [level](#levels), and merge it into the default branch. It is read only there, and a value
that is not a list of label names, or a file with no front matter, stops the run before anything is written:

```yaml
exclude-labels: [wontfix, idea]
```

When the repository has a `merge-resolver` (see [the workflow README](skills/workflow/README.md)), name the files it
settles in a `merge-resolver-files` line of the same front matter. Two issues that share only such files do not count
as likely to conflict. Each item matches a whole path, and `*` stands for any run of characters except `/`. The line
is read and checked as `exclude-labels` is:

```yaml
merge-resolver-files: [package-lock.json, packages/*/version.json]
```

What it needs: gh logged in, with access to edit the repository's issues and labels, and the `claude` command on your
`PATH`.

```
/annetaan:ex-deps
```

### ex-drive

`/annetaan:ex-drive [runs=<n>] [keep=<n>]` ([details](skills/ex-drive/SKILL.md)) keeps express runs going, and looks
at GitHub again every 2 minutes, also when nothing can start. Run it from a Claude Code session inside a Herdr.app
space of the clone, at home or one that [remote-launcher](../remote-launcher/README.md) started from your phone. It
opens the drive, a Claude Code session with Remote Control, in a tab of its own, `ex-drive`, so the session you ran it
from stays free.

When an issue changed since ex-deps last judged it, the drive starts `/annetaan:ex-deps` in a tab, so that the
blocked-by relationships and the records are current, and picks nothing until that ex-deps has ended. When ex-deps
fails to judge an issue, the drive first starts what else is ready, then tries ex-deps once more. After 2 failed tries
on one text it leaves that issue to you and goes on with the others: the digest and the `deps-dashboard` issue name
it, and the drive tries again once you edit it. While any ex-deps run holds its lock, whether a drive or you started
it, the drive starts neither ex-deps nor a run. Before a run starts, the drive claims its issue: it assigns the issue
to your account, reads it again and labels it `driving`. A plain issue you took by hand meanwhile carries `doing`, and
the drive leaves it to you as it is. When your account was taken off the issue meanwhile, the drive writes nothing
more on it. Then it starts up to `runs` runs at once, three by default, each in a tab of its own with Remote Control
named `<space>: #<n>`: `/annetaan:ex-workflow` for a plain issue and `/annetaan:ex-pj-auto` for a project parent. It
picks only issues that no open issue blocks, and leaves alone a plain issue labelled `doing`, and a project parent
whose next step waits on you. Work already begun goes first: its own runs to take up again, then a silent machine's
issues and project parents that were started, then the rest. Within each of these the issue likely to conflict with
the fewest others that can start now goes first, so that more runs fit side by side, and equal ones go by number.

An issue that conflicts with many others could wait for ever that way. So once a higher-numbered issue started before
it 12 hours ago or more, it goes before the others of its group, and while a drive's run is in its way, no issue of
the group likely to conflict with it starts. It holds nothing back while it waits for a person's work, a project that
waits on you, an issue labelled `ask` or another issue that keeps its place this way.

It never starts an issue whose ex-deps record shows changes likely to conflict with those of an issue that is worked
on, was begun when it was not, or was picked before it (both change the same section of a file, or one changes it
widely), other than in a file `merge-resolver-files` lists. A started project parent holds back such issues also while
it waits on you, because its branch holds work that is not merged. This saves merge work and is no guarantee: the
records are predictions, and two drives can pick from different reads. Each run starts with your own settings and
permissions.

Between reports a script runs the drive's rounds itself, every 2 minutes and whenever a run's turn ends, and the drive
speaks only when something changed: a run started, closed or was handed back, the report says something new, a run's
turn ended, or the time a hold for usage ends came. A run that ends its turn after its issue
closed has merged and cleaned up, unless the issue is assigned to another account by then: the drive closes its tab.
A run that asks a question, stops on an error, ends with its issue open, or whose Claude Code exits is handed back to you on its issue. When the issue is still yours, the drive
posts one `**[ex-drive]**` comment there with what the run needs from you: the questions it wrote down and nobody
answered, the open review findings and the draft pull request, the reason it wrote into `IMPOSSIBLE.md`, which kind of
stop it was, such as a permission prompt or the usage limit, and the `claude --resume` command that opens its session.
Nothing on its screen is copied. Then it adds `ask`, takes your account and `driving` off the issue and closes the tab, leaving draft pull
requests and branches as they are. Answer on the issue and remove `ask` to give it back to the drives. When nothing
can start, the drive prints a digest: the pull requests merged in the last 24 hours, each with the titles of its
`## Run decisions`, the decision issues filed in that time, and what waits on you, then goes on looking. Say anything
to the drive, in its tab or in the Claude app, and it looks again and answers with a full report, within half a minute
when it is waiting and after the round when one is running.

The drive starts ex-deps and runs only on spare usage. Before a step that would start anything, it reads your 5-hour
and 7-day usage windows once, and starts only while each is under the same line as in
[spare-run](#spare-run), which keeps 20% of the 5-hour window and `keep` percent of the 7-day one, 10
by default, for you. On a plan with no 5-hour limit the 7-day window alone decides. Without room it starts nothing,
says why and until when, and looks again at that time; runs already going go on and are never stopped. A merged run's
tab still closes. While it is held it reads the usage again every 10 minutes.

The drive keeps one open issue labelled `drive-dashboard`, which shows what is in progress, what waits on you, and the
pull requests merged in the last 24 hours. The drive creates it, or opens it again when someone closed it, and edits
its body whenever it changed.

Closing a run's tab by hand gives its issue back: the drive takes your account and `driving` off it, and when you took
the issue by hand meanwhile, it only closes the tab. When GitHub does not take that edit, the drive tries it again at
its next look. Closing the drive's tab ends its runs too. A drive started again takes over the open issues assigned to
your account and labelled `driving`, and leaves work you started by hand alone.

You can take an issue a drive runs: start `/annetaan:workflow` on it, or label it `doing`. `doing` outranks
`driving`. The drive that runs it closes its tab at its next look, within about 2 minutes, and leaves the issue to you,
assigned to you and labelled `doing`, and every look takes `driving` off a plain issue that carries `doing`. The run's
worktree, branch and pull request stay, for you to use or to remove with [cleanup](#cleanup). When the run was about to
merge, it reads the issue first and merges nothing once the issue is yours. No drive starts such an issue. To give it back, take your account and `doing`
off it. On a project parent `doing` only says that the project was split.

While a run goes on, the drive keeps its issue's labels right: it puts `driving` back when it is missing, and takes off
an `ask` that another machine's drive added in a return that came too late. An `ask` you add stays.

A Mac that sleeps stops the drive, so after the start the skill gives you `sudo pmset -c sleep 0` to run in your own
terminal, with the command that puts your value back after you close the drive's tab. It gives neither when sleep on
AC power is already off. Keep the lid and Herdr.app open and the power connected while the drive runs.

When something fails on one issue, such as an edit that GitHub does not take, the drive goes on with the others and
tries that issue again about every 2 minutes, for as long as it fails. It tells you once which issue it could not handle
and why, again whenever you ask, and once more when it is over. Such an issue never stops the drive, and one whose run
cannot start leaves its place to the next issue and is tried again once there is room.

A whole round can fail too: GitHub or the network does not answer, or Herdr.app's window does not. The drive then keeps
its runs going and tries again 2 minutes later, without a word unless you ask or the round had started or closed
something before it failed. While GitHub answers, a failed round still keeps the drive's comment on the dashboard fresh,
so no other drive takes over its issues. Once the rounds have failed for 30 minutes, the drive stops and tells the first
error. Say anything to it once that is fixed, and it goes on.

The drive runs only in a repository with `express: true` and `decisions: issue` or `decisions: pr` in its
[settings file](#levels), and stops starting runs when that is turned off. One drive runs per clone. Run the skill
again to see it, or with `runs=<n>` to change how many runs go at once and `keep=<n>` to change how much of the
7-day window it keeps for you.

What it needs: Herdr.app with `herdr-app` and `hc`, gh logged in with a GitHub account that can assign issues, edit
labels and comment, and the machine awake and online while it runs.

```
/annetaan:ex-drive runs=3 keep=20
```

#### Several members

Each member of a team can run one drive, in their own clone on their own machine, under their own GitHub account, with
gh logged in there; two drives on one account are not supported. The drives build no server and share no file: what
they share lives on GitHub, on the `drive-dashboard` issue, which also shows by whom each issue is in progress. Each
machine keeps one `**[ex-drive]** Machine: <login>` comment there with its runs, the issues they work on, its free
slots, the issues it left to other members, the issues that a higher-numbered one overtook and since when, and the
member's 7-day usage window, how many percent is used, when it resets, the member's `keep` and the spare computed from
them, updated every tick. Anyone who can read the repository sees them. With a free slot a drive also reads the usage
while ex-deps runs, at most every 10 minutes, so that the other members' drives know it. The drive takes no lock: it
reads the lock of [ex-deps](#ex-deps) on the `deps-dashboard` issue. A drive of an older plugin version still takes a
lock of its own and runs ex-deps without the ex-deps lock, so each member updates the plugin.

When two machines claim one issue at once, the earlier assignment wins and the other drive takes itself off. An issue
another drive returned meanwhile carries `ask`, and the drive takes your account off it and starts nothing there.

When several members could start an issue, it goes to the one with the most weekly usage to spare: that member takes
as many issues as it has free slots, in the order [above](#ex-drive), then the next one. The spare is what the member
may still use of the 7-day window, `100 - keep - used` percent, divided by the hours left until the window resets, at
least 1: a member at 50% with 1.7 hours to its reset goes before one at 0% with 3.5 days to go. A member that is
silent, full or over its usage line is skipped, equal spares go by login, and the percents are compared as they are,
whatever plan each member has. A member whose usage reading is missing or older than 10 minutes gets no issue until
its drive reads the usage again, and the others go on without it. An issue nobody took 15 minutes after a drive first
left it starts on that drive. A drive started again takes its own issues back at once. Update the plugin on every
machine: the others pass over a drive of an older version that writes no reading in this form. An older drive that
does write one still starts nothing new while any member's reading is missing or old, so an issue left to it can wait
up to 15 minutes. An older drive also ignores a takeover or a give-back another machine announced, so both can run one
issue, or one can change the labels of an issue the other runs.

Who holds an issue shows on the issue itself: its assignee and `driving`. A machine whose comment has not changed for 15
minutes is silent, and another drive takes over the issues assigned to its account and labelled `driving`, whatever the
comment shows, but never a plain issue labelled `doing`, which a member took up by hand. It announces each takeover
first, as `Taking over: #<n> from <login>` in its own comment, and drops it, writing nothing on the issue, when the
silent machine came back or began to give the issue back meanwhile, or a person took the issue by hand. When the silent
machine comes back, it closes the tabs of the issues it no longer holds or another machine is taking over from it, and
writes nothing on those issues. When the takeover was dropped, it starts the issue again at a later tick. A machine that
stops in the middle of a takeover leaves its announcement behind. Until that machine's next tick, which clears the line,
the machine it named does not run the issue, nobody runs it while it is assigned to nobody, and a third drive may still
take it over. Delete its comment when the machine is gone for good.

So two machines may run one issue for a short time, from the moment the silent one wakes to its first tick. The
assignee decides which of them goes on. Each run reads its issue once more right before it merges, and merges nothing
when the drive that started it no longer holds the issue. GitHub has no conditional merge, so an issue that moves in
the moment between that read and the merge is still merged. From the tick after it closed the tab, the machine that
lost the issue cleans up after its run: it closes the run's pull request, deletes its branches and removes its
worktrees, with the work reports moved to the main clone. For a project it leaves the base branch `pj/<n>` and its
pull request, which the other machine goes on with. It deletes no branch that holds a commit of another run, and
nothing when a person took the issue. What it could not finish it tries again at every tick, also after a restart.

A drive that gives an issue back, for a stopped run or a closed tab, announces that first too, as `Giving back: #<n>` in
its own comment, and reads the comments again. When another machine is taking the issue over, it writes nothing on the
issue, only closes the tab, and the issue starts again at a later tick when that takeover was dropped. So closing a
run's tab by hand does not give the issue back while another machine is taking it over. No drive takes over an issue
that a silent machine's comment gives back. That lasts until that machine's next tick. When the machine is gone for
good, take its account off the issue yourself: deleting its comment does not free it.

### explain-decision

`/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]` ([details](skills/explain-decision/SKILL.md)) puts
a picture explanation on open issues labelled `decision`, so you can tell on your phone which ones to close. Each comment starts with `Safe to close` or `Please look` and the reason in one sentence, a model's reading of
the issue text alone, with the picture below it. It never closes an issue.

What it takes:

| Call | Issues |
| --- | --- |
| nothing, or `all` | every open `decision` issue that has no explanation, oldest first |
| `#<n>` | issue `<n>`, open and labelled `decision`, even when it has an explanation, to redo one |
| `limit=<n>`, or `limit=<n> old` | the oldest `<n>` that have no explanation |
| `limit=<n> latest` | the newest `<n>` that have no explanation, newest first |

It explains one issue after another until the selection takes no more, and an issue that failed counts toward
`limit=<n>`. It decides nothing about when to use your usage. To run it on what your usage windows have left over, start it with [spare-run](#spare-run).

A Mac that sleeps stops the work, so the skill asks you at the start to run `sudo pmset -c sleep 0` in your own
terminal and to keep the lid open, the power connected and the session open. At the end it asks you to put the value
back. You can stop it at any time: what was posted stays, and a new run goes on with the rest.

What it needs: macOS, Google Chrome, gh logged in, with access to comment on the issues, and the `eli5` plugin:

```
claude plugin marketplace add anthropics/claude-plugins-community
claude plugin install eli5@claude-community
```

```
/annetaan:explain-decision limit=5 latest
```

### spare-run

`/annetaan:spare-run [<n>%] <command>` ([details](skills/spare-run/SKILL.md)) runs one slash command on spare usage.
It checks the 5-hour and 7-day usage windows at most once an hour, and when each is under its line, it starts the
command in the same session, with exactly the arguments you gave it. Each line runs straight from right after one reset
to just before the next. `<n>`, 10 by default, is the percent of the 7-day window kept for you and does not move the
5-hour line, which always keeps 20%. At `<n>` 50 or more the 7-day line is flat at 100% less `<n>`:

| Window | Usage stays under | By the time left until the reset |
| --- | --- | --- |
| 5-hour | a line from 20% to 80% | 20% at 5 hours, 44% at 3 hours, 68% at 1 hour, 80% just before |
| 7-day | a line from 50% to 100% − `<n>` | at `<n>` 10: 50% at 7 days, 72% at 3 days, 84% at 1 day, 90% just before |

On a plan with no 5-hour limit the 7-day window alone decides. Nothing spreads the use within a day then: right after
the weekly reset, work can go on up to 50% of the week, and only `<n>`% is left for you.

It starts the command once and leaves the rest to it. Once started, the command runs to its end and spare-run does not
watch it, so a long one, such as explain-decision with many issues, can use more than the room spare-run waited for.
Stop it when you want, or keep one start small, such as explain-decision with `limit=<n>`.

```
/annetaan:spare-run 20% /annetaan:explain-decision limit=5
```

## Agents

These are the sub-agents the skills spawn. Anything under `agents/` becomes callable as `annetaan:<name>`.
The frontmatter holds the model and the effort. For the seven agents of **Levels** below, those are the values at the
default level, `standard`, `workflow-reviewer`'s those of seat a, and `workflow`, `pj-plan` and `pj-auto` pass the values of the
repository's level with each call. Every other agent runs as its frontmatter says. When a Fable agent cannot start, the skill spawns it again on
opus at the same effort. At `standard` the review has one seat; at `high` it has two, on different models. A seat that returns no report is a
dropout: the round goes on with the seats that reported.
Four agents can run on `agy` when their runner is `agy` (see [Levels](#levels)): `annetaan:workflow-design`, in
`workflow` and in `pj-auto`'s issue step, `annetaan:workflow-design-reviewer`, in `workflow`'s standalone design
review, `annetaan:pj-planner`, in `pj-plan` and in `pj-auto`'s split step, and `annetaan:pj-reviewer`, in
`pj-auto`'s doctor step. `agy` then uses the model of its own settings, not the level's.

| Agent | Model | Effort | Role |
| --- | --- | --- | --- |
| `annetaan:workflow-design` | opus | medium | design. writes the design, its acceptance criteria and the files it plans to touch into the run's work directory, with the plan of tasks and the detail of each task in turn, and tries a doubtful point in a throwaway experiment. In a pj run it checks once that a sub-issue's premises hold and may return its body redrawn |
| `annetaan:workflow-design-reviewer` | opus | medium | design review of a standalone run. reads the issue before the design, then the design and the code, and returns what the design misreads and which of its premises about the code a command shows false. writes no file |
| `annetaan:workflow-worker` | opus | medium | implementation, one session for the whole run, through each task of the plan in turn. picks the files and steps of each task, shows each acceptance criterion by running it and writes the evidence file |
| `annetaan:workflow-reviewer` | opus | high | review, one session per seat the level runs, for the whole run: each task, a merge, and for seat a the decisions at the finish. tries to break the change and proves each finding by a run of a probe it wrote |
| `annetaan:pj-planner` | opus | medium | planning for `pj-plan` and `pj-auto`. the projects, their designs and the waits between them, then one project's split into tasks. tries a doubtful point in a throwaway experiment |
| `annetaan:pj-issue-writer` | opus | medium | one sub-issue, drawn against the code. drafts it for `pj-auto`'s split step, revises it for its doctor step, and tries a doubtful point in a throwaway experiment |
| `annetaan:pj-reviewer` | opus | medium | project review for `pj-auto`'s doctor step. reads the whole project against the ticked boxes, the code and each issue |
| `annetaan:experience-video-producer` | fable | medium | production for `experience-video`. fills in the cuts, fragments and music of a story, renders it, and checks its frames |
| `annetaan:pr-humans-writer` | sonnet | medium | one comment for `pr-humans`. reads only the gathered files. drafts how people took part in one pull request |
| `annetaan:try-it-builder` | opus | medium | one option for `try-it`. builds the smallest page or command that shows it, and changes nothing in the repository |
| `annetaan:settings-evaluator` | opus | high | evaluation for `settings`. reads the code and the review counts and proposes a level |

`annetaan:workflow-design`, `annetaan:pj-planner` and `annetaan:pj-issue-writer` can write files, and their roles confine that to a scratch directory, and for `annetaan:workflow-design` also to the run's files in the work directory. The reviewers write only their probes and their seat file, and run code only through `flow.sh`.

`pj-auto` runs the three pj agents and workflow's. `try-it` runs one `annetaan:try-it-builder` per option, and its
role confines the files it writes to that option's directory.

`pj-roadmap`, `cleanup` and `ex-deps` have no agents of their own. The judge of `ex-deps` is a Claude session its script
starts, with commands that only read.

The agent definitions are thin. The substance of each role lives in the skill's `roles/*.md`, and an agent reads
that path out of the prompt the main session hands it.

### Levels

A repository's level says how much model the design, the planning, the project review, the implementation, the review
and the issue writing get. It lives in
`.claude/annetaan-settings.md` on the default branch of `origin`, and only there: a copy in the working tree or on another
branch is never read. With no file, the level is `standard`. A file whose level is not `standard` or `high` is ignored with a warning, and the run goes on at `standard`. `level=<level>`, `standard` or `high`, in the args of `workflow` or
`pj-auto` sets it for one run. A file past its `review-by` date still counts, with a warning.
The file may also carry a `runners:` block, one indented `<role>: agy` or `<role>: claude` line for each of
`workflow-design`, `workflow-design-reviewer`, `pj-planner` and `pj-reviewer`. `agy` runs that agent on the
Antigravity CLI `agy` when `agy` can take the run, and on the Claude agent of the level otherwise. `claude` never uses
`agy`. A role the block leaves out, or every role when there is no file, gets its default: `claude` for
`workflow-design` and `agy` for the other three. A file with a top-level `runner:` line, an unknown role, a role
named twice or a value other than `agy` or `claude` is ignored with a warning, as a bad level is, and the run goes on
at `standard` with the default runners. `level=<level>` does not change the runners, and `/annetaan:settings` sets them.
The file may also carry `express: true`, which lets [ex-workflow](#ex-workflow), [ex-pj-auto](#ex-pj-auto),
[ex-drive](#ex-drive) and `mode=express` run, or
`express: false`, the same as no line. Any other value is ignored with a warning, as a bad level is.
It may also carry `decisions: issue`, `decisions: pr` or `decisions: ask`, how a run settles the decisions it makes on
its own. `issue`, the same as no line, files each one as an issue labelled `decision` and lets `pj-auto` go ahead on
one that can be taken back. `pr` works as `issue` does, but files no issue: it writes each one in full into the pull
request body under `## Run decisions`. `ask` asks you instead: a workflow run asks each fork in technology, infrastructure, database or delivery
at its design and each such decision the change makes that the design does not settle during review, before the pull
request, and `pj-auto` waits for your tick on every decision. Express mode needs `decisions: issue` or
`decisions: pr`: with `express: true` and `decisions: ask`, express mode does not run. Any other value is ignored with a warning.
The same file carries `exclude-labels` and `merge-resolver-files`, which [ex-deps](#ex-deps) and [ex-drive](#ex-drive)
read, and `merge-resolver`, which a merge of the base runs (see [the workflow README](skills/workflow/README.md)), and
`/annetaan:settings` keeps every key it does not set.

```yaml
---
level: standard
runners:
  workflow-design: claude
  workflow-design-reviewer: agy
  pj-planner: agy
  pj-reviewer: agy
express: false
decisions: issue
evaluated: 2026-11-23
review-by: 2027-02-21
---
```

Each workflow run ends its pull request body with a `Level:` line: the level it ran at, its source, the runner of its
design session, and how many review rounds and findings it had, after one `Phase:` line per phase with its start and end.
`/annetaan:settings` proposes a new level from those lines and the code.
`level.sh history <dir> [--since <YYYY-MM-DD>]`, run from the plugin's `scripts/`, prints what it reads in one JSON
object: the `Level:` lines grouped by level and source, the revert and 14-day fix rates per design runner in
`designRunners`, and per run the taken and rejected answers in the `## Design review` section of its issue's
`**[workflow]** Design` comment, with the rejected ones a fix pull request changed a path of within 14 days as
`missed`, the time per phase, the revert rate, the rate of fix pull
requests that change the same lines within 14 days, and the time pj-auto waited on a decision from the
`**[pj-auto]** Decision waits` comment of each project's parent issue, each with a sample-size note at ten or fewer,
and `impossible`: the entries of the clone's `IMPOSSIBLE.md`, the runs that stopped with no pull request, each with
the `Model:` it ran on, beside the `Model:` each level gives under `agy` and under `claude` now.
Without `--since` it starts at the settings file's `evaluated` date.

| Agent | standard | high |
| --- | --- | --- |
| `workflow-design` | opus / medium | fable / medium |
| `workflow-design-reviewer` | opus / medium | fable / medium |
| `pj-planner` | opus / medium | fable / medium |
| `pj-reviewer` | opus / medium | fable / medium |
| `workflow-worker` | opus / medium | opus / high |
| `pj-issue-writer` | opus / medium | opus / high |
| seat `a` | opus / high | opus / high |
| seat `b` | - | fable / medium |

`workflow-reviewer` runs each review seat on that seat's values. `-` means the level does not run that agent or seat.

## Credits

Several of the judgement rules in [`shared/judgement.md`](shared/judgement.md) were learned from
pstack in [cursor/plugins](https://github.com/cursor/plugins) (MIT): ask a person only what a person knows, show work
by running it, fix the cause and not the symptom, remove before adding, question what two failed fixes share, turn a
repeated lesson into a check, design a requirement as if it was always there, and keep the reader's load low. Two more shape the review: a panel of seats that
run their probes in worktrees of their own, and a finding that counts only when a command proves it. Four more
shape how work is split and carried through. Three are in `Where to split` and `No transitional code`: finish work that
is coupled in code as one task with one owner, however large; move the callers and delete the old path in the same
task, with no compatibility layer kept between tasks; and cut work into parts only where a reviewer can judge each
on its own. The fourth is in the detail pass of pj-auto's issue step: carry the work through to the outcome, so what
an earlier step learned reaches the steps after it. They are written here in our own words, and nothing of pstack is
loaded at run time.

## Adding a skill

Create `skills/<name>/SKILL.md`. Everything under `skills/` is picked up on its own.

Users get a change only through a new `version` in the plugin's `plugin.json`, and without one they keep the cached
copy, so every change under `plugins/<name>/` needs one in `plugins/<name>/.claude-plugin/plugin.json`.
`bash tests/plugin-version.sh` checks every plugin and fails until each changed plugin's version is above the default
branch's, and `bash tests/plugin-version.sh --bump`, run from the repository root, writes every version that needs
it. A plugin new on the branch passes with the version it was created with. Nobody edits a version by hand.

`bash tests/run.sh` installs the dev dependencies when `node_modules` lacks them, then runs the type check, oxlint,
oxfmt and the tests in parallel. With no argument it runs the `ci` and `full` tiers, plus the race tests
(`race-*.test.ts`) when the branch changes the lock, clock, fetch or worktree scripts, and the model check and the
replay, each when the branch changes what it reads. `bash tests/run.sh ci` runs the quick tier, plus the model check
under the same condition. `bash tests/run.sh pr` runs what `ci` runs, plus the replay under its condition.
`bash tests/run.sh full` runs what no argument runs but never the model check or the replay, and `bash tests/run.sh all`
runs every test but those two. Every `tests/*.test.ts` and check script needs an entry in `tests/tiers.ts`, or the run
fails and names it. `pnpm exec oxfmt` formats the `.ts` files. The tests run through
`plugins/annetaan/scripts/ts.sh --test`, which gives each test 600 s under Bun (`bun test --timeout 600000`). A test
file sets no timeout of its own.

The model check, `bash tests/model-check.sh`, searches the Quint models (`*.qnt`, such as
`skills/ex-drive/model/coordination.qnt`). It reads the models, `pnpm-lock.yaml`, which holds Quint's version, its own
files (`tests/model-*`) and `.github/actions/quint-evaluator/`. A broken invariant prints a `Replay:` command that shows
the trace. The first search downloads Quint's evaluator into `~/.quint`.

The replay, `bash tests/ex-drive-replay.sh`, gives the states of the ex-drive model's traces to the functions
`drive.ts` decides with, and fails when one decides otherwise than the model. It reads the models, `pnpm-lock.yaml`,
`.github/actions/quint-evaluator/`, its own files (`tests/ex-drive-replay*`), `skills/ex-drive/scripts/pure/` and the
files of `scripts/pure/` those import. A mismatch prints a `Replay:` command that runs its trace again. The model's
[README](skills/ex-drive/model/README.md#the-replay) says what it compares.

Test a decision as a pure function. A test that runs the whole script is for the calls it makes and their order, for what
it writes, and for a call that fails. Getting it wrong: a new rule for which issue goes first gets another round in
`tests/ex-drive.test.ts`. It belongs in `tests/ex-drive-pick.test.ts`. The fake commands of a script test go through
`tests/fake-commands.ts`, which answers them in the process that calls them.

On each pull request, CI runs `bash tests/run.sh pr` under Node.js, `bash tests/run.sh full` on Linux under Bun, and the
`old-node` check. On each push to `main`, it runs `bash tests/run.sh all` on Linux and macOS under Node.js and Bun. A
pull request that changes `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `ts.sh`, the
workflows or the test runner also runs `bash tests/run.sh full` on Linux under Node.js. Only the `ci` job can select the
model check and the replay. It fetches Quint's evaluator before the tests with the workflow run's token, because
Quint's own download sends none.

mise is optional, and neither the plugin nor `tests/run.sh` calls it. With mise, `mise install` at the repository root
installs lefthook and the Node.js that `mise.toml` pins, the version CI's jobs set up, which `tests/mise-node.test.ts`
checks. `node` then runs that version in the repository and in every worktree under it. Without mise, install lefthook
another way. `lefthook install`, run once per clone, sets the git hooks for every worktree of the clone: pre-commit
runs `bash tests/run.sh ci`, and pre-push runs `bash tests/run.sh` and skips a push that only deletes branches. With
`bun` on the `PATH`, `ts.sh` runs the tests under Bun, locally and in the hooks. pnpm takes its version from
`packageManager` in `package.json`. For mise to provide it as well, set `idiomatic_version_file_enable_tools = ["pnpm"]`
under `[settings]` in your global mise config.

The slash form is `/annetaan:<directory name>`. The plugin name is prefixed for you, so a directory never needs an
`annetaan-` in front of it.

Agent names share one namespace across every skill in the plugin. Prefix an agent with the skill that owns it
(`workflow-design`, `workflow-worker`) and the second skill will not have to rename anything.

### Pointing at a bundled file

Never write an absolute path like `~/.claude/skills/...` when a skill reads a script or a document it ships with.
Installed as a plugin, the real location is under `~/.claude/plugins/cache/annetaan/annetaan/<version>/...`.

Write `${CLAUDE_SKILL_DIR}` instead. Claude Code replaces it in the body of a SKILL.md with the absolute path of
the skill's directory. Each skill here gives that path a short name near the top (`workflow` calls it `$FLOW`) and
uses the name from there on.

The replacement happens only in SKILL.md. A file the skill hands to a sub-agent, such as `workflow/roles/*.md`, is
read as plain text. It has to work the path out from where it was read, or take it from the prompt.

A file the main session reads on the skill's behalf, such as `workflow/standalone.md` or `pj-auto/steps/issue.md`, has
no replacement either. Its SKILL.md names it with its full path, and the file uses the short name SKILL.md
gives. A file that uses that name says so in one line at its top. A file two skills read, such as `workflow/loop.md`,
which pj-auto reads by path without loading workflow, names in its opening line the directory its short name
stands for.

A skill that reads another skill's file goes through its own directory, as `pj-auto` reads
`$AUTO/../workflow/loop.md`.

The documents several skills read sit in `plugins/annetaan/shared/`. A SKILL.md that names one declares `<plugin>`
in its Paths section as `$<NAME>/../..`, beside `<skills>` when it also names another skill's file, writes it as the
real absolute path, and names the file `<plugin>/shared/<file>` with the `..` collapsed. A role file, or a file the
main session reads, takes the path from its prompt or from the name its SKILL.md declares, and writes
`shared/<file>` when it only labels it. `tests/references.test.ts` resolves `<plugin>/` and `shared/` and checks
that the target exists.

An entry more than one skill runs sits in `plugins/annetaan/scripts/`, with its modules in `scripts/pure/`, and a
skill names it `<plugin>/scripts/<entry>`, as `<plugin>/scripts/project.sh`. An entry one skill runs stays in that
skill's `scripts/`.
