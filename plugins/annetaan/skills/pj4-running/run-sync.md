# A sync

> This file is read by pj4-running's main session. The paths it uses are the ones **Paths: `$RUNNING`** in `SKILL.md` gives, where `$FLOW` means `<skills>/workflow`.

pj4-running brings `origin/<from>` into the project's base branch at two points, and both take this file. At the
start of a run, before the first issue, when `start`'s `behind` is above 0 (**Before the first issue** in
`issues.md`), so that every issue starts from a base that holds `<from>`. And once every sub-issue is closed, before
the project's pull request (**The project's pull request** in `project-pr.md`). The caller says what follows.

## Bringing `<from>` in

It hands back one of two outcomes to the section that called it.

- **`in <sha>`**: origin's `<base>` holds `<from>` at `<sha>`, and the sync worktree `<name>` is still there for the
  caller.
- **`out`**: `<from>` did not come in, or the user said stop after the reviewed merge was pushed. The sync worktree
  is ended already, or none was made, and the reason is reported. The caller goes to step 2 of **The end of the run**
  in `SKILL.md`.

From `<MAIN>`:

```bash
$RUNNING/scripts/run.sh sync <P>
```

`sync` fetches `<base>` and `<from>`, makes the sync worktree `pj-<P>-sync-<stamp>` under `<MAIN>/.claude/worktrees/`
on the tip of `origin/<base>`, and merges `origin/<from>` there. `current`, `merged` and `conflict` carry `worktree`,
its path, and `name`. Print `sync worktree <worktree>` once, so that a context summary finds it again, and keep
`name`. Act on `copied`, `notIgnored` and `unlisted` as the `ready` case of **The issues** step 2 in `issues.md` says. Then
act by `status`.

- **`current`**: `<base>` contains `<from>` already. Hand back `in <sha>`, with `sha`.
- **`merged`**: the merge went through with no conflict, and `sync` pushed the merge commit `sha` to `<base>`. Print
  `<from> merged into <base> as <short sha>` and hand back `in <sha>`.
- **`conflict`**: the merge stopped on conflicts in `files`, and stays in progress in the sync worktree, on top of
  `start`. Print `<from> conflicts with <base> in <n> file(s)`, and enter the sync worktree.

  ```
  EnterWorktree(path: "<worktree>")
  ```

  Where that tool is not available, `cd "<worktree>"`. Follow **A conflicted merge** below there. It hands **Unplanned
  work** in `SKILL.md` a `later` report as it does for a task, worded "found while merging `<from>` into `<base>`".
  It comes back here. Leave the sync worktree first, whatever it returns.

  ```
  ExitWorktree(action: "keep")
  ```

  Where that tool is not available, `cd "<MAIN>"`.
  - **`finished`** with the SHA of the merge commit, even with `stop requested: yes`, because the merge is reviewed
    and the next run would redo it otherwise: fold the handover lines as **Folding the handover lines** in SKILL.md says, then
    push it from `<MAIN>`.

    ```bash
    $RUNNING/scripts/run.sh sync <P> --push <name>
    ```

    `merged`: print `<from> merged into <base> as <short sha>`, and hand back `in <sha>`, unless the user said stop:
    then end the sync worktree as **Ending the sync worktree** says, with `--since <sha>`, since the merge is on origin
    now, and hand back `out`. A `stop` is handled as below.
  - **`stopped`**: report the reason and the text of the `Unplanned:` or `Diverged:` report. There is no issue to
    comment on, so nothing goes to GitHub. End the sync worktree as **Ending the sync worktree** says, with
    `--since <start>`, which keeps it when it holds the merge in progress, and say so. The next run redoes the merge in
    a new sync worktree. Hand back `out`.
- **`stop`** with `push-rejected`, `unfinished` or `not-the-merge`: quote `message`. After `push-rejected`, a rule on
  `<base>` refuses a direct push, or `<base>` moved since the fetch. After the other two, the sync worktree is not as
  `sync` expects. End the sync worktree with `--since <start>`, `start` being the one `push-rejected` carries or the
  one `conflict` gave, which keeps it when it holds the merge, and hand back `out`. The next run redoes the merge.
- **`stop`** with `base-gone`, `merged` or `fetch-failed`: no sync worktree was made. Quote `message`, and hand back
  `out`. After `base-gone`, the base branch is gone from origin. After `merged`, the project changed under the run.
  After `fetch-failed`, origin could not be read.

## Ending the sync worktree

From `<MAIN>`, with the `<sha>` the step at hand names:

```bash
$RUNNING/scripts/run.sh end <P> <name> --since <sha>
```

`removed` means it held nothing since `<sha>` and is gone. `kept` means it holds `commits` commits or the uncommitted
`changes`, on a detached HEAD, until `/annetaan:cleanup <P>`: report it. A non-zero exit is quoted, and the step goes
on.

## A conflicted merge

This runs in `<WT>`, the sync worktree `pj-<P>-sync-<stamp>` that `run.sh sync` made, when its merge of
`origin/<from>` into `<base>` stopped on conflicts. The merge is in progress there. It runs **The merge task** in
`workflow/merge-task.md`, and pushes nothing. pj4-running pushes the merge.

Read **Agents** in `workflow/SKILL.md`, **The prompts** in `workflow/SKILL.md`, **Begin** in `workflow/SKILL.md`,
**The run's files** in `workflow/SKILL.md` and **Rules for the whole flow** in `workflow/SKILL.md` before **Begin**
runs.

pj4-running's `run.sh start` has already added `work-reports/` to the clone's `.git/info/exclude`. Every command of
this section runs in `<WT>`.
Never touch `<MAIN>`.

### The handover notes

Read the handover comment with the command in `pj1-plan/between-skills.md` under "The handover comment". Keep its
lines as the handover notes. With no comment, the notes are empty. Take it every time, never only when the notes are
empty. Every fold writes the notes back to the comment, so reading it again loses nothing and picks up a human's edit.

### What it runs of the shared steps

This run asks nothing. Its ending is the end of **The merge task** below, which replaces any report to the user and
any part of the finish.

- It makes no branch.
- **Begin** in `workflow/SKILL.md` runs with `<P>` the project pj4-running is on, `<base>` its base branch, `<from>`
  the branch `run.sh sync` merged, `$TMP` from **Before you start** in `SKILL.md`, and `<level>` and `<source>` as
  **The level** in `SKILL.md` keeps them. An unattended run adds `--unattended`:

  ```bash
  $FLOW/scripts/flow.sh begin <WT> --entry sync --base <base> --level <level> --source <source> --parent <P> --from <from> --tmp <$TMP>
  ```

  `run.sh sync` stopped the merge on the tip of the base branch and printed that tip as `start`, and a merge in
  progress leaves `HEAD` there, so the `start` `begin` prints is that tip. From here on `<START>`, `<WORKDIR>`, `<P>`,
  `<base>` and `<from>` are `start`, `workdir`, `parent`, `base` and `from` of `flow.sh status <WT>`. On a `stop` with
  `not-ignored`, leave the working tree as it is, push nothing, and return `stopped` with the reason `work-reports`.
  Never ask about `.gitignore` here.

  Then write the handover notes from **The handover notes** to `<WORKDIR>/notes.md` with Write, and nothing when they
  are empty.
- The task loop runs as **The merge task** in `workflow/merge-task.md` says, below.

### The merge task

Read `workflow/merge-task.md` and run **The merge task** with `<incoming>` as `origin/<from>`, `<into>` as `<base>`,
`<M>` as `<START>`, and as `<intent>`: "project #<P>'s changes, as its `## Design` describes them, read with
`gh issue view <P> --json body`", and the conflicted files as `run.sh sync` printed them in `files`.
Once **The merge task** has written `<WORKDIR>/merge.md`, the conflicted files are read there. A `later` report goes to **Unplanned work** in `SKILL.md` as it arrives,
worded "found while merging `<from>` into `<base>`". The merge task says that a stop leaves the merge in progress in
`<WT>`. pj4-running ends `<WT>` with `run.sh end`, which keeps it, with the merge in progress, until
`/annetaan:cleanup` removes it. Say plainly that it is local, that the next run never uses it, and that the merge gets
redone in a new sync worktree.

What **The merge task** in `workflow/merge-task.md` hands back goes back to **Bringing `<from>` in** above.
