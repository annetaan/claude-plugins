# Express mode

> This file is read by the main session of a run from an issue invoked with `mode=express` in its args, as `/annetaan:ex-workflow` invokes it, and again after a context summary while `express` of `flow.sh status <WT>` is true. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The `mode=express` token sets the mode of this run only, and it is not part of the request, as `level=<level>` is not: **The issue** in `from-issue.md` leaves it out. An express run asks the user only a question that cannot be taken back, and takes the recommended answer of every other. **The opt-in** comes before every step, and each later section replaces the step of the same name in `from-issue.md` or `worktree.md`. Every other step runs as written: a feasibility of "no" or "conditional", a change to the design itself, a redraw of the remaining tasks, the design review and the resume check-in question stay as they are.

## The opt-in

Before **The start check** in `worktree.md`, run `<plugin>/scripts/settings.sh show <MAIN> [<level>]` once. When it exits non-zero, quote the message and stop. When `express` of its JSON is `false`, say `express mode is off in this repository: it needs express: true and decisions: issue or pr; /annetaan:settings sets both` and stop. No worktree, no `.worktreeinclude` line and no `run.json` exists yet, so nothing is removed and nothing goes to `IMPOSSIBLE.md`. Otherwise go on with step 1 of `from-issue.md`, and **The settings** in `SKILL.md` runs as written.

## The issue

Add `--express` to the `issue.sh take` command of **The issue** in `from-issue.md`. It prints `driven` true when a drive started this run.

## Begin

Add `--express` to the `flow.sh begin` command of step 4 of `from-issue.md`. `flow.sh status <WT>` prints `express: true` from then on.

## The base

This replaces steps 1 and 2 of **The worktree** in `worktree.md`. The base is always `defaultBranch`, even when the request names another branch, and the base question is never asked. A null `defaultBranch` stops the flow, even when the request names a branch.

## Files `.worktreeinclude` does not name

Ask no question. Each path in `unlisted` takes the option the question would mark `(Recommended)`: `--copy <path>` for a file the build, the tests or a tool of the repository reads, `--never <path>` for one nothing reads. Record them with the same `include.sh remember` call, and print the `copied <paths>` and `never copied <paths>` lines. **Sharing `.worktreeinclude`** runs as written, and its pull request stays the user's to merge.

## The open questions and the start message

The design session writes `Answered: <option> (by model)` under each open question that can be taken back, and `Cannot be taken back: <what>` under each that cannot. Ask only the questions with no `Answered:` line, as `from-issue.md` says, once they are posted (**A question to the user** in `SKILL.md`). A question with neither line goes back to the design session, as a question with no `Only you know:` line does.

The start message also lists each answer the run took, as `<question>: <option> (by model)`, and says that each one becomes a `decision` issue linked from the pull request, or with `decisions` `pr` an entry of the pull request body's `## Run decisions`.

## The round cap

At the cap of a scope `task-<k>`, or when no seat reports again in it, in any round, the run asks nothing, and the cap ends the plan at that task: the tasks after it do not run.

1. Write `<WORKDIR>/not-approved.md`: one line `- <id>: <title>` per finding in `open` of `flow.sh status <WT>`, its title from the round file that raised it, or `- No seat reported in round <r>.` when no seat reported, then one line `- Not started: task <j>, <name>` per task of `<WORKDIR>/plan.md` after task `<k>`, and nothing else. Post it: `<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/not-approved.md`.
2. Run `<plugin>/scripts/flow.sh prompt <WT> commit task-<k>` and go to **Commit** in `loop.md` with it, asking for no detail. The commit prompt now says that the task did not pass review. `next` of `flow.sh status <WT>` goes to the finish once that commit is in.
3. **Bringing the base in**, **The work report**, **The pull request** and **The decisions** run as for an approved change. `gh pr create` gets `--draft`, and the work report opens with `## Not approved`.

`ex-workflow` merges no draft. At the cap of scope `merge` the run stops as `from-issue.md` says: a half merge cannot be committed.

## Recording a stop

Ask no "What was missing?" question. Run `flow.sh impossible` with no `--missing`. Write `reason` and `check` of the `entry` it printed to `<WORKDIR>/stopped.md`, reworded where `check` holds a local path or the name of a non-public repository. Post it before the run ends: `<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/stopped.md`.
