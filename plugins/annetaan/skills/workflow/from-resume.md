# Resuming a run

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The user asks to resume or finish a workflow run whose session ended: Claude Code was closed, the session was lost, or
the user starts again in a new one. The run's worktree holds everything the run needs: `run.json`, the design, the
review files, the commits since the start, and the change in flight, uncommitted in the working tree. **No sub-agent
of the earlier session is alive.** A design session on `agy` is the one exception, because its conversation outlives
Claude Code.

## What it runs of the shared steps

- It makes no worktree and runs no **Begin** in `SKILL.md`: the worktree is the earlier run's, and it already holds
  a run.
- It asks one question, at **The check-in** below, and asks nothing else beyond what the entry's own flow asks.
- Once the check-in is answered, the run is its entry's again: read `standalone.md` or `from-pr.md`, and go on at the
  step `next` names, as **The step** in `recover.md` says. After a context summary, `recover.md` brings the run back
  as for any run.

## Which run

Read `worktree.md`, and run `worktree.sh start` as **The start check** there says. Keep `main` as `<MAIN>`. Then list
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
- **`entry` is `issue` or `sync`**: pj-auto drives this run. Leave the worktree as above, say so in one line, then
  load `Skill(skill: "annetaan:pj-auto", args: "<parent>")` and follow it.
- **`entry` is `standalone` or `pr`**: keep each value as **The values** says.

Print `worktree <WT> base <base>` and `level <level> (<source>)` once each, with `level` and `source` of the status.
`recover.md` reads these lines back after a context summary.

## The check-in

Tell the user in one message where the run stands:

- the worktree `<WT>`, the branch, `base: <base>` and `START`, short
- the design: the first heading of `<WORKDIR>/design.md`
- the plan: the task names from `tasks`, numbered, and the commits since the start from `progress`, one per task done
- what is in flight: `next` and `scope`, whether the working tree holds uncommitted changes, whether a merge is in
  progress, and in a scope its round, its last verdict, the open findings and the seats whose file of the round is in
- what comes next, in one line: the section **The step** in `recover.md` names for `next`

Then ask one `AskUserQuestion`:

- **A standalone run**: `Go on as designed (Recommended)` and `Change the design first`. An answer typed under Other
  is a change to the design.
- **A run from a pull request**: `Go on as designed (Recommended)` and `Stop here`.

`Stop here`, or a stop said at any point, leaves `<WT>` as it is: say that `/annetaan:cleanup`, picking `<name>`,
removes it, and that anything uncommitted in `<WT>` goes with it.

`Go on as designed` goes on at **The step** in `recover.md`, without waiting.

## Changing the design

Send the user's change, as they wrote it, through **Sending to the design session** in `SKILL.md`, naming
`<WORKDIR>/design.md` and `<WORKDIR>/plan.md` and asking the design session to rewrite them where the change touches the design, only the tasks not yet committed, against the
code as it stands in the working tree, untracked files included. On `agy`, a failed turn starts a fresh design session
on `claude` instead of stopping; record it with `<plugin>/scripts/flow.sh design-session <WT> claude`. With
`designSession` null no design exists yet: go on at **The step** in `recover.md`, and send the change once the design
comes back.

Once `<WORKDIR>/design.md` is rewritten, run `issue.sh design <issue> --design <WORKDIR>/design.md` again, as **The
open questions and the start message** in `standalone.md` says.

Run `<plugin>/scripts/flow.sh status <WT>` again, tell the user what changed in one message, and go on at **The
step** in `recover.md` for the new `next`, without waiting.
