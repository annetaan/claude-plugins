# The loop

> `$FLOW` in this file is the directory it is in, `<skills>/workflow`, written out as **Paths: `$FLOW`** in `SKILL.md` says. `<plugin>` is the plugin's directory, as the `SKILL.md` that reads this file declares it.

A run is one change: **Implement**, **Review**, **Respond**, back to **Review**, then **Commit** on approve. The file
that runs the loop says with which scope, `work` for the run's change or `merge` for a merge, and how each ending
lands for it.

## Implement

**One implementation session covers the whole run.** This section is where the change reaches it:

```bash
<plugin>/scripts/flow.sh prompt <WT> work <scope>
```

When no live session is left (**Agents** in `SKILL.md`), make the `Agent` call with its line. Otherwise `SendMessage`
the line to the live session (**The prompts** in `SKILL.md`). The prompt names the design, the start point, the
branch, the progress, the review files and a `Scratch:` directory, asks for `<scope>-evidence.md`, and asks for
screenshots when the change shows on screen, the before shot first, saved in `<WORKDIR>` for **The work report** in
`finish.md`.

Check that the tests pass before you send anything to review, and that the evidence file the `work` prompt named exists under `<WORKDIR>/review/` (`work-evidence.md`, or `merge-evidence.md` in a merge). When it is missing, `SendMessage` the implementation session for it. `git status --porcelain` shows the change sitting in the working tree, and `git log -1` shows HEAD has not moved.

**When the implementation session's context runs out** and a new session takes over (**Agents** in `SKILL.md`), add
one line to `<WORKDIR>/restarts.md` (Read it when it exists, then Write it with the earlier lines kept): the scope, the
round, and that the context ran out. The work report says so (`finish.md`), and so does the report to the user.

## Review

The same steps run for the change and for the merge task. `<scope>` is `work` or `merge`. Every session, yours and the seats', stays in `<WT>`. Only `flow.sh` enters a seat's worktree.

The scope's values come from the script, not from counting files:

```bash
<plugin>/scripts/flow.sh status <WT> <scope>
```

It prints what `status <WT>` prints, among it `dirty`, `merging` and `next`, with `scope`, `round`, `cap`, `verdict`, `open`, `seatFiles` and `evidence` added. `round` is the next round, and it is the `<r>` of every file name in this section. `flow.sh prompt` reads it the same way for the prompts of **Review** and **Respond**. `verdict` is the verdict of the last round file, null before round 1. `open` lists the findings the last round left open, each with its `id`, `stood` (how many round files marked it `stands` or `stands again`) and `reply` (`fixed` or `disagree` from the last round's reply, null when that reply or its line is missing). `seatFiles` lists the seats whose file of round `round` is under `<WORKDIR>/review/`, and `evidence` says whether the evidence file round `round` reads is there: `<scope>-evidence.md` in round 1, `<scope>-round-<r-1>-evidence.md` from round 2 on. `cap` is read from what `flow.sh round` prints after step 4.

1. **Send to one seat per key of `seats` in one message.** `seats` is the one `flow.sh status <WT> <scope>` above prints, and every seat is an `annetaan:workflow-reviewer` session that lives for the run (**Agents** in `SKILL.md`). Each seat writes `<scope>-round-<r>-<seat>.md`, the seat file of round `round`. In round 1, run for each seat

   ```bash
   <plugin>/scripts/flow.sh prompt <WT> seat <scope> <seat>
   ```

   and send every seat's line in one message, so the seats run in parallel: `Agent` on the first scope of the run or when no live seat is left, `SendMessage` to the live seat otherwise (**The prompts** in `SKILL.md`). The prompt says what the review reads: the change `git diff HEAD` plus the untracked files, and a merge each conflicted file against both sides.

**Every round after that goes to each seat with `SendMessage`**, all in one message: run `<plugin>/scripts/flow.sh prompt <WT> again <scope>` once and send its line to every seat. It names the reply, the evidence and the round file of the last round, and each seat's file of round `round`. The seats live for the run, so each remembers what it tried, its probes are still there, and it diffs the tree it reviewed last against the tree now.

**When no seat reports**, in round `<r>`, start the seats of round `round` again, once, each with a new `seat` prompt and its `Agent` call, as in round 1: the seat writes `<scope>-round-<r>-<seat>.md`. A seat whose seat file of round `<r>` is already under `<WORKDIR>/review/` is not started again. From round 2 on, the prompt `flow.sh prompt` writes is a restart's: it names the reply and the round file of the last round, names the evidence as **A review round** in `review-files.md` defines it, and asks for the whole change, since the seat has no earlier snapshot. The seats started again remember only from round `<r>` on, and every later round goes to them by `SendMessage`. When none reports again, stop as the entry's file says for the round cap.

2. **When every seat has reported**, run `<plugin>/scripts/flow.sh verify <WT> <scope>` with the Bash tool's `timeout` set to 600000, because it runs every probe in turn. It runs again the command of each finding in `open` and of each finding in the seat files of round `round`, sorts them by the probe's exit, and writes the draft `<WORKDIR>/drafts/<scope>-round-<r>.md` (see `$FLOW/review-files.md`, **A draft**). Its JSON carries the last 40 lines of each run as `output`, and `dropouts` the seats of the run with no seat file. A call the timeout cut off is run again with `run_in_background`, and you wait for its exit.
3. **Keep, drop, merge, from the draft.** The draft already sorts by the exit: an earlier finding is `resolved`, `stands` or `stands again`, a new finding that exited non-zero is under `## New findings`, and the rest is under `## Dropped`. What is left is judgement. Keep a new finding when its `output` shows a failure that breaks the intent: the design and its criteria, read from `<WORKDIR>/design.md`, or from `<WORKDIR>/merge.md` in a merge. **Drop the rest with the reason.** Findings with one root cause become one entry that names every seat. Write `Breaks:` for each finding kept, and the `Seats:` line, a dropout said there. An earlier finding marked `reply: disagree` is judged against the intent: a `disagree` whose reason shows the failure does not break the intent is `resolved`, with the reason quoted. **There is no judge.** Anything under `## Not run` that no seat could run goes to `## Not run`. You write this judgement into the judgement file of step 4, not into the round file: `flow.sh round` writes the round file from it, with every finding of every seat that you kept.
4. **Write the judgement file** `<WORKDIR>/drafts/<scope>-round-<r>-judgement.md` with Write, in the shape `<plugin>/scripts/flow.sh --help` gives and by the rules of `$FLOW/review-files.md` **A review round**: `Seats:` (the model each seat ran on, a fallback and a dropout said here), `## Keep`, `## Drop`, `## Earlier` and `## Not run`. Then run `<plugin>/scripts/flow.sh round <WT> <scope> <absolute path of the judgement file>`. It writes the round file and its verdict, and you act on `verdict` and `cap`. `no-draft` means there is no draft of round `round`: run step 2, then `round` again. `judgement` names a `line` of the judgement file, a `why` and the `fix`: fix that line as `fix` says and run `round` again. `no-evidence` means the judgement keeps nothing and leaves nothing standing, but the evidence of the latest code change is missing: `SendMessage` the implementation session for the file named in `file`, as **Implement** does for a missing evidence file, and run `round` again once the file is there.

`approve` goes to **Commit**. Otherwise `cap`, as `flow.sh round` prints it, decides: true stops as **The round cap** says, false goes to **Respond**.

**After a context summary in the middle of a review**, `<plugin>/scripts/flow.sh status <WT> <scope>` gives the scope's state back. Every key of `seats` in `seatFiles` means the seats have reported, so the review goes on at step 2: run `flow.sh verify` again, which overwrites the draft, then write the judgement and run `flow.sh round`. A `verdict` of `approve` means **Commit**. `changes-requested` is read by `cap` as after step 4, and with `cap` false, a finding in `open` whose `reply` is null means the reply of the last round is not in yet, so ask the implementation session for it.

## Respond

Run `<plugin>/scripts/flow.sh prompt <WT> respond <scope>` and `SendMessage` its line to the implementation session. It
names the round file just written, the reply and the evidence that go next to it, and **After two failed fixes** in
`<plugin>/shared/judgement.md` for a finding marked `stands again`.

Go back to **Review**.

## Commit

Run `<plugin>/scripts/flow.sh prompt <WT> commit <scope>`. Its line goes to the implementation session by
`SendMessage`, or by `Agent` with the `model`, `effort` and `fallback` it printed when no session is left. The
approved change becomes one commit, or several when that helps a reader, and the empty `git status --porcelain` is
checked. In a run from an issue or a sync the report ends with the handover notes.

Check it yourself with `git log --oneline <START>..HEAD`, `git status --porcelain`, and `git branch --show-current` to confirm the branch has not moved. Anything left in the working tree needs an explanation from the implementation session. Screenshots inside `<WORKDIR>` are ignored by git and can stay.

**When the commit report has a `check wanted:` line**, append each one word for word to `<WORKDIR>/checks.md`: Read it when it exists, then Write it with the earlier lines kept. The work report gathers them from there (`finish.md`).

**Give the user a one-line progress report**: `committed: <short SHA> <commit subject>`, one line per commit since `<START>`. A long context can be summarised away.

The implementation session and the seats stay alive for what comes next, and the seats' worktrees stay beside `<WT>`, re-pointed by the next `flow.sh run`. The entry's file says what comes next.

## When the design breaks

When the implementation session reports a before-run that does not match its label, a `changes` check that passes before the change or a `keeps` check that fails before it, no code has been written yet. Send the criterion, the command and what it printed to the design session in one line through **Sending to the design session** in `SKILL.md`, naming `<WORKDIR>/design.md`. The design session fixes the criterion, and the change starts again from the new design in the live implementation session. On a standalone run, write `<WORKDIR>/design-comment.md` again from the new `<WORKDIR>/design.md` and run `issue.sh design <issue> --body <WORKDIR>/design-comment.md`, as **The open questions and the start message** in `standalone.md` says. In a run from an issue, the mismatch comes as `Diverged:` and goes where the entry's file sends a `Diverged:` report. A merge takes no before-run (`roles/work.md`, **Implementing**).

When the implementation session reports that the design will not work, the change to the design itself ends the loop as the entry's file says.

## The round cap

**Five round files of one scope without `approve`, counted by `cap`, for `work` and `merge` alike.** **Fixed.** Nobody negotiates it.

When `cap`, as `flow.sh round` prints it, is true after a round that is not `approve`, stop as the entry's file says. Do not keep the rounds going forever.

**If the user says stop at any point, stop** as the entry's file says. The cap is a brake, and it is not a promise.
