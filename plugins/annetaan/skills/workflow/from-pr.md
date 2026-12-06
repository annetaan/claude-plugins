# From a pull request

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The user asks to resolve the conflicts of a pull request that is already open, often one this skill or pj-auto
opened, long after the run that opened it. The request covers the whole of it: **ask no approval**. A new worktree
takes the branch, the repository's merge command settles the conflicts or the merge task resolves them under
review, the merge is pushed to the branch, and the worktree is cleaned up.

## What it runs of the shared steps

It asks nothing beyond the questions below.

- It makes no branch. The branch is `<head>`.
- **Begin** in `SKILL.md` runs at the end of **The worktree** below. On a `stop` with `not-ignored`, stop and report, because **The worktree** step 3 in `worktree.md` should have settled it.
- The loop runs as **The merge task** in `merge-task.md` says. **The push** and **Cleaning up and the report** below are its ending. No other part of the finish runs, and the report below replaces any other report to the user.

## Which pull request

Read `worktree.md`, and run `worktree.sh start` as **The start check** there says. Then take the number the request names, as `#12` or a URL.
When it names none and the conversation is about one pull request, take that one. Otherwise:

```bash
<plugin>/scripts/worktree.sh pr
```

`pick` lists in `candidates` the open pull requests of the user that GitHub reports as conflicting. One: take it.
Several: ask one `AskUserQuestion` with each as `#<number> <title>`, at most four, the newest first. None: ask for
the number, saying that GitHub reports none of the user's open pull requests as conflicting.

```bash
<plugin>/scripts/worktree.sh pr <number>
```

- **`ok`**: keep `pr.head` as `<head>`, `pr.base` as `<base>`, and the number as `<n>`.
  - **`pr.project` is set**: this is project #`pr.project`'s pull request, from its base branch, which only
    pj-auto pushes to. Say so in one line, then load `Skill(skill: "annetaan:pj-auto", args: "<pr.project>")`,
    with the `level=` token of this run's args added after the number when they carry one, and follow it. The
    user's request covers the drive, so it asks nothing. Every sub-issue of the project is closed, so `--next` reads
    `project-pr` / `conflict` on that project, and the project-pr step brings `<base>` in under review and finds the
    pull request there.
- **`stop`** with `not-open`, `fork` or `unknown`: quote `message` and stop. Nothing was changed.

## The worktree

Run steps 3 to 5 of **The worktree** in `worktree.md` with `<head>` in place of the base: `worktree.sh create <head> --kind run` puts the new
worktree on the tip of `origin/<head>`, detached, so a worktree that already has `<head>` checked out, such as the
one the run that opened the pull request left, is not in the way. A stop there ends this entry, as it would a
standalone run. Then run **The level** in `SKILL.md`, and when `level.sh show` exits non-zero, quote the message and leave
the worktree as **Ending with nothing changed** in `worktree.md` says. Then run **Begin** in `SKILL.md`, with `<level>` and `<source>`
from the JSON **The level** read, before **The merge**, so that `start` is the pull request's head:

```bash
<plugin>/scripts/flow.sh begin <WT> --entry pr --base <base> --pr <n> --head <head> --level <level> --source <source>
```

## The merge

```bash
<plugin>/scripts/worktree.sh sync <name> <base>
```

- **`current`** or **`clean`**: `<head>` does not conflict with `origin/<base>`, so nothing is resolved. Say so, and
  that GitHub may take a moment to see it. Clean up as below.
- **`merged`**: the repository's `.claude/annetaan-merge.sh` settled every conflict, in the files `settled` names,
  and the merge commit `sha` passed the repository's commit hooks. No merge task runs. Go to **The push**.
- **`conflict`**: print `<base> conflicts with <head> in <k> file(s)`. Read `merge-task.md` and run
  **The merge task** with `<incoming>` as `origin/<base>`, `<into>` as `<head>`, `<M>` as `start`, and as `<intent>`:
  "the change pull request #<n> makes, as `gh pr view <n> --json title,body` prints it", and, when its body begins
  `Implements #<i>`, "and the `## Design` of issue #<i>, read with `gh issue view <i> --json body`". The sessions read
  them.
- **`stop`**: quote `message`, and leave the worktree as **Ending with nothing changed** in `worktree.md` says.

## The push

On `merged` from `sync`, or `finished` from the merge task, with `<head>` as `head` of `flow.sh status <WT>`:

```bash
git push origin HEAD:refs/heads/<head>
```

A plain push goes through only as a fast-forward, so it never rewrites the branch. When git refuses it because
`<head>` moved on origin, say so: someone pushed to it during the run. Leave `<WT>` with its merge commit, say that
`/annetaan:cleanup`, picking `<name>`, removes it, and stop. The merge commit on the detached HEAD is on no ref of
origin, so the cleanup counts it as `commits` in `loses` and asks before it removes it. Ask the user whether to run the merge again on the new tip.

## Cleaning up and the report

After a push, or when nothing needed resolving, leave the worktree (`ExitWorktree(action: "keep")`, or `cd <MAIN>`)
and remove it.

```bash
<plugin>/scripts/cleanup.sh run <name>
```

The worktree holds a detached HEAD whose commit is on origin, so nothing is lost: the work reports move into
`<MAIN>/work-reports/`, the worktree is removed, and the old reports in `<MAIN>/work-reports/` are
deleted. On `stopped` from the merge task, leave `<WT>` as it is instead,
and say that `/annetaan:cleanup`, picking `<name>`, removes it.

Tell the user: the pull request URL, the files resolved and how each was settled, in a line each, or after `merged`
the files `settled` names and that `.claude/annetaan-merge.sh` settled them, the merge commit, what the review rounds
changed, the `later` reports, the work reports the cleanup deleted from `<MAIN>/work-reports/` (`oldReports.deleted`) when there are any, and where the review files now are. For a pull request
pj-auto opened for a sub-issue, add that the next `/annetaan:pj-auto` merges it.
