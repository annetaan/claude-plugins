# CLAUDE.md

## The plugin version

Users get a change to `plugins/<name>/` only through a new `version` in `plugins/<name>/.claude-plugin/plugin.json`. `bash tools/plugin-version.sh` checks every plugin, and fails until each changed plugin's version is above origin's default branch. A plugin new on the branch passes with the version it was created with. `bash tools/plugin-version.sh --bump`, run from the repository root, writes every version that needs it. Nobody edits a version by hand.

The `version` line that `--bump` writes belongs to every change under `plugins/<name>/`, whatever file list the change works from. A workflow task, a run from an issue and a merge each run `--bump` when the check fails, and commit that line with their own change. It is not `Unplanned:` work, and a review does not count it as work outside the task. Any other change to a `plugin.json` still has to be in the file list.

## Git hooks

Once `lefthook install` has run in a clone, lefthook runs `bash tests/run.sh commit` before every commit and `bash tests/run.sh` before every push, in every worktree of that clone. A commit or a push never skips them: no `--no-verify`, no `-n`, no `LEFTHOOK=0`. A failing hook is fixed, then the commit or push is run again. For example, when the pre-commit hook fails on `oxfmt`, retrying with `--no-verify` is wrong. Run `pnpm exec oxfmt` and commit again.
