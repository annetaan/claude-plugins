---
name: workflow
description: Runs one implementation end to end: design and a plan of tasks, then for each task an implementation session with review rounds and one commit once the review approves, or at an express round cap, then a finish that merges the base in and resolves its conflicts under review, pushes, opens a pull request, and files each design decision review seat a finds as an issue labelled `decision`, or with `decisions: pr` in the settings writes each one into the pull request body, or with `decisions: ask` asks the user to approve each one during review instead. Also resolves the conflicts of a pull request that is already open with the same review rounds, hands a conflict in a project's pull request from `pj/<n>` to pj-auto, and resumes a run whose session ended. A standalone run works in a git worktree of its own, `.claude/worktrees/run-<stamp>`. Use it only when the user names this skill or invokes /annetaan:workflow, when /annetaan:ex-workflow loads it, or when the user asks to resolve the conflicts of a pull request ("resolve the conflicts on #12", "コンフリクト解消して"), or to resume or finish a workflow run whose session ended ("resume the workflow run", "ワークフローを再開して"), because it spawns several sub-sessions, adds commits, opens pull requests, files the request of a standalone run as an issue or takes the one issue the request names, labelled `doing` and assigned to the user, and files issues without asking for approval. Do not use it for a one-off implementation request or for an ordinary code review request.
---

# workflow

**A run is an ordered plan of tasks.** The design session writes the design and `<WORKDIR>/plan.md`, the tasks in order, each one a reviewer can judge without reading the others, and a request with nothing to gain from a split is a plan of one task. One implementation session implements the tasks in order, the review rounds read each task on its own, and each approved task becomes one commit (`loop.md`). A request too large for one review is carried as several tasks in one run and one pull request.

You are the main session, and you are the **orchestrator.** Sub-agents design, implement and review. You pass work between them and you are the only window onto the human.

**Each entry has a file of its own next to this one. Read it before anything else, follow it, and read it again after a context summary.** After a context summary, `recover.md` says how the run comes back.

| Entry | When | Read |
| --- | --- | --- |
| Standalone | the user names this skill or invokes `/annetaan:workflow` for an implementation | `$FLOW/standalone.md`, `$FLOW/express.md` with `mode=express`, and `$FLOW/ask.md` with `decisions` `ask` |
| From a pull request | the user asks to resolve the conflicts of a pull request | `$FLOW/from-pr.md` |
| Resume | the user asks to resume or finish a workflow run whose session ended | `$FLOW/from-resume.md` |

A request to resolve a conflict is a request to do it: never answer it with a refusal or a suggestion to run something else, unless **From a pull request** in `from-pr.md` says to stop.

## Paths: `$FLOW`

**`$FLOW` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$FLOW` is not a shell variable. Write it out as the real absolute path in the commands you run. `flow.sh prompt` writes every path of a sub-agent prompt (**The prompts**), and the prompts written by hand (**Agents**) write `$FLOW` out too. Sub-agents have not read this instruction, so a relative path or a literal `$FLOW` finds them nothing.

**`<plugin>` below means `$FLOW/../..`**, the plugin's directory. Write it as the real absolute path with the `..` collapsed.

Parts of this skill live in files next to this one, named by their bare name from here on: `$FLOW/merge-task.md`, `$FLOW/from-pr.md`, `$FLOW/from-resume.md`, `$FLOW/worktree.md`, `$FLOW/finish.md`, `$FLOW/standalone.md`, `$FLOW/loop.md`, `$FLOW/recover.md`.

The scripts are `<plugin>/scripts/<name>.sh`, written by their bare name in this skill's files (`flow.sh`,
`worktree.sh`, `level.sh`, `include.sh`, `issue.sh`, `cleanup.sh`, `agy-agent.sh`), with `<WT>` and every file they
take as absolute paths. Each prints one JSON object: act on its `status`. A non-zero exit is a usage error or an
unexpected failure: quote its message and stop, unless the step that runs it says otherwise, as **The decisions** in
`finish.md` does. `<plugin>/scripts/flow.sh --help` gives what each subcommand prints and where each stops, and the
shape of each file a session writes for it.

## The level

The repository's level picks the model and the effort of the design session, the implementation session and the
review seats.

```bash
<plugin>/scripts/level.sh show <WT> [<level>]
```

- **Standalone and From a pull request** run it right after entering `<WT>` (**The worktree** step 4 in
  `worktree.md`). `<level>` comes from `level=<level>` in the args, and is left out when the args carry none. The token sets
  the level of this run only, and it is not part of the request.
- **Every entry** hands `level` and `source` of that JSON to `flow.sh begin` (**Begin**), which writes them to the
  run's `run.json`. `show` stays the one read of the level in a run.

Read and print the level as `<plugin>/shared/level.md` says.

`workflow-design` and `workflow-design-reviewer` can run on `agy`, as step 7 of `<plugin>/shared/level.md` says, with
`<dir>` `<WT>`. In a standalone run, `runners.workflow-design` and `runners.workflow-design-reviewer` of the kept
`level.sh show` JSON decide it (**Design** and **Design review** in `standalone.md`).

The finish's `flow.sh record` writes the `level` and `source` that `begin` stored into `log.md` (`finish.md`,
**The work report**), and `/annetaan:settings` reads them back from the merged pull requests.

From **Begin** on, `<plugin>/scripts/flow.sh status <WT>` prints the run's `agents` and `seats` for the `level` of
`run.json`, the same two `show` prints, so nothing reads the level again during a run. Every call but the ones whose prompt is
written by hand (**Agents**) takes its model and effort from `flow.sh prompt` (**The prompts**).

## Before you start

This skill spawns sub-sessions and adds commits. **Start it only when the user names it, invokes
`/annetaan:workflow` or `/annetaan:ex-workflow`, asks to resolve the conflicts of a pull request, or asks to resume a workflow run whose session
ended.** `level=<level>` in the args, `standard` or `high`, sets the repository's level for this run (see **The level**).

## Agents

**The design session, the implementation session and each review seat live for the whole run**, because a new
session repeats arguments that were already settled. The design session is kept as its agent, or on `agy` as its
`conversationId`, and reached through **Sending to the design session**. `Agent` starts the other two on their first
turn of the run, and every later scope reaches them with `SendMessage`. A new one starts with `Agent` only when a live
session's context runs short, it drops out or cannot go on, you lost its handle in a context summary, or the run is
resumed in a new session (`from-resume.md`). It then reads
the run's files in `<WORKDIR>` (**The run's files**) and the evidence files under `<WORKDIR>/review/`. A new
implementation session whose predecessor ran out of context is noted in `<WORKDIR>/restarts.md` (**Implement** in
`loop.md`).

**The change and the merge task run on the same agents**:
`annetaan:workflow-worker` for implementation, and one `annetaan:workflow-reviewer` session per key of `seats`, the
review panel, each `Agent` call's `description` naming its seat. `flow.sh seats` writes their prompts (**Review** in
`loop.md`), in every entry. There is no choice to make. Seat a runs once more at the finish, to judge the decisions
(`finish.md`, **The decisions**).
They ship with this plugin, as do `annetaan:workflow-design` for the design session and
`annetaan:workflow-design-reviewer` for a standalone run's design review, each of the two on `agy` by its runner
(**The level**).
**Every `Agent` call passes the `model` and `effort` that `flow.sh prompt` prints for it** (**The prompts**), at the
`level` of `run.json`: a seat's from `seats.<seat>`, the decisions' from `seats.a`, and any other call's from its
agent's `agents.<agent>`. A call whose prompt is written by hand, a fresh design session's turn under **Sending to
the design session**, takes them from
`agents.workflow-design` of the level JSON (**The level**), which `flow.sh status <WT>` prints too.

**Seat `b` that cannot start**, at the level that runs it (a weekly limit, a rate limit, the model is unavailable), is
spawned again as `<plugin>/shared/level.md` says, as `annetaan:workflow-reviewer` with the same prompt file and the
`fallback` that `flow.sh seats` printed for it. **A seat that returns no
report is a dropout**: the round goes on with the seats that reported, and the `Seats:` line of the round file says so.
When no seat reported, step 1 of **Review** in `loop.md` starts them again.

## The prompts

**You write no prompt of the loop, the finish, the merge task, the standalone design, its design review, the detail of a task or the detail pass from an issue.** One command writes
each one, and the call that sends it is one line naming that file.

```bash
<plugin>/scripts/flow.sh prompt <WT> <kind> [<scope>]
```

It fills the template `$FLOW/prompts/<kind>.md` with the run's paths, the start point, the branch, the progress
(`git log --oneline <START>..HEAD`, or `none`), the scope's round from `flow.sh status`, the issue lines of a standalone
run and of a run from an issue, and the worktree line last, which keeps every session in `<WT>` and away from `<MAIN>`. It writes the result
to `<WORKDIR>/prompts/<kind>[-<scope>].md`, overwriting an earlier one, makes the `Scratch:` directory it names, and prints
`{"status": "ok", "path": ..., "agent": ..., "model": ..., "effort": ..., "fallback": ...}`. `agent`, `model`,
`effort` and `fallback` are null where the table says so. `model`, `effort` and `fallback` are those of `seats.<seat>`
for `seat`, of `seats.a` for `decisions`, and of `agents.<agent>` for the other kinds. `flow.sh seats` writes the
`seat` prompts (**Review** in `loop.md`), and `flow.sh round` the `respond` or `commit` prompt after it, each printed
as the same object with its `kind`.

| Kind | Scope | Agent | Sent by |
| --- | --- | --- | --- |
| `work` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `seat` | any, one per seat, by `flow.sh seats` | `workflow-reviewer` | `SendMessage`, or `Agent` when no session is left |
| `again` | any | null | `SendMessage` |
| `respond` | any | null | `SendMessage` |
| `commit` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `report` | none | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `design` | none | `workflow-design` | `Agent`, or `agy-agent.sh start` on `agy` |
| `design-review` | none, standalone only | `workflow-design-reviewer` | `Agent`, or `agy-agent.sh start` on `agy` |
| `decisions` | none | `workflow-reviewer` | `SendMessage` to seat a, or `Agent` when no seat a is left |
| `detail` | `task-<k>`, `k` of 2 or more | `workflow-design` | **Sending to the design session**, beside the `commit` of the task before (**Commit** in `loop.md`) |

The scope is `task-<k>`, task `<k>` of `<WORKDIR>/plan.md`, or `merge`. Send each file with one line:

```
Agent(subagent_type: "annetaan:<agent>", description: "...", model: "<model>", effort: "<effort>",
      prompt: "Read <path> first and follow it.")
```

and `SendMessage` with the same `Read <path> first and follow it.` to the session that is alive. A turn to the design
session goes through **Sending to the design session** below.

- Write each prompt right before its call, because it reads the round and the progress as they stand then.
- The calls of one round's `seat` prompts go in one message. `again` is one file, sent to every seat.
- A call that cannot start and whose `fallback` is not null starts the same file again with `fallback`'s `model`
  and `effort` (`<plugin>/shared/level.md`).
- A non-zero exit names a call the procedure never makes, such as `again` before round 1:
  quote it and stop, as for any `flow.sh` exit. A `stop` with `no-run` is a failure too: quote it and stop.

**The messages that stay.** A short follow-up that asks a live session for one thing and carries none of the run's
inputs is no kind. You write it as one line naming the file it asks about.

## Sending to the design session

Every turn after the first reaches the design session this one way, in every entry. `designSession` is the one
`flow.sh design-session` printed, or, after a context summary, the one `flow.sh status <WT>` prints.

- When `designSession.runner` is `claude`, send the message with `SendMessage` to the live design session. When none
  is left, because a context summary lost its handle or the run was resumed in a new session (`from-resume.md`),
  start a fresh one with `Agent(subagent_type: "annetaan:workflow-design", ...)` and its `fallback`, as **The
  prompts** above says. The turn is Written to `<WORKDIR>/prompts/design-reply-<n>.md`,
  numbered as below, opening with `Read <the absolute path of $FLOW>/roles/design.md first and follow the role it
  describes.` and naming `<WORKDIR>/design.md`, `<WORKDIR>/plan.md`, `<WORKDIR>/notes.md` in a run from an issue, on a standalone run the issue that holds
  the request, `#<n>` with `<n>` the `issue` of `flow.sh status <WT>`, and its read,
  `gh issue view <n> --json title,body,labels,comments`, the `Work directory:` and
  `Scratch: <WORKDIR>/scratch/design`, ending with the text of `$FLOW/prompts/worktree-line.md`, the real paths
  written for `<WT>` and `<MAIN>`, and goes with `agents.workflow-design` of `flow.sh status <WT>`.
- When it is `agy`, Write the turn to `<WORKDIR>/prompts/design-reply-<n>.md`, `<n>` one past the highest
  `design-reply-` number under `<WORKDIR>/prompts/`, starting at 1, and send it through `resume` as
  `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>`. A failed turn or a changed tree stops: a standalone
  run before **The branch** in `standalone.md` takes **Ending with nothing changed** in `worktree.md`, and after it
  stops the loop and goes to **Report to the user** in `standalone.md`, both recording the stop first with the reason
  `agy-failed` (**Recording a stop** in `standalone.md`). A run from `pj-auto`'s issue step takes **The stop
  procedure** in `pj-auto/steps/run-issue.md` with the reason `user`.

## Begin

Screenshots, the review files and the work report go to the run's work directory under **`work-reports/` inside the
worktree**. `begin` checks that git ignores `work-reports/` in `<WT>`, takes `HEAD` of `<WT>` as the start point,
makes the work directory with `review/` and `seats/` in it, and writes the start point and every value the entry
hands on to `run.json` there. A worktree holds one run.

```bash
<plugin>/scripts/flow.sh begin <WT> --entry <entry> --base <branch> --level <level> --source <source> [--pr <n> --head <branch>] [--issue <n>] [--parent <P>] [--from <branch>] [--tmp <dir>] [--decisions <issue|pr|ask>] [--express]
```

- `<entry>` is `standalone`, `pr`, `issue` or `sync`, and `--base` the branch the run's pull request or merge goes
  into. The other flags each entry takes: `standalone` `--issue`, the issue **The issue** in `standalone.md` filed or took, `--decisions` and `--express`; `pr`
  `--pr` and `--head`; `issue` `--issue`, `--parent`, `--tmp` and `--decisions`, and `--express` in an express drive; `sync` `--parent`, `--from` and `--tmp`. Any other
  combination is a usage error, exit 1, whose last line names the entry's flags, and so is `--express` with `--decisions ask`.
- `<level>`, `<source>` and `<decisions>` are `level`, `source` and `decisions` of the `level.sh show` JSON the entry
  holds (**The level**), so `run.json` and the agents' model and effort come from one read.
- **`ok`**: `start`, `workdir` and every field written to `run.json`. Keep `start` as `<START>` and `workdir` as
  `<WORKDIR>`, written out in full in every command, the way `$FLOW` is. **`<START>` runs through the whole flow.**
  The report and the final message start from `<START>`.
- **`stop`** with `not-ignored`: nothing was written under `work-reports/`. Stop as the entry's file says.
- **`stop`** with `begun`: a work directory under `<WT>/work-reports/` already holds a `run.json`, and nothing was
  written. Quote it and stop, as for any other stop.
- Any other **`stop`**, or a non-zero exit: quote it and stop.

## The run's files

The design, the plan and its details, the handover notes, the adaptations, the `check wanted:` lines, the restarts and the merge's design are
files of `<WORKDIR>`, each with one writer.

| File | Writer | Written |
| --- | --- | --- |
| `<WORKDIR>/run.json` | `flow.sh begin`, `flow.sh design-session` for its `designSession`, and `begin`, `design-session`, `prompt`, `seats`, `round` and `record` for its `phases` | once, at **Begin**, its `designSession` when the design session starts, and its `phases` when a phase starts or ends |
| `<WORKDIR>/design.md` | standalone: the design session; from an issue: the main session | standalone: **Design** in `standalone.md`, and again when the answers come back; from an issue: right after `begin`, with `project.sh --design`, and after each redraw that goes on |
| `<WORKDIR>/plan.md` | the design session | with the design, and again when **When the plan breaks** in `loop.md` redraws the remaining tasks |
| `<WORKDIR>/detail/task-<k>.md` | the design session, standalone only | task 1 with the design, each later task during the commit of the task before (**Commit** in `loop.md`) |
| `<WORKDIR>/design-review.md` | the main session, from the design reviewer's answer | standalone: once, in **Design review** in `standalone.md` |
| `<WORKDIR>/notes.md` | the main session | from an issue and a sync, right after `begin` |
| `<WORKDIR>/adaptations.md` | the main session, from an issue | on each adaptation the implementation session reports |
| `<WORKDIR>/checks.md` | the main session | on each `check wanted:` line of a commit report |
| `<WORKDIR>/restarts.md` | the main session | when the implementation session's context runs out and a new one takes over |
| `<WORKDIR>/merge.md` | the main session | when **The merge task** starts |
| `<WORKDIR>/questions.md` | the main session | before each question to the user that `<WORKDIR>/design.md` does not hold, and again when its answer comes (**A question to the user**) |
| `<WORKDIR>/not-approved.md` | the main session | **The round cap** in `express.md` |

**A prompt names a file and never carries its content**, with `<WORKDIR>` written out as an absolute path. A file that
does not exist means none: no notes yet, no adaptation, no `check wanted:` line. To append to a file of the run is to
Read it when it exists and Write it whole with the earlier lines kept, because Write overwrites.

## A question to the user

**Once `flow.sh begin` printed `ok`, write each question into `<WORKDIR>/questions.md` before you ask it**, with
`AskUserQuestion` or by ending the turn, also a question no step names. `ex-drive` closes the tab of a run that stops,
and the question on the screen goes with it. This file is where the drive finds it, to post it on the issue.

```markdown
### <the question, with what the reader needs to answer it>

Only you know: <that thing>

- <option> (recommended): <what it does>
- <option>: <what it does>

Answered: <the answer>
```

- One `### ` block per question. Leave the `Only you know:` line out when the question has none.
- Add the `Answered:` line as soon as the answer comes, before you go on. A block without one counts as open.
- Write it all, the answer too, in the repository's language, because it may be posted on the issue: no quote of the
  conversation, no local path and no name of a non-public repository.
- The open questions of `<WORKDIR>/design.md` stay there, and are not copied.

Getting it wrong: a design comes back as not feasible, and the session asks on the screen what to do with the issue.
The return comment can only say that it asked.

## Rules for the whole flow

- **You do not write code.** The implementation session implements and the seats review. Code you write yourself never passes through a review.
- **A seat never changes the tree of `<WT>`.** It writes only its probes under `<WORKDIR>/seats/<seat>/` and its seat file, and executes only through `flow.sh run`. You write the judgement file of each round that `flow.sh verify` does not judge, and no other file of the review, `flow.sh round` writes the round file, and the implementation session fixes what is found. The seats' worktrees stay beside `<WT>` until the cleanup removes them.
- **A round file is final once `flow.sh round` wrote it, and every other review file once its writer has linted it and reported.** Each round and each reply is a new file under `<WORKDIR>/review/`, in the shape `<plugin>/scripts/flow.sh --help` gives, and so is each evidence file. The writer of a seat file, a reply or an evidence file fixes it until `flow.sh lint` passes, and nobody edits either kind afterwards.
- **Keep the reports from the sub-agents short.** The role instructions cap them. A report that pastes a diff or a log fills the one context that runs the whole flow, which is yours. When a long one arrives, say so, and ask for the gist next time.
- **A commit happens only after the review approves**, except at an express round cap. A commit mid-round drops the diff out of the working-tree view the review reads.
- **No branches, no history rewriting from the sub-sessions.** The main session owns `git checkout -b`, run in `<WT>`. `git rebase`, `git reset --hard` and `--amend` break the `START` comparison. The role instructions say the same.
- **Each Bash call runs one command with its values written out.** No shell variables, no `$(...)`, no chaining. A command's own redirect into a file, `> <path>`, is part of that one command, as **Commands** in `shared/between-skills.md` allows. Read the output whole. Claude Code asks before it runs a command no rule matches, and the run waits on the user.
- **A session never wraps a command Claude Code refused** (**A refused command** in `<plugin>/shared/judgement.md`). A `Refused:` line in a report is answered with the plain commands when the session missed a plain form the refusal's remedy gives: through **Sending to the design session** when the report came from the design session, and by `SendMessage` when it came from any other session. Otherwise its `not run:` stands and the work report carries it. A report that says a command ran through a script the session wrote for it, a shell string (`bash -c`) or a pipe into an interpreter is a finding: send it back to that session, which runs those steps again as plain commands or records them `not run:`.
- **A URL in a message to the user stands between spaces.** Only a plain ASCII space or a line break touches either end: no bracket, punctuation or quote, and no particle or full-width punctuation in a language written without spaces. Write it bare, outside backticks and Markdown links. A terminal such as Ghostty ends a link at the first space, so anything touching the URL becomes part of the link and opens the wrong page (`<plugin>/shared/between-skills.md`, **Issues in a report**).
- **The standalone flow never touches `<MAIN>`, except for the lines `include.sh` adds to `<MAIN>/.worktreeinclude`.** Never switch, stash, commit or clean there. Everything runs in `<WT>`. `include.sh share` only reads `<MAIN>`: the file reaches the default branch through a pull request of its own.
- **Do not move anything under `<WORKDIR>` into version control.** The report, the screenshots and the diff are worth more untracked. Move them only when the user asks.
- Report a failure when it happens: a failing test, a design that falls apart. **The change in flight is uncommitted in the working tree.** Say so.
- Standalone, the main session pushes and opens the pull request. A run from an issue, the main session also pushes and opens the draft pull request. Nothing is merged here. pj-auto
  merges. From a pull request, the main session pushes the merge commit to the pull request's branch, as a
  fast-forward. A sync pushes nothing. pj-auto pushes the merge commit.
