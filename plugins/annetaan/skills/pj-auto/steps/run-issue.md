# A run from an issue

> This file is read by `pj-auto`'s main session in an issue step. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives.

The issue step runs each sub-issue of its batch from this file, one run per issue, side by side. The issue is the design in its goal, its
boundary and its checked decisions. A design session first checks once that its premises hold on the base branch, may
redraw its body, and stays for the whole run. This run has no approval and no questions. The shape
of the issue is in `<plugin>/shared/format.md`, and the shape of its pull request in
`<plugin>/shared/between-skills.md` under **Pull requests**.

Read **Agents** in `workflow/SKILL.md`, **The prompts** in `workflow/SKILL.md`,
**Sending to the design session** in `workflow/SKILL.md`, **Begin** in `workflow/SKILL.md`,
**The run's files** in `workflow/SKILL.md` and **Rules for the whole flow** in `workflow/SKILL.md` before **Begin**
runs.

The issue step has already run its checks (`gh`) on `<WT>`, and its `run.sh start` has added `work-reports/` to the clone's
`.git/info/exclude`.
`<WT>` is the issue's worktree. The main session stays in `<MAIN>` and never enters `<WT>`, because the other issues
of the batch run at the same time. Every command below, and every one this file runs from `workflow/`, names `<WT>`:
a git command runs as `git -C <WT> ...`, such as `git -C <WT> status --porcelain` and
`git -C <WT> log --oneline <START>..HEAD`, `flow.sh` takes `<WT>`, and `agy-agent.sh` takes `--cwd <WT>`. Never
change anything in `<MAIN>`. The user works in it during the run.

## The handover notes

Read the handover comment with the command in `shared/between-skills.md` under "The handover comment". Keep its
lines as the handover notes. With no comment, the notes are empty. Take it every time, never only when the notes are
empty. Every fold writes the notes back to the comment, so reading it again loses nothing and picks up a human's edit.

## What it runs of the shared steps

This run asks nothing. Its ending is **The endings** below, which replaces any report to the user.

- **Design** in `workflow/standalone.md` does not run. **The detail pass** below takes its place.
- It makes no branch. The issue step owns the branch.
- **Begin** in `workflow/SKILL.md` runs right after the issue step made the branch and before **The detail pass**, with
  `<k>` the issue and `<P>` the project pj-auto is on, `<base>` the project's base branch, `$TMP` from
  **The drive** in `SKILL.md`, and `<level>` and `<source>` as **The level** in `SKILL.md` keeps them:

  ```bash
  <plugin>/scripts/flow.sh begin <WT> --entry issue --base <base> --level <level> --source <source> --issue <k> --parent <P> --tmp <$TMP>
  ```

  From here on, `<START>`, `<WORKDIR>`, `<base branch>`, `<branch>`, `<n>` and `<P>` in this file are `start`, `workdir`,
  `base`, `branch`, `issue` and `parent` of `flow.sh status <WT>`. The issue title is the first line of
  `<WORKDIR>/design.md`, and the handover notes are `<WORKDIR>/notes.md`.

  A `stop` with `not-ignored` takes the stop procedure with the reason `work-reports`. Never ask about `.gitignore`
  here.

  Right after `begin`, write the design, with the `..` of `<plugin>` collapsed as **Paths: `$AUTO`**
  in `SKILL.md` says:

  ```bash
  <plugin>/scripts/project.sh <P> --design <n> > <WORKDIR>/design.md
  ```

  A non-zero exit is quoted and takes **The stop procedure** with the reason `user`. Then write the handover notes
  from **The handover notes** to `<WORKDIR>/notes.md` with Write, and nothing when they are empty.
- **The detail pass** and the task loop run as **The detail pass** and **The task loop** below say.
- **The integration review** in `workflow/integration.md` runs after the last task when the plan has two or more
  tasks, with its round cap ending in **The stop procedure** below, then **The finish from an issue**. With one task it
  does not run.
- **The round cap** in `workflow/loop.md`, the user saying stop, and a change to the design itself under **When the
  plan breaks** in `workflow/loop.md` end in **The stop procedure**, with no question to the user.

## The detail pass

`<WORKDIR>/design.md` already holds the issue. The design session reads the code once on the base branch to check
that the issue's premises still hold, writes no second design, and plans one task unless it writes the reason for
more (**Detailing an issue** in `workflow/roles/design.md`).

Create `<WORKDIR>/scratch/design` with `mkdir -p`. Then write the prompt:

```bash
<plugin>/scripts/flow.sh prompt <WT> design
```

The prompt, `<WORKDIR>/prompts/design.md`, names the issue, the parent, where the parents it waits on are listed, the
format of an issue, `project.sh`, the run's files and the scratch directory. Its `Work directory:` and `Scratch:`
lines are the two directories the session may write under. Then read the tree and keep the output:

```bash
git -C <WT> status --porcelain
```

The `Agent` call is the line of `flow.sh prompt`, `annetaan:workflow-design` with the `model` and `effort` its JSON
prints (**The prompts** in `workflow/SKILL.md`). When it cannot start, spawn it again as `<plugin>/shared/level.md`
says, with the same prompt file and the `fallback` `flow.sh prompt` printed.

`runner` of the `level.sh show` JSON that **The level** in `SKILL.md` keeps picks how the design session starts:

- **`claude`**: make the `Agent` call, with its fallback, then run
  `<plugin>/scripts/flow.sh design-session <WT> claude`. Nothing of `agy` runs.
- **`agy`**: run this in place of the `Agent` call, with `run_in_background: true`, and wait for its exit:

  ```bash
  <plugin>/scripts/agy-agent.sh start --cwd <WT> --prompt-file <WORKDIR>/prompts/design.md
  ```

  - `ok`: run `git -C <WT> status --porcelain` again. When it differs from the kept output, take **The stop procedure** with
    the reason `user`, naming the paths. Otherwise run
    `<plugin>/scripts/flow.sh design-session <WT> agy <conversationId>`. `text` is the design session's report.
  - `unavailable` or `error`: print `workflow-design: agy <status>: <reason>`, make the `Agent` call, with its
    fallback, then run `<plugin>/scripts/flow.sh design-session <WT> claude`.
  - A non-zero exit: quote the message and take **The stop procedure** with the reason `user`.

A non-zero exit or a `stop` of `flow.sh design-session` is quoted and takes **The stop procedure** with the reason
`user`. Keep the `designSession` it prints: every later turn to the design session goes through
**Sending to the design session** in `workflow/SKILL.md`.

By what comes back, the design session's report, the `Agent` result or `text` on `agy`:

- **`Unplanned:` lines**: `later` goes to **Unplanned work** in `steps/issue.md` as soon as it arrives. `blocking` is the
  stop `blocking`.
- **`Parent decisions:` that is not `none`**, before anything below: Write them to `$TMP/<k>-parent-decisions.md`,
  read `project.sh <P>`, and append them to the parent with its `parent.updatedAt`
  (`shared/between-skills.md`, **Writing to GitHub**).

  ```bash
  <plugin>/scripts/project.sh <P>
  <plugin>/scripts/issue.sh decisions <P> --since <parent.updatedAt> --body "$TMP/<k>-parent-decisions.md"
  ```

  `ok` goes on with what else came back. A `moved` stop is handled as `shared/between-skills.md` says for
  `decisions`, and a second one takes **The stop procedure** with the reason `user`. A `lint` stop goes back to the
  design session once through **Sending to the design session** in `workflow/SKILL.md`, and a second one takes the
  stop `detail`. `closed` and a non-zero exit take **The stop procedure** with the reason `user`.
- **`Stop: nothing left`**: nothing was committed. Return `nothing-left` with the evidence.
- **`Stop: ask`**: hand `Body:` to **A redrawn issue** in `steps/issue.md`. It comes back as the stop `decision`, or, as
  for any `Body:`, as the stop `user` (a human edited or closed the issue or the parent) or the stop `detail` (the body
  did not pass twice). **A redrawn issue** says when each happens.
- **A `Body:`, an `Order:` or a `Notes:` that is not `unchanged` or `none`**: hand it to **A redrawn issue** in
  `steps/issue.md`. It comes back as go on, as `reordered` (return it), as the stop `detail`, or as the stop `user` (a
  human edited the issue during the pass).
- **Otherwise** go on.

## The design, the plan and the detail

- **The design**, for every prompt of the task loop and the integration review, is `<WORKDIR>/design.md`. Write it again with the same
  `project.sh <P> --design <n>` command as right after `begin` after every pass of **A redrawn issue** in `steps/issue.md`
  that answers go on, so that it holds the issue as it now reads on GitHub.
- **The plan and the detail**: the design session's `<WORKDIR>/plan.md`, one task by default, and
  `<WORKDIR>/detail/task-<k>.md`, what has to hold when the task is done.
- **The commit**: the `commit` prompt of **Commit** in `workflow/loop.md` asks for a subject that follows the
  repository's style and names the task, and for a plan of one task the issue title, the first line of
  `<WORKDIR>/design.md`.

## Reports from the implementation session

- **`Unplanned:` with `later`**: hand it to **Unplanned work** in `steps/issue.md` as soon as it arrives. The task goes on.
- **`Unplanned:` with `blocking`**: take the stop procedure, then hand the report to **When a run returns** in
  `steps/issue.md`.
- **`Diverged:`**: send it to the design session through **Sending to the design session** in `workflow/SKILL.md`,
  and tell the implementation session to wait. The
  answer is a redraw of the plan, a new `Body:` for **A redrawn issue** in `steps/issue.md`, or `Stop: ask`. After a
  redraw, the implementation session goes on, as **When the plan breaks** in `workflow/loop.md` says.
- **Adaptations** the implementation session lists: append each to `<WORKDIR>/adaptations.md`, a Read of it when it
  exists, then Write with the earlier lines kept. The review requests and `log.md` read them there.

## The task loop

The sections of `workflow/loop.md` run as written, **Detail and implement** in `workflow/loop.md` and **Commit** in
`workflow/loop.md` included: from task 2 onward the design session details each task while the task before it is
committed. The implementation session and the review seats live for the run, five rounds a task, one commit. **When the plan
breaks** in `workflow/loop.md` and a `Diverged:` report go to the design session through
**Sending to the design session** in `workflow/SKILL.md`. A new `Body:`
and a `Stop: ask` from it both go through **A redrawn issue** in `steps/issue.md`, and a `Stop: ask` comes back as the stop
`decision`, `user` or `detail`, as in **The detail pass**. Existing
decisions stay byte for byte in every redraw. `flow.sh prompt` reads the issue from `run.json`, so the prompts carry
the issue's lines on their own: the implementation session follows **Work outside the task**, each seat is told that
the issue's checked decisions bind, and every review request names `<WORKDIR>/adaptations.md`.

Keep the handover lines from **Commit** in `workflow/loop.md` for **When a run returns**.

## The finish from an issue

1. **The work report.** Read `workflow/finish.md` and run **The work report** there. Its `report` prompt also asks for
   the adaptations in `<WORKDIR>/adaptations.md` and what the detail pass redrew in the issue.
2. **`changes.diff`, then `flow.sh record`**, as written in `workflow/finish.md`. It writes the head of
   `shared/between-skills.md` **Pull requests** from the `--issue` and `--parent` that `begin` got.
3. **Push, then open the pull request.**

   ```bash
   git -C <WT> push -u origin <branch>
   ```

   ```bash
   gh pr create --draft --base <base branch> --head <branch> --title "<issue title>" --body-file <WORKDIR>/log.md
   ```

   The `--attach` rules apply as in **The pull request** in `workflow/finish.md`. With screenshots, the `gh pr create`
   line above takes the `--attach` flags and keeps `--draft --base <base branch> --head <branch>`. `--attach` wants
   the relative paths the report uses, so only then run `cd <WORKDIR>` before it, with `--body-file log.md`, and
   `cd <MAIN>` right after it. A screenshot still missing after
   the reattach goes into what you hand back, with its path. Nothing waits on the user.
4. **The decisions.** Run **The decisions** in `workflow/finish.md` with `<m>`.
5. Return `finished`.

## The stop procedure

It runs on the round cap, an `Unplanned:` with `blocking`, a `Stop: ask` or a redraw that did not pass
(**The detail pass**, **The task loop**), a change to the design itself that **When the plan breaks** in
`workflow/loop.md` hands to this file (the stop `decision`), a human edit that **A redrawn issue** in `steps/issue.md`
found or a non-zero exit of `project.sh --design` (the stop `user`), a failed `agy` turn of the design session (a
non-zero exit of `agy-agent.sh start`, a failed `resume` that **Sending to the design session** in `workflow/SKILL.md`
sends here, a `stop` or non-zero exit of `flow.sh design-session`) or a working tree the design session changed (both
the stop `user`), `begin` stopping with `not-ignored`, or the user saying stop. The reasons it hands back are `round cap`, `blocking`, `decision`, `detail`, `work-reports`, `user` and
`finish`.

The case is decided by whether every task of the plan is committed and the integration review, when it runs, has
approved. Look for the commits in `git -C <WT> log --oneline <START>..HEAD`.

- **Every task is committed, and the integration review approved or did not run.** The stop came during **The finish from an issue**, and the
  working tree is clean. Run steps 1 to 4 of **The finish from an issue** to the end: the report, the push, the draft
  pull request and the decisions. Then return `finished`, with `stop requested: yes` when the user said stop.
- **Anything less.** Leave the working tree as it is. Push nothing. Send nothing more to the sessions in flight. Return
  `stopped`. The issue step ends the worktree with `run.sh end`, which removes it when nothing changed
  since `<START>` and otherwise keeps it, its commits on a detached HEAD, for `/annetaan:cleanup`. The next issue step
  redoes the issue in a new worktree. The seats' worktrees stay beside `<WT>` until it is removed.
- **A step of the finish fails before the pull request exists**, a step of **The finish from an issue**. Return `stopped` with the reason `finish`, the step
  that failed, its error message, and the path of `log.md` when step 1 wrote it. A `stop` from `flow.sh record` in
  step 2 is such a failure, with step 2 named and its `message` as the error.

## The endings

To return `finished`, `stopped`, `nothing-left` or `reordered` is to go to **When a run returns** in `steps/issue.md` with
that case. What each case carries is listed there alone.
