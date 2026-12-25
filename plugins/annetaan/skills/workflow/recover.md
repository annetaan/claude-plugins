# Where the run stands

> This file is read by the main session that loaded the workflow skill after a context summary and on every resume (`from-run.md`). The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

A context summary keeps none of the run's values, and a resumed session starts with none. `flow.sh status` reads
them back from the run's files and from git, and names the one step to run next.

## The values

1. **After a context summary**, run `git rev-parse --show-toplevel`.
   When it prints another path than the last `worktree` line names, enter that worktree again (**The worktree** step 4
   in `worktree.md`). A resume has entered it already.
2. Run `<plugin>/scripts/flow.sh status <WT>`, and read the entry's file again: `from-issue.md` or
   `from-pr.md`.
   - `base` and `mode` come from it, with `issue` and `decisions` in a run from an issue, and `pr` and `head` in a run
     from a pull request. So do `start` and `workdir`, written out in full as `<START>` and `<WORKDIR>`.
   - Each agent's model and effort come from `agents` and `seats`, the design, the plan and the details from `files`, the task names from `tasks`, and the progress from
     `progress`.
   - In a run from an issue, `designSession` comes from it. While it is null, and whenever **Design review** in
     `from-issue.md` starts, `runners` come from `<plugin>/scripts/settings.sh show <WT>` run again, its `level` and `source` left unused,
     because `run.json` holds them.
   - `next` is the step to run, and `scope` the scope it runs in, `task-<k>` or `merge`, null outside the loop. In a
     scope, `round`, `cap`, `verdict`, `open`, `seatFiles` and `evidence` are the scope's state.
3. **Which sessions are alive**: after a context summary, each session whose handle the conversation still shows; on
   a resume none, except a design session on `agy`. The first call to a session that is not alive is an `Agent` call
   with the line of `flow.sh prompt` and the `model`, `effort` and `fallback` it prints (**Agents** and **The
   prompts** in `SKILL.md`). A turn to the design session goes through **Sending to the design session** in
   `SKILL.md`, which starts a fresh one when none is alive.

A `stop` with `no-run` means the summary came before **Begin** in `SKILL.md`. Go on at **Begin**, with `level` and
`source` from the last `level <level> (<source>)` line, `--issue` and `--mode` from the last `issue #<n> taken <url> mode <mode>` line, and
`--decisions`, in every mode but `ask`, from `decisions` of `<plugin>/scripts/settings.sh show <WT>` run again; **The
issue** in `from-issue.md` does not run again. From a pull request, `--mode` is `express` when the args held
`mode=express`, and `normal` otherwise. In a run from an issue with no such line, the summary came before **The issue** finished: run
it, then **Begin**.

## The step

Run the section `next` names, then go on with the entry's flow from there. A line that names no entry holds for every
entry that prints the code.

- `design`: **Design** in `from-issue.md`.
- `design-file`: the issue may be cut or closed already. When `<WORKDIR>/nothing-left.md` exists, **Nothing left** in
  `from-issue.md`. When `<WORKDIR>/prompts/design.md` holds `Cut: allowed`, **Whether it was cut** in `cut.md`.
  Otherwise ask the design session for `<WORKDIR>/design.md` through **Sending to the design session** in `SKILL.md`.
- `plan-file`: ask the design session through **Sending to the design session** in `SKILL.md` for `<WORKDIR>/plan.md`, or for a plan that passes `flow.sh lint`, and for `<WORKDIR>/detail/task-1.md`, whichever `files` shows missing; then `flow.sh status <WT>` again.
- `design-review`: **Design review** in `from-issue.md`.
- `open-questions`: the open questions of `<WORKDIR>/design.md` that carry no `Answered:` line, then the rest of **The
  open questions and the start message** and **The branch** in `from-issue.md`.
- `merge-task`: **The merge task** in `merge-task.md` from **The design**, with the values its caller gives:
  in a run from an issue **Bringing the base in** in `from-issue.md`, from a pull request **The merge** in `from-pr.md`.
- `detail`: `flow.sh prompt <WT> detail <scope>` through **Sending to the design session** in `SKILL.md`, then **Implement** in `loop.md` once `<WORKDIR>/detail/task-<k>.md` is there.
- `implement`: **Implement** in `loop.md` for the task `scope` names. When the tree holds a change, the `work` prompt tells the worker to keep
  what fits the task and finish the rest.
- `seats`: step 1 of **Review** in `loop.md`.
- `verify`: step 2 of **Review** in `loop.md`.
- `respond`: `flow.sh prompt <WT> respond <scope>`, then **Respond** in `loop.md`. With no implementation session alive, run `flow.sh prompt <WT> work <scope>`
  instead and make its `Agent` call: that prompt names the round file to answer.
- `round-cap`: in a run from an issue, **The round cap** in `from-issue.md`; from a pull request, **Stopping** in `merge-task.md`. When the user already said keep going in
  this run, `respond`.
- `commit`: `flow.sh prompt <WT> commit <scope>`, then **Commit** in `loop.md`; with `files.notApproved` set, step 2 of **The round cap** in `from-issue.md`.
- `bring-base-in`: in a run from an issue, **Bringing the base in** in `from-issue.md`, then the finish from **The work report**
  in `finish.md`; from a pull request, **The merge** in `from-pr.md`.
- `push`: in a run from an issue, `flow.sh record` of **The work report** in `finish.md`, then **The pull
  request** and, when `decisions` is not null, **The decisions** there; from a pull request, **The push** in `from-pr.md`.
- `decisions`: look the pull request up with `gh pr view <branch> --json number,url,state`. An open one goes to **The
  decisions** in `finish.md` with its number. With none, open it first with **The pull
  request** there.
- `done`: in a run from an issue, **Report to the user** in `from-issue.md`; from a pull request, **Cleaning up and the report**
  in `from-pr.md`.
