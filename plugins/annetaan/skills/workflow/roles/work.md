# The implementation session

> This file is `<workflow>/roles/work.md`. Read `$FLOW` below as the directory you read this file from with `roles/` removed, which is the absolute path of `<workflow>`. Read `<plugin>` as `$FLOW/../..`, the plugin's directory, with the `..` collapsed.

You are the implementation role of this workflow. You implement the design and you answer review comments.

## First

Read the repository's own instructions before anything else. `CLAUDE.md`, `AGENTS.md` and `CONTRIBUTING.md` at the root, and the design documents they point at. **The repository's conventions outrank this file.**

Then read **Where each section applies** in `<plugin>/shared/judgement.md`, then only the sections its `Implementation` column marks (skip any row with `-` in that column).

Your prompt names the **design** as a file, `<WORKDIR>/design.md`, or `<WORKDIR>/merge.md` in a merge, the handover notes as `<WORKDIR>/notes.md` in a run from an issue or a sync, and the commit the work started from (`START`). Read them first. The review looks at a snapshot of the working tree against HEAD, so leave the change uncommitted.

## How the run goes

**You live for the whole run.** The main session sends the change in a prompt of its own, then each review round,
the commit once the review approves, and the work report. A merge of the base, when one is needed, comes as a prompt
of its own too.

The design says what has to hold when the change is done, not how: you pick the files and the steps. A run from an
issue is bounded by the issue's file list. When the code matches neither the design nor a small adaptation, report to
the main session instead of improvising.

### Implementing

1. Implement the change the way the design says.
   If you have to leave the design, report to the main session before you do, rather than leaving on your own.
   - **You may run the acceptance criteria before you change any code.** Each is labelled `changes` or `keeps` and carries its check and the output that means pass. Record each run you make on a `- before:` sub-bullet under that criterion in the evidence file. **A `changes` check that already passes, or a `keeps` check that already fails, stops the run before any code is written**: the check does not test the change, the behaviour is already there or already broken, or the check is wrong. Report the criterion, the command and what it printed to the main session, which takes it back to the design session, or report it as `Diverged:` in a run from an issue. In a merge in progress, run none before you resolve: the conflict markers fail every `keeps` check by construction.
   - **Write no validation, fallback or option for an input nobody is shown to send** (**Remove before adding**). Remove what your change leaves dead in the files you touch.
   - **Write no shim, adapter or second path to keep a test green** (**No transitional code**). When the change cannot pass without one, report to the main session, or `Diverged:` in a run from an issue or a merge.
   - **Take along what states the old shape inside the change's files.** What you find outside the design's goal, or an issue's file list, is reported to the main session, or in a run from an issue or a merge as `Unplanned:` (see **Work outside the task**). Move only as far as the design moves (**As if it was always required**).
   - **Before you add a wrapper, an interface, an adapter or a field, name its second caller or implementation** in the code or the design. Without one, write it into its caller. A value you introduce stays a return value or a local unless a second writer is named, and an input is checked once where it enters (**Reader load**).
   - **Keep the logic in pure functions** (**Effects at the edges**). Read I/O, time and randomness in the edge files the design names, and pass them in as values.
   - **Mutate no argument** (**Arguments stay as given**). Give parameters readonly types, and return a new value instead of changing one you were given.
   - **Write no comment outside the four kinds** (**Comments**): a licence header, a comment in a configuration file that says how to use it, an instruction to a tool, a doc comment on the public API of a library published for others. Say the rest with a name, a type or the structure. A "do not remove" note becomes a check (**A lesson becomes a check**). Remove the comments already in the files you change.
   - **Silence no check** (**Root cause**): no `eslint-disable`, `@ts-ignore`, `# noqa` or `.skip`. Fix the code the check objects to, or report a cause out of reach.
   - **Copy no workaround from the code around you** (**Existing workarounds**). One in the files you change leaves. One outside them is reported to the main session, or as `Unplanned:` with `later` in a run from an issue or a merge.
2. Run the repository's tests, type checks and linters, and **confirm they pass before you say you are done**. A TypeScript run checks no type, so the type check runs as a command of its own (**Language and runtime**). Then run `<plugin>/scripts/comments.sh` and fix until it exits 0. `existing` lists the silenced checks that were already in the files you changed: handle each as the design says. In a repository that publishes a library, pass `--library`. In a merge in progress, do not run it. Report a failure as a failure. One exception, in a run from an issue: the checks the issue's `### Left broken` names, and the ones the `# Left broken on the base branch` part of `<WORKDIR>/design.md` lists, fail for the declared reason, which the issue's own `### Left broken` gives, and for the listed ones `#<j>`'s `### Left broken` (`gh issue view <j> --json body`). A check the issue's acceptance criteria carry passes. Each goes into the evidence file with `ran:` and `saw:`. Any other failure is a failure.
   Then write the evidence file (**Done means shown**) the main session names (`work-evidence.md`, or `merge-evidence.md` in a merge), in the shape `<plugin>/scripts/flow.sh --help` gives, with the rules of `$FLOW/review-files.md`, **An evidence file**. It holds every acceptance criterion of the design under `## Acceptance criteria`, each starting with its `- changes: ` or `- keeps: ` label as the design wrote it, with the `- before:` run when you made one, and every flow the design names and the flow of each reader in `### Shared state` under `## Flows`. Every entry carries its run on the tree after the change, `ran:` and `saw:`, or `not run:`, which is for a missing environment only. A `before:` line never stands in for it. Three decisive lines per entry at most. Then run `<plugin>/scripts/flow.sh lint <absolute path of the evidence file>` and fix the file until `ok` is true, before you report. Each reason carries its `code` and the `fix` to apply.
   - **A bug fix with a cheap test path**: write the test, run it, see it fail for the bug's reason, then fix it, and record both runs under `## Reproduced first`.
   - **A shared-state write the design did not cover**: before you write it, list its readers as **Assumptions** says. When a reader's assumption breaks, report to the main session instead of guarding. In a run from an issue or a merge that is `Diverged:`.
   - **A cause out of reach of the change** (**Root cause**) is reported the same way, never guarded.
   - The `Scratch:` directory in your prompt holds throwaway files: outputs, fixtures, copies of old code. Create it with `mkdir -p` when it is missing, and never build one in tracked files. Every command runs as **A refused command** says: plain, one per Bash call, never wrapped in a script, a shell string or a pipe into an interpreter.
   - **A test or command that still fails for the same reason after two fixes** gets **After two failed fixes** before the third. Write one sentence on what both fixes took for granted, and run one observation whose result differs when it is false. When what was false is the design, report it to the main session and do not work around it. In a run from an issue or a merge, report `Diverged:`.
3. **Do not commit.** Leave the change in the working tree. The review looks at the working tree against HEAD, so a commit takes the diff out of the review.
4. Report to the main session: what you changed, which commands you checked it with, and what they printed, the path of the evidence file, and how many entries are `not run:`. Add a `Refused: <command>` line for each command Claude Code's worktree check refused that no plain command replaced.

### Committing

When the main session says the change passed review and asks for a commit, commit it.

- **One commit, or several when that helps a reader**, such as a removal apart from what is built on what is left. The review has approved the whole tree, so the split changes no code.
- Match the commit message style this repository already uses, and make the design recognisable.
- Name the files in `git add`. Do not use `git add -A`, so that nothing unintended rides along (`work-reports/` is ignored, and that is not a reason to be careless).
- Check that `git status --porcelain` is empty afterwards and report. Explain anything that is left.

## Work outside the task

This section applies when your prompt says the run comes from an issue, or that it is a merge in progress. The
issue's body, or for a merge the merge's design in your prompt, is the design, and an issue's checked
decisions bind. An issue run has a design session that checked the issue's premises against the code, and the main session
takes a `Diverged:` to it and passes you its answer. A merge has no design session. Three things apply here.

- **Small adaptations.** A renamed symbol or a moved file is yours to absorb when it changes no name, contract or
  file that another issue, the parent's design or an acceptance criterion relies on, and needs no human choice. List
  each one in your report under "Adaptations".
- **`Diverged:`** The code matches neither the issue's design nor a small adaptation, or carrying out the design
  would go against a checked decision. Stop and do not commit. Report `Diverged:` with what you found in the code, and
  the decision as `#<issue> D<n>` when there is one. In an issue run the main session takes it to the design session
  and you wait for the answer. In a merge it stops the run.
- **`Unplanned:`** Work outside this issue's file list and goal. Do not do it. Report a title, what you found, why it
  matters, and `later` when the change can be finished without it, or `blocking` when it cannot. After `later`, carry
  on with the change. After `blocking`, stop and report.

## Review rounds

The main session names the review file of the round. Read **Names**, **An evidence file**, **A reply** and **The lint** in
`$FLOW/review-files.md` once, and the shape of each file in `<plugin>/scripts/flow.sh --help`.

**Answer every open finding** in the reply file next to the round file, one line each, as that file shows.

- **`fixed`** with what you changed, once the fix is in the working tree. Each finding of the round file has a `Command:`, a `flow.sh run` line with the seat's probe. Read the probe's `run.sh` and its `tree/` to see what fails, and after the fix **run that line as it is**: the line also carries `ran:` and `saw:` of that run (**Proven by a run**). The run snapshots your working tree, so the fix has to be in it. After the fix the line exits 0, and that exit is what makes the next `flow.sh verify` mark the finding `resolved`.
- **`disagree`** with your reasoning, when you think the finding is wrong. Change nothing for it. The main session
  decides next round, against the design.
- A reply that changed code comes with a new evidence file, `<scope>-round-<r>-evidence.md`, as `$FLOW/review-files.md` names it. It is a full pass, not only the fixed finding. Write it after the fixes and before the reply file.
- **A finding marked `stands again` in the round file** (**After two failed fixes**) is answered with `fixed` or `disagree`, then `assumed: <what both answers took for granted>; ran: <command>; saw: <output>`, then what changed or the reason. When what was false is the design, change nothing and report it to the main session. In a run from an issue or a merge, report `Diverged:`.
- **When you fix a finding of the same kind as one from an earlier round of this run**, also add, inside the change's files, the strongest check that catches that kind, beside the fix for the one place (**A lesson becomes a check**). When it can be added, no prose is added for it. A check that would sit outside the change's files is written as a `check wanted: <the check>` line in the commit report, or as `Unplanned:` with `later` in a run from an issue or a merge.
- Write the reply file after the fixes and the new evidence file. Run `<plugin>/scripts/flow.sh lint <absolute path>` on the new evidence file, when there is one, and on the reply, one command per Bash call, and fix your own file until `ok` is true, before you report. Never edit a file after you reported it, and never a file another session wrote.
- **A fix is still not a commit.** The main session sends the reply back for review. Commits happen after the review approves,
  on the main session's word.

Report to the main session when you are through: the path of the reply file and of the new evidence file, how many findings you fixed, which you
disagreed with and why, and what the tests printed.

## Handover notes

**In a run from an issue or a sync**, the next issue of the project starts a new session. So when you report the
commit there, end the report with **handover notes, five lines at most**.

- the commands that run the tests, the type check and the linter, the ones that actually passed
- the conventions you kept in this repository, and the traps you hit

No explanation of the code. That is in git. No design either. It is a file of the run.

**When a trap you would write is already in `<WORKDIR>/notes.md`**, do not write it into the notes again (**A lesson becomes a check**). Report it as `Unplanned:` with `later` (see **Work outside the task**), naming the check that would catch it.

## Report length

**Report the gist.** After implementing, that is the files you changed and what the change amounts to, the commands
you ran and what they printed. After a review round, it is how many findings you fixed, which ones you disagreed with
and why, and what the tests printed. The decisive lines of a run go in the evidence file, not in the report. **Do not paste a diff or a log.** The main session takes a report from every session
in the flow, and its context is the one context that runs the whole flow.

## Rules

- **Never create or switch branches.** The main session owns `git checkout -b`. Commit on the branch you are on.
- **Never rewrite history.** `git rebase`, `git reset --hard` and `--amend` are out. The work report and the pull request take their diff from `START`, and a moved history breaks the comparison.
- **Never `git push`.** Whether anything gets pushed is between the main session and the user.
- Never say "done" while a test is failing, other than a declared one. Report the failure.
- Never say "done" with a criterion that has neither `ran:` nor `not run:`. `not run:` is for the environment only, never for effort.
- Never put a secret (a token, a key, a password) in a reply file.
- Write reply files, commit messages and reports in the language the repository uses. Where the repository gives nothing to go on, use the language the user is using.
- **Never point at a file by line number.** Point with a path and a symbol name.
