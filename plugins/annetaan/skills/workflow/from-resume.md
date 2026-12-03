# Resuming a run

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The user asks to resume or finish a workflow run whose session ended: Claude Code was closed, the session was lost, or
the user starts again in a new one. The run's worktree holds everything the run needs: `run.json`, the design, the
plan, the details, the notes, the review files, the commits since the start, and the change of the scope in flight,
uncommitted in the working tree. **No sub-agent of the earlier session is alive.** A design session on `agy` is the one
exception, because its conversation outlives Claude Code.

## What it runs of the shared steps

- It makes no worktree and runs no **Begin** in `SKILL.md`: the worktree is the earlier run's, and it already holds
  a run.
- It asks one question, at **The check-in** below, and asks nothing else beyond what the entry's own flow asks.
- Once the check-in is answered, the run is its entry's again: read `standalone.md` or `from-pr.md`, and go on as
  **Going on from `next`** below says. **After a context summary** in `SKILL.md` brings the run back as for any run,
  with that entry's file.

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

```bash
<plugin>/scripts/flow.sh status <WT>
```

- **`stop`** with `no-run`: the worktree holds no `run.json`, so there is no run to resume. Leave the worktree
  (`ExitWorktree(action: "keep")`, or `cd <MAIN>`), say so and that `/annetaan:cleanup`, picking `<name>`, removes it,
  and stop.
- **`entry` is `issue` or `sync`**: pj-auto drives this run. Leave the worktree as above, say so in one line, then
  load `Skill(skill: "annetaan:pj-auto", args: "<parent>")` and follow it.
- **`entry` is `standalone` or `pr`**: keep each value as **After a context summary** in `SKILL.md` lists it. When
  `next` is `task-<k>`, `integration` or `merge`, also run `<plugin>/scripts/flow.sh status <WT> <next>` and keep
  `round`, `cap`, `verdict`, `open`, `seatFiles` and `evidence`.

Print `worktree <WT> base <base>` and `level <level> (<source>)` once each, with `level` and `source` of the status.
**After a context summary** in `SKILL.md` reads these lines back.

`next` says where the run stands, read from the files and from git:

- `design`: the design is not done, or in a standalone run no branch exists yet.
- `task-<k>`: task k is the first task the review has not approved and a commit has not closed. `dirty` says whether
  the working tree holds a change.
- `integration`: every task is committed, and the integration review has not approved, or its approved fixes are not
  committed.
- `merge`: a merge is in progress (`merging`), or, from a pull request, its merge has not passed review.
- `finish`: every scope is through, and what is left is the push and the pull request.
- null: `<WORKDIR>/plan.md` names no task the status can read (`tasks` is null), and no review file says what is in
  flight.

## The check-in

Tell the user in one message where the run stands:

- the worktree `<WT>`, the branch, `base: <base>` and `START`, short
- the plan: the names in `tasks`, numbered, or `<WORKDIR>/plan.md` when `tasks` is null
- the commits since the start, from `progress`
- what is in flight: `next`, whether the working tree holds uncommitted changes, whether a merge is in progress, and
  for a scope its round, its last verdict, the open findings and the seats whose file of the round is in
- what comes next, in one line, as **Going on from `next`** below picks it

Then ask one `AskUserQuestion`:

- **A standalone run with `next` set**: `Go on as planned (Recommended)` and `Change the plan first`. An answer
  typed under Other is a change to the plan.
- **A run from a pull request**: `Go on as planned (Recommended)` and `Stop here`.
- **`next` is null**: show `<WORKDIR>/plan.md` and the commits since the start, and ask `The plan is done
  (Recommended)` and `Change the plan first`. The plan being done goes on as `finish` does, after **The integration
  review** in `integration.md` when the commits since the start close two or more tasks.

`Stop here`, or a stop said at any point, leaves `<WT>` as it is: say that `/annetaan:cleanup`, picking `<name>`,
removes it, and that anything uncommitted in `<WT>` goes with it.

## Changing the plan

Reach the design session with the user's change, as they wrote it:

- **`designSession.runner` is `agy`**: Write the change to `<WORKDIR>/prompts/design-reply-<n>.md` and send it as
  **Sending to the design session** in `SKILL.md` says, the `git status --porcelain` checks included. On
  `unavailable`, `error` or a non-zero exit, quote it, and start a fresh design session as the next bullet says
  instead of stopping.
- **Otherwise**: start a fresh design session. Create its scratch directory first:

  ```bash
  mkdir -p <WORKDIR>/scratch/design
  ```

  Then make this call, with `agents.workflow-design` of the status, `$FLOW` and the paths written out, and the text of
  `$FLOW/prompts/worktree-line.md` last, the real paths written for `<WT>` and `<MAIN>`. When it cannot start, spawn it
  again with `agents.workflow-design.fallback`, as `<plugin>/shared/level.md` says.

  ```
  Agent(subagent_type: "annetaan:workflow-design", description: "design",
        model: "<agents.workflow-design.model>", effort: "<agents.workflow-design.effort>",
        prompt: "Read $FLOW/roles/design.md first and follow the role it describes.\n\nThis run is resumed in a new session, and the design session that wrote its files is gone.\n\nDesign: <WORKDIR>/design.md\nPlan: <WORKDIR>/plan.md\nExisting details: <WORKDIR>/detail/\nHandover notes: <WORKDIR>/notes.md\n\nProgress:\n<progress, one commit a line, or none>\n\nThe change the user asks for:\n<the user's change, verbatim>\n\nRewrite <WORKDIR>/design.md where the change touches the design, and <WORKDIR>/plan.md for the tasks no commit closes yet, keeping the committed tasks first and their numbers. Write <WORKDIR>/detail/task-<k>.md for the first task no commit closes, against the code as it stands in the working tree, untracked files included. Report the new task names.\n\nWork directory: <WORKDIR>\n\nScratch: <WORKDIR>/scratch/design\n\n<the text of $FLOW/prompts/worktree-line.md>")
  ```

  Then run `<plugin>/scripts/flow.sh design-session <WT> claude`. Every later turn to it goes through **Sending to
  the design session** in `SKILL.md`.

Run `<plugin>/scripts/flow.sh status <WT>` again, tell the user the new plan in one message, and go on from the new
`next` without waiting.

## Going on from `next`

Every session the run needs from here starts fresh, once: the implementation session, each seat, and a design session
on `claude`. **The first call to each is an `Agent` call** with the `model`, `effort` and `fallback` that `flow.sh
prompt` prints for its prompt, and every later call reaches it with `SendMessage` (**Agents** in `SKILL.md`). A design
session on `agy` is resumed by its `conversationId`, and one on `claude` is started as **Sending to the design
session** in `SKILL.md` says.

### `design`

- **`designSession` is null**: the design session never started, and the request is in no file. Ask the user for it
  in the check-in's message, then run **Design** in `standalone.md`.
- **A file of the design is missing**, `<WORKDIR>/design.md`, `<WORKDIR>/plan.md` or `<WORKDIR>/detail/task-1.md`:
  ask the design session for it in one line, as **Changing the plan** above reaches it, with "finish the design: write
  the files that are missing" in place of the user's change.
- **The files are all there and the branch is not**: ask the open questions of `<WORKDIR>/design.md` that carry no
  `Answered:` line, as **The open questions and the start message** in `standalone.md` says, then the start message and
  **The branch** in `standalone.md`.

Then go on at step 7 of `standalone.md`.

### `task-<k>`, `integration` and `merge`

The scope is `next`. **A run from a pull request whose merge has not started**, `next` `merge` with `merging` false
and a null `verdict`, stopped before `worktree.sh sync` ran: go on at **The merge** in `from-pr.md`, which merges the
base in or finds nothing to resolve. Otherwise act on the first of these that holds, with the values of `flow.sh
status <WT> <next>`:

1. **`verdict` is `approve`, and the tree holds a change or a merge is in progress**: the commit did not happen. Run
   `<plugin>/scripts/flow.sh prompt <WT> commit <next>` and make the `Agent` call for it. For a task with tasks left,
   ask for the next detail in the same message, as **Commit** in `loop.md` says. Then go on with **Commit** in
   `loop.md`.
2. **`verdict` is `changes-requested` and `cap` is true**: stop as **The round cap** in `loop.md` and the entry's file
   say. When the user says keep going, go on with the next point that holds.
3. **`verdict` is `changes-requested` and a finding in `open` has a null `reply`**: the reply is not in. Run
   `<plugin>/scripts/flow.sh prompt <WT> work <next>`, which names the round file to answer and says the earlier
   session is gone, and make the `Agent` call for it. Then **Review** in `loop.md`.
4. **`verdict` is `changes-requested` and every finding in `open` has a `reply`**: the seats of round `round` are
   next. When `seatFiles` holds every key of `seats`, go to step 2 of **Review** in `loop.md`. Otherwise run
   `<plugin>/scripts/flow.sh prompt <WT> seat <next> <seat>` for each seat not in `seatFiles`, and make their
   `Agent` calls in one message. Then step 2 of **Review** in `loop.md`.
5. **`verdict` is null**, before the first round file:
   - `seatFiles` holds every key of `seats`: go to step 2 of **Review** in `loop.md`.
   - `seatFiles` holds a seat, the scope is `integration`, or `evidence` is true: start each seat not in `seatFiles`
     as in point 4, then step 2 of **Review** in `loop.md`.
   - Otherwise the implementation had not reported. For a task, check that `<WORKDIR>/detail/task-<k>.md` is in
     `files.details`. When it is missing, ask the design session for it, with `<plugin>/scripts/flow.sh prompt <WT>
     detail task-<k>` for k of 2 or more, or one line for task 1. For a merge, check that `files.merge` is set, and
     write `<WORKDIR>/merge.md` as **The design, the plan and the detail** in `merge-task.md` says when it is not.
     Then run `<plugin>/scripts/flow.sh prompt <WT> work <next>` and make the `Agent` call for it. On a task whose tree
     holds a change, the prompt tells the worker to keep what fits the detail and finish the rest. Then **Review** in
     `loop.md`.

When the scope is through, the entry's flow goes on: after a task, the next task or the steps after it in
`standalone.md`; after the integration review, **Bringing the base in** in `standalone.md`; after a merge, what
**The merge task** in `merge-task.md` hands back to the standalone run, or **The push** in `from-pr.md` for a run
from a pull request.

### `finish`

- **A run from a pull request**: **The push** in `from-pr.md`, then **Cleaning up and the report** in `from-pr.md`.
- **A standalone run**: look for its pull request.

  ```bash
  gh pr view <branch> --json number,url,state
  ```

  No pull request, or none whose `state` is `OPEN`: go on at step 9 of `standalone.md`. An open one: the push and the
  pull request are done, so run **The decisions** in `finish.md` and **Report to the user** in `standalone.md`.
