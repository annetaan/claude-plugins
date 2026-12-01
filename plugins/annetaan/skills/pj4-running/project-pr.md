# The project's pull request

> This file is read by the main session that loaded the pj4-running skill. The paths it uses are the ones **Paths: `$RUNNING`** in SKILL.md gives.

The project's pull request takes the whole project from `<base>` into `<from>`. pj4-running opens it, and never
merges it. Merging it is the user's job.

Before it opens it, pj4-running merges `origin/<from>` into `<base>`, so that the pull request shows the project as it
lands on `<from>` today, and a conflict with what `<from>` gained since `<base>` was last brought up to date is settled
here, under review, instead of in the user's merge. Three steps run in the sync worktree or from `<MAIN>`:
**The declared checks** and **Opening it** below, after **Bringing `<from>` in** in `run-sync.md`.

Take **Bringing `<from>` in** in `run-sync.md` first. On `in <sha>`, go to **The declared checks** with `<sha>`. On
`out`, go to step 2 of **The end of the run** in `SKILL.md`.

## The declared checks

Enter the sync worktree, with `EnterWorktree(path: "<worktree>")` or `cd "<worktree>"`. Read the handover comment with
the command in `pj1-plan/between-skills.md` under "The handover comment", and run each preparation step its notes name,
such as installing the dependencies or `git submodule update --init`, one command per Bash call. The sync worktree
holds only the files `.worktreeinclude` names, so a check may need them.

Read `project.sh <P>`. For each distinct `check` in `parent.breakage`, run it in the sync worktree, one command per Bash
call, and keep `ran:` and `saw:` (`pj1-plan/format.md`, **Declared breakage**). A preparation step that failed makes
every check `not run: <step> failed: <message>`.

Then leave the sync worktree with `ExitWorktree(action: "keep")` (`cd "<MAIN>"` where that tool is missing), and end
it as **Ending the sync worktree** in `run-sync.md` says, with the `<sha>` of `in`.

- **Every check passes**: go on to the pull request.
- **A check fails**: file a stub as **Unplanned work** in SKILL.md says, worded "found while verifying project #<P>:
  `<check>` fails", after the `end`. Open no pull request and go to step 2 of **The end of the run** in `SKILL.md`. The next step is
  `/annetaan:pj3-doctor`.
- **A check cannot be run here** (a missing service, a command the run may not start): keep it as
  `not run: <why>` and go on.

## Opening it

Write `$TMP/<P>-pr.md`. Its first line is `Part of #<P>`. Below it, in the repository's language, it says that the
pull request brings project `#<P>` into `<from>`, lists each sub-issue closed as completed as `#<k> <title>` with its
pull request `#<m>` from `project.sh <P>`, or "no pull request, it already held" for one closed after `nothing-left`, names the stubs and the issues closed as not planned, lists each declared check with the issue that left it, its `closedBy` and its `ran:` and `saw:`, and lists the `not run:` ones under a heading of their own, and says that the
parent closes as completed when the user runs `/annetaan:cleanup <P>` after merging, or closes it by hand.

```bash
$RUNNING/scripts/run.sh pr <P> --body "$TMP/<P>-pr.md"
```

`run.sh pr` opens it with the parent's title, from `<base>`, which is on origin already, so nothing is pushed. Act by
`status`.

- **`opened`**: keep `url` for the report.
- **`exists`**: an open pull request from `<base>` into `<from>` is there already, from an earlier run or from the
  user. Nothing was written. Keep `url`.
- **`stop`** with `roadmap-task`: the roadmap task is due, and nothing was opened. Quote `message`. The next step is
  `/annetaan:pj3-doctor <P>`.
- **`stop`** with `base-gone`: the base branch is gone from origin, so nothing can be opened. Say so.
- **`stop`** with `create-failed`: quote `message`. A base branch with no commits beyond `<from>`, for example when
  every sub-issue was closed as not planned, has nothing to bring in.
- **`stop`** with `merged` or `not-due`: the project changed under the run. Quote `message`.
- **`stop`** with `behind` or `fetch-failed`: `<from>` moved after **Bringing `<from>` in** in `run-sync.md`, or origin
  could not be read. Quote `message`. The next run brings `<from>` in again.
