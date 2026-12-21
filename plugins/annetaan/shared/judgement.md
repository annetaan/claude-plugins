# How to judge a fork, a change and a fix

## Reading this file

> This file is read by every role of the workflow skill and of the pj skills, after the repository's own instructions. Each role reads this section, its own list below, and only the sections that list names. The role file says where each record goes and how a human overturns it. **The repository's conventions outrank this file.** Roles of the workflow skill find it as `<plugin>/shared/judgement.md`, with `<plugin>` read as their own opening line says. The pj roles get its absolute path in their prompt. A file this one names by its bare name, such as `typescript.md`, sits next to it.

## For design

The design session of workflow, the planners of pj-plan and of pj-auto's split step, and the issue writer. Each section asks this of them:

- **What a human is asked**: every open question
- **Model decisions**: every fork it settles
- **Experiments**: a fork that turns on behaviour
- **Assumptions**: kept branches, shared state
- **Why existing behaviour is there**: a branch nobody is named for
- **Remove before adding**: what leaves, and in which task
- **As if it was always required**: the shape, and what moves with it
- **Reader load**: each new layer, each home of state
- **Language and runtime**: the language when none is settled, the runtime found, a new project's checks
- **Effects at the edges**: where I/O, time and randomness enter
- **Arguments stay as given**: the readonly types of each boundary
- **Comments**: a design that needs one is redrawn; the comments in a task's files leave with it
- **Documents**: no explaining document the request did not ask for
- **Every call has a row**: a design that replaces or routes every X: the search, and each X found with its row
- **Where to split**: the plan, the split into tasks, the cut into projects
- **Interfaces between tasks**: what one task makes and another uses, written out in full where both are drawn from
- **No transitional code**: a split that stays green only with it is one task; breakage a project declares
- **Existing workarounds**: never a pattern to ride on; one in the task's files leaves
- **Root cause**: the fix sits at the cause
- **A refused command**: experiments as plain commands; one refused with no plain form is `not run`
- **After two failed fixes**: a symptom fixed twice before, a lint failing after two fixes
- **A lesson becomes a check**: a repeated fix, a rule in the request, the strongest check that holds it
- **Done means shown**: the criteria and the flows

## For project review

The project reviewer of pj-auto's doctor step. Each section asks this of it:

- **What a human is asked**: a question it raises, an open decision a model can settle
- **Model decisions**: an open decision it settles, with its evidence
- **Assumptions**: a parent's kept branch, an issue's missing reader
- **Why existing behaviour is there**: a parent's kept branch nobody is named for
- **As if it was always required**: an outside contract a body keeps or drops against the parent's design
- **Comments**: a body that rewrites a comment stating the old shape instead of removing it
- **Where to split**: an issue that is two tasks
- **No transitional code**: a shim in a body, a breakage nobody closes
- **Root cause**: a fix drawn as a guard
- **A lesson becomes a check**: a "keep in sync" rule a body leaves as prose where a check holds it

## For implementation

The implementation session of workflow. Each section asks this of it:

- **Model decisions**: the language choice it works under
- **Assumptions**: a write the design did not cover
- **Why existing behaviour is there**: a branch or a workaround in its files, before it leaves
- **Remove before adding**: nothing for an input nobody is shown to send, dead code out
- **As if it was always required**: everything in the task that states the old shape
- **Reader load**: the code it writes
- **Language and runtime**: the type check, run apart from the code
- **Effects at the edges**: logic in pure functions
- **Arguments stay as given**: no argument mutated
- **Comments**: writes none outside the four kinds, removes those in the files it changes, runs the check
- **No transitional code**: no shim to stay green
- **Existing workarounds**: copies none, reports one outside the task
- **Root cause**: no guard in place of the cause, no silenced check
- **A refused command**: plain commands; a refused one with no plain form is `not run:` and `Refused:`, never a wrapper
- **After two failed fixes**: a test failing after two fixes, `stands again`
- **A lesson becomes a check**: a second finding of one kind, a repeated note
- **Done means shown**: the evidence file
- **Proven by a run**: answers with the finding's command

## For review

A review seat of workflow. Each section asks this of it:

- **Assumptions**: a reader the diff breaks, shown by a run
- **Why existing behaviour is there**: a branch the diff keeps or drops with no reason cited
- **As if it was always required**: what a search still finds stating the old shape
- **Effects at the edges**: an effect inside the logic, shown by a lint run or a test
- **Arguments stay as given**: a mutated argument, shown by a lint run, the type check or a test on a frozen input
- **Comments**: a comment outside the four kinds, shown by `comments.sh`; a `@ts-expect-error` outside a type test, shown by a run without it
- **No transitional code**: an old path a search still finds, a check failing undeclared
- **Existing workarounds**: an `existing` entry of `comments.sh` the design does not account for
- **Root cause**: the bad state reached past a guard, a silenced check shown by `comments.sh`
- **A refused command**: reads as plain commands; a refused one with no plain form goes under `## Not run` and `Refused:`
- **A lesson becomes a check**: a "do not remove" rule the diff leaves as prose where a check holds it
- **Done means shown**: reads it, tries each `not run:`
- **Proven by a run**: every finding

## What a human is asked

**A fork becomes a question only when its answer turns on something only a human knows**: the business, the users, a priority, a preference. The question carries one line, `Only you know: <that thing>`. When that line cannot be written, the model settles the fork and records it (**Model decisions**).

A question about how something looks or feels may carry `Try it: <what would be built for each option>` after its `Only you know:` line, such as a small HTML page per option with the draft screen, and then holds three options at most: the human may try each option before choosing, and the `try-it` skill builds them.

**In an express run, how readable a pull request is for review is never an `Only you know:` line**, because nobody reviews those pull requests before they merge. A prompt of an express run carries a line that starts with `Express:`.

Never questions on their own: a name other code will depend on, a trade-off between speed and simplicity, two ways the repository already does one thing.

**A choice that touches the user's machine or habits is still a preference**: the package manager, the lowest runtime version, git hooks, a new feature's default, a human approval step. Bad: picking npm for a pnpm user because a `package-lock.json` is there.

**Inside a pj project, only a question that cannot be taken back stops the work**: one whose built answer leaves what another answer cannot undo, such as data written or deleted, money, or a contract or step people outside the work rely on or see. It waits for the human's tick. Any other goes ahead: the model ticks the `(recommended)` option, marks it `(by model)` in the parent issue, and the human may tick another until the project's pull request merges. In `pj-plan` and a standalone `workflow` run every question is asked, except in an express run of `workflow`, which asks only one that cannot be taken back.

**With `Decisions: ask` in the prompt, no question counts as one that can be taken back**, inside a pj project too, so each one waits for the human and the model ticks none. A workflow design session also turns a fork in technology, infrastructure, database or delivery that the request and the code leave open into an open question, with the line `Only you know: whether this repository takes <the option>`.

An approval before a step that cannot be taken back is no fork here: it is never dropped.

## Model decisions

**A fork a reader would notice, which the model settles, is recorded**: what was chosen over what, why, and the evidence. Evidence is a `path` and `symbol`, a commit or pull request, or an experiment's command and what it printed. What the repository's conventions settle, or what nobody would notice, gets no entry.

The role file says where the list goes and how a human overturns an entry.

## Experiments

**A fork that turns on how something behaves is settled by running it.** Build the smallest throwaway in the directory the prompt names on a `Scratch:` line, run it, and cite the command and what it printed. Never build one in tracked files, and never commit one.

The experiment runs the code the role was told to read. When that is a ref and not the working tree, copy the files you need from the ref into your scratch directory (`git show <ref>:<path>`), or record `not run`.

When it cannot be run (a command refused, see **A refused command**, a service that is not here), the entry says `not run` and why, and the fork is decided by reading.

## Assumptions

An assumption is something existing behaviour relies on: who knows a value, who acts, which states a record can be in, what happens in which order, how long a value lives. A change can break one in two directions. Both are checked here.

**Inward: a kept branch.** A branch, case or step kept from existing code is a decision, not a default. When the change alters an assumption that the branch relied on, name the assumption and say who the branch still serves. A branch nobody can be named for goes through **Why existing behaviour is there**.

For example: before, the admin chose the temporary password, so resetting a disabled user and telling them the password later was harmless. After, nobody knows the temporary password, so "create, disable, re-send after enabling" leaves a user who can never log in.

**Outward: a reader elsewhere.** Shared state is anything written in one place and read in another: a cache, a store, `localStorage`, a cookie, a global or module variable. The rule fires on a write whose reach or meaning differs from what its readers were built on:

- a clear or invalidation wider than the one entry the change owns
- a key or shape change
- a lifetime change
- a value that now means something else

An ordinary write of the same-shaped value under the same key is outside the rule.

When it fires, list every reader, the lifetime each one assumes (a session, a tenant, the whole app, or the repository's own), and whether that still holds. A reader whose assumption breaks is handled by narrowing the write to the lifetime that ended, or by changing the reader.

For example: sign-out empties a cache that also holds something fetched once per page load. The sign-in form reads that value next, finds the cache empty, and never fetches it again. The write has to be narrowed to what the session owned, or the form has to fetch on a miss.

The section applies to a diff as well as to a design.

## Why existing behaviour is there

**Before keeping or dropping a branch nobody can be named for, find out why it is there.** Run `git log -S`, `git log -L :<symbol>:<path>` and `git blame`, then read the pull request and the issue behind the commit where `gh` works.

- A reason that still holds: keep the branch and cite the reason.
- A reason that is gone: drop the branch and cite the reason.

Both are model decisions. Only a silent history makes it a question, with `Only you know: whether anyone still relies on <branch>`.

## Remove before adding

**Before a change adds anything, name what it makes unnecessary, and take that out first.** A branch, an option, a layer or a file the request leaves without a user goes in the same change, and in the plan the removal comes before the build that rests on what is left. Existing code leaves through **Why existing behaviour is there**, never on a guess.

**Build for the callers and the inputs that can be shown**: a call site, a test, the request, a recorded input. A validation, a parser, a fallback or an option for an input nobody is shown to send is not written, unless an acceptance criterion or the repository's conventions ask for it.

What the change leaves dead (a function whose last caller left, an import, a flag nobody sets) leaves in the same task. A task removes only inside the files it already changes. Anything wider is the design's to plan.

A layer the change itself adds is measured under **Reader load**, not here.

## As if it was always required

**A new requirement is drawn as the code would look had it been required from the first day**, not attached to the shape that was there. Ask what in the existing shape is there only because the requirement was absent: a type that cannot say the new case, a name that now says too little, a special case beside the general path. The design changes those.

**Existing code never limits the shape.** Breaking changes are always accepted: the design moves a contract that other code relies on, and its callers with it. A contract that code outside the repository relies on (a published API, a file format, a command line) is named in the design with what breaks for its users. In a pj project that is the parent's `## Design`, the one place a person reads it.

Two things do limit how far the change reaches. A request that itself asks for the smallest change, such as a hotfix or "just make it work", is designed to that size. A role working under a given design (a parent's `## Design`, an issue body, a run's design) moves what that design moves and no more.

Getting it wrong: a design keeps a flag parameter and adds an optional one beside it, because three callers outside the change pass the flag. From a blank slate the flag would not exist, so the design drops it and moves the three callers.

**The change then reaches everything that states the old shape**: the callers, the types, the tests, the documents, the examples, and the records that give the reason. Find them by search and read each one. One that still describes the old shape after the change is unfinished work, not a follow-up. A comment that states the old shape is removed, not rewritten (**Comments**).

The design holds the whole shape, and the plan delivers it in tasks that each pass.

## Every call has a row

**A design that says every X is replaced by Y, or goes through Y, lists every X the code has.** Search for X across what the change reaches, and write in the design, below the table or the list that maps X to Y:

- the search, as the command that was run
- one line per X it found: where it is, by path and symbol or heading, and the row that takes it

An X that no row takes is a gap in the design, not a detail for a later task. The table gains the row, or the design says why that X stays as it is, before the plan or the split is drawn.

Getting it wrong: the table says `store.sh` replaces every write to the cache file, with a row for `add` and a row for `update`. Nobody listed the writes, so the cleanup step that deletes an entry fits neither row. Three writers drawing three tasks each find it on their own, and each patches it a different way.

## Reader load

Reading costs two things: **the layers between a question and its answer**, and **the hidden or changing state held in mind on the way**.

- **A layer that only forwards is folded into its caller**: a wrapper with one caller, an interface or an adapter with one implementation, a method that passes its arguments on. A layer stays when its second caller or second implementation can be named, in the code or in the plan.
- **State lives in the narrowest place that works**: a return value over a mutation, a local over a field, a module over a global, a value derived when read over a copy kept in sync.
- **An invariant is checked and named once, where the data crosses in.** Code inside that boundary relies on it and does not check again.

**The test: a reader new to the code answers "where does X come from?" and "what can change X?" in thirty seconds each**, for each value X the change introduces or moves. A finding or a decision under this section names X and lists the hops or the writers, found by search. Without that list it is taste.

The section applies to what the change writes. Existing code is measured only where the design moves it.

## Language and runtime

**When nothing settles the language of the code to write, it is TypeScript.** What the repository's conventions or its existing code settle outranks this. The choice is a model decision, with the evidence that nothing was settled (**Model decisions**).

**The runtime is whichever of Bun and Node.js is installed**, at the versions **Runtime** in `typescript.md` gives. With neither, the role that chooses the language returns Feasibility `conditional` and names the install. The roles that work under a chosen language check no runtime.

**Running TypeScript checks no type**, under Bun or under Node's type stripping. The type check is a command of its own (**Type check** in `typescript.md`).

A new project turns on the checks of **A new project's checks** in `typescript.md` in its first task.

## Effects at the edges

**Logic is pure functions.** I/O, time and randomness are read at the edge and passed in as values. The design names the edge files.

Getting it wrong: a function calls `Date.now()` to decide whether a token has expired. It takes `now` as an argument instead, and its caller at the edge reads the clock.

The TypeScript lint rules that hold this are in **Lint rules for effects and arguments** in `typescript.md`.

### How the two rules are held

This section and **Arguments stay as given** follow **A lesson becomes a check**.

- A new project turns the checks on in its first task.
- In a repository whose lint lacks a rule, the rule applies to the code the change writes.
- A review seat proves a finding by the repository's own lint when it has the rule. Otherwise it uses a probe that carries the rule's configuration:
  - the probe's configuration exempts exactly the edge files the design names
  - only a diagnostic on a line the change wrote is a finding
  - when the edge is a function and no file pattern can say it, the finding is a test on a frozen input
- Turning a rule on for a whole existing repository is work outside the task, and is reported as such.

## Arguments stay as given

**No function mutates an argument, and the types say so**: `readonly` in TypeScript, a frozen dataclass or a tuple in Python, and the like. A function that has to produce a changed value returns a new one. The design gives the readonly types of each boundary.

Its TypeScript lint rules are in **Lint rules for effects and arguments** in `typescript.md`. It is held as **How the two rules are held** under **Effects at the edges** says.

## Comments

**Code carries no comment.** Names, types and structure say what it does. The issue, the pull request and the work report say why. Four kinds stay:

- a licence header
- a comment in a configuration file that says how to use it
- an instruction to a tool: a shebang, `# frozen_string_literal: true`, `// @ts-expect-error` in a type test to assert that a type error occurs (`comments.sh` passes it, so the review shows a use outside a type test by a run: remove it and run the type check)
- a doc comment on the public API of a library published for others

An instruction that silences a check is not one of them: it is a guard (**Root cause**). A doc comment anywhere else is not one either.

**A comment that explains our own code marks code that is unclear.** Rename, give it a type or restructure until the comment says nothing new, then leave it out. A design that needs one to be understood is redrawn.

**A comment that excuses a stopgap is evidence of a guard**: "temporary", "workaround", "for now", "should never happen". The code under it is read by **Root cause**.

**A "do not remove" or "keep in sync" comment is a rule written down**, and it goes through **A lesson becomes a check**: a test, a type or an assertion holds it, and the comment leaves.

Getting it wrong: `// keep in sync with PLAN_LIMITS` above a second table of the same limits. One table is derived from the other, or a test compares them, and the comment goes.

**The comments already in a file the change touches leave in the same task**, outside the four kinds. A task removes only inside the files it already changes.

**The plugin's `scripts/comments.sh` holds this section.** It fails on a comment outside the four kinds in a file the change touches, and on a silenced check the change adds. It cannot tell a public API, so with `--library` it lists the doc comments for a reader. The role file says when it runs.

A repository whose conventions ask for comments keeps them, and a hit its conventions ask for is no finding.

## Documents

**A document here is a file whose only job is to explain the code or the change to a person or a model**: a decision record, notes, a summary, a plan, a guide. A file that something loads, ships or publishes is not one: a skill's or a role's prompt, a page of a site, a template.

**The explaining documents people maintain are `README`, `CLAUDE.md` and `AGENTS.md`, `CONTRIBUTING`, and the design documents the repository names. A change adds no other one unless the request asks for it.**

**What was decided and why goes where the work is tracked**: the issue, the pull request, the work report (**Model decisions**). Nothing in the repository records it.

Getting it wrong: a task adds `docs/decisions/0007-cache-keys.md` to record why the cache key changed. The reason goes into the pull request, and the file is not added.

## Where to split

**Size is never a reason.** No count of tasks or files is a limit or a target. **Work coupled in code is one task with one owner, however large**: a schema and its readers, a type and its callers, an API and every caller that moves to it.

**The tasks of a workflow plan are cut only where a reviewer can judge each task without reading the others.** Each carries that as its `Reason:` line, `whole` in a plan of one task. The tests pass at the end of every task, no task keeps an old path to stay green, and a task that removes goes before the task that builds on what is left.

**The projects of a pj plan and the sub-issues of a pj project are cut for three reasons only**:

- `decision`: a decision only a person can make sits between the parts.
- `risk`: the parts carry different risk, and one should reach users first.
- `parallel`: the parts can run in parallel, each in a worktree or a project of its own. Parts that each wait on the one before them cannot.

A decision the model ticks `(by model)` is no reason to cut, because nothing waits on it.

Everything else stays one project or one sub-issue, however large. Every part carries its reason: `whole` when nothing was cut, or the reason and why. A part with no such reason is not a part.

Getting it wrong: a rename that reaches 80 files, cut into four tasks "to keep the diffs small". Each diff passes on its own, and no reviewer sees that the callers in task 3 no longer match the name task 1 chose. It is one task, because the callers cannot be judged without the name.

## Interfaces between tasks

**What one task makes and another task uses is written out in full where every task is drawn from**: the boundaries of `<WORKDIR>/design.md` in a workflow run, whose details are drawn in turn, each against the code the tasks before it left, and the parent's `## Design` in a project of the pj skills, whose tasks include those drawn at the same time by other writers and the tasks of a later project.

- a function another task calls: its name, each argument, and what it returns in each case
- an output another task reads: every field, with its type
- a closed set of codes another task branches on, such as reasons, statuses or labels: every code, and when each one applies

A task's writer copies these and designs none of them. A boundary written as "the check moves into a shared function" leaves each writer to finish it, and writers drawn in parallel finish it differently.

Getting it wrong: the parent says the stop path "uses the shared marker check". One writer draws `check(path)` returning a message, another draws `check(text, kind)` returning a code, and they count four and five stop reasons. Each body reads well alone, and the second pull request to merge breaks against the first.

## No transitional code

**A task never carries code whose only job is to keep the tests green until a later task.** That is an old path kept beside the new one, an adapter, a shim, a re-export, or a flag that picks between the two. The callers move and the old API leaves in the same task.

- **A split that stays green only with such code is one task.**
- **A contract that code outside the change relies on is not transitional.** It stays or goes as the design decides under **As if it was always required**.
- **In a project of the pj skills, the base branch holds planned breakage.** A task merged into it may leave a check failing when its issue declares the check under `### Left broken` and a later task of the same project closes it. Nothing undeclared may fail, and every declared check is run again before the project's pull request opens.

## Existing workarounds

**A workaround in existing code is never a precedent.** A workaround gets past a problem without solving it: a wait on a timer, `any` or a cast that quiets the type checker, a silenced lint rule, a skipped test, a swallowed error. New code copies none because a neighbour has one.

One inside the files the change touches leaves through **Why existing behaviour is there**. One outside them is reported, and the role file says how.

Getting it wrong: the design says "wait for the dialog the way `openMenu` does", and `openMenu` sleeps 300 ms. The new code awaits the event the dialog fires.

## Root cause

**A bug fix names three things**: the symptom, the cause (the write or the assumption that produces the bad state), and what showed it. The fix goes at the cause.

A guard is a check where the failure surfaces: a null check, a retry, a refetch on a miss, a caught error, a default. The cause stays. A guard beside the cause fix is fine. A guard instead of it is never done. A cause out of reach is reported, not guarded.

**A silenced check is a guard on the check.** `eslint-disable`, `@ts-ignore`, `# noqa`, `#[allow(...)]`, a `.skip` on a test: the code the check objects to is the cause, and it stays. A change that adds one is never done.

## A refused command

**Claude Code's worktree check is a check like a lint rule. A command it refused is never run again in another shape that hides it from the check**: that is a silenced check (**Root cause**). The check is Claude Code's, and it applies when the session is isolated to a worktree, `<WT>` below. Its message names the remedy: split the command into plain, separate commands and run them from `<WT>`.

What it refuses: a command that is not plain, such as an unquoted heredoc, `$(...)`, `<(...)`, backticks or a loop, is refused whenever its text holds the letters `git`, a file name such as `github.ts` included. In a plain command, or a plain list joined by `;`, `&&`, `||` or `|`, it checks each git call: git run in another directory (`cd <other> &&`, `git -C <computed path>`, `GIT_DIR=`), and text naming git handed to a shell (`bash -c`, `eval`, `xargs git`). A file name holding `git` (`github.ts`, `.gitignore`, `.github/`) is no trigger on its own, in a plain `ls`, `grep` or `diff`.

The shapes a session does not use, whether the check refuses them or cannot see into them, and the one allowed way for each:

- **A chain, `cd <dir> && ...`, `;`, `&&`, `||`**: one command per Bash call, run from `<WT>`, paths written out absolute. The one chain allowed is the `cd <WT>` prefix the prompt asks for when `EnterWorktree` is not available. A pipe into a reader (`| head`, `| grep`) stays part of its one command.
- **A heredoc or `echo ... >` that writes a file**: Write or Edit.
- **`$(...)`, `<(...)`, backticks, variables, loops**: the value written out, one call per item.
- **`bash -c`, `sh -c`, `eval`, a pipe into `bash`, `python3` or `node`, `xargs git`**: the command itself, as its own call.
- **`git -C <path>`, `cd <other> && git`, `GIT_DIR=`**: git run from `<WT>`, on `<WT>`. A seat's own worktree only through `flow.sh run`.
- **A script written to hold commands, run with `bash`, `python3` or `node`**: the commands, one per call. A comparison runs each side as one command with its output redirected into the scratch directory, then `diff` of the two files. A planted break is an Edit, the test as one command, and an Edit back.

**A scratch file is data or code under study**: an output, a fixture, a copy of an old version, an experiment that runs the code. It is never a container for commands the session would otherwise run through Bash. A probe's `run.sh` is the one exception, because the plugin runs it through `flow.sh run`.

**After a refusal, take the remedy the message gives**, as plain separate commands from `<WT>`. When no plain command does the job, do not run it. Record it as `not run: refused by Claude Code's worktree check: <the message's first sentence>` where the role records what it could not run, and put `Refused: <command>` in the report to the main session.

Getting it wrong: a heredoc that writes a test file holding `github.ts` is refused, and a Python script in scratch that writes the same file gets past the check. Write writes the file.

## After two failed fixes

A gate is what an answer has to pass: a test, a lint, a check, a review finding. An answer is a fix, or in a review a reply that disagrees. **When two answers to one failure have failed at the same gate, the next one is not written yet.**

1. Write one sentence saying what both answers took for granted.
2. Make one observation whose result differs when that sentence is false. Run it, and record `ran:` and `saw:`.
3. When the sentence is false, the answer goes where it was wrong. When what was wrong is the design or the plan, report it and do not work around it. When the sentence holds, say so and go on.

Every further failure at that gate repeats the three steps with a new sentence.

For example: a finding says a value is stale after sign-out. Two fixes clear the cache in two more places, and the finding stands. Both took for granted that the stale value comes from the cache. Logging the read shows it comes from a module variable set at load.

In a review, the gate is a finding whose command still shows the failure after a second answer: every `stands` after the first on one finding is marked `stands again`. The main session's rerun of the command on the current tree is the observation on the finding's side.

## A lesson becomes a check

**A rule about to be written down a second time becomes something that runs.** The second time is a fix of a kind the history already shows, a finding of a kind the task already had, or a note the handover notes already carry.

- **Pick the strongest check that can hold the rule**, in this order: a type; a lint rule, a forbidden dependency direction among them; a test, a property-based one among them; a runtime assertion; prose last. A script that runs with the lint or the tests counts as the one it runs with.
- **When a check can hold the rule, the check is the whole fix.** Prose that says the same thing is not added, in `CLAUDE.md`, `AGENTS.md` or anywhere else, and prose the check replaces is removed.
- **When the rule takes judgement, it stays prose**: placed where its reader starts, made to stand out, with one example of getting it wrong.

A check outside the task's files is not built on the side. The role file says how it is reported.

## Done means shown

**In workflow, each acceptance criterion of the design and of a merge is written before any code as a runnable check with the output that means pass**, labelled `changes` for behaviour the change makes new or different, or `keeps` for behaviour that has to survive it. A criterion no run can check says so, and why. A check run before the code changes that disagrees with its label, a `changes` check that already passes or a `keeps` check that already fails, goes back to the design before any code is written. **For each acceptance criterion, state the command that was run and what it printed**, on the tree that is about to be reviewed. Passing tests are necessary and not enough.

Walk each user flow the change touches: the changed step and the operations around it (sign out then sign in again, switch tenant, reload). Walk the flow of each reader in `### Shared state` too.

`not run: <what is missing here>` is allowed only for the environment, never for effort. The work goes on. Each review seat tries each `not run:` itself, and only what neither side could run is listed in `log.md` under its own heading.

A bug fix with a cheap test path (an existing test file or harness for that module that runs in seconds) gets the failing test first.

## Proven by a run

**A review finding is a command, what it printed, and what the intent requires.** The command runs against the real code: a failing test, a repro script, a command whose output shows the wrong behaviour. What was not run is not a finding.

The main session runs each command again and keeps a finding only when the failure shows and breaks the intent. The intent is the design and its acceptance criteria. A command that cannot be run again is dropped.

The worker answers a finding with the same command, which runs on its tree as it is at that moment: `fixed` always carries `ran:` and `saw:` from it, and a `disagree` gives the reason, which the main session judges against the intent.
