# The issue step

> This file is read by `pj-auto`'s main session for an `issue` step that `project.sh <P> --next` names. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives, and `$TMP` is the one from **The drive** in `SKILL.md`.

One issue step takes the sub-issues of `--next`'s `issues`, the batch: it closes each one whose pull request merged
earlier (why `close-merged`), or runs each one through workflow's task loop, side by side, each in a worktree of its
own, and merges their pull requests into the base branch one at a time (why `workable`). No issue of a `workable`
batch waits on another (`shared/state.md`, **What comes next**, row 12). **The start** runs first in both, once per
step.

**The main session stays in `<MAIN>` for the whole step**, and never enters an issue's worktree. Every command for an
issue names that issue's worktree `<WT>`: `git -C <WT> ...`, `flow.sh ... <WT>`, `agy-agent.sh ... --cwd <WT>`, and the
worktree line every sub-session prompt carries. Below, `<k>` is one issue of the batch, and what is written for `<k>`
is done for each.

## The start

Check everything the step needs.

```bash
$AUTO/scripts/run.sh start <P>
```

`start` checks the clone, `gh` and the repository, and reads the project with `project.sh`. It creates the base
branch from the tip of `<from>` when the base branch is missing and every project `<P>` waits on is merged, as
**The base branch** in `shared/between-skills.md` says. Then it fetches the base branch and `<from>`, and reads the rules on the base branch.

Act by `status`.

- **`stop`**: act by `reason`. Each one ends the step `stop`.
  - `not-a-repo`, `no-origin`, `gh` (not installed, or older than 2.99.0), `gh-auth`, `issues-off`, `permission`
    (`viewerPermission` other than `WRITE`, `MAINTAIN` or `ADMIN`), `project` (`project.sh` failed, for example with
    `has no From: line`), `create-failed`, `fetch-failed` and `no-merge-method`: say which check failed and quote
    `message`.
  - `still-not-ignored`: `start` adds `.claude/worktrees/` and `work-reports/` to the clone's `.git/info/exclude` when
    that file lacks them, and a `.gitignore` rule, such as `!work-reports/`, still keeps the paths in `notIgnored`
    visible. Say so and name them. **Never edit `.gitignore`**, because that commit would land on the base
    branch with no pull request.
  - `base-gone`: the base branch is gone from origin, and a sub-issue's pull request into it has merged. It may
    already have been merged into `<from>` and deleted.
  - `waits`: the base branch is missing, and a project `<P>` waits on is not merged. List each entry of
    `waits` as `#<Q> <title>`. One whose `state` is `CLOSED` was closed as not planned, without a merge: the doctor
    step removes the relationship `#<P> blocked by #<Q>` on the next `/annetaan:pj-auto <P>`. One whose `state` is
    `OPEN` has to be merged first: `/annetaan:pj-auto <Q>`, and its base branch, `base`, merged into `<from>` through
    its pull request.
  - `self-merge`: pj-auto merges its own pull requests, so a rule on the base branch that wants another
    person's review stops it. Name each code in `blockedBy` in words.
    - `rule-approvals`: a ruleset wants approving reviews.
    - `rule-code-owners`: a ruleset wants a code owner's review, and a CODEOWNERS file exists.
    - `merge-queue`: a ruleset sends merges through a merge queue.
    - `classic-approvals`: classic branch protection wants approving reviews.
    - `classic-code-owners`: classic branch protection wants a code owner's review, and a CODEOWNERS file exists.
  - `assign-failed`: quote `message` and say which `step` failed (`login`, `read` or `add`). With `step`
    `read` after the add, `assignee` says the user was assigned: print `#<P> assigned to <assignee.login>`.
  - `assigned`: `assignees` names the people assigned to `#<P>` besides the user, `login` being the user. The
    project belongs to someone else, and pj-auto does not take a parent assigned to another person. Name the
    logins. Once that person no longer works on it, removing them from `#<P>`'s Assignees lets the next drive
    take it. When `self` is true, the user is assigned too, so two people started at once, and a human decides who
    stays. The user's own assignment stays either way, and removing it is a human's call.
- **`empty`**: the project has no sub-issue. End the step `stop`: the project changed after `--next`.
- **`done`**: every sub-issue is closed. In an issue step, end it `stop`: the project changed after `--next`.
  **The project's pull request** in `steps/project-pr.md` reads `done` as that section says.
- `done` and `run` carry `ignored`, the paths `start` added to `.git/info/exclude` because that file had no line for them.
  When it is not empty, print `ignored <paths>` once, adding that `.git/info/exclude` stays in the clone and commits
  nothing.
- **`run`**: keep `main` as `<MAIN>`, `project.base` as `<base>`, `project.from` as `<from>`, `defaultBranch` as
  `<default>`, and keep `created`,
  `rules` and `assignee`. `start` read the parent's assignees on the way to `run`, and assigned the user when nobody
  was assigned. Print `#<P> assigned to <assignee.login>` when `assignee.added` is true. When `created` is not null,
  this step created the base branch. Print `<base> created from <from> at <short sha>`.
  Keep `behind` as `<behind>`, the number of commits `origin/<from>` has that `origin/<base>` lacks, for **Running
  the issue**. Go through the rest of this section, then take the section for `why`.

When `rules.selfMerge` is `unknown`, the rules on the base branch could not be read. The rules call failed, or the
branch is protected and reading its classic protection needs admin rights. Ask once.

```
AskUserQuestion: Can a pull request be merged here with no approving review?
  - Go on
  - Stop
```

On Stop, end the step `stop`. In an express drive, the one whose last `drive` line says `express`, ask nothing, print
`rules unknown: going on`, and go on: a rule that does want a review stops the merge with `review`.

`rules.mergeMethod` is the merge method, the first of squash, merge and rebase that the repository and the rules on
the base branch allow.

A dirty `<MAIN>` does not stop the step. The step never works in it.

Every stop here comes before any worktree is made.

`start` fetched the base branch into `origin/<base>`. The fetch moves the remote-tracking ref and nothing else. The step
builds on `origin/<base>` and never checks out a local `<base>`, so the user may have `<base>` checked out in `<MAIN>`.

## Closing a merged issue

For why `close-merged`: take the issues of `issues` in turn. Each `<k>` is open, and its pull request `#<m>` merged into `<base>`. Write
`$TMP/<k>-closed.md`. It starts with `**[pj-auto]**`, says PR #<m> merged into `<base>`, and says the issue step closed
the issue because GitHub does not close an issue on a merge into a branch other than the default branch. Then close
the issue.

```bash
$AUTO/scripts/run.sh close <P> <k> --comment "$TMP/<k>-closed.md"
```

Print `#<k> done: PR #<m> merged earlier, issue closed`. No `steps/run-issue.md` and no handover rewrite.

## Running the issue

For why `workable`: `--next`'s `issues` are the issues of `parent.runOrder` that wait on no open issue, in that
order. Everything up to step 3 runs once for the batch or one issue after another. Only the runs of step 3 go side
by side.

**With `<behind>` above 0**, bring `<from>` in first, once for the batch: take **Bringing `<from>` in** in `steps/run-sync.md`. It asks
nothing: the drive's approval covered it.

- **`in <sha>`**: end the sync worktree as **Ending the sync worktree** in `steps/run-sync.md` says, with `--since <sha>`.
  `removed` is the usual outcome. `kept` is reported, and the step goes on. Then go on below, where
  `run.sh worktree` fetches `<base>` and cuts the issue's branch from it.
- **`out`**: end the step `stop`.

With `<behind>` 0, nothing happens here.

Run `git branch -a` once. Pick a branch pattern in the repository's own naming that holds the issue number, such
as `feat/<n>-<slug>`.

1. **Re-read the project** with `project.sh <P>`, once, and take each `<k>` of the batch in turn through steps 1 and
   2. `project.sh --help` gives its fields, `workable` and `pr` among them.
   - The issue is closed: its ending is `done`, and it leaves the batch.
   - The issue's `workable` is false and its `pr` is not merged, as when a human took `ready` off or a stub was filed
     after `--next`: put no label on the issue. Its ending is `done`, and it leaves the batch, because `--next` reads
     the issue again.
2. **Take the path `pr` gives.**
   - **`pr.state` is `MERGED`**: take **Closing a merged issue** for `<k>`.
   - **`pr.state` is `OPEN`** as `#<m>`: its commits passed review, and only the merge is left. It goes to **When
     a run returns** as `finished` with `<m>` and no handover lines, and waits there for its turn to merge. No `steps/run-issue.md` and no handover rewrite. Its
     `decisions` are the decision issues the run that opened `#<m>` filed, read back from GitHub by their label and
     their `Pull request: #<m>` line:

     ```bash
     gh issue list --label decision --state all --limit 1000 --json url,body --jq '.[] | select(.body | contains("Pull request: #<m>\n")) | .url'
     ```

     No line printed means none were filed. With `decisions` `pr`, its `decisions` are instead the `### ` titles
     under `## Run decisions` in the body `gh pr view <m> --json body` prints, and no such section means none were
     reported.
   - **`pr` is null**: make the issue's worktree, with a fresh branch from the tip of `origin/<base>`, then run
     `steps/run-issue.md`.

     ```bash
     $AUTO/scripts/run.sh worktree <P> <k> <branch>
     ```

     Each issue gets its own `<branch>` and its own worktree. Run these calls one after another, never two at once.

     - **`ready`**: `worktree` is the new worktree `pj-<P>-<k>-<stamp>` under `<MAIN>/.claude/worktrees/`, `name` its
       name, and `branch` is checked out there. A leftover `<branch>` with no commits of its own was deleted and
       made again. `ended` is not null when a run of `#<k>` killed before `run.sh end`, or before a `finish` stop's
       detach, left `<branch>` checked out in its own `pj-<P>-<k>-*` worktree: `run.sh worktree` ended that worktree
       as `run.sh end` does, whatever it committed, and `ended` is what `end` prints. With `status` `kept`, print
       `#<k> kept <ended.worktree>: <ended.commits> commit(s)` once: it keeps the killed run's commits and changes on
       a detached HEAD until `/annetaan:cleanup <P>`, none of them is pushed, and the issue is redone here. Print `#<k> worktree <worktree>`
       once, so that a context summary finds it again. Keep `name`,
       and keep `start` as `<START>`. Then act on the three lists `ready` carries.
       - `copied` not empty: print `copied <paths>` once.
       - `notIgnored` not empty: say once that `<MAIN>/.worktreeinclude` lists these files but the worktree does not
         ignore them, so they were not copied. A `.gitignore` rule that only `<MAIN>`'s working tree has is the
         usual cause. **Never edit `.gitignore`.**
       - `unlisted` not empty: print `not in .worktreeinclude, not copied: <paths>` once and go on. The step asks
         nothing about them.

       Then take **Sharing `.worktreeinclude`** in `workflow/worktree.md`, which runs `include.sh share`, with
       `<default>` as `defaultBranch`, once for the batch, after the first `ready`.

       The worktree has the ignored files `<MAIN>/.worktreeinclude` names, copied by `run.sh worktree`, and none of
       the others, such as installed dependencies. The first worker prepares what the
       tests still need and leaves the steps in the handover notes, so later issues find them there. The submodules
       are not initialized either. When the build or the tests need one, the first worker runs
       `git submodule update --init` in the worktree and leaves that in the handover notes too.

       Do not enter it. `<worktree>` is the issue's `<WT>`. workflow tells its sub-sessions to enter the worktree
       themselves. Go on with the next issue of the batch.
     - **`stop`** with `left`: the issue's ending is `stop`. `<branch>` holds `commits` commits that `origin/<base>` lacks, and
       no worktree has it checked out. A `finish` stop in an earlier step leaves exactly this: its reviewed commits
       on `<branch>`, and its worktree on a detached HEAD at the same commit, which `worktree` names, or null when
       no `pj-<P>-<k>-*` worktree has that HEAD. Name `<branch>`, the number in `commits` and `worktree`, and say that
       `git -C <MAIN> log origin/<base>..<branch>` shows them. When `worktree` is not null, the `log.md` of its work
       report has its `Implements #<k>` head only once `record` has run, which a finish that stopped early did not
       do, so run `status` first:

       ```bash
       <plugin>/scripts/flow.sh status <worktree>
       ```

       When it prints `ok`, run `record`, which leaves a head already there as it is:

       ```bash
       <plugin>/scripts/flow.sh record <worktree>
       ```

       The user picks one of two ways out.
       - **Push it**: `git -C <MAIN> push -u origin <branch>`, and open a draft pull request from it into
         `<base>` with `<workdir>/log.md` as its body (`workdir` from `status`). The next issue step merges it. When
         `status` or `record` printed `stop` or exited non-zero, quote the `message` (stderr on a non-zero exit):
         the work report has no `log.md` to use, and this way out is closed.
       - **Free the branch**: `git -C <MAIN> branch -D <branch>`. The commits stay on the worktree's detached HEAD until `/annetaan:cleanup <P>`, and the next issue step redoes the
         issue in a new worktree.

       With `worktree` null there is no work report: the push opens its pull request with a body that says it
       implements `#<k>`, and the delete loses the commits.
     - **`stop`** with `checked-out`: the issue's ending is `stop`. Name the worktree in `worktree` that has `<branch>` checked
       out. It is a worktree outside the issue's own, such as `<MAIN>`, or ending one of the issue's own failed, and
       `ended.errors` says why.
     - **`stop`** with `fetch-failed`: quote `message`. The issue's ending is `stop`.
3. **Run `steps/run-issue.md` for every issue of the batch that has a worktree, side by side.** Read it once and
   follow it per issue. Run its **Begin**, the design and the notes for one issue after another, then start every
   issue's design session at once, in the background (`run_in_background: true` for `Agent`, as for
   `agy-agent.sh start`). From there, each issue moves on as soon as its own phase ends, through its
   worker, its review seats, `flow.sh verify`, `flow.sh round`, its commits, its finish, its push and its draft pull
   request, while the other issues of the batch go on. Keep each issue's sessions, `<WT>`, `<WORKDIR>`, `<START>`
   and `name` apart, and name the issue in every progress line.

**The batch ends** when every issue of it has an ending, `done` or `stop` as **Ending the step** lists them. An issue
that ends `stop` does not stop the others: they run on to their own endings. Then take **Ending the step**.

## A redrawn issue

`steps/run-issue.md` comes here with the design session's `Body:`, `Order:` and `Notes:`, and with
`Stop: ask` when its `Body:` carries a new decision. `<a>` and `<b>` below are issue numbers of open sub-issues of
`#<P>`. One issue of the batch at a time goes through this section, and another issue's redraw waits until it is done,
because each one writes `## Order` (**The run order** in `shared/format.md`).

1. **Write the files.** Read `updatedAt` of `#<k>` and keep it. Every pass through this section reads it again,
   because a pass before it may have written the issue: a `cycle` or `check` stop leaves the body written.

   ```bash
   gh issue view <k> --json updatedAt --jq .updatedAt
   ```

   Write `Body:` to `$TMP/<k>-redrawn.md` with Write. With `Body: unchanged`, write the body as GitHub has it there
   instead, read after `updatedAt`, so that a human edit between the two reads still stops `moved`:

   ```bash
   gh issue view <k> --json body --jq .body > "$TMP/<k>-redrawn.md"
   ```

   With `Order:` lines, write them to `$TMP/<k>-edges.txt`, one per line, as `<a> add <b>` or `<a> remove <b>` for
   "`#<a>` blocked by `#<b>`". With `Body: unchanged` and `Order: unchanged`, only `Notes:` is left: skip steps 2 and 3,
   post the notes (step 4), and answer go on.
2. **Write the issue** in one call (`shared/between-skills.md`, **Writing to GitHub**). Add
   `--edges "$TMP/<k>-edges.txt"` when there is an `Order:` line, and `--ask` under `Stop: ask`, which carries no
   `Order:` line.

   ```bash
   <plugin>/scripts/issue.sh redraw <P> <k> --since <updatedAt> --body "$TMP/<k>-redrawn.md"
   ```

   The call lints the body, stops `moved` on a human's edit before it compares anything, and keeps `## Goal` and every
   existing decision, boxes as ticked, byte for byte, with exactly one open decision appended under `--ask`. A user
   ticking boxes and `pr-humans` both rely on that. Then it writes the body, the edges and `## Order`, and runs
   `project.sh <P> --check <k>`.
3. **Act on what it prints.**
   - `ok` under `Stop: ask`: take the stop `decision` in **When a run returns**. No notes.
   - `ok` otherwise: post the notes (step 4), print `#<k> redrawn`, and answer `reordered` when `reordered` is true,
     go on otherwise. When the call wrote edges, read `project.sh <P>` again. Another issue `<j>` of the batch still
     running that now has an open blocker is set aside: send nothing more to its sessions, run the `end` call of
     **When a run returns** for it, and print `#<j> set aside`. Its ending is `done`, as for `reordered`.
   - `moved` or `closed`: a human edited or closed the issue or the parent during the pass, and nothing was written.
     Take the stop `user` in **When a run returns**, saying so.
   - `check` under `Stop: ask`: take the stop `decision` too. The body with its new decision is already on GitHub, a
     second call would read that decision as an existing one and stop `kept`, and the doctor step's `--check` after the
     tick reports the failure.
   - `lint`, `kept`, `cycle` or `check`, and a non-zero exit: send the JSON, or the stderr quoted, back to the design
     session once through **Sending to the design session** in `workflow/SKILL.md`. After `cycle` say the body is
     written and the edges are not. After `check` say the body and the edges are written, so the `Order:` it returns
     holds only further changes. It returns a new `Body:` and `Order:`, and the section runs again from step 1. A
     second refusal or non-zero exit takes the stop `detail`. A failed `agy` turn there is no refusal: it stops as that
     section says for `pj-auto`'s issue step, through **The stop procedure** in `steps/run-issue.md` with the reason
     `user`.
4. **Post the notes**, only after `ok` or on a pass with only `Notes:`, and never under `Stop: ask`. Write one
   comment per `Notes:` line to a file under `$TMP` and post it on `#<m>`. Write one on `#<k>` with the change lines of
   `Body:` and the `Order:` lines, when there are any. Every comment starts with `**[pj-auto]**`.

   ```bash
   <plugin>/scripts/issue.sh comment <m> --body "$TMP/<k>-note-<m>.md"
   ```

## When a run returns

`steps/run-issue.md` ends here, through **The endings** in `steps/run-issue.md`, with `finished`, `stopped`, `nothing-left` or `reordered`.

**`finished`** carries the pull request `<m>`, the SHA of the last commit, the handover lines, the paths of any
screenshots that could not be attached, `decisions`, the decision issues it filed or why none were filed (with
`decisions` `pr`, the titles its pull request body reports under `## Run decisions`; with `decisions` `ask`, the
decisions the user approved in review instead), and `stop requested` (yes or no).

**At most one `run.sh merge` runs at a time.** While one runs, a `finished` issue waits in a queue, in the order it
finished, and the other issues of the batch go on. When the merge in flight has exited and its steps below are done,
the next issue of the queue goes through them. Each merge builds on `origin/<base>` as the merge before it left it, so
two issues that touched one file meet as `conflict`, never as a race.

**With `stop requested: yes`, do not merge.** The user said stop. Fold the handover lines as step 3 says. The issue's
ending is `stop`. The pull request stays a draft, and the next issue step merges it and reads its decisions back from GitHub
(the `pr.state` is `OPEN` case of **Running the issue** step 2). The worktree stays with the branch checked out, and that later
`merge` removes it.

1. Write `$TMP/<k>-closed.md` worded as in **Closing a merged issue**, naming `#<m>`. The merge into the base
   branch closes nothing, so `run.sh merge` closes the issue with it.
2. Merge the pull request, close `#<k>`, remove the issue's worktree and delete the head branch. The merge waits
   for every check on the pull request to pass, required or not. Run this as a
   background command, because waiting on the checks can outlast a foreground command, and the other issues of the
   batch go on while it waits. When it exits, act on the JSON it printed. On a non-zero exit, quote its message. The
   issue's ending is `stop`, as the `run.sh` rule says.

   ```bash
   $AUTO/scripts/run.sh merge <P> <k> <m> --comment "$TMP/<k>-closed.md"
   ```

   - **`stop`** with `review`, `conflict`, `merge-failed` or `not-the-pr`: say so and quote `message`. The issue's ending is `stop`.
     After any `merge` stop the worktree stays with the branch checked out, and the next issue step's `merge` removes it.
   - **`stop`** with `no-checks`, `checks-unreadable`, `checks-failed` or `checks-timeout`: quote `message`. The pull
     request stays a draft, and the next issue step merges it. After `checks-failed` the next issue step stops again until the checks
     pass, from a push to the branch or a rerun of the failed jobs (`gh run rerun <id> --failed`). After
     `checks-timeout`, a check named in `message` was still pending when the ceiling passed, which the job timeouts of
     the pull request's workflows set; rerun its workflow (`gh run rerun <id>`), and the next issue step merges once the checks
     pass. The issue's ending is `stop`.
   - **`stop`** with `not-driven`: ex-drive started this drive and no longer holds the parent, because another machine
     or a person has it now. Nothing was merged. Quote `message`. This ends the whole drive, not only the issue: the
     ending of every issue of the batch that has none yet is `stop` too. Merge nothing more, start no other issue or
     step, and write nothing more to GitHub.
   - **`merged`** with a non-empty `errors`: the merge went through, and a later step failed. Report each `step` with
     its `message` and fold the handover lines as step 3 says. The issue's ending is `stop`. When `close` failed, the issue stays
     open with its pull request merged, and the next drive closes it. With `step` `worktree` and `worktree` null, the
     issue's worktree held work, or its removal failed, so it stays, with its local branch, for
     `/annetaan:cleanup <P>`.
   - **`merged`**: `worktree` names the issue's worktree it removed, with the work reports it `moved` into
     `<MAIN>/work-reports/`, or is null when no worktree of `#<k>` had the head branch checked out. Go on.
3. **Fold the handover lines into the notes**, as **Folding the handover lines** says, before the next merge of the
   queue starts. Folds run one at a time, each reading the comment again. With no handover lines, as on the `OPEN`
   path of **Running the issue** step 2, skip this step.
4. Print one progress line: `#<k> done: PR #<m> merged, decisions: <the URLs of the decision issues, or why
   none were filed>`, or with `decisions` `pr`, `decisions: <the titles its body reports, or none>`, or with `decisions` `ask`, `decisions: <the approved ones, or none>`. After a context summary, the drive comes back as **After a context summary** in `SKILL.md`
   says, and the progress and the decisions of each merged issue from these lines and `project.sh <P>`.

The issue's ending is `done`.

**`stopped`** carries the reason, `<WORKDIR>` (the absolute path, or none), `<START>`, and the text: the `Unplanned:`
report, the decision `#<k> D<d>`, the failing lint or `--check` JSON, or for `finish` the failed step. A stopped run has
opened no pull request.

Send nothing more to the issue's sessions. When `<WORKDIR>` is not none and the reason is not `work-reports`, record
the stop in `<MAIN>/IMPOSSIBLE.md` first, while the worktree still holds `run.json`, with `<worktree>` from `run.sh
worktree`. This asks the user nothing.

```bash
<plugin>/scripts/flow.sh impossible <worktree> --reason <reason> [--check "<summary>"]
```

`<reason>` is `round-cap` for `round cap`, `blocking`, `decision` and `detail` as they are, `user-stop` for `user`
and `finish-failed` for `finish`. `<summary>` is the text in one line: the `Unplanned:` title, `#<k> D<d>`, the
failing check, or the failed step and its message. `round cap` leaves `--check` out, so the open findings of
`review/` stand in. Print `IMPOSSIBLE.md <action>: <path>` once on `ok`. A `stop` or a non-zero exit is quoted, and
the stop goes on.

When the reason is not `finish`, end the worktree before any
comment, with `<name>` from `run.sh worktree` and `<START>`.

```bash
$AUTO/scripts/run.sh end <P> <name> --since <START>
```

`end` moves the worktree's work reports into `<MAIN>/work-reports/` first. On `finish`, detach the worktree instead,
with `<worktree>` from `run.sh worktree`:

```bash
git -C <worktree> update-ref --no-deref HEAD HEAD
```

The branch keeps the reviewed commits, the worktree keeps them on a detached HEAD, and the next issue step finds the branch
as `left` in **Running the issue** step 2. A run killed before this detach leaves the branch checked out, and the next issue step ends that
worktree and redoes the issue.

Act by what `end` prints.

- **`removed`**: nothing changed since `<START>`. The worktree, its review seats and its branch are gone.
- **`kept`**: keep `name`, `commits` and `changes`. The worktree holds `commits` commits since `<START>` on a detached
  HEAD, `head`, and the uncommitted work `changes` lists (a merge in progress among them). Its branch is deleted, so
  the next issue step makes it again in a new worktree, and this one stays until `/annetaan:cleanup <P>`. A step in
  `errors` is the detach or the branch delete that failed.
- A non-zero exit: an exception to the `run.sh` rule in **Paths: `$AUTO`** in `SKILL.md`, because the stop is already under way.
  Quote the message, and carry on with the reason's steps, so the stub or the notices are still filed.

Then act by the reason. The issue's ending is `done` or `stop` as **Ending the step** lists them. Every comment below is written to a file under `$TMP` and starts with
`**[pj-auto]**`. When `end` printed `kept`, each comment of `blocking`, `detail` and `round cap` says: "The work so
far, `<commits>` commit(s)", with "and uncommitted changes" when `changes` is not empty, "stays in the worktree
`.claude/worktrees/<name>` on the machine that ran this. The next issue step redoes the issue in a new worktree.
`/annetaan:cleanup <P>` removes it once the project is merged." After `removed`, or an `end` that failed, the comment
says nothing about the work. `blocking`, `decision`, `detail` and `round cap` each make one `run.sh stop` call with
their comment file, `$TMP/<k>-stopped.md`, as `--comment`, and `run.sh` refuses a file that does not start with
a marker.

- **`blocking`**: write the stub to `$TMP/stub-<j>.md` in the shape of **Stubs** in `shared/format.md`, from the
  `Unplanned:` text. The comment says the issue step stopped, that `#<k>` is blocked by a stub filed under the parent, and
  why. The call files the stub labelled `blocker`, blocking `#<k>`, then posts the comment.

  ```bash
  $AUTO/scripts/run.sh stop <P> <k> blocking --comment "$TMP/<k>-stopped.md" --stub "$TMP/stub-<j>.md" --title "<title>"
  ```

  `--next` reads `doctor` / `blocked` on `#<k>`: `#<k>` keeps `ready` and is blocked by the open stub, which carries
  `blocker`.
- **`decision`**: the design session found something only the user can settle that cannot be taken back, and **A redrawn issue** wrote the body
  with the new decision `D<d>` to GitHub. The comment names `#<k> D<d>`, says what the design session found and that
  the issue is held until it is settled, and says to tick it and run `/annetaan:pj-auto <P>`. The call takes `ready`
  off, puts no `blocker` on, because the user comes first, and brings every open sub-issue's title to `wantedTitle`
  (`shared/between-skills.md`, **Titles**).

  ```bash
  $AUTO/scripts/run.sh stop <P> <k> decision --comment "$TMP/<k>-stopped.md"
  ```

  Without `--express`, `--next` then reads `user` / `decisions`. In an express drive the issue goes into `held`, the
  issues that wait on it with it, and `--next --express` goes on with every other workable issue, reading `user` /
  `held` once nothing else can run. After the tick, either reads `doctor` / `not-ready`.
- **`detail`**: the redrawn body or its edges did not get past the checks twice, or the design session returned
  `Stop: split` (`steps/run-issue.md`). The comment holds the failing lint or `--check` JSON, or says that the issue
  holds three parts or more that a reviewer can judge each on its own and lists the numbered parts, and says the doctor
  step settles it on the next `/annetaan:pj-auto <P>`. The call puts `blocker` on and takes `ready`
  off.

  ```bash
  $AUTO/scripts/run.sh stop <P> <k> detail --comment "$TMP/<k>-stopped.md"
  ```

  `--next` reads `doctor` / `blocker`.
- **`round cap`**: the body still holds, and the review did not settle. The comment lists the points left open. The
  call keeps the labels.

  ```bash
  $AUTO/scripts/run.sh stop <P> <k> round-cap --comment "$TMP/<k>-stopped.md"
  ```
- **`user`**: nothing goes to GitHub.
- **`work-reports`**: report it. It should not happen after `run.sh start` added the paths.
- **`finish`**: report the failed step of **The finish from an issue** in `steps/run-issue.md`, its message, and the path of `log.md` when there is one.
  Say that `<branch>` keeps the reviewed commits, that the worktree keeps them on a detached HEAD, and that the next
  issue step stops on `left` in **Running the issue** step 2 with both ways out.

Act by what `run.sh stop` prints.

- **`stopped`**: the writes and the comment are on GitHub. After `blocking`, keep `stub.number` and `stub.url` for
  the report.
- **`stop`** with `no-marker` and no `step`: nothing was written. Write the comment file again, starting with
  `**[pj-auto]**`, and run the call again.
- **`stop`** with a `step`: the writes before `step` are on GitHub, and the comment is not. Report `reason`,
  `message`, `step` and `stub` when it is there, say what was left unwritten, and run nothing again, because a second
  `blocking` call files a second stub. The issue's ending is `stop`.
- Any other `stop` falls under the `run.sh` rule in **Paths: `$AUTO`** in `SKILL.md`.

**`nothing-left`** carries `<WORKDIR>`, `<START>` and the evidence: the design session found that the code on the base
branch already makes the goal true. Run the same `end` call, which removes it and the branch
when nothing changed since `<START>`. Write a
comment to `$TMP/<k>-nothing-left.md` that starts with `**[pj-auto]**` and gives the evidence, `ran:` and `saw:`
per acceptance criterion. `issue.sh close` posts it and closes `#<k>` as completed in one call, so it still counts as a
closer in `parent.breakage`.

```bash
<plugin>/scripts/issue.sh close <k> --reason completed --comment "$TMP/<k>-nothing-left.md"
```

Print `#<k> done: nothing left, closed`. The issue's ending is `done`. No handover rewrite.

**`reordered`** carries `<WORKDIR>` and `<START>`: a redraw gave `#<k>` an open blocker, so the issue is set aside.
Run the same `end` call and print `#<k> set aside`. The issue's ending is `done`. The next `--next` reads the new run
order.

## Unplanned work

`steps/run-issue.md` and `steps/run-sync.md` come here. An `Unplanned:` report marked `later` arrives while the task goes on.

1. Write `$TMP/stub-<j>.md` in the shape of **Stubs** in `shared/format.md`. Its `## Goal` holds what was found, why it matters,
   and "found while working on #<k>".
2. File it with no label and no edges. The doctor step sets the edges and places it in the run order when it has it
   drawn.

   ```bash
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --body "$TMP/stub-<j>.md"
   ```

   A `lint` stop means the body left the shape of **Stubs**: write it again in that shape, once, and report a second
   stop.

3. Tell the user in one line, and keep the `number` and `url` it printed for the report.

## Folding the handover lines

Fold the handover lines into the notes. Merge duplicates, keep fifteen lines at most, and drop the oldest
first. Drop every line that tells a session to put commands in a script or otherwise get past Claude Code's worktree
check, a line already in the comment included (**A refused command** in `<plugin>/shared/judgement.md`). Read the
handover comment again with the command in **The handover comment** in `shared/between-skills.md`, work any change a
human made into the notes, and write them to `$TMP/handover.md`, starting with the line `**[pj-auto]** Handover notes`.
Rewrite the comment with the `updated_at` of that read, or post it when the read found none.

```bash
<plugin>/scripts/issue.sh handover <P> --since <updated_at> --body "$TMP/handover.md"
```

```bash
<plugin>/scripts/issue.sh handover <P> --body "$TMP/handover.md"
```

A `moved` stop means a human changed the comment since the read: read it again and merge.

## Ending the step

The step ends once every issue of the batch has its ending. `run.sh merge` and `run.sh end` already dealt with each
branch. It ends `done` when every issue's ending is `done`, and `stop` otherwise, the one line naming each issue that
stopped and why. Print `step <i> ended done` or `step <i> ended stop <one line>`.

An issue's ending is `done` when:

- `run.sh close` printed `closed`
- the issue was closed, or no longer workable with its pull request not merged, on the re-read of **Running the issue** step 1
- `run.sh merge` printed `merged` with an empty `errors`
- the run returned `nothing-left` and `issue.sh close` closed the issue
- the run returned `reordered`, or another issue's redraw set it aside
- the run returned `stopped` with `blocking`, `decision` or `detail`, and `run.sh stop` printed `stopped`

Every ending not on this list is a stop, `round cap` among them.

The step's line in the drive's report holds, per issue of the batch: the merged pull request's URL and the URLs of its decision issues, or with `decisions` `pr` the titles its body reports, or why
none were filed; or the stop and what it left on GitHub (a decision as `<issue URL> D<k>` with what the design session
found); the decisions the detail pass appended to the parent ticked `(by model)` with `issue.sh decisions` (`steps/run-issue.md`),
each as `<parent URL> D<n> <question>`; the issues the detail pass redrew, with what changed, set aside or closed with nothing left; the stubs filed,
`later` and `blocker`; a worktree `run.sh end` kept, with its `name`, the number in `commits` and whether `changes` is
empty, saying the next issue step redoes the issue in a new worktree and never uses it, and that
`/annetaan:cleanup <P>` removes it once the project is merged, with `errors` when it is not empty; a worktree that
stays with its branch checked out (a `merged` with `worktree` null, a `stop requested: yes` or a `merge` stop), and
why; the worktree of a `finish` stop; the base branch when this step created it; how `<from>` came in when `<behind>`
was above 0, and a sync worktree `run.sh end` kept; the `.worktreeinclude` pull request URL, when **Sharing
`.worktreeinclude`** opened or updated one, with `/annetaan:cleanup <its number>` removing its worktree; the
screenshots that could not be attached, with their paths and the URL of the pull request.

## Rules of the step

- **The issues of a batch run side by side, each in its own worktree, and the main session stays in `<MAIN>`.**
  Every command for an issue names that issue's worktree (`git -C <WT>`, `flow.sh ... <WT>`, `--cwd <WT>`).
- **One at a time, whatever the batch**: `run.sh worktree`, **A redrawn issue**, `run.sh merge` and **Folding the
  handover lines**. Each writes the base branch, the clone's worktrees, `## Order` or the handover comment, which
  every issue of the batch shares.
- **Never merge a pull request that `project.sh` does not report as the issue's `pr`.**
- **The next issue step never uses the work a stopped run left in a worktree `run.sh end` kept, commits included.** The issue is redone in a new worktree.
- **Close an issue only through `run.sh close` or `run.sh merge`, which refuse one that is not due, a project's
  parent, or a comment file that starts with no marker, and close as completed**, or through `issue.sh close` as
  completed after `nothing-left`. A project's parent is closed by the cleanup.
- **Edit an existing sub-issue's body, the edges between existing sub-issues and the parent's `## Order` only in **A redrawn issue**, and a
  sub-issue's title only through `run.sh stop` on a `decision` stop.** The one other write is a stub filed by **Unplanned work** or by `run.sh stop` on a `blocking` stop, with its `--blocking` edge.
