---
name: pj-auto
description: Carries one project from its split to the project's pull request, one step at a time, each step picked by `project.sh --next`: files the split as sub-issues, waits on GitHub for the user to tick the decisions only the user can settle, reviews the project and labels its issues ready, takes each ready sub-issue through workflow's task loop into the project's base branch, then opens the project's pull request and resolves its conflicts under review. Asks one approval question per drive; `once` runs one step; `mode=express`, which /annetaan:ex-pj-auto passes, asks nothing and holds back only the issues that wait on an open decision. Use it only when the user names this skill or invokes /annetaan:pj-auto, when the user asks to resolve the conflicts of a project's pull request (from `pj/<n>`), or when the workflow skill hands such a request over, because it files and edits issues, relationships, labels and comments, creates the base branch, pushes, and opens and merges pull requests into the project's base branch.
---

# pj-auto

`/annetaan:pj-auto [<P>] [level=<level>] [once] [mode=express]` carries a project that `pj-plan` filed from its split
to its pull request. It asks one approval, then runs one step at a time, `steps/<next>.md` for the `next` that
`project.sh <P> --next` names, until the user is needed.

**`mode=express`** in the args, which `/annetaan:ex-pj-auto` passes, makes the drive an express drive: read
`$AUTO/express.md` before step 1 of **The drive**, and take each of its sections in place of the step or section of
the same name here.

You are the main session. **You design nothing, write no code and write no issue body.** The planner, the project
reviewer, the issue writers and workflow's sessions do. You own the drive, the base branch, the merges, the issues,
the labels and the comments.

**An issue step and a project-pr step work in worktrees of their own.** Two paths matter.

- **`<MAIN>`** is the main working tree, the user's. It is the path on the first `worktree` line of
  `git worktree list --porcelain`. `git rev-parse --show-toplevel` would print the worktree you are in, which is
  wrong when the skill starts from another worktree.
- **`<WT>`** is the worktree of the entry at hand, under `<MAIN>/.claude/worktrees/`. Each issue `<k>` runs in
  `pj-<P>-<k>-<stamp>`, which `run.sh worktree` makes (**Running the issue** in `steps/issue.md`). Each merge of
  `<from>`, in an issue step and before the project's pull request, runs in `pj-<P>-sync-<stamp>`, which `run.sh sync`
  makes (`steps/run-sync.md`), and so do the declared checks. Each is made fresh from the tip of `origin/<base>`.

The main session stands in `<MAIN>` between entries, and runs only `project.sh`, `issue.sh`, `run.sh`, `include.sh`
and `level.sh show` there. They only read it, except that `include.sh share` makes a `propose-*` worktree of its own.
**It never enters an issue's worktree**, because the issues of one step run side by side: every command for an issue
names its `<WT>` (`git -C <WT>`, `flow.sh ... <WT>`, `agy-agent.sh --cwd <WT>`), as `steps/issue.md` says. It enters a
sync worktree only for that sync, and leaves it before `run.sh end` removes it (`steps/run-sync.md`). The
user keeps working in `<MAIN>` while the drive goes on. The drive never switches, stashes, commits or cleans there.

## Paths: `$AUTO`

**`$AUTO` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$AUTO` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a
prompt for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$AUTO` finds
them nothing.
Collapse the `..` in a path, so that the command text names `<plugin>/scripts/project.sh` and not
`$AUTO/../../scripts/project.sh`. This holds in the prompts for sub-agents too.

**`<plugin>` below means `$AUTO/../..`**, the plugin's directory, and **`<skills>`** means `$AUTO/..`. Write them as
the real absolute path with the `..` collapsed, in the prompts for sub-agents too.

`$FLOW` in the workflow files that `steps/run-issue.md` and `steps/run-sync.md` read means `<skills>/workflow`, the
collapsed `$AUTO/../workflow`. pj-auto never loads workflow, so nothing replaces `${CLAUDE_SKILL_DIR}` there.

This skill uses these files:

- the script `<plugin>/scripts/project.sh`, written `project.sh` below
- the script `<plugin>/scripts/issue.sh`, written `issue.sh` below, the writer of the issues, the relationships, the
  labels and the comments. Its subcommands and stops are in **Writing to GitHub** in `shared/between-skills.md`
- the script `<plugin>/scripts/level.sh`, written `level.sh` below (see **The level**)
- the script `<plugin>/scripts/flow.sh`, written `flow.sh` below
- the script `<plugin>/scripts/include.sh`, written `include.sh` below. The issue step and the sync call `share`,
  never `remember`
- the script `$AUTO/scripts/run.sh`, written `run.sh` below. Every subcommand prints one JSON object with a
  `status`. A `stop` whose `reason` the section at hand does not name, such as `project` when `project.sh` fails,
  ends the step `stop`: quote `message`. A non-zero exit is a usage error or an unexpected failure: quote its message
  and end the step `stop`
- the step files `$AUTO/steps/split.md`, `$AUTO/steps/doctor.md`, `$AUTO/steps/issue.md`, `$AUTO/steps/project-pr.md`,
  `$AUTO/steps/run-issue.md` (a sub-issue's run) and `$AUTO/steps/run-sync.md` (**Bringing `<from>` in**, **Ending
  the sync worktree** and **A conflicted merge**)
- `$AUTO/express.md`, read in an express drive only
- the role files `$AUTO/roles/split.md` (the planner), `$AUTO/roles/review.md` (the project reviewer) and
  `$AUTO/roles/issue.md` (the issue writer)
- the judgement rules `<plugin>/shared/judgement.md`, which the planner, the reviewer and the writers read
- workflow's files, read by path and never loaded as a skill: `$AUTO/../workflow/loop.md`,
  `$AUTO/../workflow/finish.md`, `$AUTO/../workflow/merge-task.md`, and
  the sections **The level**, **Agents**, **The prompts**, **Begin**, **The run's files** and **Rules for the whole
  flow** of `$AUTO/../workflow/SKILL.md`

**Language**: talk to the user in the user's language. Write issue, comment and pull request text in the repository's
language (`shared/format.md`, **Writing bodies**). The tokens in (`shared/format.md`, **Fixed tokens**) stay in English.

## Read first

Read these sections before anything else:

- **Commands** in `<plugin>/shared/between-skills.md`
- **Picking the project** in `<plugin>/shared/between-skills.md`
- **Comments** in `<plugin>/shared/between-skills.md`
- **Issues in a report** in `<plugin>/shared/between-skills.md`

Each step file names the other sections of `shared/between-skills.md`, `shared/state.md` and `shared/format.md` it
uses, and the step reads them when it runs.

## Before you start

This skill files and edits issues, relationships, labels and comments, creates the base branch, pushes, and opens and
merges pull requests into the project's base branch. **Start it only when the user names it or invokes
`/annetaan:pj-auto`, asks to resolve the conflicts of a project's pull request, or workflow's From a pull request
hands one over.**

## The drive

1. **The project.**

   ```bash
   <plugin>/scripts/project.sh --start
   ```

   Act by `status`. **`stop` ends the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
   `gh-auth`, `issues-off`) and quote `message`. A non-zero exit ends it too: quote its message. On `ok`, keep `main`
   for **The level** and `currentBranch` for step 1 of **The split** in `steps/split.md`. `currentBranch` is null on
   a detached HEAD. A dirty working tree does not matter.

   Pick the project as **Picking the project** in `shared/between-skills.md` says, or, in an express drive, as
   **The project** in `express.md` says. The project picked is `<P>`.
   Print `project #<P>` once. A number given picks the project, a sub-issue's number its parent.
2. **The level and `$TMP`.** Take **The level**, and in an express drive **The opt-in** of `express.md`. Then run
   `mktemp -d` once and use the directory it printed as `$TMP`.
   Print `tmp <dir>` once, so that a context summary can find it again. A shell variable does not outlive one command,
   so write the path in full each time.
3. **What comes next.**

   ```bash
   <plugin>/scripts/project.sh <P> --next
   ```

   An express drive adds `--express` (**What comes next** in `express.md`). Then take **The decision wait**. `next`
   `user` or `done` ends the skill with **The report**, and asks nothing. A non-zero exit is quoted and ends the
   skill.
4. **The approval.** Show the user:
   - the project, `#<P> <title>`
   - the steps that may run, and what each writes:
     - split: the parent body with the decisions a model ticked `(by model)`, its edges, the sub-issues, `## Order`,
       the titles and `doing`; or the parent body with a decision only the user can settle that cannot be taken back;
       or a wait on a project the split needs
     - doctor: bodies, stubs and the parts of a split, edges, closed blockers, titles, `ready` and `blocker`,
       `## Order`, marked comments
     - issue: `pj/<P>` cut from `<from>` on the first one, `#<P>` assigned to the user when nobody is, one worktree per
       issue under `<MAIN>/.claude/worktrees/` made from the tip of `origin/<base>`, a branch and a draft pull request
       into the base branch, its merge and the issue's close, stubs, comments and the handover comment
     - project-pr: the merge of `<from>` pushed to the base branch, the declared checks, and the project's pull request
       into `<from>`
   - that merges into the base branch happen without a further question, with workflow's merge task resolving any
     conflict of a merge of `<from>` under review, and that the project's pull request is never merged: that is the
     user's job
   - that an issue step or a sync may open a pull request into the default branch for `.worktreeinclude`
     (**Sharing `.worktreeinclude`** in `workflow/worktree.md`)
   - that `<MAIN>` is not touched, so the user can keep working there
   - that a decision only the user can make that can be taken back goes ahead on its recommendation, ticked
     `(by model)` on the parent, where the user overturns it by ticking another option until the project's pull
     request merges; with `decisions` `ask`, instead, that every decision waits for the user's tick on GitHub, and
     that the drive asks to approve each decision a run makes that its issue does not settle
   - when the drive stops: the user is needed, a step stops (a blocker, a decision only the user can make that cannot be taken back, a detail
     pass that cannot draw a body that passes the checks, the round cap, a merge or a push that does not go through),
     a step makes no progress, the doctor runs a third time on one key, or the user says stop

   Then ask once.

   ```
   AskUserQuestion: Start the drive on #<P>?
     - Start the drive
     - Do not start
   ```

   With `once`, the question is `Run one step on #<P>?` with `Run one step` and `Do not start`. `Do not start` ends
   the skill with **The report**. **A request to resolve the conflicts of the project's pull request, and workflow's
   hand-over of one, is the approval**: print the summary and ask nothing. Then print `drive #<P>`, or
   `drive #<P> once`. An express drive takes **The approval** of `express.md` instead, which asks nothing and prints
   `drive #<P> express` or `drive #<P> express once`.
5. **The loop.** Keep the `fingerprint` of the `--next` read before the step. Number the steps of this drive from 1
   as `<i>`, and print `step <i> <next> <why> <issues>`, with `<issues>` the numbers of `issues` as `#<a>,#<b>`, or
   `-` when `issues` is empty. An issue step takes every issue of `issues` in one step, `once` included.

   **Before a doctor step**, look at this drive's `step <i> doctor` lines. A doctor step names one issue at most.
   When two of them already name the same issue, or, when `issues` is empty, the same `why`, do not run it: the drive
   stops on `doctor-cap`.

   Read `$AUTO/steps/<next>.md` again before every step, and follow its section for `why`. The step ends with
   `step <i> ended done` or `step <i> ended stop <one line>`, as its **Ending the step** says. Then run `--next`
   again, and take **The decision wait**. The drive stops when:
   - `next` is `user` or `done`
   - a step ended `stop`
   - the `fingerprint` equals the one before the step (`no-progress`)
   - the next step would be a third doctor step on one key (`doctor-cap`)
   - the user said stop: the drive stops after the current step
   - `once`, after one step

   Otherwise go on with the next step.
6. **The report.** Take **The report**. An express drive first posts **The digest** of `express.md`, then takes its
   **The report**.

## The decision wait

An express drive takes **The decision wait** of `express.md` instead. After each `--next` read, record how long the
project waits on the user's ticks, in the parent's
`**[pj-auto]** Decision waits` comment (**Comments** in `shared/between-skills.md`). When `next` is `user` and `why`
is `decisions`, open a wait for the issue that holds the open decision, the one number of `issues`:

```bash
<plugin>/scripts/issue.sh decision-wait <P> start <issue>
```

Otherwise close the waits whose issue has no open decision left, each at the edit on GitHub that ticked its last box:

```bash
<plugin>/scripts/issue.sh decision-wait <P> end
```

Keep `started` from the first and `closed` from the second for **The report**. A `stop` with `closed` changes nothing
and is not reported. A non-zero exit is quoted in the report and does not stop the drive.

## The level

The repository's level picks the model and the effort of the planner, the project reviewer and the issue writers,
and of workflow's design session, its implementation session and its review seats. Run `level.sh` once, in
`<MAIN>`, as `<plugin>/shared/level.md` says, with `<main>` from `project.sh --start` and `<level>` from
`level=<level>` in the args, left out when the args carry none. Every worktree of the clone reads the same level,
because `show` reads the file from origin's default branch with `git show`.

```bash
<plugin>/scripts/level.sh show <main> [<level>]
```

The split and doctor steps take `agents` and `runners` from its JSON: `pj-planner` in the split step, by
`runners.pj-planner`, and `pj-reviewer` in the doctor step, by `runners.pj-reviewer`, can run on `agy`, as step 7 of
`<plugin>/shared/level.md` says, with `<dir>` `<main>`. The issue step takes `runners` too: `workflow-design` in its
detail pass can run on `agy`, by `runners.workflow-design`, as step 7 of
`<plugin>/shared/level.md` says, with `<dir>` `<WT>` (**The detail pass** in `steps/run-issue.md`). `pj-auto` takes
no `runner=` argument. The issue and project-pr steps keep `level` and `source`: each entry's `flow.sh begin` takes them.
Every step keeps `decisions`: with `ask`, every prompt of a planner, a project reviewer and an issue writer carries
the line `Decisions: ask. No question counts as one that can be taken back: leave every decision unticked for the user.`,
and the issue step passes `--decisions <decisions>` to `flow.sh begin`.

## The report

- one line per step, from what the step file's **Ending the step** names for it
- why the drive stopped
- the decision waits of this drive (**The decision wait**): `wait started #<issue>` for each `started` true, and
  `wait closed #<issue> <seconds>s` for each entry of `closed`
- the decisions a model ticked `(by model)`, from `parent.modelDecisions` of the last `project.sh <P>` read, each as
  `<parent URL> D<n> <question>: <option>`, `overturned` ones marked so, and that ticking another option on the parent
  overturns one until the project's pull request merges, the next drive taking it to the doctor step. Left out when
  there is none.
- the next action, by the `why` of the last `--next` read, or by how the drive stopped:
  - `decisions`: tick the decisions on GitHub, on the sub-issue or on the parent `issues` names, then
    `/annetaan:pj-auto <P>`; a decision with a `Try it:` line can be tried first with
    `/annetaan:try-it <issue URL> D<n>`
  - `contradictory`: leave one box ticked, on the sub-issue or on the parent `issues` names, then
    `/annetaan:pj-auto <P>`
  - `waits`: merge the projects and close the other issues it waits on
  - `merge-project-pr`: merge the project's pull request at `url`, then `/annetaan:cleanup <P>`, which closes the
    parent, names the projects that can be split now, removes the project's worktrees and its base branch, and brings
    the local `<from>` up to date
  - `cleanup`: `/annetaan:cleanup <P>`
  - `closed`: nothing is left to do
  - `no-progress`, `doctor-cap` and a step that ended `stop`: the step's own line, and what it left on GitHub. The next
    action is to settle what it names, then `/annetaan:pj-auto <P>`
- what the steps left over the drive: the base branch `<base>` and whether this drive created it; how `<from>` came
  into `<base>`; each worktree kept, with its `name` and `commits`; the `.worktreeinclude` pull request URL, with
  `/annetaan:cleanup <its number>` removing its worktree; the work reports `run.sh merge` and `run.sh end` moved into
  `<MAIN>/work-reports/`; that `run.sh start` assigned `#<P>` to `<login>`, when `assignee.added` was true, and that
  the assignment stays

## After a context summary

Take `<P>` from the last `project #<P>` line, `$TMP` from the last `tmp` line, and the approval from the last `drive`
line. When that line says `express`, the drive is an express drive: read `$AUTO/express.md` again, and every
`--next` carries `--express`. Run `project.sh --start` again for `main`, and `level.sh show` again, with the level when the last `level` line
says `override` and without one otherwise: the steps need `agents` and `runners`, which the `level` line does not
carry. The steps of this drive, and the doctor steps that count for `doctor-cap`, are the `step <i>` lines the
conversation still shows.

When the last `step <i>` line has its `ended` line, go on at step 5 of **The drive** with `--next`. Otherwise:

- **An issue step** comes back in `<MAIN>`, and stays there. Read `project.sh <P>` for the issues of the step's
  `step <i>` line that are still open. For each, `<WT>` is the path of its last `#<k> worktree <path>` line, and
  `<plugin>/scripts/flow.sh status <WT>` says where its run stands: go on with each run from there, side by side, as
  below. An issue with no such line has no worktree yet. A sync of the step comes back as a project-pr step does.
- **A project-pr step, or a sync,** comes back inside its entry. While an entry runs, enter again the worktree
  the last `sync worktree <path>` line names, when `git rev-parse --show-toplevel` prints
  anything else. Then run `<plugin>/scripts/flow.sh status <WT>`.
- In either, read `steps/run-issue.md` or
  `steps/run-sync.md`, `workflow/recover.md`, and the sections of `workflow/SKILL.md` those files read
  (**Agents**, **The prompts**, **Sending to the design session**, **Begin**, **The run's files**,
  **Rules for the whole flow**). Inside an entry, `level`, `agents` and `seats` come from `status`, and so do `<P>` (`parent`) and
  `$TMP` (`tmp`). pj-auto passed its own values to `begin`, so they agree with its lines. In an issue step the
  design session's runner and `conversationId` are `designSession` of `flow.sh status <WT>`. A `designSession` of
  `null` means the design session has not started yet, and its runner is `runners.workflow-design` of the `level.sh show` run again
  above. A `stop` with `no-run` means the summary came before
  **Begin**: go on at **Begin** with the values above. Between entries, the step comes back from its progress lines
  and `project.sh <P>`, and `steps/issue.md` or `steps/project-pr.md` is read again. A sync's caller is read from
  the project: while a sub-issue is open it is **Running the issue** in `steps/issue.md`, and once every sub-issue is
  closed it is **The project's pull request** in `steps/project-pr.md`. What the sync hands back goes to that caller.
- **A split step whose last line names `split file`**, when `project.sh <P>` shows a sub-issue, goes on with the
  filing: the open sub-issues carry the titles the writers gave, so the tasks of `$TMP/split.md` left are the ones
  with no sub-issue of that title, and their bodies are in `$TMP/T<k>.md`. A writer whose handle is gone is started
  again. **The split** in `steps/split.md` goes on from its filing of the sub-issues, step 10, for those tasks.
- **Every other split step and every doctor step** starts over from `--next`, because `--next` reads a write they
  left half done. A split step or a doctor step on `agy` starts a new conversation with `start`, and the old
  `conversationId` of its planner or reviewer is not used again. An issue step's design session goes on instead,
  with `resume` on the `conversationId` it recorded.

## Rules

- **One session per project.** Two drives never run on one project at once. The parent's assignee keeps a different
  person off the project, not the same person's second session, because both use one GitHub account.
- **Take a project only when nobody else is assigned to its parent.** `run.sh start` assigns the user and leaves
  the assignment in place for the life of the project.
- **Only this session writes to GitHub, and it writes issues, relationships, labels and comments only through
  `issue.sh` and `run.sh`.** `steps/run-issue.md` pushes and opens the draft pull request in this same session, and
  `include.sh share` opens or updates the `.worktreeinclude` pull request into the default branch. Every comment
  starts with `**[pj-auto]**`.
- **A step asks nothing** but the `rules.selfMerge` `unknown` question of **The start** in `steps/issue.md`, which
  an express drive does not ask either, and, with `decisions` `ask`, the `Decision:` findings of its runs' review
  (**The decisions in review** in `workflow/ask.md`), and never a task decision. Every other point where a step needs the user
  ends it `stop`.
- **Never `--admin`.**
- **Never merge the project's pull request**, in an express drive too. It goes into `<from>`, and the user merges it,
  or `/annetaan:ex-pj-auto` does after the drive.
- **Never push to `<from>` or to the default branch, push to the base branch only through `run.sh sync`, and never
  rewrite their history.** The one branch this skill creates outside a pull request is the project's base branch,
  through the API, in `run.sh start`. The commits that reach it outside a pull request are merges of `<from>`, each
  pushed as a fast-forward by `run.sh sync`. The project's pull request is opened from that branch as it stands on
  origin.
- **Every body edit carries `--since`**, the `updatedAt` of the read the body was drawn against.
- **Between steps the main session stands in `<MAIN>`**, and never switches, stashes, commits or cleans there. The
  user works there.
