# From an issue

> This file is read by the main session that loaded the workflow skill. The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

The run goes in this order:

1. Read `worktree.md` and run **The start check** there with this command, then, with the option `auto` in the args, the
   opt-in under **The settings** in `SKILL.md`, then **The worktree** in `worktree.md`:

   ```bash
   <plugin>/scripts/start.sh check --issues
   ```

2. **The settings** in `SKILL.md`. When `settings.sh show` exits non-zero, the worktree already exists: quote the message and
   take **Ending with nothing changed** in `worktree.md`.
3. **The issue** below.
4. **Begin** in `SKILL.md`, with `<base>` from **The worktree** in `worktree.md`, `<level>`, `<source>` and
   `<decisions>` from the `settings.sh show` JSON, and `<number>` and `<mode>` from the `issue #<number> taken` line of **The issue**:

   ```bash
   $FLOW/scripts/flow.sh begin <WT> --entry issue --base <base> --level <level> --source <source> --issue <number> --mode <mode> --decisions <decisions>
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
10. In an auto run, `auto.md`: read it once step 9 is over, also when **The decisions** ended in a stop. In any other
    run, **Report to the user** below. A step 9 that fails before the pull request is recorded goes to **Report to the
    user** in every run, and merges nothing.

## The issue

The run works from one issue, and the issue is the request from then on. Ask the user nothing here.
Run one of these once, from `<WT>`:

- **The request names exactly one issue as what to implement**, by `#<n>`, by a number the request calls an issue, or
  by its URL:

  ```bash
  <plugin>/scripts/issue.sh take <n or URL>
  ```

  With the option `auto`, add `--auto`. `driven` true in what it prints means that a drive started this
  run: its mode is `driven`.

- **The request names no issue, names several, or names one only as background**: Write the request as the user
  wrote it, without the options in front of it, translated into the repository's language, to `<WT>/work-reports/request.md`, with a link to each issue
  it names. Keep no copy of the text in another language. Pick a short title in the repository's language, then:

  ```bash
  <plugin>/scripts/issue.sh open --title "<title>" --body <WT>/work-reports/request.md
  ```

By what either command prints:

- `ok`: print `issue #<number> taken <url> mode <mode>` once, so that the user sees the issue before the design starts, and pass
  `<number>` and `<mode>` to Begin. `<mode>` is `driven` as above, `auto` with the option `auto` otherwise, `ask` when `decisions` of the
  `settings.sh show` JSON is `ask`, and `normal` otherwise.
- `stop` with `assigned`: quote `message` and name the logins in `assignees`. Someone else holds the issue, and once
  they stop, removing them from its Assignees lets a new run take it. `self` true means the user is assigned too, from
  two runs started at once, and a human decides who stays. Then take **Ending with nothing changed** as for any stop.
- any other `stop`, such as `closed`, or exit 1: quote the message and take **Ending with nothing changed** in
  `worktree.md`.

A run leaves the issue's label and assignee whatever its end, also after **Ending with nothing changed** in
`worktree.md`. When a drive's run stops or cuts its issue, or the user closes its tab, the drive takes `driving` and the
assignee off, after a stop adding `ask` and a `**[drive]**` comment saying why. **Labels** in
`<plugin>/shared/between-skills.md` explains `doing` and `driving`.

## Design

Write the prompt:

```bash
$FLOW/scripts/flow.sh prompt <WT> design
```

Keep its `tree`, the lines of `git status --porcelain`. The `Agent` call is its line, for `annetaan:workflow-design`
(**The prompts** in `SKILL.md`). An exit 1 of `flow.sh prompt` means that the issue could not be read: quote it and take
**Ending with nothing changed** in `worktree.md`.

`runners.workflow-design` of the kept `settings.sh show` JSON picks how the design session starts (**The settings** in
`SKILL.md`):

- **`claude`**: make the `Agent` call above, then run
  `$FLOW/scripts/flow.sh design-session <WT> claude`.
- **`agy`**: start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>` and the prompt file, then run
  `$FLOW/scripts/flow.sh design-session <WT> agy <conversationId>` on `ok`, or
  `$FLOW/scripts/flow.sh design-session <WT> claude` after the fallback to the `Agent` call. A changed tree or a
  non-zero exit takes **Ending with nothing changed** in `worktree.md`.

A non-zero exit or a `stop` of `flow.sh design-session` is quoted and takes **Ending with nothing changed** in
`worktree.md`. Keep the `designSession` it prints: every later turn to the design session goes through
**Sending to the design session** in `SKILL.md`.

When the design comes back:

- **A report that starts with `Cut:`** goes to `cut.md`: read it now. One that starts with `Nothing left:` goes to **Nothing left** below. One that starts with `Fork:` goes to `approaches.md`: read it now, and come back to this list once it is done. The rest of this list, the open questions and `issue.sh design` do not run for any of the three.
- **If feasibility is "no" or "conditional"**, hand that to the user, as **A question to the user** in `SKILL.md` says, and wait. Do not walk past it.
- **An open question with no `Only you know:` line goes back**, except a fork of `## Approaches`, which needs none. Ask the design session through **Sending to the design session** in `SKILL.md` to decide it and record it under Model decisions. It rewrites `<WORKDIR>/design.md`.
- **The design is `<WORKDIR>/design.md`, the plan `<WORKDIR>/plan.md` and the first task's detail `<WORKDIR>/detail/task-1.md`.** When `next` of `$FLOW/scripts/flow.sh status <WT>` is `design-file` or `plan-file`, one of them is missing or does not pass `flow.sh lint`: make the design session write it, naming what the lint prints, through **Sending to the design session** in `SKILL.md`.

Once those files are there, and the report is not a feasibility of "no" or
"conditional", go on to **The open questions and the start message** below.

### Nothing left

**`Nothing left:`** says that the planned issues of an issue that was cut already did all of it. The evidence is
`<WORKDIR>/nothing-left.md`:

```bash
<plugin>/scripts/issue.sh nothing-left <n> --evidence <WORKDIR>/nothing-left.md
```

Add `--driven` when `mode` of `flow.sh status <WT>` is `driven`.

- **`ok`**: the issue is closed. Take **Ending with nothing changed** in `worktree.md`, which posts no
  reason here, and say why nothing was left, with the issue URL.
- **A `closed` stop after a context summary**, on an issue that carries the `**[workflow]** Nothing left` comment: the
  command had run already. Take `ok`.
- **Any other `stop` or a non-zero exit**: quote it, take **Saying why the run stopped** with the message,
  then **Report to the user**. `<WT>` stays, with the evidence in it.

### The open questions and the start message

**The flow asks for no approval**, only what its mode asks (**Who the run asks** in `SKILL.md`). Everything else runs to the
pull request on its own.

**Ask the open questions**, when the design has any. Each block of `## Approaches` with no `Answered:` line is one of
them: print the block as it stands, then ask which option to take, with the options of its table and the recommended one
first, marked `(Recommended)`. A fork is asked here and nowhere earlier, on the comparison that was already doubted.

In an auto run the design session answers each one
that can be taken back, as `Answered: <option> (by model)`: ask only those with `Cannot be taken back: <what>`, once posted
(**A question to the user** in `SKILL.md`). One with neither line goes back to it, as one with no `Only you know:` line does.
They go to the user with `AskUserQuestion`. **One call holds
four questions at most**, so ask in as many calls as it takes, in the order the design gives them. Send the answers
back through **Sending to the design session** in `SKILL.md` so the design session can settle them: it keeps each question in `<WORKDIR>/design.md` with the user's answer, in the repository's language, on an `Answered:` line, a fork in its block of `## Approaches`,
and rewrites the design for that answer. Each question but a fork carries its `Only you know:` line. A question that also
carries a `Try it:` line is asked as **A question to try** in `<plugin>/shared/between-skills.md` says, read only then.
With no open question, ask nothing.

**Post the design on the issue** once it is settled:

```bash
<plugin>/scripts/issue.sh design <issue> --design <WORKDIR>/design.md
```

It posts the issue's one design comment, `**[workflow]** Design` and the design, or rewrites it in place. On a
`malformed` stop, send its `message` and `lines` to the design session through **Sending to the design session** in
`SKILL.md` to rewrite `## Files` of `<WORKDIR>/design.md`, then run `issue.sh design` once more. Any other `stop`, a second `malformed` or exit 1 is quoted, and the run goes on.

Then give one **start message**, and go on to **The branch** in the same turn, without waiting for an answer. It states
five things and nothing else:

- the tasks of `<WORKDIR>/plan.md`, one line each
- the `No fork:` line of `## Approaches`, or one line per fork with the option it took and who picked it
- the Model decisions, one line each
- the new branch, and `base: <base>`
- that everything after this runs on its own, and that saying stop ends the run

**You pick the branch name yourself.** Match the naming the repository already uses (`git branch -a`), choose one that `git branch -a` does not list yet, and write it into the start message. Do not spend a question on it.

## The branch

```bash
git checkout -b <branch name>
```

When git refuses because the name exists, pick another and say so in one line.

## The shared steps in a run from an issue

The shared steps run as written, with these settled here.

- **After each commit** (**Commit** in `loop.md`), the next task of `<WORKDIR>/plan.md` starts at **Implement** in `loop.md`. After the last task's commit, go to **Bringing the base in**.
- **The round cap** in `loop.md`, of any scope, goes to **The round cap** below.
- **A change to the design itself** under **When the plan breaks** in `loop.md` goes back to the user the same way a "no" or "conditional" in **Design** does.
- **When the user says stop** at any point, stop and report.

## The round cap

It runs when `cap` of `$FLOW/scripts/flow.sh status <WT>` is true, or when no seat reports again.

**In mode `ask` or `normal`**, stop and ask the user, as **A question to the user** in `SKILL.md` says. Say what is still
open and what each side said, that the changes sit uncommitted in `<WT>`, which stays as it is, and that
`/annetaan:cleanup` removes it and discards them. When the user says keep going, run
`$FLOW/scripts/flow.sh prompt <WT> respond <scope>` and go to **Respond** in `loop.md`: `cap` stays true from then on,
and no longer stops the run.

**In an auto run, in scope `merge`**, take **Stopping** in `merge-task.md`: half a merge cannot be committed.

**In an auto run, in a scope `task-<k>`**, ask nothing. The plan ends at that task, and the tasks after it do not run.

1. Write `<WORKDIR>/not-approved.md`, these lines and nothing else: `- <id>: <title>` per finding in `open` of `flow.sh status <WT>`, its title from the round file that raised it, or `- No seat reported in round <r>.` when none did, then `- Not started: task <j>, <name>` per task of `<WORKDIR>/plan.md` after task `<k>`. Post it: `<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/not-approved.md`.
2. Run `$FLOW/scripts/flow.sh prompt <WT> commit task-<k>` and go to **Commit** in `loop.md` with it, asking for no next detail.
3. Go on from **Bringing the base in** below, as for an approved change, but `gh pr create` gets `--draft` and the work report opens with `## Not approved`. `auto.md` merges no draft.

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
  hooks. Nothing was pushed. Print `<base> merged into <branch>, <n> file(s) settled by merge-resolver`
  and go on.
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

## Saying why the run stopped

**An auto run that ends with no pull request posts why on the issue**, once `flow.sh begin` printed `ok`. A run that
cut its issue, or closed it because nothing was left, did not stop and posts nothing. Take this step before **Ending
with nothing changed** in `worktree.md` or **Report to the user**, while `<WT>` is still there.

Write why it stopped to `<WORKDIR>/stopped.md`: the open findings at the round cap in scope `merge`, and the message or
the reason at hand at every other stop. Write it in the repository's language, with no local path and no name of a
non-public repository. Then post it:

```bash
<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/stopped.md
```

Quote a non-zero exit, and go on with the ending.

## Report to the user

**First leave the worktree**, unless `auto.md` left it already: `ExitWorktree(action: "keep")`, or `cd <MAIN>` where that tool is not available. An auto
run that stopped with no pull request takes **Saying why the run stopped** before it leaves.

Every run from an issue that got past the start message ends here, finished or stopped, and so does one whose cut
(`cut.md`) or whose `Nothing left:` failed. State four things, each only where it applies, and nothing else:

- **the pull request URL**. When commits followed an earlier finish and the run opened a second pull request, both URLs, and that the first was merged or closed before the later commits. After a resume, the first line of `log.md` below `Closes #<n>` names the first one
- **what the review changed**
- **what is left for the user**:
  - why the run stopped or a step failed, and what is uncommitted in `<WT>`
  - in an auto run that merged nothing, why
  - for a draft, that the review did not approve the change
  - each decision **The decisions** in `finish.md` delivered, on a line of its own: under `issue` the URL of each issue in `filed`, under `pr` the `title` of each entry in `reported`, with the `figure` and `why` of each entry of its `missing`, or the stop message it kept
  - under `issue`, the title of each entry seat a took out because a later commit took its decision back, and that its issue is still open and yours to close
  - the `later` reports of a merge
  - each screenshot missing from the pull request body, with its path
- **the cleanup command**, for once the pull request is merged or closed: `/annetaan:cleanup <PR number>`, or `/annetaan:cleanup` alone when there is no pull request
