# The issues

> This file is read by the main session that loaded the pj4-running skill. The paths it uses are the ones **Paths: `$RUNNING`** in SKILL.md gives.

## The order

1. Read the project.

   ```bash
   $RUNNING/../pj1-plan/scripts/project.sh <P>
   $RUNNING/../pj1-plan/scripts/project.sh <P> --order
   ```

   Read `project.sh`'s output whole, as `pj1-plan/between-skills.md` says under **Commands**.

   **When `--order` fails on a cycle**, within the project or between projects, show the user the cycle it names
   and stop.
2. **The run order is `parent.runOrder`**, as `pj1-plan/state.md` **When an issue is workable** defines it: the
   issues with a merged pull request first, then the workable issues of `parent.order` up to the first that is not.
   Nothing after that issue is taken, even when it is workable, because the order is the user's
   (`pj1-plan/format.md`, **The run order**).
   - **`parent.order` is empty, or `parent.orderCheck.ok` is false**: the run order is the merged-pull-request issues
     alone. Show what `orderCheck` names, and give the next step, `/annetaan:pj3-doctor`. With no such issue the run
     order is empty and **The order** ends here (step 4).
3. List `parent.stopAt` with its `why`, and `parent.waiting` as **waiting**. List the issues in
   `orderCheck.missing` too, as not in the order.
4. **An empty run order** ends the skill here. Report `parent.stopAt` and its `why`, or what `orderCheck` names when
   `stopAt` is null, and the next step, `/annetaan:pj3-doctor`. An issue with a merged pull request makes the run order
   non-empty.
5. Run `git branch -a` once. Pick a branch pattern in the repository's own naming that holds the issue number, such
   as `feat/<n>-<slug>`. **Approval** shows it.

## Approval

Show the user:

- the project, `#<P> <title>`
- the run order, one line each as `#<k> <title>`, with "(PR #<m> open, merges now)" where `pr.state` is `OPEN` and
  "(merged as PR #<m>, closes now)" where it is `MERGED`
- the waiting list, `parent.waiting`
- the base branch, with "created now from `<from>` at `<sha>`" when this run created it, the branch pattern and the
  merge method, `rules.mergeMethod`
- that each issue runs in a worktree of its own under `<MAIN>/.claude/worktrees/`, made from the tip of
  `origin/<base>`, and that `<MAIN>` is not touched, except for the lines the answers added to `.worktreeinclude`, so
  the user can keep working there. A change to that file goes to the default branch as a pull request of its own,
  except in an unattended run
- that `#<P>` is assigned to `<assignee.login>` from `start` (now, when `assignee.added` is true), and that the
  assignment stays for the life of the project
- that each worktree holds the ignored files `.worktreeinclude` names, copied by `run.sh worktree` and by the Copy
  answers, and that the first worker prepares the rest the tests need, such as dependencies, and records the steps
  in the handover notes
- how each issue runs: a branch, `run-issue.md`, where a design session details the issue against the code
  on the base branch and may redraw its body and the order of the issues left, then one or more reviewed commits (with
  the review files in its work report) and an integration review when there is more than one, a draft pull request into
  the base branch, then a merge by pj4-running, which then closes the issue. GitHub does not close it on a merge into a
  branch other than the default branch.
- only when `<behind>` is above 0: that `<from>` holds `<behind>` commit(s) the base branch lacks, and that before the
  first issue the run merges `<from>` into the base branch and pushes the merge there, with `run-sync.md`, with
  workflow's merge task resolving any conflict under review, so that every issue starts from a base that holds `<from>`
- that once every sub-issue is closed, the run merges `<from>` into the base branch and pushes the merge there, with
  `run-sync.md`, with workflow's merge task, resolving any conflict under review, then opens the project's pull request from the base
  branch into `<from>`, that merging it is the user's job, and that once the user merges it, `/annetaan:cleanup <P>`
  closes `#<P>`
- that the run stops on a blocker, a decision only the user can make (the run adds it to the issue), a detail pass
  that cannot draw a body that passes the checks, the round cap, a merge or a push that does not go through, or the
  user saying stop

```
AskUserQuestion: Start the run?
  - Start the run
  - Do not start
```

An unattended run skips this question, prints the same summary, and starts.

The approval covers this run only (`pj1-plan/between-skills.md`, **Principle**).

## Before the first issue

With `<behind>` 0, nothing happens here: go to **The issues**.

Otherwise take **Bringing `<from>` in** in `run-sync.md`. It asks nothing: **Approval** covered it, and an unattended
run printed it in the summary.

- **`in <sha>`**: end the sync worktree as **Ending the sync worktree** in `run-sync.md` says, with `--since <sha>`.
  `removed` is the usual outcome. `kept` is reported, and the run goes on. Then go to **The issues**, whose
  `run.sh worktree` fetches `<base>` and cuts each issue's branch from it.
- **`out`**: go to **The end of the run** in `SKILL.md`.

## The issues

Nothing runs in parallel. For each issue `<k>` in the run order:

1. **Re-read the project** with `project.sh <P>`.
   - The issue is closed: skip it.
   - The issue's `workable` is false and its `pr` is not merged, as when a human took `ready` off or a stub was filed
     during this run: the run stops here.
     Tell the user the reason, put no label on the issue, give `/annetaan:pj3-doctor` as the next step, and go to
     **The end of the run** in `SKILL.md`.
2. **Take the path `pr` gives.**
   - **`pr.state` is `MERGED`** as `#<m>`: close the issue. Write `$TMP/<k>-closed.md`. It starts with
     `**[pj4-running]**`, says PR #<m> merged into `<base>`, and says pj4-running closed the issue because GitHub does
     not close an issue on a merge into a branch other than the default branch. Then close the issue.

     ```bash
     $RUNNING/scripts/run.sh close <P> <k> --comment "$TMP/<k>-closed.md"
     ```

     Print `#<k> done (<i>/<N>): PR #<m> merged earlier, issue closed` and take the next issue. No `run-issue.md` and
     no handover rewrite.
   - **`pr.state` is `OPEN`** as `#<m>`: its commits passed review, and only the merge is left. Go to **When
     a run returns**, as `finished` with `<m>` and no handover lines. No `run-issue.md` and no handover rewrite. Its
     `decisions` are the decision issues the run that opened `#<m>` filed, read back from GitHub by their label and
     their `Pull request: #<m>` line:

     ```bash
     gh issue list --label decision --state all --limit 1000 --json url,body --jq '.[] | select(.body | contains("Pull request: #<m>\n")) | .url'
     ```

     No line printed means none were filed.
   - **`pr` is null**: make the issue's worktree, with a fresh branch from the tip of `origin/<base>`, then run
     `run-issue.md`.

     ```bash
     $RUNNING/scripts/run.sh worktree <P> <k> <branch>
     ```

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
       - `unlisted` not empty: take **Files `.worktreeinclude` does not name** in `workflow/worktree.md`, with
         `$RUNNING/../workflow` in place of `$FLOW`. An unattended run does not ask: it prints
         `not in .worktreeinclude, not copied: <paths>` and goes on.

       Then take **Sharing `.worktreeinclude`** in `workflow/worktree.md`, which runs `include.sh share`, with
       `$RUNNING/../workflow` in place of `$FLOW` and `<default>` as `defaultBranch`. An unattended run skips it.

       The worktree has the ignored files `<MAIN>/.worktreeinclude` names, copied by `run.sh worktree` and by the
       Copy answers, and none of the others, such as installed dependencies. The first worker prepares what the
       tests still need and leaves the steps in the handover notes, so later issues find them there. The submodules
       are not initialized either. When the build or the tests need one, the first worker runs
       `git submodule update --init` in the worktree and leaves that in the handover notes too.

       Then enter it.

       ```
       EnterWorktree(path: "<worktree>")
       ```

       Where that tool is not available, `cd "<worktree>"`. A Bash `cd` moves this session only. workflow tells its
       sub-sessions to enter the worktree themselves, because their directory resets on every bash call. Go to
       step 3.
     - **`stop`** with `left`: stop the run. `<branch>` holds `commits` commits that `origin/<base>` lacks, and
       no worktree has it checked out. A `finish` stop in an earlier run leaves exactly this: its reviewed commits
       on `<branch>`, and its worktree on a detached HEAD at the same commit, which `worktree` names, or null when
       no `pj-<P>-<k>-*` worktree has that HEAD. Name `<branch>`, the number in `commits` and `worktree`, and say that
       `git -C <MAIN> log origin/<base>..<branch>` shows them. When `worktree` is not null, the `log.md` of its work
       report has its `Implements #<k>` head only once `record` has run, which a finish that stopped early did not
       do, so run `status` first:

       ```bash
       $RUNNING/../workflow/scripts/flow.sh status <worktree>
       ```

       When it prints `ok`, run `record`, which leaves a head already there as it is:

       ```bash
       $RUNNING/../workflow/scripts/flow.sh record <worktree>
       ```

       The user picks one of two ways out.
       - **Push it**: `git -C <MAIN> push -u origin <branch>`, and open a draft pull request from it into
         `<base>` with `<workdir>/log.md` as its body (`workdir` from `status`). The next run merges it. When
         `status` or `record` printed `stop` or exited non-zero, quote the `message` (stderr on a non-zero exit):
         the work report has no `log.md` to use, and this way out is closed.
       - **Free the branch**: `git -C <MAIN> branch -D <branch>`. The commits stay on the worktree's detached HEAD until `/annetaan:cleanup <P>`, and the next run redoes the
         issue in a new worktree.

       With `worktree` null there is no work report: the push opens its pull request with a body that says it
       implements `#<k>`, and the delete loses the commits.
     - **`stop`** with `checked-out`: stop the run, and name the worktree in `worktree` that has `<branch>` checked
       out. It is a worktree outside the issue's own, such as `<MAIN>`, or ending one of the issue's own failed, and
       `ended.errors` says why.
     - **`stop`** with `fetch-failed`: quote `message` and stop the run.
3. **Run `run-issue.md`.** Read it and follow it.

### A redrawn issue

`run-issue.md` comes here with the design session's `Body:`, `Order:` and `Notes:`, and with
`Stop: ask` when its `Body:` carries a new decision. `<a>` and `<b>` below are issue numbers of open sub-issues of
`#<P>`.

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
2. **Write the issue** in one call (`pj1-plan/between-skills.md`, **Writing to GitHub**). Add
   `--edges "$TMP/<k>-edges.txt"` when there is an `Order:` line, and `--ask` under `Stop: ask`, which carries no
   `Order:` line.

   ```bash
   $RUNNING/../pj1-plan/scripts/issue.sh redraw <P> <k> --since <updatedAt> --body "$TMP/<k>-redrawn.md"
   ```

   The call lints the body, stops `moved` on a human's edit before it compares anything, and keeps `## Goal` and every
   existing decision, boxes as ticked, byte for byte, with exactly one open decision appended under `--ask`. A user
   ticking boxes and `pr-humans` both rely on that. Then it writes the body, the edges and `## Order`, and runs
   `project.sh <P> --check <k>`.
3. **Act on what it prints.**
   - `ok` under `Stop: ask`: take the stop `decision` in **When a run returns**. No notes.
   - `ok` otherwise: post the notes (step 4), print `#<k> redrawn`, and answer `reordered` when `reordered` is true,
     go on otherwise.
   - `moved` or `closed`: a human edited or closed the issue or the parent during the pass, and nothing was written.
     Take the stop `user` in **When a run returns**, saying so.
   - `check` under `Stop: ask`: take the stop `decision` too. The body with its new decision is already on GitHub, a
     second call would read that decision as an existing one and stop `kept`, and pj3-doctor's `--check` after the
     tick reports the failure.
   - `lint`, `kept`, `cycle` or `check`, and a non-zero exit: send the JSON, or the stderr quoted, back to the design
     session once with `SendMessage`. After `cycle` say the body is written and the edges are not. After `check` say
     the body and the edges are written, so the `Order:` it returns holds only further changes. It returns a new
     `Body:` and `Order:`, and the section runs again from step 1. A second refusal or non-zero exit takes the stop
     `detail`.
4. **Post the notes**, only after `ok` or on a pass with only `Notes:`, and never under `Stop: ask`. Write one
   comment per `Notes:` line to a file under `$TMP` and post it on `#<m>`. Write one on `#<k>` with the change lines of
   `Body:` and the `Order:` lines, when there are any. Every comment starts with `**[pj4-running]**`.

   ```bash
   $RUNNING/../pj1-plan/scripts/issue.sh comment <m> --body "$TMP/<k>-note-<m>.md"
   ```

### When a run returns

`run-issue.md` ends here, through **The endings** in `run-issue.md`, with `finished`, `stopped`, `nothing-left` or `reordered`.

**`finished`** carries the pull request `<m>`, the SHA of the last commit, the handover lines, the paths of any
screenshots that could not be attached, `decisions`, the decision issues it filed or why none were filed, and
`stop requested` (yes or no).

First leave the issue's worktree, when this session stands in one, because `run.sh merge` removes it.

```
ExitWorktree(action: "keep")
```

Where that tool is not available, `cd "<MAIN>"`.

**With `stop requested: yes`, do not merge.** The user said stop. Fold the handover lines as step 3 says, then go to
**The end of the run** in `SKILL.md`. The pull request stays a draft, and the next run merges it and reads its decision issues back from GitHub
(the `pr.state` is `OPEN` case of **The issues** step 2). The worktree stays with the branch checked out, and that later
`merge` removes it.

1. Write `$TMP/<k>-closed.md` worded as in the `merged` case of **The issues** step 2, naming `#<m>`. The merge into the base
   branch closes nothing, so `run.sh merge` closes the issue with it.
2. Merge the pull request, close `#<k>`, remove the issue's worktree and delete the head branch. The merge waits
   for every check on the pull request to pass, required or not. Run this as a
   background command and wait for it to exit, because waiting on the checks can outlast a foreground command. The
   output goes to files, because the background task's own output file lies outside the run's working directories and
   an unattended run cannot read it. Then read `$TMP/<k>-merge.json` with Read and act on that JSON. On a non-zero exit, read `$TMP/<k>-merge.err` with
   Read, quote it and stop the run, as the `run.sh` rule says.

   ```bash
   $RUNNING/scripts/run.sh merge <P> <k> <m> --comment "$TMP/<k>-closed.md" > "$TMP/<k>-merge.json" 2> "$TMP/<k>-merge.err"
   ```

   - **`stop`** with `review`, `conflict`, `merge-failed` or `not-the-pr`: say so, quote `message`, and go to **The end of the run** in `SKILL.md`.
     After any `merge` stop the worktree stays with the branch checked out, and the next run's `merge` removes it.
   - **`stop`** with `no-checks`, `checks-unreadable`, `checks-failed` or `checks-timeout`: quote `message`. The pull
     request stays a draft, and the next run merges it. After `checks-failed` the next run stops again until the checks
     pass, from a push to the branch or a rerun of the failed jobs (`gh run rerun <id> --failed`). After
     `checks-timeout`, a check named in `message` was still pending when the ceiling passed, which the job timeouts of
     the pull request's workflows set; rerun its workflow (`gh run rerun <id>`), and the next run merges once the checks
     pass. Go to **The end of the run** in `SKILL.md`.
   - **`merged`** with a non-empty `errors`: the merge went through, and a later step failed. Report each `step` with
     its `message`, fold the handover lines as step 3 says, then go to **The end of the run** in `SKILL.md`. When `close` failed, the issue stays
     open with its pull request merged, and the next run closes it. With `step` `worktree` and `worktree` null, the
     issue's worktree held work, or its removal failed, so it stays, with its local branch, for
     `/annetaan:cleanup <P>`.
   - **`merged`**: `worktree` names the issue's worktree it removed, with the work reports it `moved` into
     `<MAIN>/work-reports/`, or is null when no worktree of `#<k>` had the head branch checked out. Go on.
3. **Fold the handover lines into the notes**, as **Folding the handover lines** in SKILL.md says. With no
   handover lines, as on the `OPEN` path of **The issues** step 2, skip this step.
4. Print one progress line: `#<k> done (<i>/<N>): PR #<m> merged, decisions: <the URLs of the decision issues, or why
   none were filed>`. After a context summary, the run comes back as the last bullet of **Rules** in `SKILL.md`
   says, and the run order, the progress and the decision issues of each merged issue from these lines and
   `project.sh <P>`.

Then take the next issue. When the run order is done, go to **The end of the run** in `SKILL.md`.

**`stopped`** carries the reason, `<WORKDIR>` (the absolute path, or none), `<START>`, and the text: the `Unplanned:`
report, the decision `#<k> D<d>`, the failing lint or `--check` JSON, or for `finish` the failed step. A stopped run has
opened no pull request.

Leave the issue's worktree first, when this session stands in one.

```
ExitWorktree(action: "keep")
```

Where that tool is not available, `cd "<MAIN>"`. When the reason is not `finish`, end the worktree before any
comment, with `<name>` from `run.sh worktree` and `<START>`.

```bash
$RUNNING/scripts/run.sh end <P> <name> --since <START>
```

`end` moves the worktree's work reports into `<MAIN>/work-reports/` first. On `finish`, detach the worktree instead,
with `<worktree>` from `run.sh worktree`:

```bash
git -C <worktree> update-ref --no-deref HEAD HEAD
```

The branch keeps the reviewed commits, the worktree keeps them on a detached HEAD, and the next run finds the branch
as `left` in **The issues** step 2. A run killed before this detach leaves the branch checked out, and the next run ends that
worktree and redoes the issue.

Act by what `end` prints.

- **`removed`**: nothing changed since `<START>`. The worktree, its review seats and its branch are gone.
- **`kept`**: keep `name`, `commits` and `changes`. The worktree holds `commits` commits since `<START>` on a detached
  HEAD, `head`, and the uncommitted work `changes` lists (a merge in progress among them). Its branch is deleted, so
  the next run makes it again in a new worktree, and this one stays until `/annetaan:cleanup <P>`. A step in
  `errors` is the detach or the branch delete that failed.
- A non-zero exit: an exception to the `run.sh` rule in **Paths: `$RUNNING`** in SKILL.md, because the stop is already under way.
  Quote the message, and carry on with the reason's steps, so the stub or the notices are still filed.

Then act by the reason, and go to **The end of the run** in `SKILL.md`. Every comment below is written to a file under `$TMP` and starts with
`**[pj4-running]**`. When `end` printed `kept`, each comment of `blocking`, `detail` and `round cap` says: "The work so
far, `<commits>` commit(s)", with "and uncommitted changes" when `changes` is not empty, "stays in the worktree
`.claude/worktrees/<name>` on the machine that ran this. The next run redoes the issue in a new worktree.
`/annetaan:cleanup <P>` removes it once the project is merged." After `removed`, or an `end` that failed, the comment
says nothing about the work. `blocking`, `decision`, `detail` and `round cap` each make one `run.sh stop` call with
their comment file, `$TMP/<k>-stopped.md`, as `--comment`, and `run.sh` refuses a file that does not start with
`**[pj4-running]**`.

- **`blocking`**: write the stub to `$TMP/stub-<j>.md` in the shape of `pj1-plan/format.md` **Stubs**, from the
  `Unplanned:` text. The comment says the run stopped, that `#<k>` is blocked by a stub filed under the parent, and
  why. The call files the stub labelled `blocker`, blocking `#<k>`, then posts the comment.

  ```bash
  $RUNNING/scripts/run.sh stop <P> <k> blocking --comment "$TMP/<k>-stopped.md" --stub "$TMP/stub-<j>.md" --title "<title>"
  ```

  `--next` reads `doctor` / `blocked` on `#<k>`: `#<k>` keeps `ready` and is blocked by the open stub, which carries
  `blocker`.
- **`decision`**: the design session found something only the user can settle, and **A redrawn issue** wrote the body
  with the new decision `D<d>` to GitHub. The comment names `#<k> D<d>`, says what the design session found and that
  the issue is held until it is settled, and says to tick it and run `/annetaan:pj3-doctor`. The call takes `ready`
  off, puts no `blocker` on, because the user comes first, and brings every open sub-issue's title to `wantedTitle`
  (`pj1-plan/between-skills.md`, **Titles**).

  ```bash
  $RUNNING/scripts/run.sh stop <P> <k> decision --comment "$TMP/<k>-stopped.md"
  ```

  `--next` reads `user` / `decisions`, and after the tick `doctor` / `not-ready`.
- **`detail`**: the redrawn body or its edges did not get past the checks twice. The comment holds the failing lint
  or `--check` JSON and says to settle it with `/annetaan:pj3-doctor`. The call puts `blocker` on and takes `ready`
  off.

  ```bash
  $RUNNING/scripts/run.sh stop <P> <k> detail --comment "$TMP/<k>-stopped.md"
  ```

  `--next` reads `doctor` / `blocker`.
- **`round cap`**: the body still holds, and the review did not settle. The comment lists the points left open. The
  call keeps the labels.

  ```bash
  $RUNNING/scripts/run.sh stop <P> <k> round-cap --comment "$TMP/<k>-stopped.md"
  ```
- **`user`**: nothing goes to GitHub.
- **`work-reports`**: report it. It should not happen after `run.sh start` added the paths.
- **`finish`**: report the failed step of **The finish from an issue** in `run-issue.md`, its message, and the path of `log.md` when there is one.
  Say that `<branch>` keeps the reviewed commits, that the worktree keeps them on a detached HEAD, and that the next
  run stops on `left` in **The issues** step 2 with both ways out.

Act by what `run.sh stop` prints.

- **`stopped`**: the writes and the comment are on GitHub. After `blocking`, keep `stub.number` and `stub.url` for
  the report.
- **`stop`** with `no-marker` and no `step`: nothing was written. Write the comment file again, starting with
  `**[pj4-running]**`, and run the call again.
- **`stop`** with a `step`: the writes before `step` are on GitHub, and the comment is not. Report `reason`,
  `message`, `step` and `stub` when it is there, say what was left unwritten, and run nothing again, because a second
  `blocking` call files a second stub. Go to **The end of the run** in `SKILL.md`.
- Any other `stop` falls under the `run.sh` rule in **Paths: `$RUNNING`** in SKILL.md.

**`nothing-left`** carries `<WORKDIR>`, `<START>` and the evidence: the design session found that the code on the base
branch already makes the goal true. Leave the worktree and run the same `end` call, which removes it and the branch
when nothing changed since `<START>`. Write a
comment to `$TMP/<k>-nothing-left.md` that starts with `**[pj4-running]**` and gives the evidence, `ran:` and `saw:`
per acceptance criterion. `issue.sh close` posts it and closes `#<k>` as completed in one call, so it still counts as a
closer in `parent.breakage`.

```bash
$RUNNING/../pj1-plan/scripts/issue.sh close <k> --reason completed --comment "$TMP/<k>-nothing-left.md"
```

Print `#<k> done (<i>/<N>): nothing left, closed` and take the next issue. No handover rewrite.

**`reordered`** carries `<WORKDIR>` and `<START>`: a redraw gave `#<k>` an open blocker, so the issue is set aside.
Leave the worktree, run the same `end` call, print `#<k> set aside`, re-read the project with `project.sh <P>`, take
`parent.runOrder` as the run order, and take the next issue.
