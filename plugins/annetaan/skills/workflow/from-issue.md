# From an issue

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The run goes in this order:

1. Read `worktree.md` and run **The start check** there with this command, then, with `mode=express` in the args, **The opt-in** under
   **The settings** in `SKILL.md`, then **The worktree** in `worktree.md`:

   ```bash
   <plugin>/scripts/worktree.sh start --issues
   ```

2. **The settings** in `SKILL.md`. When `settings.sh show` exits non-zero, the worktree already exists: quote the message and
   take **Ending with nothing changed** in `worktree.md`.
3. **The issue** below.
4. **Begin** in `SKILL.md`, with `<base>` from **The worktree** in `worktree.md`, `<level>`, `<source>` and
   `<decisions>` from the `settings.sh show` JSON, and `<number>` and `<mode>` from the `issue #<number> taken` line of **The issue**:

   ```bash
   <plugin>/scripts/flow.sh begin <WT> --entry issue --base <base> --level <level> --source <source> --issue <number> --mode <mode> --decisions <decisions>
   ```

   In mode `ask`, leave `--decisions` out.

   On a `stop` with `not-ignored`, stop and report, because **The worktree** step 3 in `worktree.md` should have
   settled it, and take **Ending with nothing changed** in `worktree.md`, since no branch exists yet.
5. **Design** below.
6. **The branch** below, right after the start message.
7. **Implement** in `loop.md`, **Review** in `loop.md`, **Respond** in `loop.md` and **Commit** in `loop.md`, for each
   task of `<WORKDIR>/plan.md` in turn with the scope `task-<k>`, as **The shared steps in a run from an issue** below
   settles them.
8. **Bringing the base in** below.
9. **The work report** in `finish.md`, **The pull request** in `finish.md` and, when `decisions` of `flow.sh status <WT>` is not null, **The
   decisions** in `finish.md`.
10. **Report to the user** below.

## The issue

The run works from one issue, and the issue is the request from then on. Ask the user nothing here.
Run one of these once, from `<WT>`:

- **The request names exactly one issue as what to implement**, by `#<n>`, by a number the request calls an issue, or
  by its URL:

  ```bash
  <plugin>/scripts/issue.sh take <n or URL>
  ```

  With `mode=express` in the args, add `--express`. `driven` true in what it prints means that a drive started this
  run: its mode is `driven`.

- **The request names no issue, names several, or names one only as background**: Write the request as the user
  wrote it, without the `mode=` and `level=` tokens, translated into the repository's language, to `<WT>/work-reports/request.md`, with a link to each issue
  it names. Keep no copy of the text in another language. Pick a short title in the repository's language, then:

  ```bash
  <plugin>/scripts/issue.sh open --title "<title>" --body <WT>/work-reports/request.md
  ```

By what either command prints:

- `ok`: print `issue #<number> taken <url> mode <mode>` once, so that the user sees the issue before the design starts, and pass
  `<number>` and `<mode>` to Begin. `<mode>` is `driven` or `express` as above, `ask` when `decisions` of the
  `settings.sh show` JSON is `ask`, and `normal` otherwise.
- `stop` with `assigned`: quote `message` and name the logins in `assignees`. Someone else holds the issue, and once
  they stop, removing them from its Assignees lets a new run take it. `self` true means the user is assigned too, from
  two runs started at once, and a human decides who stays. Then take **Ending with nothing changed** as for any stop.
- any other `stop`, such as `closed`, or exit 1: quote the message and take **Ending with nothing changed** in
  `worktree.md`. No run began, so nothing goes to `IMPOSSIBLE.md`.

A run leaves the issue's label and assignee whatever its end, also after **Ending with nothing changed** in
`worktree.md`. When a drive's run stops or cuts its issue, or the user closes its tab, the drive takes `driving` and the
assignee off, after a stop adding `ask` and a `**[drive]**` comment saying why. **Labels** in
`<plugin>/shared/between-skills.md` explains `doing` and `driving`.

## Design

Write the prompt:

```bash
<plugin>/scripts/flow.sh prompt <WT> design
```

The prompt, `<WORKDIR>/prompts/design.md`, names the issue the design session reads the request from, the work
directory and the scratch directory, which the command makes. Keep its `tree`, the lines of `git status --porcelain`. The `Agent` call is the line of `flow.sh prompt`, `annetaan:workflow-design`
with the `model` and `effort` its JSON prints (**The prompts** in `SKILL.md`). It is told never to change the
repository, and to write only the run's files under its `Work directory:` and experiments under its `Scratch:`
directory, by instruction. An exit 1 of `flow.sh prompt` means that the issue could not be read: quote it and take
**Ending with nothing changed** in `worktree.md`. When it cannot start, spawn it again as `<plugin>/shared/settings.md` says, with the same
prompt file and the `fallback` `flow.sh prompt` printed.

`runners.workflow-design` of the kept `settings.sh show` JSON picks how the design session starts (**The settings** in
`SKILL.md`):

- **`claude`**: make the `Agent` call above, with its fallback, then run
  `<plugin>/scripts/flow.sh design-session <WT> claude`.
- **`agy`**: start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>` and the prompt file, then run
  `<plugin>/scripts/flow.sh design-session <WT> agy <conversationId>` on `ok`, or
  `<plugin>/scripts/flow.sh design-session <WT> claude` after the fallback to the `Agent` call. A changed tree or a
  non-zero exit takes **Ending with nothing changed** in `worktree.md`.

A non-zero exit or a `stop` of `flow.sh design-session` is quoted and takes **Ending with nothing changed** in
`worktree.md`. Keep the `designSession` it prints: every later turn to the design session goes through
**Sending to the design session** in `SKILL.md`.

When the design comes back:

- **A report that starts with `Cut:`** goes to `cut.md`: read it now. One that starts with `Nothing left:` goes to **Nothing left** below. The rest of this list, **Design review** and `issue.sh design` do not run for either.
- **If feasibility is "no" or "conditional"**, hand that to the user, as **A question to the user** in `SKILL.md` says, and wait. Do not walk past it.
- **An open question with no `Only you know:` line goes back.** Ask the design session through **Sending to the design session** in `SKILL.md` to decide it and record it under Model decisions. It rewrites `<WORKDIR>/design.md`.
- **The design is `<WORKDIR>/design.md`, the plan `<WORKDIR>/plan.md` and the first task's detail `<WORKDIR>/detail/task-1.md`.** When `next` of `<plugin>/scripts/flow.sh status <WT>` is `design-file` or `plan-file`, one of them is missing or the plan does not pass `flow.sh lint`: make the design session write it through **Sending to the design session** in `SKILL.md`.

Once those files are there, and the report is not a feasibility of "no" or
"conditional", run **Design review** below before the open questions.

### Nothing left

**`Nothing left:`** says that the planned issues of an issue that was cut already did all of it. The evidence is
`<WORKDIR>/nothing-left.md`:

```bash
<plugin>/scripts/issue.sh nothing-left <n> --evidence <WORKDIR>/nothing-left.md
```

Add `--driven` when `mode` of `flow.sh status <WT>` is `driven`.

- **`ok`**: the issue is closed. Take **Ending with nothing changed** in `worktree.md`, with no **Recording a stop**, and
  say why nothing was left, with the issue URL.
- **A `closed` stop after a context summary**, on an issue that carries the `**[workflow]** Nothing left` comment: the
  command had run already. Take `ok`.
- **Any other `stop` or a non-zero exit**: quote it, take **Recording a stop** with `design-failed` and the message as
  `--check`, then **Report to the user**. `<WT>` stays, with the evidence in it.

### Design review

One reviewer reads the issue, then the design, and the design session answers it once. No second round runs: a
finding the design session rejects stays a disagreement, which the start message and the issue show the user.

1. Write the prompt, and keep its `tree`:

   ```bash
   <plugin>/scripts/flow.sh prompt <WT> design-review
   ```

2. `runners.workflow-design-reviewer` of the kept `settings.sh show` JSON picks how the reviewer starts:
   - **`claude`**: the `Agent` call is the line of `flow.sh prompt`, `annetaan:workflow-design-reviewer` with the
     `model`, `effort` and `fallback` its JSON prints (**The prompts** in `SKILL.md`).
   - **`agy`**: start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>` and the prompt file.
     A changed tree or a non-zero exit takes **Ending with nothing changed** in `worktree.md`.
3. Write the review the reviewer returned, as it is, to `<WORKDIR>/design-review.md`.
4. When its `## Findings` is not `None.`, send the design session one line naming `<WORKDIR>/design-review.md`
   through **Sending to the design session** in `SKILL.md`. It answers each finding in `<WORKDIR>/design.md` and
   reports one `Rejected:` line per finding it rejects; keep those lines for the start message. Its report is read as
   the first one is, under **When the design comes back** above: a feasibility of "no" or
   "conditional", and an open question with no `Only you know:` line are handled the same way.

### The open questions and the start message

**The flow asks for no approval**, only what its mode asks (**Who the run asks** in `SKILL.md`). Everything else runs to the
pull request on its own.

**Ask the open questions**, when the design has any. In an express run the design session answers each one
that can be taken back, as `Answered: <option> (by model)`: ask only those with `Cannot be taken back: <what>`, once posted
(**A question to the user** in `SKILL.md`). One with neither line goes back to it, as one with no `Only you know:` line does.
They go to the user with `AskUserQuestion`. **One call holds
four questions at most**, so ask in as many calls as it takes, in the order the design gives them. Send the answers
back through **Sending to the design session** in `SKILL.md` so the design session can settle them: it keeps each question in `<WORKDIR>/design.md` with the user's answer, in the repository's language, on an `Answered:` line,
and rewrites the design for that answer. Each question carries its `Only you know:` line. A question that also
carries a `Try it:` line is asked as **A question to try** in `<plugin>/shared/between-skills.md` says, read only then.
With no open question, ask nothing.

**Post the design on the issue** once it is settled:

```bash
<plugin>/scripts/issue.sh design <issue> --design <WORKDIR>/design.md
```

It posts the issue's one design comment, `**[workflow]** Design` and the design, or rewrites it in place. On a
`malformed` stop, send its `message` and `lines` to the design session through **Sending to the design session** in
`SKILL.md` to rewrite that section of `<WORKDIR>/design.md`, `## Files` or `## Design review`, then run `issue.sh design` once more. Any other `stop`, a second `malformed` or exit 1 is quoted, and the run goes on.

Then present the design summary, the three lines of it in the design session's report, in one **start message**, and
go on to **The branch** in the same turn, without waiting for an answer. The start message states:

- the Model decisions, one line each
- each design review finding the design session rejected, as `DR<k> <title>: <reason>`, when it rejected any, and that the design and how it answered the review are posted on the issue
- in an express run, each answer the run took, as `<question>: <option> (by model)`, and that each one becomes a `decision` issue linked from the pull request, or with `decisions` `pr` an entry of the pull request body's `## Run decisions`
- in mode `ask`, that each decision in technology, infrastructure, database or delivery that the design does not settle comes to the user during review, to approve or reject, and that no `decision` issue is filed
- the tasks of `<WORKDIR>/plan.md`, one line each with its `Reason:` line, and that each task becomes one commit on the branch, reviewed on its own
- the name of the new branch, and `base: <base>`
- the worktree `<WT>`, and that `<MAIN>` is not touched, except for the lines the answers added to `.worktreeinclude`. When **Sharing `.worktreeinclude`** in `worktree.md` opened or updated a pull request, its URL, and that it is the user's to merge
- that `<WT>` holds the ignored files `.worktreeinclude` names, the ones `worktree.sh create` copied and the ones the Copy answers copied, and that the worker prepares the rest the tests need, such as dependencies, and records the steps in its evidence file
- `level <level> (<source>)`, the model and effort it gives the design session, the implementation session and the review seats, how many seats the level runs, and that `level=<level>` on a new run changes it. When `designSession.runner` is `agy`, also that the design session runs on the Antigravity CLI, and when the design reviewer ran on `agy`, that it did, and that the level's model and effort do not apply to either on `agy`
- the issue's URL, that it carries `doing` (`driving` under a drive) and is assigned to you, and that `Closes #<n>`
  heads the pull request body, which closes it when the pull request merges into the default branch
- the round cap: five rounds per task, fixed, and that a cap ends the run at that task
- that everything after this runs on its own: the implementation and the review rounds, the push and the pull request, and that saying stop ends the run

**You pick the branch name yourself.** Match the naming the repository already uses (`git branch -a`), choose one that `git branch -a` does not list yet, and write it into the start message. Do not spend a question on it.

## The branch

```bash
git checkout -b <branch name>
```

The name is the one you put in the start message. When git refuses because the name exists, pick another and say so in one line.

## The shared steps in a run from an issue

The shared steps run as written, with these settled here.

- **The branch** runs right after the start message. **Begin** in `SKILL.md` already ran before **Design**.
- **After each commit** (**Commit** in `loop.md`), the next task of `<WORKDIR>/plan.md` starts at **Implement** in `loop.md`. After the last task's commit, go to **Bringing the base in**. The implementation session and the seats go on alive.
- **The round cap** of any scope, and **When no seat reports** under **Review** in `loop.md` when none reports again, go to **The round cap** below.
- **A change to the design itself** under **When the plan breaks** in `loop.md` goes back to the user the same way a "no" or "conditional" in **Design** does.
- **When the user says stop** at any point, stop and report.

## The round cap

It runs when `cap` of `<plugin>/scripts/flow.sh status <WT>` is true, or when no seat reports again, in any round.

**In mode `ask` or `normal`**, stop and report to the user. Lay out what is still open and what each side said, and ask for a decision, as **A question to the user** in `SKILL.md` says. **The changes are sitting uncommitted in `<WT>`.** Say that, say that the worktree stays as it is, and say that `/annetaan:cleanup` removes it, discarding the work, once the user decides. If the user says keep going after the cap, run `<plugin>/scripts/flow.sh prompt <WT> respond <scope>` and go to **Respond** in `loop.md`: `cap` stays true from then on, and no longer stops the run.

**In an express run, in scope `merge`**, take **Stopping** in `merge-task.md`: half a merge cannot be committed.

**In an express run, in a scope `task-<k>`**, ask nothing. The cap ends the plan at that task: the tasks after it do not run.

1. Write `<WORKDIR>/not-approved.md`: one line `- <id>: <title>` per finding in `open` of `flow.sh status <WT>`, its title from the round file that raised it, or `- No seat reported in round <r>.` when no seat reported, then one line `- Not started: task <j>, <name>` per task of `<WORKDIR>/plan.md` after task `<k>`, and nothing else. Post it: `<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/not-approved.md`.
2. Run `<plugin>/scripts/flow.sh prompt <WT> commit task-<k>` and go to **Commit** in `loop.md` with it, asking for no detail. The commit prompt now says that the task did not pass review. `next` of `flow.sh status <WT>` goes to the finish once that commit is in.
3. **Bringing the base in** below, **The work report**, **The pull request** and **The decisions** in `finish.md` run as for an approved change. `gh pr create` gets `--draft`, and the work report opens with `## Not approved`. `ex-workflow` merges no draft.

## Bringing the base in

The base may have moved while the run went on. A pull request that would conflict from the start is settled here,
by the repository's merge-resolver or under review, before anything is pushed.

```bash
<plugin>/scripts/worktree.sh sync <name> <base>
```

- **`current`**: the branch contains `origin/<base>`. Go on.
- **`clean`**: `origin/<base>` gained `behind` commits, and they merge without a conflict. Nothing was changed. The
  branch gets no merge commit it does not need. Go on.
- **`merged`**: the merge of `origin/<base>` stopped on conflicts in `settled`, the repository's
  `merge-resolver` settled every one of them, and the merge commit `sha` passed the repository's commit
  hooks. Nothing was pushed. Print `<base> merged into <branch>, <n> file(s) settled by merge-resolver`,
  keep `settled` for **Report to the user**, and go on.
- **`conflict`**: the merge of `origin/<base>` stopped on conflicts in `files`, and stays in progress in `<WT>`.
  Print `<base> conflicts with <branch> in <n> file(s)`, then read `merge-task.md` and run **The merge task** with `<incoming>` as
  `origin/<base>`, `<into>` as `<branch>`, `<M>` as `start`, and as `<intent>`: "the design in
  `<WORKDIR>/design.md`, as the commits since `<START>` implement it".
  - **`finished`**: go on. The implementation session writes the work report. Keep the `later`
    reports for **Report to the user**.
  - **`stopped`**: push nothing. Go to **Report to the user**, and say that the run's commits are on the branch and
    that the merge stays in progress in `<WT>`.
- **`stop`** with `fetch-failed`, `dirty` or `unfinished`: quote `message` and go to **Report to the user**. The
  run's commits are on the branch, and nothing was pushed.

## Recording a stop

**A run that `flow.sh begin` began and that ends with no pull request leaves one entry in `<MAIN>/IMPOSSIBLE.md`**, so
that `/annetaan:settings` can offer it again once the level, the runner or the models change. Take this step before
**Ending with nothing changed** in `worktree.md` or **Report to the user**, while `<WORKDIR>/run.json` is still there.
A stop before `flow.sh begin` printed `ok` records nothing: no run exists yet. A run that cut its issue, or closed it
because nothing was left, records nothing either: neither is a stop.

1. **Ask what was missing**, unless the user already said it in this conversation. An express run never asks it, and
   passes no `--missing`. Ask as **A question to the user** in
   `SKILL.md` says. One `AskUserQuestion`:

   ```
   AskUserQuestion: The run stopped without a pull request. What was missing?
     - The goal was vague
     - A check was missing
     - The model could not do it
     - Skip
   ```

   The answers give `--missing vague`, `--missing check` and `--missing model`. `Skip` gives no `--missing`. An answer
   under Other goes as `--missing "<the answer>"`, and what the user already said goes the same way.
2. **Record it**, with the reason of the stop, and `--check` in the repository's language, because an express run
   posts it on the issue:

   ```bash
   <plugin>/scripts/flow.sh impossible <WT> --reason <reason> [--check "<what stopped it>"] [--missing <answer>]
   ```

   | The stop | `<reason>` | `--check` |
   | --- | --- | --- |
   | a feasibility of "no" or "conditional" the user does not pursue, an open question whose answer ends the flow, an exit 1 of `flow.sh prompt <WT> design`, a `stop` of `flow.sh design-session` or `issue.sh nothing-left`, a change to the design itself (**When the plan breaks** in `loop.md`) the user does not go on with | `design-failed` | the feasibility's condition, the answer, the message, or what broke the design |
   | the cut ended `halfway` (**How it ends** in `cut.md`) | `cut-failed` | the `message` of `issue.sh cut` |
   | a design session or a design reviewer on `agy` that failed or changed the tree (**Design** and **Design review** above, **Sending to the design session** in `SKILL.md`) | `agy-failed` | the reason or the paths it quoted |
   | the round cap, or no seat reporting again, and the user does not go on | `round-cap` | left out: the open findings of `review/` stand in |
   | the user saying stop | `user-stop` | left out |
   | **Bringing the base in** stopped (`stopped` from the merge task, or a `stop` of `worktree.sh sync`) | `merge-failed` | the message |
   | a failed step of the finish before any pull request exists (`flow.sh record`, the push, `gh pr create`) | `finish-failed` | the error |

3. `ok`: print `IMPOSSIBLE.md <action>: <path>` once and keep it for the report. `action` is `updated` when this run
   stopped before and its entry is replaced. A `stop` or a non-zero exit is quoted, and the ending goes on: the record
   never holds it back.
4. **In an express run, post it** before the run ends. Write `reason` and `check` of the `entry` step 2 printed to
   `<WORKDIR>/stopped.md`, reworded where `check` holds a local path or the name of a non-public repository:

   ```bash
   <plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/stopped.md
   ```

`<MAIN>/IMPOSSIBLE.md` sits at the root of your clone, beside `work-reports/`, and `flow.sh impossible` adds
`/IMPOSSIBLE.md` to the clone's `.git/info/exclude`, so it is never committed and no cleanup removes it.

## Report to the user

**First leave the worktree**: `ExitWorktree(action: "keep")`, or `cd <MAIN>` where that tool is not available. A run
that stopped with no pull request takes **Recording a stop** before it leaves.

Every run from an issue that got past the start message ends here, finished or stopped (round cap, user stop, a failed finish), and so does one whose cut (`cut.md`) or whose `Nothing left:` failed, which has no commit and no design to name. Close with: `START`, the commits stacked on it, the design summary, and what the review changed. Then:

- **that the implementation session's context ran out**, and in which round a new one took over, when `<WORKDIR>/restarts.md` exists

- **how the base came in**: already in, merging cleanly, merged after `merge-resolver` settled the files `settled` names, or merged after the merge task resolved the files it names, or why it did not

- **the pull request URL**, when one was opened, and that it is assigned to you
- **the issue URL** on a line of its own
- **the `.worktreeinclude` pull request URL**, when **Sharing `.worktreeinclude`** opened or updated one, and that `/annetaan:cleanup <its number>` removes its worktree once it is merged or closed
- **the decisions**, when **The decisions** in `finish.md` ran: under `issue` the URL of each issue in `filed`, under `pr` each title in `reported`, which the pull request body holds under `## Run decisions`, each on a line of its own, or that no decision fell in the five areas, or the stop message it kept
- **the approved decisions**, in mode `ask`: each `approved by the user: ` reason of the round files under `<WORKDIR>/review/`, one line each, or that none came up. The pull request body carries them under `## Approved decisions`
- **the worktree `<WT>`**, and that the work report lives under it until cleanup, and the review seat worktrees beside it, `review-<name of WT>-<seat>`, which the same cleanup removes. The probes of the seats are under `<WORKDIR>/seats/`
- **the path of the work report** (`<WORKDIR>/log.md`), which opens in an editor with the screenshots inline
- the review files, under `<WORKDIR>/review/`
- the screenshot paths, when the change shows on screen
- **the cleanup**: once the pull request is merged or closed, `/annetaan:cleanup <PR number>` moves the work report into `<MAIN>/work-reports/`, removes `<WT>` and the branch, fast-forwards the local `<base>` after a merge, and deletes the old reports in `<MAIN>/work-reports/`. A run that stopped with no pull request is cleaned up with `/annetaan:cleanup` and no number
- for a stopped run, what is still uncommitted in `<WT>`, and the `IMPOSSIBLE.md` line of **Recording a stop**: the
  path of `<MAIN>/IMPOSSIBLE.md`, that the entry was appended or updated, and that `/annetaan:settings` can list it
  when it researches the level
