# The project's pull request

> This file is read by `pj-auto`'s main session for a `project-pr` step that `project.sh <P> --next` names. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives, and `$TMP` is the one from **The drive** in `SKILL.md`.

The project's pull request takes the whole project from `<base>` into `<from>`. pj-auto opens it, and never
merges it. Merging it is the user's job, or `/annetaan:ex-pj-auto`'s after an express drive.

Before it opens it, pj-auto merges `origin/<from>` into `<base>`, so that the pull request shows the project as it
lands on `<from>` today, and a conflict with what `<from>` gained since `<base>` was last brought up to date is settled
here, under review, instead of in the user's merge. Three steps run in the sync worktree or from `<MAIN>`:
**The declared checks** and **Opening it** below, after **Bringing `<from>` in** in `steps/run-sync.md`.

## The project's pull request

For why `open`, every sub-issue is closed and no pull request from `<base>` into `<from>` is open. For why
`conflict`, the pull request is open and GitHub reads it as `CONFLICTING`, because `<from>` moved after it was opened.
Both run the same way, and on `conflict` `run.sh pr` finds the pull request `exists`.

1. Take **The start** in `steps/issue.md`. `run` ends the step `stop`: a sub-issue is open again, and the project
   changed after `--next`. `done` with `project.merged` true ends the step `done` with nothing written. `done`
   otherwise keeps the values as **The start** says for `run`, and goes on.
2. Take **Bringing `<from>` in** in `steps/run-sync.md`. It asks nothing: the drive's approval, or the request to
   resolve the conflict, covered it. On `in <sha>`, go to **The declared checks** with `<sha>`. On `out`, end the step
   `stop`.

## The declared checks

Enter the sync worktree, with `EnterWorktree(path: "<worktree>")` or `cd "<worktree>"`. Read the handover comment with
the command in **The handover comment** in `shared/between-skills.md`, and run each preparation step its notes name,
such as installing the dependencies or `git submodule update --init`, one command per Bash call. The sync worktree
holds only the files `.worktreeinclude` names, so a check may need them.

Read `project.sh <P>`. For each distinct `check` in `parent.breakage`, run it in the sync worktree, one command per Bash
call, and keep `ran:` and `saw:` (`shared/format.md`, **Declared breakage**). A preparation step that failed makes
every check `not run: <step> failed: <message>`.

Then leave the sync worktree with `ExitWorktree(action: "keep")` (`cd "<MAIN>"` where that tool is missing), and end
it as **Ending the sync worktree** in `steps/run-sync.md` says, with the `<sha>` of `in`.

- **Every check passes**: go on to the pull request.
- **A check fails**: file a stub as **Unplanned work** in `steps/issue.md` says, worded "found while verifying project #<P>:
  `<check>` fails", after the `end`. Open no pull request and end the step `done`: the next `--next` names the
  doctor step for the stub.
- **A check cannot be run here** (a missing service, a command the step may not start): keep it as
  `not run: <why>` and go on.

## Opening it

Write `$TMP/<P>-pr.md`. Its first line is `Part of #<P>`. Below it, in the repository's language, it says that the
pull request brings project `#<P>` into `<from>`, lists each sub-issue closed as completed as `#<k> <title>` with its
pull request `#<m>` from `project.sh <P>`, or "no pull request, it already held" for one closed after `nothing-left`, names the stubs and the issues closed as not planned, lists each declared check with the issue that left it, its `closedBy` and its `ran:` and `saw:`, and lists the `not run:` ones under a heading of their own, lists each entry of
`parent.modelDecisions` that is not `overturned` under a heading of its own as `#<P> D<n> <question>: <option>`, the
decisions a model ticked `(by model)` that the user can still overturn on the parent before merging (a change routes
the next drive to the doctor step), and says that the
parent is closed as completed by `/annetaan:cleanup <P>` after the merge, or by hand. In an express drive it says
instead that `/annetaan:ex-pj-auto` merges the pull request once its checks pass and closes the parent.

```bash
$AUTO/scripts/run.sh pr <P> --body "$TMP/<P>-pr.md"
```

`run.sh pr` opens it with the parent's title, from `<base>`, which is on origin already, so nothing is pushed. Act by
`status`.

- **`opened`**: keep `url` for the report.
- **`exists`**: an open pull request from `<base>` into `<from>` is there already, from an earlier step or from the
  user. Nothing was written. Keep `url`.
- **`stop`** with `roadmap-task`: the roadmap task is due, and nothing was opened. Quote `message`. The next
  `/annetaan:pj-auto <P>` runs the doctor step, which files it.
- **`stop`** with `base-gone`: the base branch is gone from origin, so nothing can be opened. Say so.
- **`stop`** with `create-failed`: quote `message`. A base branch with no commits beyond `<from>`, for example when
  every sub-issue was closed as not planned, has nothing to bring in.
- **`stop`** with `merged` or `not-due`: the project changed under the step. Quote `message`.
- **`stop`** with `behind` or `fetch-failed`: `<from>` moved after **Bringing `<from>` in** in `steps/run-sync.md`, or origin
  could not be read. Quote `message`. The next drive brings `<from>` in again.

## Ending the step

Leave the worktree this session stands in, when it stands in one, with `ExitWorktree(action: "keep")`, or
`cd "<MAIN>"` where that tool is not available. Then print `step <i> ended done` or `step <i> ended stop <one line>`.

The step ends `done` when:

- `run.sh pr` printed `opened`
- `run.sh pr` printed `exists`
- a declared check failed and its stub was filed
- `run.sh pr` stopped with `roadmap-task`
- **The start** printed `done` with `project.merged` true

Every ending not on this list is a stop.

The step's line in the drive's report holds: the project's pull request with its URL, when there is one, and that
merging it is the user's job, or `/annetaan:ex-pj-auto`'s in an express drive; how `<from>` came into `<base>`: already in, merged as `<sha>`, or merged as `<sha>`
after workflow resolved the conflicts in the files it names, or why it did not, with a sync worktree `run.sh end`
kept; the declared checks with `ran:` and `saw:`, and the stub when one was filed; the `.worktreeinclude` pull
request URL, when **Sharing `.worktreeinclude`** opened or updated one.
