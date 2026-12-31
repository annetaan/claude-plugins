# The merge of an auto run

> This file is read by the main session of an auto run from an issue once its finish is over: at step 10 of `from-issue.md`, and at the steps `decisions` and `done` of `recover.md`. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

An auto run merges its own pull request and cleans up, as the user asked with `auto` in front of the request. It asks
nothing here.

`<m>` is `pullRequest.number` of `flow.sh status <WT>`, or, while that is null, the number the finish kept, and `<name>`
the last path part of `<WT>`. Every end below is one **Report to the user** in `from-issue.md`, given once, with what the
end adds.

## The steps

1. **A draft merges nothing.** When `files.notApproved` of `flow.sh status <WT>` is set, the review did not approve a
   task, and the draft waits for the user: end, and say so. A run with no pull request never comes here, and merges
   nothing either: one that stopped before it, cut its issue (**How it ends** in `cut.md`) or closed it because nothing
   was left (**Nothing left** in `from-issue.md`).
2. **Leave the worktree**, so that a conflict try can enter one of its own: `ExitWorktree(action: "keep")`, or
   `cd <MAIN>` where that tool is not available.
3. **Merge it.** Run this with `run_in_background`, because waiting on the checks can outlast a foreground command, and
   wait for it to exit:

   ```bash
   $FLOW/scripts/flow.sh merge <WT> <m>
   ```

   - **`ok`**: go to step 4.
   - **`stop` with `conflict`**, with fewer than 3 conflict tries made: take **A conflict try** below.
   - **`stop` with `conflict`, with 3 tries made**: end. Quote its message, and say that 3 tries still ended in a
     conflict.
   - **Any other `stop`, or a non-zero exit**: end, and quote its message.

   **An end here leaves the pull request and `<WT>` as they are.** Say that the pull request stays open, unless the
   message says that it is closed, that `<WT>` stays, and that `/annetaan:cleanup <m>` removes `<WT>` once the pull
   request is merged or closed.
4. **Clean up.**

   ```bash
   <plugin>/scripts/cleanup.sh check "<name>"
   ```

   A `stop`, or an `ok` whose `loses` is not empty, goes to step 5 with its message, or what `loses` names, and a
   pointer to `/annetaan:cleanup <m>`. Otherwise:

   ```bash
   <plugin>/scripts/cleanup.sh run "<name>"
   ```

   Never pass `--discard`: after a merge nothing should be lost, and anything `loses` names is the user's to judge. A
   `stop` goes to step 5 with its message and a pointer to `/annetaan:cleanup <m>`.
5. **Report**, with these in place of the cleanup command:
   - that the pull request is merged, and the URL of the issue its `Closes #<n>` line closed
   - what was cleaned up, in the shape **Report to the user** in `<plugin>/skills/cleanup/SKILL.md` gives
   - when there were conflict tries, how many, and for each the files it resolved, whether `merge-resolver` or the merge
     task settled them, and what **Cleaning up and the report** in `from-pr.md` tells the user besides

## A conflict try

Print this line once, `<k>` counting the tries from 1. It brings the count and `<WT>` back after a context summary:

```
conflict try <k> of 3 on #<m> from <WT>
```

Then read `from-pr.md` and follow it for `#<m>` through its cleanup, in mode `auto`. It is a run of its own, in a
worktree of its own. `level=<level>` goes with it when `source` of `flow.sh status <WT>` is `override`, with the `level`
printed there. `<WT>`, `<name>` and `<m>` of this file stay those of the run from the issue.

- **It pushed the merge commit**: keep what its report tells for step 5, and take step 3 again. The merge waits for the
  checks of the new commit.
- **It ended with no push**: `stopped` from the merge task, a `stop` or a non-zero exit of any of its scripts, a refused
  push, or `current` or `clean`. End with no further try, as step 3 ends: say why, and name the worktree of the try when
  it left one.

## After a context summary

- The last `conflict try` line gives `<k>`, the tries made, and `<WT>`. When no `worktree` line follows it, that try has
  not begun: take it from reading `from-pr.md`, and print the line no second time.
- **When `<WT>` is gone**, the merge and the cleanup are done, and only step 5 is left.
