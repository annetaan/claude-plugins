# From an earlier run

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The user asks to resume or finish a workflow run whose session ended. The run's worktree holds everything the run needs,
the change in flight among it, uncommitted. **No sub-agent of the earlier session is alive**, except a design session on
`agy`, whose conversation outlives Claude Code.

## What it runs of the shared steps

- It makes no worktree and runs no **Begin** in `SKILL.md`: both are the earlier run's.
- It asks which run, when several are there, and **The check-in** below, and nothing beyond what the entry's own flow asks.
- Once the check-in is answered, the run is its entry's again: read `from-issue.md` or `from-pr.md`, and go on at **The
  step** in `recover.md`.

## Which run

Read `worktree.md`, and run `start.sh check` as **The start check** there says. Keep `main` as `<MAIN>`. Then list
the worktrees:

```bash
git worktree list
```

The runs are the worktrees at `<MAIN>/.claude/worktrees/run-<stamp>`. Take the one the request names, by its name
`run-<stamp>`, its path, its branch, or the stamp of a work report directory under it. When the request names none:

- One run: take it.
- Several: ask one `AskUserQuestion` with each as `run-<stamp> <branch>`, `detached` for a worktree with no branch,
  the four newest by stamp at most, the newest first. A name typed under Other is taken the same way.
- None: say that no run worktree is left under `<MAIN>/.claude/worktrees/`, and stop. Nothing was changed.

Keep its path as `<WT>` and its last path part as `<name>`, and enter it, once:

```
EnterWorktree(path: "<WT>")
```

Where that tool is not available, `cd <WT>`.

## Where it stands

Read `recover.md` and run **The values** there. By what `flow.sh status <WT>` prints:

- **`stop`** with `no-run`: the worktree holds no `run.json`, so there is no run to resume. Leave the worktree
  (`ExitWorktree(action: "keep")`, or `cd <MAIN>`), say so and that `/annetaan:cleanup`, picking `<name>`, removes it,
  and stop.
- **`ok`**: keep each value as **The values** says.

Print `worktree <WT> base <base>` and `level <level> (<source>)` once each, with `level` and `source` of the status.
`recover.md` reads these lines back after a context summary.

## The check-in

Tell the user in one message where the run stands:

- the worktree `<WT>`, the branch, `base: <base>` and `START`, short
- the design: the first heading of `<WORKDIR>/design.md`, or, when `files.design` is null, that it is not written yet, and at
  `next` `approaches` that several approaches are being compared, with the decisions `<WORKDIR>/approaches/fork.md` names
- the plan: the task names from `tasks`, numbered, when it is there, and the commits since the start from `progress`, one per task done
- what is in flight: `next` and `scope`, whether the working tree holds uncommitted changes, whether a merge is in
  progress, and in a scope its round, its last verdict, the open findings and the seats whose file of the round is in
- what comes next, in one line: the section **The step** in `recover.md` names for `next`
- in an auto run from an issue, that it merges its pull request into `<base>` once its checks pass, and cleans up

**The run keeps the mode it began in**, so `auto` in the args of the resume changes nothing. When the args hold it and the
run is no auto run, say so, and that the run merges nothing.

Then ask one `AskUserQuestion`:

- **A run from an issue**: `Go on as designed (Recommended)` and `Change the design first`. An answer typed under Other
  is a change to the design.
- **A run from a pull request**: `Go on as designed (Recommended)` and `Stop here`.

`Stop here`, or a stop said at any point, leaves `<WT>` as it is: say that `/annetaan:cleanup`, picking `<name>`,
removes it, and that anything uncommitted in `<WT>` goes with it.

`Go on as designed` goes on at **The step** in `recover.md`, without waiting.

## Changing the design

**With `files.design` null there is no design to rewrite. Never ask for one here**, because a design written now would
skip what is left before it. Go on at **The step** in `recover.md`, and hand the change over there:

- `next` is `approaches`: every turn `approaches.md` sends to the design session from now on carries the user's change, as
  they wrote it, on a line `The user changed the request:`. The comparison goes on, and the design is written with the
  change in it.
- any other `next`: send the change as below once the design comes back.

**With `files.design` set**, send the user's change, as they wrote it, through **Sending to the design session** in `SKILL.md`, naming
`<WORKDIR>/design.md` and `<WORKDIR>/plan.md` and asking the design session to rewrite them where the change touches the design, only the tasks not yet committed, against the
code as it stands in the working tree, untracked files included. On `agy`, a failed turn starts a fresh design session
on `claude` instead of stopping; record it with `$FLOW/scripts/flow.sh design-session <WT> claude`.

Once `<WORKDIR>/design.md` is rewritten, run `issue.sh design <issue> --design <WORKDIR>/design.md` again, as **The
open questions and the start message** in `from-issue.md` says.

Run `$FLOW/scripts/flow.sh status <WT>` again, tell the user what changed in one message, and go on at **The
step** in `recover.md` for the new `next`, without waiting.
