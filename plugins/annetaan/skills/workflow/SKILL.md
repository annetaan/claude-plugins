---
name: workflow
description: Runs one implementation end to end: design and a plan of tasks, then for each task an implementation session with review rounds and one commit once the review approves, or at the round cap of an auto run, then a finish that merges the base in and resolves its conflicts under review, pushes, opens a pull request, and files each design decision review seat a finds as an issue labelled `decision`, or by the setting `decisions` writes it into the pull request body or asks the user during review. With `auto` in front of the request, in a repository that turned it on, it asks only what cannot be taken back, merges the pull request once its checks pass, and cleans up. Also resolves the conflicts of an open pull request with the same review rounds, and resumes a run whose session ended. A run from an issue works in a git worktree of its own, `.claude/worktrees/run-<stamp>`. Use it only when the user names this skill or invokes /annetaan:workflow, or asks to resolve the conflicts of a pull request ("resolve the conflicts on #12", "コンフリクト解消して"), or to resume or finish a workflow run whose session ended ("resume the workflow run", "ワークフローを再開して"), because it spawns several sub-sessions, adds commits, opens pull requests, merges its own with `auto`, files the request as an issue or takes the one issue it names, labelled `doing` and assigned to the user, and files issues without asking for approval. Do not use it for a one-off implementation request or for an ordinary code review request.
---

# workflow

**A run is an ordered plan of tasks.** The design session writes the design and `<WORKDIR>/plan.md`, the tasks in order. One implementation session implements them in that order, the review rounds read each task on its own, and each approved task becomes one commit (`loop.md`). However large the request, it is one run and one pull request. Only a run in mode `driven` may cut its issue instead, into parts that can run in parallel (`cut.md`).

You are the main session, and you are the **orchestrator.** Sub-agents design, implement and review. You pass work between them and you are the only window onto the human.

**Each entry has a file of its own next to this one. Read it before anything else, follow it, and read it again after a context summary.** After a context summary, `recover.md` says how the run comes back.

| Entry | When | Read |
| --- | --- | --- |
| From an issue | the user names this skill or invokes `/annetaan:workflow` for an implementation | `$FLOW/from-issue.md` |
| From a pull request | the user asks to resolve the conflicts of a pull request | `$FLOW/from-pr.md` |
| From an earlier run | the user asks to resume or finish a workflow run whose session ended | `$FLOW/from-run.md` |

A request to resolve a conflict is a request to do it: never answer it with a refusal or a suggestion to run something else, unless **From a pull request** in `from-pr.md` says to stop.

## Paths: `$FLOW`

**`$FLOW` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$FLOW` is not a shell variable. Write it out as the real absolute path in the commands you run. `flow.sh prompt` writes every path of a sub-agent prompt (**The prompts**), and the prompts written by hand (**Agents**) write `$FLOW` out too. Sub-agents have not read this instruction, so a relative path or a literal `$FLOW` finds them nothing.

**`<plugin>` below means `$FLOW/../..`**, the plugin's directory. Write it as the real absolute path with the `..` collapsed.

Parts of this skill live in files next to this one, named by their bare name from here on: `$FLOW/merge-task.md`, `$FLOW/from-pr.md`, `$FLOW/from-run.md`, `$FLOW/worktree.md`, `$FLOW/finish.md`, `$FLOW/from-issue.md`, `$FLOW/auto.md`, `$FLOW/cut.md`, `$FLOW/approaches.md`, `$FLOW/loop.md`, `$FLOW/approve-decisions.md`, `$FLOW/recover.md`.

The scripts are `$FLOW/scripts/flow.sh`, `$FLOW/scripts/pr.sh` and `<plugin>/scripts/<name>.sh` for the others
(`start.sh`, `worktree.sh`, `settings.sh`, `issue.sh`, `cleanup.sh`, `agy-agent.sh`), written by their bare name in this
skill's files, with `<WT>` and every file they take as absolute paths. Each prints one JSON object: act on its `status`. A non-zero exit is
a usage error or an unexpected failure: quote its message and stop, unless the step that runs it says otherwise, as
**The decisions** in `finish.md` does. `$FLOW/scripts/flow.sh --help` gives what each subcommand prints and where
each stops, and the shape of each file a session writes for it.

## The settings

The repository's settings hold the runners, `decisions` and the level, which picks the model and the effort of the
design session, the agents that compare approaches, the implementation session and the review seats.

```bash
<plugin>/scripts/settings.sh show <WT> [<level>]
```

- **The opt-in**, with the option `auto`, in a run from an issue alone: after **The start check** and before **The worktree** in `worktree.md`, run it once with `<MAIN>` in place of `<WT>`. On a non-zero exit, quote the message and stop. When `auto` of its JSON is `false`, say `auto is off in this repository: it needs auto: true and decisions: issue or pr; /annetaan:settings sets both` and stop. Nothing was made yet, so nothing is removed.
- **From an issue and From a pull request** run it right after entering `<WT>` (**The worktree** step 4 in
  `worktree.md`). `<level>` comes from `level=<level>` in the args, and is left out when the args carry none. The token sets
  the level of this run only, and it is not part of the request.
- **Every entry** hands `level` and `source` of that JSON to `flow.sh begin` (**Begin**), which writes them to the
  run's `run.json`. A run takes its level from this one `show`.

Read the settings and print the level as `<plugin>/shared/settings.md` says.

`workflow-design` can run on `agy`, as step 7 of `<plugin>/shared/settings.md` says, with `<dir>` `<WT>`. In a run from
an issue, `runners.workflow-design` of the kept `settings.sh show` JSON decides it (**Design** in `from-issue.md`).
`runners.workflow-approach` says in the same way whether the second widening of a comparison leaves for `agy`
(**The agents** in `approaches.md`). Every other call of that agent runs on Claude.

The finish's `flow.sh record` writes the `level` and `source` that `begin` stored into `log.md` (`finish.md`,
**The work report**), and `/annetaan:settings` reads them back from the merged pull requests.

From **Begin** on, `$FLOW/scripts/flow.sh status <WT>` prints the run's `agents` and `seats` for the `level` of
`run.json`, the same two `show` prints, so nothing reads the level again during a run. Every agent
but the two whose prompt is written by hand (**Agents**) starts with the line printed for its call (**The prompts**).

## Before you start

This skill spawns sub-sessions and adds commits. **Start it only when the user names it, invokes
`/annetaan:workflow`, asks to resolve the conflicts of a pull request, or asks to resume a workflow run whose session
ended.**

**The args are `[auto] [level=<level>] <request>`**, the two options in either order. An option stands before the
request and is no part of it. `level=<level>`, `standard` or `high`, sets the repository's level for this run (see
**The settings**).

### The option `auto`

`auto` in front of the request lets a run from an issue go through with nobody watching. With it, the run:

- takes one issue, given as `#<n>` or by its URL, or files the request as one
- carries the issue through to a merge into the default branch, with a pull request that closes the issue (`auto.md`)
- works in a worktree of its own, and removes it after the merge
- counts on no person's approval along the way: it asks only a question that cannot be taken back, and posts it on the
  issue before it asks

Without it, the run ends with its pull request open and merges nothing.

**`auto` is the option only as a word of its own before the request, when what follows reads as a request without it**:
`auto #12`, `auto level=high #12`, `auto add filter conditions to the search form`.

**In any doubt it is no option**, because a merge cannot be undone. It is none when it belongs to the wording
(`auto save drafts in the editor`), when it stands anywhere else (`#12 auto`), or when it is only implied ("do it
automatically"). Whenever the args hold the word and you did not take it as the option, say in one line that this run
merges nothing, and that `auto` in front of the request does.

**Never add `auto` yourself**, also when you load this skill for the user. Only the args as they were given carry it.

## Who the run asks

`mode` says who a run asks and what it settles alone. `flow.sh begin` writes it to `run.json`, and `flow.sh status <WT>` prints it.

| `mode` | When | Asks the user | Settles alone | Merges its pull request |
| --- | --- | --- | --- | --- |
| `ask` | the repository's settings say `decisions: ask` | every open question, forks of `## Approaches` and forks in technology, infrastructure, database and delivery among them; each such decision review finds; the base and the round cap, as `normal` | what no person would notice | never |
| `normal` | none of the other three | every open question, forks of `## Approaches` among them; the base when `CLAUDE.md` asks for it; the round cap | the decisions, delivered as `decisions` says | never |
| `auto` | the option `auto` | only what cannot be taken back, and a design that does not hold | the recommended answer of every other question, the base, the round cap (a draft pull request) | once its checks pass (`auto.md`) |
| `driven` | the option `auto`, and `issue.sh take --auto` printed `driven` true | as `auto` | as `auto`, and it may cut its issue | as `auto`, while the drive holds the issue |

**An auto run is one whose `mode` is `auto` or `driven`.** A step that holds for `driven` alone names `driven`.

- **Before Begin**, the args, the settings and GitHub give the mode, as the table says. **The option `auto`** above says when the args carry it.
- A run from a pull request is in mode `normal`, also with `auto` in the args, and in mode `auto` only as **A conflict try** of `auto.md`. It merges nothing in either. It judges no decision, so with `decisions: ask` it is `normal`.
- **Every mode** asks about a feasibility of "no" or "conditional", a change to the design itself and the check-in of a resumed run.

### A question to the user

Every mode asks with `AskUserQuestion` or by ending the turn.

**In an auto run from an issue, once `flow.sh begin` printed `ok`, post each question on the issue before you ask it**, also a question no step names. A drive closes the tab of a run that stops,
with the question on it. Write every question still unanswered, also those of `<WORKDIR>/design.md`, to
`<WORKDIR>/stopped.md`, then post it:

```markdown
### <the question, with what the reader needs to answer it>

Only you know: <that thing>

- <option> (recommended): <what it does>
- <option>: <what it does>
```

```bash
<plugin>/scripts/issue.sh stopped <issue> <WORKDIR>/stopped.md
```

- One `### ` block per question. Leave the `Only you know:` line out when the question has none.
- Write it in the repository's language, with no quote of the conversation, no local path and no name of a non-public
  repository.
- Quote a non-zero exit of any `issue.sh stopped`, and go on all the same.

Getting it wrong: a design comes back as not feasible, and an auto run asks on the screen what to do with the issue.
The return comment can only say that it asked.

## Agents

**The design session, the implementation session and each review seat live for the whole run**, because a new
session repeats arguments that were already settled. The design session is kept as its agent, or on `agy` as its
`conversationId`, and reached through **Sending to the design session**. `Agent` starts the other two on their first
turn of the run, and every later scope reaches them with `SendMessage`. A new one starts with `Agent` only when a live
session's context runs short, it drops out or cannot go on, you lost its handle in a context summary, or the run is
resumed in a new session. It then reads the run's files (**The run's files**) and the evidence files under
`<WORKDIR>/review/`. **Implement** in `loop.md` notes in `<WORKDIR>/restarts.md` that the implementation session's
context ran out.

**Every task and the merge task run on the same agents**:
`annetaan:workflow-worker` for implementation, and one `annetaan:workflow-reviewer` session per key of `seats`, the
review panel, each `Agent` call's `description` naming its seat. `flow.sh seats` writes their prompts (**Review** in
`loop.md`), in every entry. Seat a runs once more at the finish, to judge the decisions
(`finish.md`, **The decisions**).
`annetaan:workflow-approach` names the options, works one out or doubts the choice when the design session answers `Fork:`,
each call a new session that ends with its one file (`approaches.md`).
They ship with this plugin, as does `annetaan:workflow-design` for the design session, which runs on `agy` by its runner
(**The settings**).
**Every `Agent` call is the line printed for it**, as **The prompts** says. Two prompts are written by hand, a fresh
design session's (**Sending to the design session**) and the planner's (**The planner** in `cut.md`), and each of those
steps names the entry its call takes.

**A seat that returns no report is a dropout**: the round goes on without it, and the `Seats:` line of the round file
says so. When none reports, **When no seat reports** under **Review** in `loop.md` runs.

## The prompts

**You write no prompt of the loop, the finish, the merge task, the design, the comparison of approaches or the detail of a task.** One command writes
each one, and the call that sends it is one line naming that file.

```bash
$FLOW/scripts/flow.sh prompt <WT> <kind> [<scope>]
```

It fills the template `$FLOW/prompts/<kind>.md` and writes the result to `<WORKDIR>/prompts/<kind>[-<scope>].md`,
overwriting an earlier one. The last line is the worktree line, which keeps every session in `<WT>` and away from
`<MAIN>`, and the prompt you write by hand for a fresh design session ends with it too. It makes the `Scratch:`
directory the prompt names, and prints
`{"status": "ok", "path": ..., "agent": ..., "model": ..., "effort": ..., "fallback": ...}`. `agent`, `model`,
`effort` and `fallback` are null where the table says so. `model`, `effort` and `fallback` are those of `seats.<seat>`
for `seat`, of `seats.a` for `decisions`, and of `agents.<agent>` for the other kinds. `flow.sh seats` writes the
`seat` prompts (**Review** in `loop.md`), `flow.sh round` the `respond` or `commit` prompt after it, and `flow.sh approaches` the `widen`,
`deepen` and `doubt` prompts (`approaches.md`), each printed as the same object with its `kind`.

| Kind | Scope | Agent | Sent by |
| --- | --- | --- | --- |
| `work` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `seat` | any, one per seat, by `flow.sh seats` | `workflow-reviewer` | `SendMessage`, or `Agent` when no session is left |
| `again` | any | null | `SendMessage` |
| `respond` | any | null | `SendMessage` |
| `commit` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `report` | none | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `design` | none | `workflow-design` | `Agent`, or `agy-agent.sh start` on `agy` |
| `widen` | none, one per runner, by `flow.sh approaches` | `workflow-approach`, null on `agy` | `Agent`, or `agy-agent.sh start` on `agy` |
| `deepen` | none, one per option, by `flow.sh approaches` | `workflow-approach` | `Agent` |
| `doubt` | none, by `flow.sh approaches` | `workflow-approach` | `Agent` |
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
- The `model`, `effort` and `fallback` printed for a call are its entry: steps 5 and 6 of
  `<plugin>/shared/settings.md` say what the call passes and what happens when it cannot start.
- A non-zero exit names a call the procedure never makes, such as `again` before round 1, or, for `design`, a failed
  read of the issue: quote it and stop, as for any `flow.sh` exit. A `stop` with `no-run` is a failure too: quote it and stop.

**The messages that stay.** A short follow-up that asks a live session for one thing and carries none of the run's
inputs is no kind. You write it as one line naming the file it asks about.

## Sending to the design session

Every turn after the first reaches the design session this one way, in every entry. `designSession` is the one
`flow.sh design-session` printed, or, after a context summary, the one `flow.sh status <WT>` prints.

- When `designSession.runner` is `claude`, send the message with `SendMessage` to the live design session. When none
  is left, start a fresh one with `Agent(subagent_type: "annetaan:workflow-design", ...)` and its `fallback`, as **The
  prompts** above says. The turn is Written to `<WORKDIR>/prompts/design-reply-<n>.md`,
  numbered as below, opening with `Read <the absolute path of $FLOW>/roles/design.md first and follow the role it
  describes.` and naming `<WORKDIR>/design.md`, `<WORKDIR>/plan.md`, the issue that holds
  the request, `#<n>` with `<n>` the `issue` of `flow.sh status <WT>`, and its read,
  `gh issue view <n> --json title,body,labels,comments`, the `Work directory:` and
  `Scratch: <WORKDIR>/scratch/design`, leaving out a file that is not there yet and naming `<WORKDIR>/approaches/` when it is, ending with the text of `$FLOW/prompts/worktree-line.md`, the real paths
  written for `<WT>` and `<MAIN>`, and goes with `agents.workflow-design` of `flow.sh status <WT>`.
- When it is `agy`, Write the turn to `<WORKDIR>/prompts/design-reply-<n>.md`, `<n>` one past the highest
  `design-reply-` number under `<WORKDIR>/prompts/`, starting at 1, and send it through `resume` as
  `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>`. A failed turn or a changed tree stops: a run
  from an issue before **The branch** in `from-issue.md` takes **Ending with nothing changed** in `worktree.md`, and after it
  stops the loop and goes to **Report to the user** in `from-issue.md`, both after **Saying why the run
  stopped** in `from-issue.md`.

## Begin

Screenshots, the review files and the work report go to the run's work directory under **`work-reports/` inside the
worktree**. `begin` checks that git ignores `work-reports/` in `<WT>`, takes `HEAD` of `<WT>` as the start point,
makes the work directory with `review/` and `seats/` in it, and writes the start point and every value the entry
hands on to `run.json` there. A worktree holds one run.

```bash
$FLOW/scripts/flow.sh begin <WT> --entry <entry> --base <branch> --level <level> --source <source> --mode <mode> [--issue <n>] [--decisions <issue|pr>] [--pr <n> --head <branch>]
```

- `<entry>` is `issue` or `pr`, and `--base` the branch the run's pull request or merge goes
  into. The other flags each entry takes: `issue` `--issue`, the issue **The issue** in `from-issue.md` filed or took, and `--decisions` in every mode but `ask`; `pr`
  `--pr` and `--head`. Any other
  combination is a usage error, exit 1, whose last line names the entry's flags.
- `<mode>` is the run's mode (**Who the run asks**).
- `<level>`, `<source>` and the value of `--decisions` are `level`, `source` and `decisions` of the `settings.sh show` JSON the entry
  holds (**The settings**), so `run.json` and the agents' model and effort come from one read.
- **`ok`**: `start`, `workdir` and every field written to `run.json`. Keep `start` as `<START>` and `workdir` as
  `<WORKDIR>`, written out in full in every command, the way `$FLOW` is. **`<START>` runs through the whole flow.**
- **`stop`** with `not-ignored`: nothing was written under `work-reports/`. Stop as the entry's file says.
- **`stop`** with `begun`: a work directory under `<WT>/work-reports/` already holds a `run.json`, and nothing was
  written. Quote it and stop, as for any other stop.
- Any other **`stop`**, or a non-zero exit: quote it and stop.

## The run's files

The design, the plan and its details, the `check wanted:` lines, the restarts and the merge's design are
files of `<WORKDIR>`, each with one writer.

| File | Writer | Written |
| --- | --- | --- |
| `<WORKDIR>/run.json` | `flow.sh begin`, `flow.sh design-session` for its `designSession`, `flow.sh pull-request` for its `pullRequest`, and `begin`, `design-session`, `approaches`, `prompt`, `seats`, `round` and `record` for its `phases` | once, at **Begin**, its `designSession` when the design session starts, its `pullRequest`, the number and the commit it was recorded at, each time the finish has pushed and its pull request is open (**The pull request** in `finish.md`), and its `phases` when a phase starts or ends |
| `<WORKDIR>/design.md` | the design session | **Design** in `from-issue.md`, and again when the answers come back |
| `<WORKDIR>/approaches/` | the design session `fork.md`, `options.md` and `comparison.md`, the agents of `approaches.md` the other files, and the main session a `Not run:` line for one that left none | before the design, when the request holds a fork that is hard to reverse (`approaches.md`) |
| `<WORKDIR>/nothing-left.md` | the design session | in place of the design, when nothing is left of an issue that was cut (**Nothing left** in `from-issue.md`) |
| `<WORKDIR>/plan.md` | the design session | with the design, and again when **When the plan breaks** in `loop.md` redraws the remaining tasks |
| `<WORKDIR>/detail/task-<k>.md` | the design session | task 1 with the design, each later task during the commit of the task before (**Commit** in `loop.md`) |
| `<WORKDIR>/checks.md` | the main session | on each `check wanted:` line of a commit report |
| `<WORKDIR>/restarts.md` | the main session | when the implementation session's context runs out and a new one takes over |
| `<WORKDIR>/merge.md` | the main session | when **The merge task** starts |
| `<WORKDIR>/merges/<n>/` | `worktree.sh sync` | before it starts another merge: `<WORKDIR>/merge.md`, `review/merge-*` and `drafts/merge-*` of the merge before it, moved there |
| `<WORKDIR>/stopped.md` | the main session | an auto run: whole, in **A question to the user** and in **Saying why the run stopped** in `from-issue.md` |
| `<WORKDIR>/not-approved.md` | the main session | an auto run: **The round cap** in `from-issue.md` |

**A prompt names a file and never carries its content**, with `<WORKDIR>` written out as an absolute path. A file that
does not exist means none: no restart, no `check wanted:` line. To append to a file of the run is to
Read it when it exists and Write it whole with the earlier lines kept, because Write overwrites.

## Rules for the whole flow

- **You do not write code.** The implementation session implements and the seats review. Code you write yourself never passes through a review.
- **A seat never changes the tree of `<WT>`.** It writes only its probes under `<WORKDIR>/seats/<seat>/` and its seat file, and executes only through `flow.sh run`. You write the judgement file of each round that `flow.sh verify` does not judge, and no other file of the review, `flow.sh round` writes the round file, and the implementation session fixes what is found. The seats' worktrees stay beside `<WT>` until the cleanup removes them.
- **Every seat file, round, reply and evidence is a new file under `<WORKDIR>/review/`, and nobody edits one once it is written and reported.**
- **Keep the reports from the sub-agents short.** The role instructions cap them. A report that pastes a diff or a log fills the one context that runs the whole flow, which is yours. When a long one arrives, say so, and ask for the gist next time.
- **A commit happens only after the review approves**, except at the round cap of a task in an auto run (**The round cap** in `from-issue.md`). A commit mid-round drops the diff out of the working-tree view the review reads.
- **No branches, no history rewriting from the sub-sessions.** The main session owns `git checkout -b`, run in `<WT>`. `git rebase`, `git reset --hard` and `--amend` break the `START` comparison. The role instructions say the same.
- **Each Bash call runs one command with its values written out.** No shell variables, no `$(...)`, no chaining. A command's own redirect into a file, `> <path>`, is part of that one command, as **Commands** in `shared/between-skills.md` allows. Read the output whole. Claude Code asks before it runs a command no rule matches, and the run waits on the user.
- **A session never wraps a command Claude Code refused** (**A refused command** in `<plugin>/shared/judgement.md`). A `Refused:` line in a report is answered with the plain commands when the session missed a plain form the refusal's remedy gives: through **Sending to the design session** when the report came from the design session, and by `SendMessage` when it came from any other session. Otherwise its `not run:` stands and the work report carries it. A report that says a command ran through a script the session wrote for it, a shell string (`bash -c`) or a pipe into an interpreter is a finding: send it back to that session, which runs those steps again as plain commands or records them `not run:`.
- **A URL you give the user stands between spaces**, as **Issues in a report** in `<plugin>/shared/between-skills.md` says.
- **A run from an issue never touches `<MAIN>`.** Never switch, stash, commit or clean there. Everything runs in `<WT>`.
- **Do not move anything under `<WORKDIR>` into version control.** The report, the screenshots and the diff are worth more untracked. Move them only when the user asks.
- Report a failure when it happens: a failing test, a design that falls apart. **The change in flight is uncommitted in the working tree.** Say so.
- In a run from an issue, the main session pushes and opens the pull request. Only an auto run merges it, as `auto.md` says. From a pull request, the main
  session pushes the merge commit to the pull request's branch, as a fast-forward.
