---
name: cleanup
description: Cleans up after a workflow run, or a settings, pj-roadmap or .worktreeinclude proposal. Takes an optional number, /annetaan:cleanup [<n>], where <n> is a pull request number. Moves the work reports into the main working tree, removes the worktree, deletes the branch locally and on origin, fast-forwards the branch that was merged into, and keeps the 100 newest work reports. Asks which target only when several are ready or one has no pull request, and asks before it discards work that nothing else holds. Use it only when the user names this skill or invokes /annetaan:cleanup, because it deletes branches and removes worktrees.
---

# cleanup

`cleanup` is no step of the workflow. It runs after the user has merged or closed the pull request that `workflow`
opened, or after a run that stopped midway, and tidies up what the run left behind: the worktree
`.claude/worktrees/run-<stamp>`, the review seat worktrees beside it, the run's branch, and a local base branch that is now behind origin. It also runs after
the user has merged or closed the pull request that `pj-roadmap` or `settings` opened, or the `.worktreeinclude` one
that `include.sh share` opens for any of these skills, each of which works in a `propose-<stamp>` worktree.

The script `cleanup.sh` does the git work. **You write nothing to GitHub.** The merge closes the issue its pull request
names, and the only change on origin is the branch `cleanup.sh run` deletes.

## Paths: `$CLEANUP`

**`$CLEANUP` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$CLEANUP` is not a shell variable. Replace it with the real absolute path whenever you run bash or write a path for
the user.

**`<plugin>` below means `$CLEANUP/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed.

This skill uses these files:

- the script `<plugin>/scripts/cleanup.sh`, written `cleanup.sh` below. Every subcommand prints one JSON object with
  a `status`. A non-zero exit is a usage error or an unexpected failure: quote its message and stop

**Language**: talk to the user in the user's language.

**A URL you give the user stands between spaces.** Only a plain ASCII space or a line break touches either end: no
bracket, punctuation or quote, and no particle or full-width punctuation in a language written without spaces. Write it
bare, outside backticks and Markdown links. A terminal such as Ghostty ends a link at the first space, so anything
touching the URL becomes part of the link and opens the wrong page (`<plugin>/shared/between-skills.md`, **Issues
in a report**).

## Before you start

This skill deletes branches on origin and in the clone, and removes worktrees. **Start it only when
the user names it or invokes `/annetaan:cleanup`.**

```bash
git rev-parse --show-toplevel
gh auth status
```

Either one failing stops the skill. Say which one and stop.

## The run

```bash
<plugin>/scripts/cleanup.sh list
```

Each entry of `targets` has its `name`, `kind`, `worktrees`, `branch`, `state` and `pr`. It is a worktree
`.claude/worktrees/run-<stamp>` (`kind` `run`) or `.claude/worktrees/propose-<stamp>` (`kind` `propose`). `branch` is
`null` when it is detached. `state` is `open`, `merged`, `closed`, `no-pr` or `error`.

`error` entries carry the `message`.

**When a number was given**, take the entry whose `pr.number` is that number.

- None: say that no `run-*` or `propose-*` worktree here holds pull request #<n>, and stop.
- `open`: the pull request is still open. Give its URL and stop.

**Otherwise** the candidates are the entries that are `merged`, `closed` or `no-pr`. An `open` entry is printed
and never offered.

- **One candidate that is `merged` or `closed`**: take it and ask nothing. Say `<name> (the only candidate)`.
- **Several, or a `no-pr` one**: print every entry in one line, with its name, kind, branch, state and pull request
  number and title, then ask with the header `Run`, ordered `merged`, then `closed`, then
  `no-pr`, the oldest first within each. A `no-pr` worktree is
  cleaned up only when the user picks it here, and the question is asked even for one candidate, because a `no-pr`
  run may still be going in another session. Each `no-pr` option's description gives the time its stamp gives and
  says so.
  - With no `no-pr` entry, at most 4 options, and the first marked `(Recommended)`.
  - With a `no-pr` entry, `Do not clean up` is the last option and there are 4 options at most. The first `merged` or
    `closed` option is marked `(Recommended)`, and with none, `Do not clean up` is. On `Do not clean up`, stop.
- **None**: print the entries, say that no worktree is ready to be cleaned up, and stop.

Print `run <name>` once when an entry is picked.

## The check

```bash
<plugin>/scripts/cleanup.sh check "<name>"
```

`check` fetches the base branch of a merged pull request, and changes nothing else. Act by `status`.

- **`stop`**: act by `reason`.
  - `open`: the pull request is still open. Give `pr.url` and stop.
  - `unknown`, `not-a-repo`, `gh`, `fetch-failed`: quote `message` and stop.
- **`ok`**: keep `main` as `<MAIN>`, `update.branch` as `<base>`, `worktrees[0].path` as `<WT>`, and the rest for the
  list.

## What it does

Show what the cleanup does, one line per item, from the `check` output.

- the pull request, `#<n> <title>` with its URL and `state`, or that the run opened none
  - `closed`: "PR #<n> was closed without a merge. Its branch is deleted; the commits stay on the closed pull request
    on GitHub."
- each worktree in `worktrees`, by its `state`:
  - `clean`: the work reports in `reports` move to `<MAIN>/work-reports/`, then the worktree at `path` is removed. A
    proposal has no work report, so `reports` is empty and nothing moves
  - `settled`: as `clean`
  - `dirty`: as `clean`, and the uncommitted changes in `changes` go with it. Show `changes`, and when `changeCount` is
    above the number shown, say how many more there are
  - `prunable`: its directory is gone, and only git's record of it is pruned
- for each worktree whose `settled` is not empty, whatever its `state`, one line for all its files:
  "the uncommitted change to `<file>` in `<name>` is already in `<base>`, so removing it loses nothing."
- when `loses` holds `submodules`: each entry of a worktree's `submodules` is a submodule removed with that worktree
  that holds work of its own. Show its `path`, its `changes`, and `commits` as the number of commits no remote of the
  submodule has
- each branch in `branches` (empty when the worktree is detached and has no branch):
  - `local`: `delete` deletes it. `keep` with `checked-out` keeps it, because another worktree has it checked out, and
    `git worktree list` shows which. `keep` with `unpushed` keeps it, because it holds commits
    the pull request's head does not have. The worktree is
    removed, and the kept branch keeps its commits and its copy on origin
  - `remote`: `present` means it is deleted on origin, except for a branch kept as `unpushed`, whose copy on origin
    stays; `absent` that origin has none
- when `pr` is null, `branches` is not empty and `loses` holds `commits`: "the commits on `<branch>` are on
  no other branch on origin and are lost."
- when a worktree's `commits` is not empty: its detached HEAD holds these commits, which no ref on origin has, as a
  refused push leaves. Show `commits`
- `<base>`, by `update.action`:
  - `fast-forward`: it moves to `origin/<base>`. When `update.worktree` is set, that worktree has it checked out, and
    `git merge --ff-only` moves it there, which refuses if it would overwrite a local change. `update.settles` lists
    the files that worktree holds uncommitted with exactly the content the fast-forward brings: they are staged right
    before it, so it goes through and they end clean. List them when it is not empty. When another file the
    fast-forward changes holds other content there, nothing is staged and git refuses, which the report shows as
    `not-updated`. When git refuses for another reason after the staging, the index of those files is put back as it
    was. Otherwise only the branch moves
  - `current`: it is up to date
  - `diverged`: it holds commits origin does not have, and it is left alone
  - `absent`: there is no local branch, and nothing is created
  - `none`: the pull request did not merge, so no base branch is touched
- when `oldReports.names` is not empty: the reports in it are deleted from `<MAIN>/work-reports/`, because they are
  beyond the 100 newest, by the time stamp in their name, counting the reports this cleanup moves in. List the names

Print the list and go on to the cleanup. When `loses` is not empty, ask first, because `cleanup.sh run` refuses
such a worktree without `--discard`.

The question text gives the facts for each worktree that holds such work: the files in `changes` and how many more,
its `commits`, the work in its `submodules`, and the branch whose commits are lost. Say once that these are
in no other place and go with the worktree. Two cases differ: with `target` null the changes were compared with no
branch, so say only that they are uncommitted, and the commits of a closed pull request stay on it on GitHub. Never
mention the `settled` files there, and use no warning words. For example:

```
run-2026-01-01-0000 has an uncommitted change to `src/a.ts` that is not in main. Cleaning up removes it with the worktree. Discard the work in run-2026-01-01-0000?
```

```
AskUserQuestion: Discard the work in <name>?
  - Discard the work and clean up
  - Do not clean up
```

On `Do not clean up`, stop and name each worktree that holds work, and say that `git -C <path> status` shows the
uncommitted work, that `git -C <path> log HEAD --not --remotes` shows the commits on a detached HEAD, and that
`git -C <path>/<sub> log --branches --not --remotes` shows the commits of each submodule in its `submodules`.
Nothing is removed. The answer covers this run only.

## The cleanup

```bash
<plugin>/scripts/cleanup.sh run "<name>"
```

When the user picked `Discard the work and clean up`, run this instead.

```bash
<plugin>/scripts/cleanup.sh run "<name>" --discard
```

It acts as `check` said, from a fresh read. Act by `status`.

- **`stop`** with `discard`: work appeared after the list was printed, and `loses` names it. Nothing was removed. Say so, and
  stop.
- **`stop`** with `open`, `unknown`, `gh` or `fetch-failed`: quote `message` and stop.
- **`done`**: go to the report.

## Report to the user

- the pull request's URL, when there is one
- each entry of `worktrees`: `removed`, with each path in its `moved`, or `pruned`
- each entry of `branches`:
  - `local`: `deleted`, or `kept` with why. For `unpushed`, `git log <branch> --not --remotes` shows the commits no
    ref on origin has, and `git log origin/<base>..<branch>` shows the commits the merged base lacks,
    which holds them even when the copy on origin has them too
  - `remote`: `deleted`; `kept`, a branch kept as `unpushed` whose copy on origin stays, so the commits it pushed can
    still be seen there; `absent` when origin had no branch left; or `present` when the delete on origin failed, with
    its `errors` entry
- `update.action`, for `<base>`:
  - `updated`: `from` and `to`, as short SHAs, and where it moved
  - `current`: up to date
  - `diverged`: the local branch has commits origin does not have. `git log origin/<base>..<base>` shows them,
    and the user decides
  - `not-updated`: the fast-forward refused. Quote its message from `errors`
  - `absent`: there is no local branch
  - `none`: untouched, because the pull request did not merge
- `oldReports.deleted`, when it is not empty: the work reports deleted from `<MAIN>/work-reports/`
- each entry of `errors` with its `step` and `message`

## Rules

- No question to confirm the cleanup. `Run` and `Discard the work in <name>?` are the only questions, the last only when
  `loses` is not empty.
- **Never remove uncommitted work that the merged branch does not already hold, commits that nothing else holds, or
  what a submodule holds on its own, unless the user picked `Discard the work and clean up`.**
- **Never switch a branch, stash, commit, reset or clean in `<MAIN>`.** `<base>` only ever fast-forwards.
  The only other write there is staging the files of `update.settles`, whose content already equals the merged one,
  right before the fast-forward, put back when the fast-forward still refuses.
- In `<MAIN>/work-reports/`, only real directories whose names start with a time stamp, and only those beyond the 100
  newest by that stamp, are deleted.
- **Write nothing to GitHub.** `cleanup.sh run` deletes the branch on origin, except the copy of a branch it keeps as
  `unpushed`.
