---
name: ex-workflow
description: Runs workflow in express mode, merges its pull request into the default branch once its checks pass, and cleans up. When the pull request conflicts with the base, it resolves the conflict and tries the merge again, up to 3 times. Express mode asks only a question that cannot be taken back, takes the recommended answer of every other and files each such answer as an issue labelled `decision`, or with `decisions: pr` writes it into the pull request body, and opens a draft pull request, merged by nobody, when the review does not approve within its round cap. The repository opts in with `express: true` and `decisions: issue`, the default, or `decisions: pr` in `.claude/annetaan-settings.md`, which /annetaan:settings writes. Use it only when the user names this skill or invokes /annetaan:ex-workflow, because it merges a pull request into the default branch, deletes branches and removes worktrees.
---

# ex-workflow

`ex-workflow` is `workflow` in express mode, followed by the merge and the cleanup a person would otherwise run. It
has no agent and no script of its own, and it asks nothing of its own.

**`<plugin>` below means `${CLAUDE_SKILL_DIR}/../..`**, the plugin's directory. Write it as the real absolute path
with the `..` collapsed whenever you run a command.

**A URL you give the user stands between spaces**, as **Issues in a report** in `<plugin>/shared/between-skills.md`
says.

## Before you start

This skill merges a pull request into the default branch, deletes branches and removes worktrees. **Start it only
when the user names it or invokes `/annetaan:ex-workflow`.** The args are a request, as for `/annetaan:workflow`,
with `level=<level>` among them when the user gives one.

## The steps

1. **Run workflow in express mode.** Load `Skill(skill: "annetaan:workflow", args: "mode=express <the args as given>")`
   and follow it to its **Report to the user** in `<plugin>/skills/workflow/from-issue.md`. Keep the pull request URL, its number `<m>`, the
   worktree `<WT>` and its name `<name>`.
2. **No pull request, or a draft one**: end with workflow's report, and say why nothing was merged: workflow stopped
   before a pull request, or the review did not approve a task and its draft waits for you. Every other stop of
   workflow ends here too. Two ends are no stop, and there is nothing to merge: the run cut its issue into planned
   issues, or closed an issue that was cut because nothing was left (**How it ends** in
   `<plugin>/skills/workflow/cut.md`, **Nothing left** in `<plugin>/skills/workflow/from-issue.md`).
3. **Merge it.** Keep the count of conflict tries, from 0, and the `level=<level>` of the args. Run this with
   `run_in_background`, because waiting on the checks can outlast a foreground command, and wait for it to exit:

   ```bash
   <plugin>/scripts/flow.sh merge <WT> <m>
   ```

   - **`merged`**: go to step 4.
   - **`stop` with `conflict`, with 3 tries made**: quote its message, say that 3 tries still ended in a conflict, that
     the pull request stays open and that `<WT>` stays, and end. `/annetaan:cleanup <m>` removes `<WT>` once the pull
     request is merged or closed.
   - **`stop` with `conflict` otherwise**: add 1 to the count, print `conflict try <k> of 3 on #<m>`, which brings the
     count back after a context summary, and take **A conflict try** below.
   - **Any other `stop`, or a non-zero exit**: quote its message, say that the pull request stays open and that `<WT>`
     stays, and end. `/annetaan:cleanup <m>` removes `<WT>` once the pull request is merged or closed.
4. **`merged`: clean up.**

   ```bash
   <plugin>/scripts/cleanup.sh check "<name>"
   ```

   A `stop`, or an `ok` whose `loses` is not empty, ends here with its message and a pointer to `/annetaan:cleanup`.
   Otherwise:

   ```bash
   <plugin>/scripts/cleanup.sh run "<name>"
   ```

   Never pass `--discard`: after a merge nothing should be lost, and anything `loses` names is yours to judge. A
   `stop` ends with its message and a pointer to `/annetaan:cleanup`.
5. **Report**: the merged pull request URL, the issue URL, closed by the `Closes #<n>` line the pull request carries,
   the URL of each decision issue workflow filed, or with `decisions` `pr` each title the pull request body reports
   under `## Run decisions`, each on a line of its own, and the cleanup in the shape
   **Report to the user** in `<plugin>/skills/cleanup/SKILL.md` gives. When there were conflict tries, also how many,
   and for each the files it resolved and whether `merge-resolver` or the merge task settled them, with what that
   run's own report adds.

## A conflict try

Load `Skill(skill: "annetaan:workflow", args: "resolve the conflicts on #<m>")`, with `level=<level>` added when the
args of this run carried one, and follow `<plugin>/skills/workflow/from-pr.md` through its cleanup. It is a run of its
own, in a worktree of its own, and its report goes into step 5. `<WT>`, `<name>` and `<m>` stay those of step 1.

**It asks nothing here.** A path in `unlisted` is answered as **Files `.worktreeinclude` does not name** in
`<plugin>/skills/workflow/express.md` says, and a refused push ends this run as below, without the question whether to
run the merge again.

- **It pushed the merge commit**: keep which files it resolved and whether `merge-resolver` or the merge task did, and
  run the `flow.sh merge <WT> <m>` of step 3 again. It waits for the checks of the new commit.
- **It ended with no push**: `stopped` from the merge task, a `stop` or a non-zero exit of any of its scripts, a refused
  push, or `current` or `clean`. Say why, that the pull request and `<WT>` stay, and the worktree of the merge when
  that run left one, and end with no further try. `/annetaan:cleanup <m>` removes `<WT>` once the pull request is
  merged or closed.
