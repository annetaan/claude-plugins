# The run's worktree

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

An express run is one of **Who the run asks** in `SKILL.md`. `settings`, which reads this file too, has no mode and is none.

## The start check

Run one command and keep every answer. The steps after it need them.

```bash
<plugin>/scripts/worktree.sh start [--issues]
```

A run from an issue passes `--issues`, as step 1 of `from-issue.md` writes it. The other two entries leave it out.

It prints `status: ok` with `main`, `mainBranch`, `defaultBranch` and `gh`, the version of `gh`.

- `main` is `<MAIN>`, the main working tree. The flow never works in it.
- `mainBranch` is the branch `<MAIN>` has checked out, or null on a detached HEAD.
- `defaultBranch` is the branch origin's HEAD names, or null.
- **A `stop` ends the flow before design.** Its `reason` is `not-a-repo`, `no-origin`, `gh` (not installed, or older than 2.99.0, which `gh pr create --attach` needs), `gh-auth` or `repo`. Name the check and quote `message`. For `no-origin`, `gh` and `gh-auth`, add that this flow ends in a pull request and one cannot be opened here.
- **`issues-off`** is a `stop` that only `--issues` gives: the repository has Issues turned off, and a run from an issue files its request as an issue or takes one.
- **A null `defaultBranch` stops the flow too**, unless the request names the branch to start from and the run is no express run. Say that the default branch cannot be read.
- **A dirty `<MAIN>` does not stop the flow**, because the flow never works in it.

## The worktree

A run from an issue works in a git worktree of its own, `.claude/worktrees/run-<stamp>` inside `<MAIN>`, detached at the tip of the base branch on origin. `<MAIN>` stays as the user left it, except for the lines the answers of **Files `.worktreeinclude` does not name** add to `<MAIN>/.worktreeinclude`. That file goes to the default branch through a pull request of its own (**Sharing `.worktreeinclude`**), for which `<MAIN>` is only read. Run these steps before **Design** in `from-issue.md`, so that design reads the code in `<WT>`.

1. **The base.** The branch the request names, otherwise `defaultBranch`. In an express run always `defaultBranch`, even when the request names another branch.
2. **The base question.** Never in an express run. Otherwise only when the repository's instructions in context (`CLAUDE.md`) ask for the base branch to be confirmed on every run. They are free-form, so you judge whether they do. Ask one `AskUserQuestion` with these options in this order, leaving out any that repeat an earlier one: the branch the request names `(Recommended)`; `defaultBranch` (`(Recommended)` when it comes first); `mainBranch` when it is set and differs from the default branch. The tool adds Other on its own. The answer is the base. **When fewer than two options remain**, ask a two-option confirm question instead: `Use <base> (Recommended)` and `Another branch - type its name under Other`, where `<base>` is the one candidate. An answer under Other is the base.
3. **Create it.**

   ```bash
   <plugin>/scripts/worktree.sh create <base> --kind run
   ```

   `settings` passes `--kind propose` in place of `--kind run`, which names the worktree `propose-<stamp>`.

   **`.git/info/exclude` carries the ignore; `.gitignore` is never edited.**

   - `ok`: keep `worktree` as `<WT>`, `name` as `<name>` and `base` as `<base>`. Then act on the four lists it carries.
     - `ignored` not empty: `create` added these paths to `.git/info/exclude`, because that file had no line for them. Print `ignored <paths>` once, adding that `.git/info/exclude` stays in the clone and commits nothing.
     - `copied` not empty: print `copied <paths>` once.
     - `notIgnored` not empty: say once that `<MAIN>/.worktreeinclude` lists these files but `<WT>` does not ignore them, so they were not copied. A `.gitignore` rule that only `<MAIN>`'s working tree has is the usual cause.
     - `unlisted` not empty: take **Files `.worktreeinclude` does not name**.

     Then take **Sharing `.worktreeinclude`**, whatever the lists held.
   - `stop` with `base-missing`: say that origin has no branch `<base>`, and stop the flow.
   - `stop` with `fetch-failed`: quote `message` and stop the flow.
   - `stop` with `still-not-ignored`: a `.gitignore` rule, such as `!work-reports/`, keeps the paths in `notIgnored` visible, and `.git/info/exclude` cannot override it. Say so, name them, and stop the flow.

   No stop leaves a worktree behind: the first two come before one exists, and on `still-not-ignored` `create` has removed it again.
4. **Enter it, once.**

   ```
   EnterWorktree(path: "<WT>")
   ```

   Where that tool is not available, `cd <WT>`. Print `worktree <WT> base <base>` once. **Every command from here to
   the end of the run runs in `<WT>`.** After a context summary, the resume rule of the skill running this step
   brings `<WT>` back from that line: **The values** in `recover.md` for workflow, and for `settings` the
   rule its own file gives.
5. **Every sub-agent stays in `<WT>`.** A sub-session does not start there by itself. From here on, `flow.sh prompt` ends every prompt it writes with `$FLOW/prompts/worktree-line.md`, which sends the session into `<WT>` and keeps it out of `<MAIN>`, and the one prompt written by hand, the turn that starts a fresh design session under **Sending to the design session** in `SKILL.md`, ends with that text too.
6. `<WT>` has the ignored files `<MAIN>/.worktreeinclude` names, copied at step 3 and by the Copy answers of **Files `.worktreeinclude` does not name**, and none of the others, such as installed dependencies. The implementation session prepares what the tests still need and records the steps in its evidence file, so a new session finds them there. The submodules of `<WT>` are not initialized either. When the build or the tests need one, the implementation session runs `git submodule update --init` in `<WT>` and records that in its evidence file too.

### Files `.worktreeinclude` does not name

`<MAIN>/.worktreeinclude` lists, in `.gitignore` syntax, the ignored files copied into every new worktree. Claude Code reads the same file for its own worktrees. A line `!/<path>` marks a file that is never copied.

**An express run asks nothing here**: each path in `unlisted` takes the answer marked `(Recommended)` below. Any other run asks one question per path in `unlisted`, four questions per call, and more calls when there are more paths.

```
AskUserQuestion: <path> is in <MAIN> and git ignores it, so <WT> does not have it. Copy it into new worktrees?
  - Copy it - adds /<path> to <MAIN>/.worktreeinclude and copies it now
  - Never copy it - adds !/<path> to <MAIN>/.worktreeinclude, so no run asks about it again
```

Mark Copy `(Recommended)` for a file the build, the tests or a tool of the repository reads, such as an env file or `mise.local.toml`, and Never for a file nothing reads, such as an editor's file. `unlisted` never holds a `.DS_Store`, at any depth, so no question comes up for one, and an existing `!/.DS_Store` line does no harm. An answer under Other that copies nothing leaves the path out of both lists, and the next run asks again.

Then record every answer with one command, `--copy <path>` or `--never <path>` per path. When every answer was under Other, there is nothing to record: skip the command and go on.

```bash
<plugin>/scripts/include.sh remember <WT> [--copy <path>]... [--never <path>]...
```

- `ok`: print `copied <paths>` when `copied` is not empty, and in an express run also `never copied <paths>` for the `--never` paths.
- `stop`: quote `message` and go on. Nothing was written.

A non-zero exit is quoted and stops the run, as for `worktree.sh`. The file stays in `<MAIN>`'s working tree, and **Sharing `.worktreeinclude`** below proposes it to the default branch.

### Sharing `.worktreeinclude`

`<MAIN>/.worktreeinclude` is shared through origin's default branch. When the file differs from the copy there, one pull request of its own carries the whole file. It is built in a `propose-<stamp>` worktree on a branch `worktreeinclude/<stamp>`. The run's own branch never carries the file, nothing waits for the merge, and `<MAIN>` is only read.

Skip this section when `defaultBranch` is null. Otherwise run one command:

```bash
<plugin>/scripts/include.sh share <defaultBranch> --subject "<subject>"
```

`<subject>` is written in the repository's language and in its commit style, as `git log` shows it, and says that it updates `.worktreeinclude`. It is the commit subject and the pull request title. The script writes the body.

- `ok`: nothing was written. Its `state` says why.
  - `proposed`: print `.worktreeinclude: <pr.url> is open with this content` once.
  - `declined`: print once that pull request #`<pr.number>` with this content was closed without a merge, so the file stays local until it changes.
  - `same`, `absent` and `ignored` print nothing. `ignored` means the repository keeps the file out of git.
- `opened` or `updated`: print `.worktreeinclude <status>: <url>` once. Say that merging it is the user's job, and that `/annetaan:cleanup <number>` removes `<worktree>` and `<branch>` once it is merged or closed, and brings the local default branch up to date, `<MAIN>`'s copy included. Keep the URL for the report of the skill at hand.
- `stop`: quote `message` and go on. For `no-worktree`, add that merging or closing pull request #`<pr.number>` lets a later run propose the file again.

A non-zero exit is quoted and the run goes on too. Unlike `worktree.sh`, nothing in the run depends on it. Never `git add`, commit or edit `.worktreeinclude` in `<MAIN>` or in `<WT>` yourself.

### Ending with nothing changed

When the run ends before it creates its branch (**The branch** in `from-issue.md`), leave the worktree and remove it.
In a run from an issue whose `flow.sh begin` printed `ok`, take **Recording a stop** in `from-issue.md` first, while
`<WT>` and its `run.json` are still there, unless the run cut its issue or closed it with nothing left.

1. When you have entered `<WT>` (**The worktree** step 4), `ExitWorktree(action: "keep")`, or `cd <MAIN>` where that tool is not available.
2. Remove it:

   ```bash
   <plugin>/scripts/cleanup.sh run <name>
   ```

   - `ok`: go on.
   - `stop`, `discard` among them: quote `message`, name `<WT>`, and point to `/annetaan:cleanup`.

The reasons: a feasibility of "no" or "conditional" the user does not pursue, an open question whose answer ends the flow, a design session on `agy` that failed (a non-zero exit of `agy-agent.sh`, a `resume` that did not answer) or changed the tree, the user saying stop, and the two ends that are no stop: the run cut its issue into planned issues, or closed it because nothing was left (`cut.md`, **Nothing left** in `from-issue.md`). Design sessions never change code, so the session never passes `--discard` here. The session never decides on `--force` from git's message text or from `git status`: `run` decides, from the submodules of `<WT>`.
