# Where the run stands

> This file is read by the main session that loaded the workflow skill after a context summary and on every resume (`from-resume.md`), and by pj-auto's main session for a run of an issue or a sync after a context summary. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

A context summary keeps none of the run's values, and a resumed session starts with none. `flow.sh status` reads
them back from the run's files and from git, and names the one step to run next.

## The values

1. **After a context summary** in a standalone run or a run from a pull request, run `git rev-parse --show-toplevel`.
   When it prints another path than the last `worktree` line names, enter that worktree again (**The worktree** step 4
   in `worktree.md`). A resume has entered it already, and pj-auto's issue step stays in `<MAIN>`.
2. Run `<plugin>/scripts/flow.sh status <WT>`, and read the entry's file again: `standalone.md`, `from-pr.md`,
   `pj-auto/steps/run-issue.md` or `pj-auto/steps/run-sync.md`, `express.md` too in a standalone run with
   `express` true, and `ask.md` too when `decisions` is `ask`.
   - `base`, `head`, `pr`, `issue`, `parent`, `express` and `decisions` come from it, and so do `start` and `workdir`, written out in full as
     `<START>` and `<WORKDIR>`.
   - Each agent's model and effort come from `agents` and `seats`, the design, the plan and the details from `files`, the task names from `tasks`, and the progress from
     `progress`.
   - `designSession` comes from it. While it is null, and whenever **Design review** in `standalone.md` starts,
     `runners` come from `<plugin>/scripts/level.sh show <WT>` run again, its `level` and `source` left unused,
     because `run.json` holds them.
   - `next` is the step to run, and `scope` the scope it runs in, `task-<k>` or `merge`, null outside the loop. In a
     scope, `round`, `cap`, `verdict`, `open`, `seatFiles` and `evidence` are the scope's state.
3. **Which sessions are alive**: after a context summary, each session whose handle the conversation still shows; on
   a resume none, except a design session on `agy`. The first call to a session that is not alive is an `Agent` call
   with the line of `flow.sh prompt` and the `model`, `effort` and `fallback` it prints (**Agents** and **The
   prompts** in `SKILL.md`). A turn to the design session goes through **Sending to the design session** in
   `SKILL.md`, which starts a fresh one when none is alive.

A `stop` with `no-run` means the summary came before **Begin** in `SKILL.md`. Go on at **Begin**, with `level` and
`source` from the last `level <level> (<source>)` line, and `--issue` from the last `issue #<n> taken` line; **The
issue** in `standalone.md` does not run again. With no such line, the summary came before **The issue** finished: run
it, then **Begin**. pj-auto's runs go on at **Begin** with the values its own **After a context summary** gives.

## The step

Run the section `next` names, then go on with the entry's flow from there. A line that names no entry holds for every
entry that prints the code.

- `design`: standalone, **Design** in `standalone.md`; from an issue, **The detail pass** in
  `pj-auto/steps/run-issue.md`.
- `design-file`: standalone, ask the design session for `<WORKDIR>/design.md` through **Sending to the design
  session** in `SKILL.md`; from an issue, write `<WORKDIR>/design.md` with `project.sh <P> --design <n>` and the
  handover notes as **What it runs of the shared steps** in `pj-auto/steps/run-issue.md` says, then **The detail
  pass** there.
- `plan-file`: ask the design session through **Sending to the design session** in `SKILL.md` for `<WORKDIR>/plan.md`, or for a plan that passes `flow.sh lint`, and on a standalone run for `<WORKDIR>/detail/task-1.md`, whichever `files` shows missing; then `flow.sh status <WT>` again.
- `design-review`: **Design review** in `standalone.md`.
- `open-questions`: the open questions of `<WORKDIR>/design.md` that carry no `Answered:` line, then the rest of **The
  open questions and the start message** and **The branch** in `standalone.md`.
- `merge-task`: **The merge task** in `merge-task.md` from **The design**, with the values its caller gives:
  standalone **Bringing the base in** in `standalone.md`, from a pull request **The merge** in `from-pr.md`, a sync
  **The merge task** in `pj-auto/steps/run-sync.md`.
- `detail`: `flow.sh prompt <WT> detail <scope>` through **Sending to the design session** in `SKILL.md`, then **Implement** in `loop.md` once `<WORKDIR>/detail/task-<k>.md` is there.
- `implement`: **Implement** in `loop.md` for the task `scope` names. When the tree holds a change, the `work` prompt tells the worker to keep
  what fits the task and finish the rest.
- `seats`: step 1 of **Review** in `loop.md`.
- `verify`: step 2 of **Review** in `loop.md`.
- `respond`: `flow.sh prompt <WT> respond <scope>`, then **Respond** in `loop.md`. With no implementation session alive, run `flow.sh prompt <WT> work <scope>`
  instead and make its `Agent` call: that prompt names the round file to answer.
- `round-cap`: **The round cap** in `loop.md`, as the entry's file says, or in `express.md` in a standalone run with `express` true. When the user already said keep going in
  this run, `respond`.
- `commit`: `flow.sh prompt <WT> commit <scope>`, then **Commit** in `loop.md`; with `files.notApproved` set, step 2 of **The round cap** in `express.md`.
- `bring-base-in`: standalone, **Bringing the base in** in `standalone.md`, then the finish from **The work report**
  in `finish.md`; from a pull request, **The merge** in `from-pr.md`; a sync, **Bringing `<from>` in** in
  `pj-auto/steps/run-sync.md`.
- `report`: step 1 of **The finish from an issue** in `pj-auto/steps/run-issue.md`.
- `push`: standalone, `flow.sh record` of **The work report** in `finish.md`, then **The pull
  request** and, with `decisions` `issue` or `pr`, **The decisions** there; from an issue, **The finish from an issue** from step 2; from a pull
  request, **The push** in `from-pr.md`.
- `decisions`: look the pull request up with `gh pr view <branch> --json number,url,state`. An open one goes to **The
  decisions** in `finish.md` with its number. With none, open it first: standalone **The pull request** in
  `finish.md`, from an issue step 3 of **The finish from an issue**.
- `done`: standalone, **Report to the user** in `standalone.md`; from an issue, return `finished`; from a pull
  request, **Cleaning up and the report** in `from-pr.md`; a sync, hand back `finished` as **What it hands back** in
  `merge-task.md` says.
