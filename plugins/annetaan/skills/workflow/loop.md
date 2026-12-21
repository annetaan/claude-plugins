# The loop

> `$FLOW` in this file is the directory it is in, `<skills>/workflow`, written out as **Paths: `$FLOW`** in `SKILL.md` says. `<plugin>` is the plugin's directory, as the `SKILL.md` that reads this file declares it.

A run works the tasks of `<WORKDIR>/plan.md` one at a time, in order. Nothing runs in parallel, because there is one
working tree. A task is **Implement**, **Review**, **Respond**, back to **Review**, then **Commit** on approve, and one
task is one commit. The file that runs the loop says with which scope, `task-<k>` for task `<k>` of the plan or
`merge` for a merge, and how each ending lands for it. `tasks` of `flow.sh status <WT>` lists the task names in
order, and its `next` and `scope` name the step and the task.

## Implement

**One implementation session covers the whole run.** This section is where each task reaches it, after the commit of
the task before is checked, so that the progress holds that commit:

```bash
<plugin>/scripts/flow.sh prompt <WT> work <scope>
```

When no live session is left (**Agents** in `SKILL.md`), make the `Agent` call with its line. Otherwise `SendMessage`
the line to the live session (**The prompts** in `SKILL.md`). The prompt names the design, the plan, the task's
detail, the start point, the branch, the progress, the review files and a `Scratch:` directory, asks for
`<scope>-evidence.md`, and asks for screenshots when the change shows on screen, the before shot first, saved in
`<WORKDIR>` for **The work report** in `finish.md`.

**Task 1 needs no detailing.** The design session wrote `<WORKDIR>/detail/task-1.md` against the repository in the
state task 1 starts from. A run from an issue has no detail file: the issue body in `<WORKDIR>/design.md` is the
detail of its one task.

**From task 2 on, the design session details the task first.** You asked for that detail in **Commit** of the task
before, in the same message as the commit, so it runs while the commit does. Wait until both have reported. When
`next` of `flow.sh status <WT>` is `detail`, `<WORKDIR>/detail/task-<k>.md` is missing: ask the design session for it
with `<plugin>/scripts/flow.sh prompt <WT> detail task-<k>` through **Sending to the design session** in `SKILL.md`,
and wait for its report. An answer that says a boundary no longer holds goes to **When the plan breaks**, before
anyone writes code against it. A merge has no detail file: `<WORKDIR>/merge.md` takes the place of the design, the
plan and the detail (`merge-task.md`).

Check that the tests pass before you send anything to review. `flow.sh seats` in **Review** checks the rest of the handover.

**When the implementation session's context runs out** and a new session takes over (**Agents** in `SKILL.md`), append
one line to `<WORKDIR>/restarts.md`: the scope, the
round, and that the context ran out. The work report says so (`finish.md`), and so does the report to the user.

## Review

The same steps run for a task and for the merge task. `<scope>` is `task-<k>` or `merge`. Every session, yours and the seats', stays in `<WT>`. Only `flow.sh` enters a seat's worktree.

`<r>` in this section is the scope's next round, the `round` that `flow.sh seats` and `flow.sh verify` print. The scope is `merge` while a merge is in progress and the `scope` of `flow.sh status <WT>`, `task-<k>`, otherwise.

1. **Send to every seat of the level in one message.** Every seat is an `annetaan:workflow-reviewer` session that lives for the run (**Agents** in `SKILL.md`), and writes `<scope>-round-<r>-<seat>.md`, its seat file. In round 1, run

   ```bash
   <plugin>/scripts/flow.sh seats <WT> <scope>
   ```

   It writes a `seat` prompt for each seat with no seat file of round `<r>`. Send every line of its `prompts` in one message, so the seats run in parallel: `Agent` with the entry's `model`, `effort` and `fallback` on the first scope of the run or when no live seat is left, `SendMessage` to the live seat otherwise (**The prompts** in `SKILL.md`). An empty `prompts` goes to step 2. The prompt says what the review reads: a task `git diff HEAD` plus the untracked files, with the earlier tasks committed under HEAD, and a merge each conflicted file against both sides. Its stops write no prompt: `no-evidence` asks the implementation session for the file in `file`, and `committed` (`<k>` or more commits since the start in `task-<k>`, or in a merge `MERGE_HEAD` gone) and `no-change` (a clean tree) go to it in one line with the `message`, asking what happened. Run `seats` again once it answers.

**Every round after that goes to each seat with `SendMessage`**, all in one message: run `<plugin>/scripts/flow.sh prompt <WT> again <scope>` once and send its line to every seat. It names the reply, the evidence and the round file of the last round, and each seat's file of round `<r>`. The seats live for the run, so each remembers what it tried, its probes are still there, and it diffs the tree it reviewed last against the tree now.

**When no seat reports**, in round `<r>`, run `flow.sh seats` again, once, and start each seat it names with its `Agent` call, as in round 1. A seat whose seat file of round `<r>` is already under `<WORKDIR>/review/` gets no prompt. From round 2 on, the prompt is a restart's: it names the reply and the round file of the last round, names the evidence as **A review round** in `review-files.md` defines it, and asks for the whole change, since the seat has no earlier snapshot. The seats started again remember only from round `<r>` on, and every later round goes to them by `SendMessage`. When none reports again, stop as the entry's file says for the round cap.

2. **When every seat has reported**, run `<plugin>/scripts/flow.sh verify <WT> <scope>`, with `--fallback b` when seat b runs on its fallback, and the Bash tool's `timeout` set to 600000, because it runs every probe in turn. It runs again the command of each finding the last round left open and of each finding in the seat files of round `<r>`, sorts them by the probe's exit, and writes the draft `<WORKDIR>/drafts/<scope>-round-<r>.md` (see `$FLOW/review-files.md`, **A draft**). Its JSON carries the last 40 lines of each run as `output`, and `dropouts` the seats of the run with no seat file. A call the timeout cut off is run again with `run_in_background`, and you wait for its exit. **When the round holds nothing to judge**, no new finding, every earlier one `resolved`, no dropout and `## Not run` `None.` in every seat file, `verify` writes the judgement file itself and runs `flow.sh round` on it: `judged` holds what `round` printed, and you act on it as on step 4's. Otherwise `judged` is null.
3. **Keep, drop, merge, from the draft.** The draft already sorts by the exit: an earlier finding is `resolved`, `stands` or `stands again`, a new finding that exited non-zero is under `## New findings`, and the rest is under `## Dropped`. What is left is judgement. Keep a new finding when its `output` shows a failure that breaks the intent: the design, its criteria, the plan and the task's detail, read from `<WORKDIR>/design.md`, `<WORKDIR>/plan.md` and `<WORKDIR>/detail/task-<k>.md`, or from `<WORKDIR>/merge.md` in a merge. **Drop the rest with the reason.** Findings with one root cause become one entry that names every seat. Write `Breaks:` for each finding kept, and the `Seats:` line, a dropout said there. An earlier finding marked `reply: disagree` is judged against the intent: a `disagree` whose reason shows the failure does not break the intent is `resolved`, with the reason quoted. **There is no judge.** Anything under `## Not run` that no seat could run goes to `## Not run`. You write this judgement into the judgement file of step 4, not into the round file: `flow.sh round` writes the round file from it, with every finding of every seat that you kept. In a run whose `decisions` of `flow.sh status <WT>` is `ask`, a new finding titled `Decision:` is judged by the user, as **The decisions in review** in `$FLOW/ask.md` says.
4. **Write the judgement file** `<WORKDIR>/drafts/<scope>-round-<r>-judgement.md` with Write, in the shape `<plugin>/scripts/flow.sh --help` gives and by **A review round** in `$FLOW/review-files.md`: `Seats:` (the model each seat ran on, a fallback and a dropout said here), `## Keep`, `## Drop`, `## Earlier` and `## Not run`. Then run `<plugin>/scripts/flow.sh round <WT> <scope> <absolute path of the judgement file>`. It writes the round file and its verdict, and `prompt`, the prompt of the next turn: `commit` on `approve`, `respond` below the cap, null at the cap. You act on `verdict` and `cap`. `no-draft` means there is no draft of round `<r>`: run step 2, then `round` again. `judgement` names a `line` of the judgement file, a `why` and the `fix`: fix that line as `fix` says and run `round` again. `no-evidence` means the judgement keeps nothing and leaves nothing standing, but the evidence of the latest code change is missing: `SendMessage` the implementation session for the file named in `file`, as step 1 does, and run `round` again once the file is there.

`approve` goes to **Commit**. Otherwise `cap`, as `flow.sh round` prints it, decides: true stops as **The round cap** says, false goes to **Respond**.

## Respond

`SendMessage` the line of the `respond` prompt `flow.sh round` wrote to the implementation session. It
names the round file just written, the reply and the evidence that go next to it, and **After two failed fixes** in
`<plugin>/shared/judgement.md` for a finding marked `stands again`.

Go back to **Review**.

## Commit

The line of the `commit` prompt `flow.sh round` wrote goes to the implementation session by
`SendMessage`, or by `Agent` with the `model`, `effort` and `fallback` it printed when no session is left. A task
becomes one commit, and the empty `git status --porcelain` is checked. In a run from an issue or a sync the report
ends with the handover notes.

**When tasks are left, ask the design session for the next detail in the same message**: on a standalone run, run
`<plugin>/scripts/flow.sh prompt <WT> detail task-<k+1>` as well, and send its line to the design session through
**Sending to the design session** in `SKILL.md`, beside the `commit` line in the same message, so the detail runs
while the commit does. The approved change is what the commit takes, so the working tree already holds the code task
`<k+1>` starts from. A run from an issue has one task and asks for no detail.

Check it yourself with `<plugin>/scripts/flow.sh status <WT>`: `progress` holds one commit per task done since `<START>`, `dirty` is false, and `branch` has not moved. Anything left in the working tree needs an explanation from the implementation session. Screenshots inside `<WORKDIR>` are ignored by git and can stay.

**When the commit report has a `check wanted:` line**, append each one word for word to `<WORKDIR>/checks.md`. The work report gathers them from there (`finish.md`).

**Give the user a one-line progress report**: `task <k>/<N> done: <short SHA> <commit subject>`, `<N>` the length of `tasks`. A long context can be summarised away.

The implementation session and the seats stay alive for the next task, and the seats' worktrees stay beside `<WT>`, re-pointed by the next `flow.sh run`. The next task starts at **Implement**. After the last task's commit, the entry's file says what comes next.

## When the plan breaks

When the detail pass says a boundary no longer holds, or the implementation session reports that the design will not work for the task at hand, stop that task and have the design session **redraw the remaining tasks**: one line through **Sending to the design session** in `SKILL.md` that names `<WORKDIR>/plan.md` and what broke. The design session rewrites the tasks not yet committed in that file, with their details, and reports the new task names. Tell the user the new plan in one message and go on without waiting: `flow.sh status <WT>` walks the rewritten plan. A change to the design itself ends the loop as the entry's file says.

When the implementation session reports a before-run that does not match its label, a `changes` check that passes before the change or a `keeps` check that fails before it, no code of the task has been written yet. Send the criterion, the command and what it printed to the design session in one line through **Sending to the design session** in `SKILL.md`, naming `<WORKDIR>/detail/task-<k>.md`, or `<WORKDIR>/design.md` for a criterion of the design. The design session fixes the criterion, or redraws as above, and the task starts again from the new detail in the live implementation session. On a standalone run whose `<WORKDIR>/design.md` changed, run `issue.sh design <issue> --design <WORKDIR>/design.md` again, as **The open questions and the start message** in `standalone.md` says. In a run from an issue, the mismatch comes as `Diverged:` and goes where the entry's file sends a `Diverged:` report. A merge takes no before-run (`roles/work.md`, **Implementing**).

## The round cap

**Five round files of one scope without `approve`, counted by `cap`, per task and for `merge` alike.** The cap is a brake with a fixed number, and it is not a promise. When `cap`, as `flow.sh round` prints it, is true after a round that is not `approve`, stop as the entry's file says.

**If the user says stop at any point, stop** as the entry's file says.
