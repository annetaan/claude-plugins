# From a pull request

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The user asks to resolve the conflicts of a pull request that is already open, often one this skill
opened, long after the run that opened it. The request covers the whole of it: **ask no approval**. A new worktree
takes the branch, the repository's merge-resolver settles the conflicts or the merge task resolves them under
review, the merge is pushed to the branch, and the worktree is cleaned up.

## What it runs of the shared steps

It runs in mode `normal`, asks nothing beyond the questions below, and merges no pull request.

**`auto` in front of such a request changes nothing.** Say at the start that `auto` merges only the pull request of a
run from an issue, and that this run resolves the conflicts and merges nothing. No opt-in is read.

**A conflict try** is this same run in mode `auto`, for the pull request **A conflict try** in `auto.md` hands over, and
in no other case. It reads no opt-in either, because the run it belongs to passed it, and asks nothing. Every end of it,
a stop among them, goes back to **A conflict try** in `auto.md`.

- It makes no branch. The branch is `<head>`.
- **Begin** in `SKILL.md` runs at the end of **The worktree** below. On a `stop` with `not-ignored`, stop and report, because **The worktree** step 3 in `worktree.md` should have settled it.
- The loop runs as **The merge task** in `merge-task.md` says. **The push** and **Cleaning up and the report** below are its ending. No other part of the finish runs, and the report below replaces any other report to the user.

## Which pull request

Read `worktree.md`, and run `start.sh check` as **The start check** there says. Then take the number the request names, as `#12` or a URL.
When it names none and the conversation is about one pull request, take that one. Otherwise:

```bash
$FLOW/scripts/pr.sh lookup
```

`pick` lists in `candidates` the open pull requests of the user that GitHub reports as conflicting. One: take it.
Several: ask one `AskUserQuestion` with each as `#<number> <title>`, at most four, the newest first. None: ask for
the number, saying that GitHub reports none of the user's open pull requests as conflicting.

```bash
$FLOW/scripts/pr.sh lookup <number>
```

- **`ok`**: keep `pr.head` as `<head>`, `pr.base` as `<base>`, and the number as `<n>`.
- **`stop`** with `not-open`, `fork` or `unknown`: quote `message` and stop. Nothing was changed.

## The worktree

Run steps 3 to 5 of **The worktree** in `worktree.md` with `<head>` in place of the base: `worktree.sh create <head> --kind run` puts the new
worktree on the tip of `origin/<head>`, detached, so a worktree that already has `<head>` checked out, such as the
one the run that opened the pull request left, is not in the way. A stop there ends this entry, as it would a
run from an issue. Then run **The settings** in `SKILL.md`, and when `settings.sh show` exits non-zero, quote the message and leave
the worktree as **Ending with nothing changed** in `worktree.md` says. Then run **Begin** in `SKILL.md`, with `<level>` and `<source>`
from the JSON **The settings** read and `<mode>` `auto` in a conflict try and `normal` in any other run, also in a repository with `decisions: ask`, before **The merge**, so that `start` is the pull request's head:

```bash
$FLOW/scripts/flow.sh begin <WT> --entry pr --base <base> --pr <n> --head <head> --level <level> --source <source> --mode <mode>
```

## The merge

```bash
<plugin>/scripts/worktree.sh sync <name> <base>
```

- **`current`** or **`clean`**: `<head>` does not conflict with `origin/<base>`, so nothing is resolved. Say so, and
  that GitHub may take a moment to see it. Clean up as below.
- **`merged`**: the repository's `merge-resolver` settled every conflict, in the files `settled` names,
  and the merge commit `sha` passed the repository's commit hooks. No merge task runs. Go to **The push**.
- **`conflict`**: print `<base> conflicts with <head> in <k> file(s)`. Read `merge-task.md` and run
  **The merge task** with `<incoming>` as `origin/<base>`, `<into>` as `<head>`, `<M>` as `start`, and as `<intent>`:
  "the change pull request #<n> makes, as `gh pr view <n> --json title,body` prints it", and, when its body begins
  `Closes #<i>`, "and issue #<i>, read with `gh issue view <i> --json body,comments`, whose comment that starts with
  `**[workflow]** Design` holds the design". The sessions read them.
- **`stop`**: quote `message`, and leave the worktree as **Ending with nothing changed** in `worktree.md` says.

## The push

On `merged` from `sync`, or `finished` from the merge task, with `<head>` as `head` of `flow.sh status <WT>`:

```bash
git push origin HEAD:refs/heads/<head>
```

A plain push goes through only as a fast-forward, so it never rewrites the branch. When git refuses it because
`<head>` moved on origin, say so: someone pushed to it during the run. Leave `<WT>` with its merge commit, say that
`/annetaan:cleanup`, picking `<name>`, removes it, and stop. The merge commit on the detached HEAD is on no ref of
origin, so the cleanup counts it as `commits` in `loses` and asks before it removes it. A conflict try ends there. Any other run asks the user whether to run the merge again on the new tip.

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

In a conflict try, go back to `auto.md` now, and keep the following for its report. One resumed in a new session, with no
`conflict try` line in the conversation, reports here as any other run, and says that nothing was merged.

Tell the user: the pull request URL, the files resolved and how each was settled, in a line each, or after `merged`
the files `settled` names and that `merge-resolver` settled them, the merge commit, what the review rounds
changed, the `later` reports, the work reports the cleanup deleted from `<MAIN>/work-reports/` (`oldReports.deleted`) when there are any, and where the review files now are.
