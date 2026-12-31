# Where the run stands

> This file is read by the main session that loaded the workflow skill after a context summary and on every resume (`from-run.md`). The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

A context summary keeps none of the run's values, and a resumed session starts with none. `flow.sh status` reads them
back and names the step to run next.

## The values

1. **After a context summary**, run `git rev-parse --show-toplevel`.
   When it prints another path than the last `worktree` line names, enter that worktree again (**The worktree** step 4
   in `worktree.md`). A resume has entered it already. In an auto run whose last `worktree` line names a worktree that is
   gone, a conflict try was cleaned up, or the run itself: take `<WT>` from the last `conflict try` line, or from that
   `worktree` line when there is none. When this `<WT>` is there, enter it. When it is gone too, the run is merged and
   cleaned up: take **After a context summary** in `auto.md`, and nothing else here.
2. Run `$FLOW/scripts/flow.sh status <WT>`, and read the entry's file again: `from-issue.md` or
   `from-pr.md`.
   - From it come `base`, `mode`, `start` as `<START>`, `workdir` as `<WORKDIR>`, both written out in full, `agents` and
     `seats` for each agent's model and effort, `files`, `tasks` and `progress`. A run from an issue adds `issue`,
     `decisions` and `pullRequest`, the `number` of its pull request and the `commit` it was recorded at, null until
     then. A run from a pull request adds `pr` and `head`.
   - In a run from an issue, `designSession` comes from it. While it is null, and at the step `approaches`, `runners` come from
     `<plugin>/scripts/settings.sh show <WT>` run again, its `level` and `source` left unused, because `run.json` holds them.
   - `next` is the step to run, and `scope` the scope it runs in, `task-<k>` or `merge`, null outside the loop. In a
     scope, `round`, `cap`, `verdict`, `open`, `seatFiles` and `evidence` are the scope's state.
3. **Which sessions are alive**: after a context summary, each session whose handle the conversation still shows; on
   a resume none, except a design session on `agy`. The first call to a session that is not alive is an `Agent` call
   with the line of `flow.sh prompt` (**Agents** and **The prompts** in `SKILL.md`). A turn to the design session goes
   through **Sending to the design session** in `SKILL.md`, which starts a fresh one when none is alive.

A `stop` with `no-run` means the summary came before **Begin** in `SKILL.md`. In a run from an issue with no
`issue #<n> taken <url> mode <mode>` line, run **The issue** in `from-issue.md` first. Go on at **Begin**, with `level` and
`source` from the last `level <level> (<source>)` line, `--issue` and `--mode` from that `issue` line, and `--decisions`, in
every mode but `ask`, from `<plugin>/scripts/settings.sh show <WT>` run again. From a pull request, `--mode` is `auto`
in a conflict try, when a `conflict try` line stands before the last `worktree` line, and `normal` otherwise.

## The step

Run the section `next` names, then go on with the entry's flow from there. A line that names no entry holds for every
entry that prints the code.

- `design`: **Design** in `from-issue.md`.
- `approaches`: `approaches.md` from **The loop**, whose `flow.sh approaches <WT>` names the step inside it.
- `design-file`: the issue may be cut or closed already. When `<WORKDIR>/nothing-left.md` exists, **Nothing left** in
  `from-issue.md`. When `<WORKDIR>/prompts/design.md` holds `Cut: allowed`, **Whether it was cut** in `cut.md`.
  Otherwise ask the design session through **Sending to the design session** in `SKILL.md` for `<WORKDIR>/design.md`, or, when
  `files.design` is set, for one that passes `flow.sh lint`.
- `plan-file`: ask the design session through **Sending to the design session** in `SKILL.md` for `<WORKDIR>/plan.md`, or for a plan that passes `flow.sh lint`, and for `<WORKDIR>/detail/task-1.md`, whichever `files` shows missing; then `flow.sh status <WT>` again.
- `open-questions`: the open questions of `<WORKDIR>/design.md`, forks of `## Approaches` among them, that carry no `Answered:` line, then the rest of **The
  open questions and the start message** and **The branch** in `from-issue.md`.
- `merge-task`: **The merge task** in `merge-task.md` from **The design**, with the values its caller gives:
  in a run from an issue **Bringing the base in** in `from-issue.md`, from a pull request **The merge** in `from-pr.md`.
- `detail`: `flow.sh prompt <WT> detail <scope>` through **Sending to the design session** in `SKILL.md`, then **Implement** in `loop.md` once `<WORKDIR>/detail/task-<k>.md` is there.
- `implement`: **Implement** in `loop.md` for the task `scope` names.
- `seats`: step 1 of **Review** in `loop.md`.
- `verify`: step 2 of **Review** in `loop.md`.
- `respond`: `flow.sh prompt <WT> respond <scope>`, then **Respond** in `loop.md`. With no implementation session alive, run `flow.sh prompt <WT> work <scope>`
  instead and make its `Agent` call.
- `round-cap`: in a run from an issue, **The round cap** in `from-issue.md`; from a pull request, **Stopping** in `merge-task.md`. When the user already said keep going in
  this run, `respond`.
- `commit`: `flow.sh prompt <WT> commit <scope>`, then **Commit** in `loop.md`; with `files.notApproved` set, step 2 of **The round cap** in `from-issue.md`.
- `bring-base-in`: in a run from an issue, **Bringing the base in** in `from-issue.md`, then the finish from **The work report**
  in `finish.md`; from a pull request, **The merge** in `from-pr.md`.
- `push`: from a pull request, **The push** in `from-pr.md`. In a run from an issue:
  - with `pullRequest` null, `flow.sh record` of **The work report** in `finish.md`, then **The pull
    request** and, when `decisions` is not null, **The decisions** there.
  - with `pullRequest` set, commits followed an earlier finish, and `log.md` may describe only the earlier ones:
    **Bringing the base in** in `from-issue.md`, then the finish from **The work report** in `finish.md`.
- `pull-request` with `pullRequest` set: the push is done and the record is not. **The pull request** in `finish.md`,
  whose push then changes nothing, with `--draft` on a `gh pr create` when `files.notApproved` is set, then **The
  decisions** there when `decisions` is not null.
- `pull-request` with `pullRequest` null: run `flow.sh pull-request <WT>`.
  - `ok`: `flow.sh status <WT>` again.
  - `no-pull-request`: **The pull request** in `finish.md`, with `--draft` when `files.notApproved` is set, then **The
    decisions** there when `decisions` is not null.
  - `gh`: run it once more. On a second one, quote `message` and go to **Report to the user** in `from-issue.md`.
- `decisions`: **The decisions** in `finish.md` with `pullRequest.number` as `<m>`, from its step 1, also when
  `files.decisions` is set: that file may describe only earlier commits, and seat a keeps its entries that still stand.
  When this session's own `flow.sh decisions` already ended in a stop or a non-zero exit and its message is kept, try
  its step 2 once more, and then go on whatever it prints, in an auto run to `auto.md` and in any other to **Report to
  the user** in `from-issue.md`.
- `done`: in an auto run from an issue, `auto.md`; in any other run from an issue, **Report to the user** in `from-issue.md`, with the URL that
  `gh pr view <pullRequest.number> --json url` prints; from a pull request, **Cleaning up and the report**
  in `from-pr.md`.
