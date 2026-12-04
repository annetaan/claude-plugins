---
name: workflow
description: Runs one implementation as design, then one implementation session with review rounds and the commit once the review approves, then a finish step that merges the base in and resolves the conflicts under review when the branch conflicts with it, pushes and opens a pull request, then files each design decision in technology, infrastructure, database or delivery that review seat a finds as an issue labelled `decision`. Also resolves the conflicts of a pull request that is already open, with the same review rounds, and pushes the merge to its branch, and hands a conflict in a project's pull request from `pj/<n>` to pj-auto. Also resumes a run whose session ended, in a new session, from the state its worktree holds, after one check-in with the user. The standalone run works in a git worktree of its own, `.claude/worktrees/run-<stamp>`, and leaves the main working tree alone, except for adding the user's answers to its `.worktreeinclude`, which it proposes to the default branch in a pull request of its own. The review rounds run through Markdown files in the run's work report directory. Use it only when the user names this skill or invokes /annetaan:workflow, or when the user asks to resolve the conflicts of a pull request ("resolve the conflicts on #12", "コンフリクト解消して"), or to resume or finish a workflow run whose session ended ("resume the workflow run", "ワークフローを再開して"), because it spawns several sub-sessions, adds commits, opens a pull request assigned to the user, files the request of a standalone run as an issue, or takes the one issue the request names, labelled `doing` and assigned to the user, and files issues without asking for approval. Do not use it for a one-off implementation request or for an ordinary code review request.
---

# workflow

One implementation, run as **design, then implementation with review rounds, the commit once the review approves, then a finish step that pushes and opens a pull request, then files each design decision in technology, infrastructure, database or delivery that review seat a finds as an issue labelled `decision`**, with each role in its own session.
The review rounds run through Markdown files under the run's work report directory, described in
`$FLOW/review-files.md`.

**A run is one change.** The design session writes the design into the run's work directory. One implementation session implements all of it, the review rounds read the whole change, and the approved change becomes one commit, or several when that helps a reader. A request of three parts or more that a reviewer can judge each on its own is no run: the design stops before any code and recommends `/annetaan:pj-plan` (**Design** in `standalone.md`).

You are the main session, and you are the **orchestrator. You do not write code.** Sub-agents design, implement and review. You pass work between them and you are the only window onto the human.

**Each entry has a file of its own next to this one. Read it before anything else, follow it, and read it again after a context summary.** **After a context summary** below says how the run comes back.

| Entry | When | Read |
| --- | --- | --- |
| Standalone | the user names this skill or invokes `/annetaan:workflow` for an implementation | `$FLOW/standalone.md` |
| From a pull request | the user asks to resolve the conflicts of a pull request | `$FLOW/from-pr.md` |
| Resume | the user asks to resume or finish a workflow run whose session ended | `$FLOW/from-resume.md` |

The loop is in `loop.md`: **Implement** in `loop.md`, **Review** in `loop.md`, **Respond** in `loop.md`, **Commit** in `loop.md`, **When the design breaks** in `loop.md` and **The round cap** in `loop.md`. **The merge task** is in `merge-task.md`, and the work report, the pull request and the decisions in `finish.md`: **The work report** in `finish.md`, **The pull request** in `finish.md` and **The decisions** in `finish.md`. **Begin** and **The run's files** are below. Each entry's file says which of them it runs, in which order, and how each ends for it. Everything it does not mention runs as written. A request to resolve a conflict is a request to do it: never answer it with a refusal or a suggestion to run something else, unless **From a pull request** in `from-pr.md` says to stop.

## Paths: `$FLOW`

**`$FLOW` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$FLOW` is not a shell variable. Write it out as the real absolute path in the commands you run. `flow.sh prompt` writes every path of a sub-agent prompt (**The prompts**), and the prompts written by hand (**Agents**) write `$FLOW` out too. Sub-agents have not read this instruction, so a relative path or a literal `$FLOW` finds them nothing.

**`<plugin>` below means `$FLOW/../..`**, the plugin's directory. Write it as the real absolute path with the `..` collapsed.

Parts of this skill live in files next to this one, named by their bare name from here on: `$FLOW/merge-task.md`, `$FLOW/from-pr.md`, `$FLOW/from-resume.md`, `$FLOW/worktree.md`, `$FLOW/finish.md`, `$FLOW/standalone.md`, `$FLOW/loop.md`.

The standalone flow also uses the script `<plugin>/scripts/worktree.sh`, written `worktree.sh` in this skill's files. Every subcommand
prints one JSON object with a `status`. A non-zero exit is a usage error or an unexpected failure: quote its message
and stop. The standalone flow and From a pull request call it.
**Ending with nothing changed** in `worktree.md` and the end of From a pull request remove the run's worktree with
`<plugin>/scripts/cleanup.sh run`.
`<plugin>/scripts/include.sh`, written `include.sh`, has two subcommands, each printing one JSON object with a `status`. `remember` records the answers of **Files `.worktreeinclude` does not name** in `worktree.md`. `share` proposes `<MAIN>/.worktreeinclude` to the default branch (**Sharing `.worktreeinclude`** in `worktree.md`). The standalone flow, From a pull request, level and pj-roadmap call both, the last two through steps 3 and 4 of **The worktree** in `worktree.md`. pj-auto calls `share` alone.

Every entry also uses `<plugin>/scripts/flow.sh`, written `flow.sh`, which owns the run's work directory, the phases
in its `run.json`, and the review seats, one git worktree each beside `<WT>`, and records a run that stopped with no
pull request in `<MAIN>/IMPOSSIBLE.md` (**Recording a stop** in `standalone.md`). A seat reaches its worktree only through
`flow.sh run`, which runs a probe the seat wrote (see `$FLOW/review-files.md`, **A probe**).
`<plugin>/scripts/flow.sh --help` lists its twelve subcommands with what each prints and where each stops, and the
shape of each file a session writes for it. `<WT>` and every file it takes are absolute paths. All twelve print one
JSON object with a `status`, as `worktree.sh` does. A non-zero exit is quoted and stops the run, the same way, except
for `decisions`: the pull request already exists then, so its exit is quoted in the ending and the run goes on
(`finish.md`, **The decisions**).

## The level

The repository's level picks the model and the effort of the design session, the implementation session and the
review seats. The script `<plugin>/scripts/level.sh` is written `level.sh` in this skill's files.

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
**The work report**), and `/annetaan:level` reads them back from the merged pull requests.

From **Begin** on, `<plugin>/scripts/flow.sh status <WT>` prints the run's `agents` and `seats` for the `level` of
`run.json`, the same two `show` prints, so nothing reads the level again during a run. Every call but the ones whose prompt is
written by hand (**Agents**) takes its model and effort from `flow.sh prompt` (**The prompts**).

## Before you start

This skill spawns sub-sessions and adds commits. **Start it only when the user names it or invokes
`/annetaan:workflow`, asks to resolve the conflicts of a pull request, or asks to resume a workflow run whose session
ended.** `level=<level>` in the args, `standard` or `high`, sets the repository's level for this run (see **The level**).

## Agents

**The implementation session and each review seat live for the whole run.** `Agent` starts them on the first turn of
the run, and every later scope reaches them with `SendMessage`. A new one starts with `Agent` only when a live
session's context runs short, it drops out or cannot go on, you lost its handle in a context summary, or the run is
resumed in a new session (`from-resume.md`). It then reads
the run's files in `<WORKDIR>` (**The run's files**) and the evidence files under `<WORKDIR>/review/`. A new
implementation session whose predecessor ran out of context is noted in `<WORKDIR>/restarts.md` (**Implement** in
`loop.md`).

**The change and the merge task run on the same agents**:
`annetaan:workflow-worker` for implementation, and one `annetaan:workflow-reviewer` session per key of `seats`, the
review panel, each `Agent` call's `description` naming its seat. `seats` comes from `flow.sh status <WT> <scope>`, which **Review** in `loop.md` runs before its
step 1, in every entry. There is no choice to make. Seat a runs once more at the finish, to judge the decisions
(`finish.md`, **The decisions**).
They ship with this plugin. The design session runs on `annetaan:workflow-design`, which ships with this plugin too,
or on `agy` when `runners.workflow-design` is `agy` and `agy` takes the first turn. The design reviewer of a
standalone run runs on `annetaan:workflow-design-reviewer`, or on `agy` when `runners.workflow-design-reviewer` is
`agy` and `agy` takes its turn. `agy` gets no `model` and `effort` of the level.
**Every `Agent` call passes the `model` and `effort` that `flow.sh prompt` prints for it** (**The prompts**), at the
`level` of `run.json`: a seat's from `seats.<seat>`, the decisions' from `seats.a`, and any other call's from its
agent's `agents.<agent>`. A call whose prompt is written by hand, **Changing the design** in `from-resume.md` or a fresh design
session's turn under **Sending to the design session**, takes them from
`agents.workflow-design` of the level JSON (**The level**), which `flow.sh status <WT>` prints too.

**Seat `b` that cannot start**, at the level that runs it (a weekly limit, a rate limit, the model is unavailable), is
spawned again as `<plugin>/shared/level.md` says, as `annetaan:workflow-reviewer` with the same prompt file and the
`fallback` that `flow.sh prompt` printed for it. **A seat that returns no
report is a dropout**: the round goes on with the seats that reported, and the `Seats:` line of the round file says so.
When no seat reported, step 1 of **Review** in `loop.md` starts them again.

## The prompts

**You write no prompt of the loop, the finish, the merge task, the standalone design, its design review or the detail pass from an issue.** One command writes
each one, and the call that sends it is one line naming that file.

```bash
<plugin>/scripts/flow.sh prompt <WT> <kind> [<scope>] [<seat>]
```

It fills the template `$FLOW/prompts/<kind>.md` with the run's paths, the start point, the branch, the progress
(`git log --oneline <START>..HEAD`, or `none`), the scope's round from `flow.sh status`, the issue lines of a standalone
run and of a run from an issue, and the worktree line last, which keeps every session in `<WT>` and away from `<MAIN>`. It writes the result
to `<WORKDIR>/prompts/<kind>[-<scope>][-<seat>].md`, overwriting an earlier one, and prints
`{"status": "ok", "path": ..., "agent": ..., "model": ..., "effort": ..., "fallback": ...}`. `agent`, `model`,
`effort` and `fallback` are null where the table says so. `model`, `effort` and `fallback` are those of `seats.<seat>`
for `seat`, of `seats.a` for `decisions`, and of `agents.<agent>` for the other kinds.

| Kind | Scope | Agent | Sent by |
| --- | --- | --- | --- |
| `work` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `seat` | any, with seat `a` or `b` | `workflow-reviewer` | `SendMessage`, or `Agent` when no session is left |
| `again` | any | null | `SendMessage` |
| `respond` | any | null | `SendMessage` |
| `commit` | any | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `report` | none | `workflow-worker` | `SendMessage`, or `Agent` when no session is left |
| `design` | none | `workflow-design` | `Agent`, or `agy-agent.sh start` on `agy` |
| `design-review` | none, standalone only | `workflow-design-reviewer` | `Agent`, or `agy-agent.sh start` on `agy` |
| `decisions` | none | `workflow-reviewer` | `SendMessage` to seat a, or `Agent` when no seat a is left |

The scope is `work`, the run's change, or `merge`. Send each file with one line:

```
Agent(subagent_type: "annetaan:<agent>", description: "...", model: "<model>", effort: "<effort>",
      prompt: "Read <path> first and follow it.")
```

and `SendMessage` with the same `Read <path> first and follow it.` to the session that is alive. A turn to the design
session goes through **Sending to the design session** below.

- Run `flow.sh prompt` once per call, one Bash call each, right before the call, because it reads the round and the
  progress as they stand then.
- The seats of one round each get a `seat` prompt, and their calls go in one message. `again` is one file, sent to
  every seat.
- A call that cannot start and whose `fallback` is not null starts the same file again with `fallback`'s `model`
  and `effort` (`<plugin>/shared/level.md`).
- A non-zero exit names a call the procedure never makes, such as `again` before round 1 or seat `b` at `standard`:
  quote it and stop, as for any `flow.sh` exit. A `stop` with `no-run` is a failure too: quote it and stop.

**The messages that stay.** A short follow-up that asks a live session for one thing and carries none of the run's
inputs is no kind. You write it as one line naming the file it asks about: the evidence file the `work` prompt named,
when it is missing (**Implement** in `loop.md`, and `no-evidence` of `flow.sh round` in step 4 of **Review** there); the reply of the last round, when it is not in after a context summary (**Review** in `loop.md`); the before-run
that disagrees with its label (**When the design breaks** in `loop.md`); the `Diverged:` forward and the wait (`pj-auto/steps/run-issue.md`); the
design review, naming `<WORKDIR>/design-review.md` (**Design review** in `standalone.md`); the
screenshots, when they are missing, and the `malformed` forward of `flow.sh decisions` to seat a, naming
`<WORKDIR>/decisions.md` (`finish.md`). The ones to the design session, the before-run, the design review and the
`Diverged:` forward, go through **Sending to the design session** below.

## Sending to the design session

Every turn after the first reaches the design session this one way, in every entry. `designSession` is the one
`flow.sh design-session` printed, or, after a context summary, the one `flow.sh status <WT>` prints.

- When `designSession.runner` is `claude`, send the message with `SendMessage` to the live design session. When none
  is left, because a context summary lost its handle or the run was resumed in a new session (`from-resume.md`),
  start a fresh one with `Agent(subagent_type: "annetaan:workflow-design", ...)` and its `fallback`, as **The
  prompts** above says. The turn is Written to `<WORKDIR>/prompts/design-reply-<n>.md`,
  numbered as below, opening with `Read <the absolute path of $FLOW>/roles/design.md first and follow the role it
  describes.` and naming `<WORKDIR>/design.md`, `<WORKDIR>/notes.md` in a run from an issue, on a standalone run the issue that holds
  the request, `#<n>` with `<n>` the `issue` of `flow.sh status <WT>`, and its read,
  `gh issue view <n> --json title,body,comments`, the `Work directory:` and
  `Scratch: <WORKDIR>/scratch/design`, ending with the text of `$FLOW/prompts/worktree-line.md`, the real paths
  written for `<WT>` and `<MAIN>`, and goes with `agents.workflow-design` of `flow.sh status <WT>`.
- When it is `agy`:
  - The turn is Written to `<WORKDIR>/prompts/design-reply-<n>.md`, `<n>` one past the highest `design-reply-`
    number under `<WORKDIR>/prompts/`, starting at 1.
  - Run `git status --porcelain` first and keep its output.
  - Run this with `run_in_background: true`, and wait for its exit:

    ```bash
    <plugin>/scripts/agy-agent.sh resume --id <conversationId> --cwd <WT> --prompt-file <file>
    ```

  - `ok`: `text` is the design session's answer. Run `git status --porcelain` again.
    When it differs from the kept output, stop as the next bullet says and name the paths.
  - `unavailable`, `error` or a non-zero exit: quote `reason`, or the message, and stop. A standalone run before
    **The branch** in `standalone.md` takes **Ending with nothing changed** in `worktree.md`. A standalone run after
    it stops the loop and goes to **Report to the user** in `standalone.md`. Both record the stop first with the
    reason `agy-failed` (**Recording a stop** in `standalone.md`). A run from `pj-auto`'s issue step takes
    **The stop procedure** in `pj-auto/steps/run-issue.md` with the reason `user`.

While `designSession` is `null` and **Design** in `standalone.md` has not started the design session,
`runners.workflow-design` comes from `<plugin>/scripts/level.sh show <WT>` run again after a context summary, its
`level` and `source` left unused, because `run.json` holds them. `runners.workflow-design-reviewer` comes from that
same run of `level.sh show` whenever **Design review** in `standalone.md` starts after a context summary.

## Begin

Screenshots, the review files and the work report go to the run's work directory under **`work-reports/` inside the
worktree**. `begin` checks that git ignores `work-reports/` in `<WT>`, takes `HEAD` of `<WT>` as the start point,
makes the work directory with `review/` and `seats/` in it, and writes the start point and every value the entry
hands on to `run.json` there. A worktree holds one run.

```bash
<plugin>/scripts/flow.sh begin <WT> --entry <entry> --base <branch> --level <level> --source <source> [--pr <n> --head <branch>] [--issue <n>] [--parent <P>] [--from <branch>] [--tmp <dir>]
```

- `<entry>` is `standalone`, `pr`, `issue` or `sync`, and `--base` the branch the run's pull request or merge goes
  into. The other flags each entry takes: `standalone` `--issue`, the issue **The issue** in `standalone.md` filed or took; `pr`
  `--pr` and `--head`; `issue` `--issue`, `--parent` and `--tmp`; `sync` `--parent`, `--from` and `--tmp`. Any other
  combination is a usage error, exit 1, whose last line names the entry's flags.
- `<level>` and `<source>` are `level` and `source` of the `level.sh show` JSON the entry holds (**The level**), so
  `run.json` and the agents' model and effort come from one read.
- **`ok`**: `start`, `workdir` and every field written to `run.json`. Keep `start` as `<START>` and `workdir` as
  `<WORKDIR>`, written out in full in every command, the way `$FLOW` is. **`<START>` runs through the whole flow.**
  The report and the final message start from `<START>`.
- **`stop`** with `not-ignored`: nothing was written under `work-reports/`. Stop as the entry's file says. Never add
  the path to `.gitignore`.
- **`stop`** with `begun`: a work directory under `<WT>/work-reports/` already holds a `run.json`, and nothing was
  written. Quote it and stop, as for any other stop.
- Any other **`stop`**, or a non-zero exit: quote it and stop.

## The run's files

The design, the handover notes, the adaptations, the `check wanted:` lines, the restarts and the merge's design are
files of `<WORKDIR>`, each with one writer.

| File | Writer | Written |
| --- | --- | --- |
| `<WORKDIR>/run.json` | `flow.sh begin`, `flow.sh design-session` for its `designSession`, and `begin`, `design-session`, `prompt`, `round` and `record` for its `phases` | once, at **Begin**, its `designSession` when the design session starts, and its `phases` when a phase starts or ends |
| `<WORKDIR>/design.md` | standalone: the design session; from an issue: the main session | standalone: **Design** in `standalone.md`, and again when the answers come back; from an issue: right after `begin`, with `project.sh --design`, and after each redraw that goes on |
| `<WORKDIR>/design-review.md` | the main session, from the design reviewer's answer | standalone: once, in **Design review** in `standalone.md` |
| `<WORKDIR>/design-comment.md` | the main session, from `<WORKDIR>/design.md` | standalone: right before each `issue.sh design` |
| `<WORKDIR>/notes.md` | the main session | from an issue and a sync, right after `begin` |
| `<WORKDIR>/adaptations.md` | the main session, from an issue | on each adaptation the implementation session reports |
| `<WORKDIR>/checks.md` | the main session | on each `check wanted:` line of a commit report |
| `<WORKDIR>/restarts.md` | the main session | when the implementation session's context runs out and a new one takes over |
| `<WORKDIR>/merge.md` | the main session | when **The merge task** starts |

**A prompt names a file and never carries its content**, with `<WORKDIR>` written out as an absolute path. A file that
does not exist means none: no notes yet, no adaptation, no `check wanted:` line. A file the main session adds to is
read with Read first and written whole with Write, the earlier lines kept, because Write overwrites.

## After a context summary

A summary keeps none of the run's values. One rule brings them back, in every entry:

1. Run `git rev-parse --show-toplevel`. When it prints anything other than the worktree the last `worktree` line
   named, enter that worktree again.
2. Run `<plugin>/scripts/flow.sh status <WT>`.
3. Read the files it names, the entry's file, and the shared file the run was in (`loop.md`, `merge-task.md` or
   `finish.md`). Where a review stands comes from `flow.sh status <WT> <scope>`, as **Review** in
   `loop.md` says.

Each value comes back from one source:

- `base`, `head`, `pr`, `issue` and `parent` come from `status`.
- `start` and `workdir` come from `status`, written out in full as `<START>` and `<WORKDIR>`.
- Each agent's model and effort come from `agents` and `seats` of `status`.
- The design comes from `files`, and the progress from `progress`.
- Where the run stands comes from `next`, with `dirty` and `merging` for the working tree. When `next` is a scope,
  `flow.sh status <WT> <next>` adds its round, verdict, open findings, `seatFiles` and `evidence`.
- `designSession` comes from `status`. While it is `null` before the design session started,
  `runners.workflow-design` comes as **Sending to the design session** says, and so does
  `runners.workflow-design-reviewer`.
- Whether the design review ran comes from `<WORKDIR>/design-review.md`: a standalone run on `next` `design` with
  `<WORKDIR>/design.md` and no `<WORKDIR>/design-review.md` runs **Design review** in `standalone.md`.

A `stop` with `no-run` means the summary came before **Begin**. Go on at **Begin**, with `level` and `source` from the
last `level <level> (<source>)` line, and `--issue` from the last `issue #<n> taken` line; **The issue** in
`standalone.md` does not run again. With no such line, the summary came before **The issue** finished: run it, then
**Begin**. A reply of the last round that is not in is asked for with the one-line
message of **The prompts**.

## Rules for the whole flow

- **You do not write code.** The implementation session implements and the seats review. Code you write yourself never passes through a review.
- **A seat never changes the tree of `<WT>`.** It writes only its probes under `<WORKDIR>/seats/<seat>/` and its seat file, and executes only through `flow.sh run`. You write the judgement file of each round and no other file of the review, `flow.sh round` writes the round file, and the implementation session fixes what is found. The seats' worktrees stay beside `<WT>` until the cleanup removes them.
- **A round file is final once `flow.sh round` wrote it, and every other review file once its writer has linted it and reported.** Each round and each reply is a new file under `<WORKDIR>/review/`, in the shape `<plugin>/scripts/flow.sh --help` gives, and so is each evidence file. The writer of a seat file, a reply or an evidence file fixes it until `flow.sh lint` passes, and nobody edits either kind afterwards.
- **The design session, the implementation session and the seat sessions live for the whole run**, the design session kept alive as the agent, or on `agy` as its `conversationId`. They continue through `SendMessage`, because throwing the context away repeats arguments that were already settled (**Agents**).
- **Keep the reports from the sub-agents short.** The role instructions cap them. A report that pastes a diff or a log fills the one context that runs the whole flow, which is yours. When a long one arrives, say so, and ask for the gist next time.
- **A commit happens only after the review approves.** A commit mid-round drops the diff out of the working-tree view the review reads.
- **No branches, no history rewriting from the sub-sessions.** The main session owns `git checkout -b`, run in `<WT>`. `git rebase`, `git reset --hard` and `--amend` break the `START` comparison. The role instructions say the same.
- **Each Bash call runs one command with its values written out.** No shell variables, no `$(...)`, no chaining. A command's own redirect into a file, `> <path>`, is part of that one command, as **Commands** in `shared/between-skills.md` allows. Read the output whole. Claude Code asks before it runs a command no rule matches, and the run waits on the user.
- **A session never wraps a command Claude Code refused** (**A refused command** in `<plugin>/shared/judgement.md`). A `Refused:` line in a report is answered with the plain commands when the session missed a plain form the refusal's remedy gives: through **Sending to the design session** when the report came from the design session, and by `SendMessage` when it came from any other session. Otherwise its `not run:` stands and the work report carries it. A report that says a command ran through a script the session wrote for it, a shell string (`bash -c`) or a pipe into an interpreter is a finding: send it back to that session, which runs those steps again as plain commands or records them `not run:`.
- **A URL in a message to the user stands between spaces.** Only a plain ASCII space or a line break touches either end: no bracket, punctuation or quote, and no particle or full-width punctuation in a language written without spaces. Write it bare, outside backticks and Markdown links. A terminal such as Ghostty ends a link at the first space, so anything touching the URL becomes part of the link and opens the wrong page (`<plugin>/shared/between-skills.md`, **Issues in a report**).
- **Never write into `work-reports/` without checking it is ignored.** Unchecked, the report and the screenshots ride into the next commit. `worktree.sh create` (standalone, From a pull request) and `run.sh start` of pj-auto (a run from an issue, a sync) add it to `.git/info/exclude` before anything is written there, and `flow.sh begin` checks it again. Never edit `.gitignore`.
- **The standalone flow never touches `<MAIN>`, except for the lines `include.sh` adds to `<MAIN>/.worktreeinclude`.** Never switch, stash, commit or clean there. Everything runs in `<WT>`. `include.sh share` only reads `<MAIN>`: the file reaches the default branch through a pull request of its own.
- **`worktree.sh` is for the standalone flow and From a pull request.** pj-auto's runs never call it. **`flow.sh` is called by every entry**, with the absolute `<WT>`, and `lint` with the absolute path of a review file.
- **Do not move anything under `<WORKDIR>` into version control.** The report, the screenshots and the diff are worth more untracked. Move them only when the user asks.
- Report a failure when it happens: a failing test, a design that falls apart. **The change in flight is uncommitted in the working tree.** Say so.
- Standalone, the main session pushes and opens the pull request. A run from an issue, the main session also pushes and opens the draft pull request. Nothing is merged here. pj-auto
  merges. From a pull request, the main session pushes the merge commit to the pull request's branch, as a
  fast-forward. A sync pushes nothing. pj-auto pushes the merge commit.
- **A merge of another branch into the run's branch happens only in The merge task**, and only after `worktree.sh
  sync` or pj-auto's `run.sh sync` found a conflict. A clean merge is left to GitHub.
