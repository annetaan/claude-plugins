---
name: ex-pj-auto
description: Runs pj-auto in express mode, merges the project's pull request into the branch it was made from once its checks pass, and cleans up. Express mode asks nothing, holds back only the sub-issues that wait on a decision only the user can settle that cannot be taken back, goes on with every other ready one, and posts one digest comment on the parent per drive with what merged, the decisions a model ticked and what waits on the user. The repository opts in with `express: true` and `decisions: issue`, the default, or `decisions: pr` in `.claude/annetaan-settings.md`, which /annetaan:settings writes. Use it only when the user names this skill or invokes /annetaan:ex-pj-auto, because it files and edits issues, labels and comments, merges pull requests into the project's base branch and the project's pull request into its branch, closes the parent, deletes branches and removes worktrees.
---

# ex-pj-auto

`ex-pj-auto` is `pj-auto` in express mode, followed by the merge of the project's pull request and the cleanup a
person would otherwise run. It has no agent and no script of its own, and it asks nothing of its own.

**`<plugin>` below means `${CLAUDE_SKILL_DIR}/../..`**, the plugin's directory, and **`<skills>`** means
`${CLAUDE_SKILL_DIR}/..`. Write them as the real absolute path with the `..` collapsed whenever you run a command.

**A URL you give the user stands between spaces**, as **Issues in a report** in `<plugin>/shared/between-skills.md`
says.

## Before you start

This skill files and edits issues, labels and comments, merges pull requests into the project's base branch and the
project's pull request into its branch, closes the parent, deletes branches and removes worktrees. **Start it only
when the user names it or invokes `/annetaan:ex-pj-auto`.** The args are those of `/annetaan:pj-auto`, `[<P>]` and
`[level=<level>]`, without `once`.

## The steps

1. **Run pj-auto in express mode.** Load `Skill(skill: "annetaan:pj-auto", args: "mode=express <the args as given>")`
   and follow it to its **The report**. Keep `<P>` and the last `--next` line.
2. **The drive waits on the user, or a step stopped**: when the last `--next` line is neither `user` /
   `merge-project-pr` nor `user` / `cleanup`, or the drive stopped otherwise (the opt-in, no project, a step that
   ended `stop`, `no-progress`, `doctor-cap`, the user saying stop), end with pj-auto's report, and say why nothing
   was merged.
3. **`user` / `merge-project-pr`: merge it.** Run this with `run_in_background`, because waiting on the checks can
   outlast a foreground command, and wait for it to exit:

   ```bash
   <skills>/pj-auto/scripts/run.sh merge-project <P>
   ```

   Any `stop`, or a non-zero exit: quote its message, say that the project's pull request and the project's
   worktrees stay, and end. `/annetaan:cleanup <P>` cleans up once the pull request is merged.
4. **`merged`, or `user` / `cleanup` in step 2: clean up.**

   ```bash
   <plugin>/scripts/cleanup.sh check "#<P>"
   ```

   A `stop`, or an `ok` whose `loses` is not empty, ends here with its message and a pointer to
   `/annetaan:cleanup <P>`. Otherwise take **The cleanup** in `<skills>/cleanup/SKILL.md` for a project: run
   `mktemp -d` once, write `<TMP>/<P>-closed.md` starting with `**[cleanup]**`, close the parent, then clean up the
   clone, acting on each `status` as that section says.

   ```bash
   <plugin>/scripts/cleanup.sh close <P> --comment "<TMP>/<P>-closed.md"
   ```

   ```bash
   <plugin>/scripts/cleanup.sh run "#<P>"
   ```

   Never pass `--discard`: after a merge nothing should be lost, and anything `loses` names is yours to judge.
5. **Report**: pj-auto's report, the merged project pull request URL from `merge-project`, the parent URL and whether
   it closed now, and the cleanup in the shape **Report to the user** in `<skills>/cleanup/SKILL.md` gives, with the
   projects that can be split now, each as `/annetaan:ex-pj-auto <R>` with its title.
