# Comparing approaches

> This file is read by the main session of a run from an issue when its design session answers `Fork:`, and again after a context summary or on a resume (`recover.md`). The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives.

`Fork:` says that the request holds a decision that is hard to reverse. Several approaches are worked out and compared before the design is written. You start the agents and pass the design session its turns. You judge no option, and you ask the user nothing here: the pick comes after the doubt, with the open questions (**The open questions and the start message** in `from-issue.md`).

Everything the comparison leaves stands in `<WORKDIR>/approaches/`, and a file with text in it is a step that is done.

## The loop

```bash
<plugin>/scripts/flow.sh approaches <WT>
```

It prints `step` and `prompts`. Take the step below, then run it again, until **Settle** is done.

- **`no-fork`**: the design session named no `<WORKDIR>/approaches/fork.md`. Ask it for that file through **Sending to the design session** in `SKILL.md`, and run the command again.
- **`malformed`**: send `message` to the design session the same way, to rewrite `<WORKDIR>/approaches/options.md`, and run the command again.
- Any other `stop`, a second `no-fork` or `malformed` in a row, or a non-zero exit: quote it, and take **Ending with nothing changed** in `worktree.md`.

| `step` | What you do |
| --- | --- |
| `widen` | **The agents** below, with both prompts |
| `narrow` | a turn to the design session: `Take **Narrowing** in your role file.` |
| `deepen` | **The agents** below, one per option |
| `choose` | a turn to the design session: `Take **Choosing** in your role file.` |
| `doubt` | **The agents** below, with the one prompt |
| `settle` | **Settle** below |

Each turn goes through **Sending to the design session** in `SKILL.md`, as one line that also names `<WORKDIR>/approaches/`.
After **Changing the design** in `from-run.md`, each also carries the line `The user changed the request:` with the change.

**The design session may add an option instead of finishing its turn**, and then reports `Deepen: <ids>`. The next `flow.sh approaches` prints `deepen` for it alone. It adds options once in **Choosing** and once in **Settling**: when you send the same section again after such a report, add `Options were added already: add none.` to the line.

## The agents

Make the calls of every entry of `prompts` **in one message**, so that they run in parallel. Each is a new session, also in `doubt`: never send one of these prompts to a session that is alive.

- **`runner` `claude`**: the `Agent` call of its line, for `annetaan:<agent>` (**The prompts** in `SKILL.md`).
- **`runner` `agy`**, the second widening: `runners.workflow-approach` of the `settings.sh show` JSON decides it (**The settings** in `SKILL.md`).
  - `agy`: keep the output of `git status --porcelain` in `<WT>`, and start the prompt file as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>` and the `model` of the entry as `--model`. Run `git status --porcelain` again once every call of the message is back: a difference names the paths and takes **Ending with nothing changed** in `worktree.md`. On `unavailable` or `error`, Write `Not run: agy <status>, <reason>` to the entry's `write` at once. There is no second Claude session in its place. A non-zero exit of `agy-agent.sh` counts as `error`, with its message as the reason.
  - `claude`: start nothing, and Write `Not run: runners.workflow-approach is claude` to the entry's `write`.
  - After either `Not run:`, say in one line that the widening ran on Claude alone, and why.

**An agent that is back and left no file at its `write`**, or a blank one, is started once more with the same line. When that leaves none either, or the agent and its `fallback` cannot start, Write `Not run: <why>` to its `write`, that one line and nothing else. You write no other file of `<WORKDIR>/approaches/`.

**When both widening files say `Not run:`**, there is nothing to narrow: quote both reasons, and take **Ending with nothing changed** in `worktree.md`.

## Settle

Send the design session `Take **Settling** in your role file.` In an express run, add the line `Express: this run asks the user only a question that cannot be taken back.`, and in mode `ask` the line `Decisions: ask.`, because a fresh session has not read them.

- **A report with `Deepen: <ids>`**: back to **The loop**.
- **Any other report**: `<WORKDIR>/design.md`, `<WORKDIR>/plan.md` and `<WORKDIR>/detail/task-1.md` are written. The comparison is over. Go on at "When the design comes back" of **Design** in `from-issue.md`.
