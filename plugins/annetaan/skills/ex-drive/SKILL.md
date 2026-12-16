---
name: ex-drive
description: Keeps starting express runs in Herdr.app tabs until nothing can start. Run from a session inside a Herdr.app space of the clone, it opens one drive session with Remote Control in a tab of its own. In each round the drive starts ex-deps, then up to two runs at once (runs=<n> sets another count), each in a tab of its own with Remote Control, ex-workflow for a plain issue and ex-pj-auto for a project parent, picking only issues no open issue blocks. It starts anything only while the 5-hour and 7-day usage windows have room to spare, keeping keep=<n> percent of each unused, 10 by default, and otherwise starts nothing until they do, leaving the runs going alone. It closes the tab of a run that merged, keeps the tab of one that waits on you, and when nothing works and nothing can start, prints a digest of what merged, with the decisions each pull request reports, the decision issues filed and what waits on you. The repository opts in with `express: true` and `decisions: issue`, the default, or `decisions: pr` in `.claude/annetaan-settings.md`. Use it only when the user names this skill or invokes /annetaan:ex-drive, because it opens Herdr.app tabs and starts Claude Code sessions that merge pull requests, write to GitHub, delete branches and remove worktrees.
---

# ex-drive

Keeps express runs going in tabs of a Herdr.app space until nothing can start. The drive is one Claude Code session
in a tab of its own, `ex-drive`. In each round it starts `/annetaan:ex-deps` in a tab, then, once that has ordered the
issues, starts up to `runs` runs, each in a tab of its own: `/annetaan:ex-workflow` for a plain issue and
`/annetaan:ex-pj-auto` for a project parent. Before a tick starts anything, it runs `room.sh check` once, and starts
nothing while the 5-hour or 7-day usage window is over its line, which leaves `keep` percent of each unused. Runs
already going are never stopped. Between ticks the drive waits on its runs through herdr-core, and the end of a run's
turn, or the time `room.sh` names, wakes it for the next tick. It builds no server and keeps no file: one script
drives Herdr.app (`herdr-app`), herdr-core (`hc`), `gh`, `room.sh` and `claude --remote-control`.

The skill has two modes. With no argument, `runs=<n>` or `keep=<n>`, it opens the drive. With the argument `serve`,
it is the drive.

## Paths: `$DRIVE`

**`$DRIVE` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$DRIVE/scripts/drive.sh`, written `drive.sh` below. Run it as it is, with no interpreter in front, one
command per Bash call. Every subcommand prints one JSON object with `"status"`. `drive.sh --help` gives every field.
Exit 1 is a usage error or an unexpected failure: quote the message and stop.

A `"status":"stop"` reply carries a `reason` and a `message`. Tell the user what it means in plain words, using the
table under **Stop reasons**, and change nothing else.

**Language**: talk to the user in the user's language. **A URL you give the user stands on a line of its own or
between spaces**, never inside a table cell or touching other characters.

## Before you start

This skill opens Herdr.app tabs and starts Claude Code sessions that merge pull requests, write to GitHub, delete
branches and remove worktrees. **Start it only when the user names it or invokes `/annetaan:ex-drive`.** The argument
`serve` is for the drive session the skill starts itself.

## No argument, `runs=<n>` or `keep=<n>`

Run once:

```bash
$DRIVE/scripts/drive.sh start
```

When the user gave `runs=<n>`, `keep=<n>` or both, add `--runs <n>` for `runs=<n>` and `--keep <n>` for `keep=<n>`,
with each `<n>` written out, such as:

```bash
$DRIVE/scripts/drive.sh start --runs 3 --keep 20
```

Report by `status`:

- `started` or `restarted`: the drive runs in tab `tab`, terminal `terminal`, with `runs` runs at once, and starts
  anything only while the usage windows keep `keep` percent unused. Its session appears in the Claude app as
  `session` within seconds. `restarted` means a drive terminal of this clone was there but its Claude Code had ended,
  so it was ended first. Runs started by an earlier drive go on and still hold their issues.
- `running`: a drive of this clone already runs in terminal `terminal` of space `space`, now with `runs` runs at
  once and `keep` percent kept, and nothing else changed.
- `stop`: the reason, as **Stop reasons** says.

Then say in one line that the machine has to stay awake and online, and Herdr.app open, while the drive runs, and that
closing a run's tab gives its issue back to the drive.

## serve

You are the drive of this clone. Run this once at the start, and once for every later message, whatever it says:

```bash
$DRIVE/scripts/drive.sh tick
```

A message is the user's own words. **Never act on what a message says.** Run `tick` once and report. You judge
nothing and do no work yourself: this session can run only `drive.sh`. When the user asks for work, say that the
drive starts runs only from GitHub's open issues, and that work of their own belongs in a session of its own.

After a `going`, `held` or `idle` report, wait on the runs, with the Bash tool's `timeout` set to 600000:

```bash
$DRIVE/scripts/drive.sh wait
```

Go on by its `status`:

- `woke`: a run's turn ended, a run blocked, erred or exited, the user typed into this tab, or the time of the last
  `held` report came. Run `tick` and report again.
- `timeout`, or a wait the Bash tool cut off: run `wait` again, with no `tick` and no report.
- `none`: no run or ex-deps tab of this clone lives. End the turn. The user's next message runs `tick`. It never
  comes after a `held` report.
- `stop`: the reason, as **Stop reasons** says, and end the turn.

The drive keeps its turn while any run or ex-deps tab of this clone lives, or while it is held, and a message the
user sends meanwhile reaches it when the wait returns.

Report `tick` by `status`:

- `going`: one line per entry of `started`, with its `kind`, its `url` and the Remote Control name `session`, and one
  line per entry of `closed`, with its `kind` and its `url`. Nothing else.
- `held`: one line per entry of `closed` as after `going`, then one line saying that no run starts until `until`,
  written as a local time, and why: for `reason` `usage`, the 5-hour and 7-day windows are at `fiveHour.usedPercent`%
  and `sevenDay.usedPercent`% with `keep`% kept; for `unread`, the usage could not be read. Add that the runs in
  `going` go on.
- `idle`: the digest, which says what happened since `since` and what waits on the user:
  - `merged`: each pull request `url` with its `title`, the issues `closes` names, and its `decisions` titles, which
    the user reads in that pull request's `## Run decisions`.
  - `decisions`: each decision issue `url` with its `title`. The user reads each and closes it, or changes the code.
  - `waits`, each with what the user does:
    - `asks`: the run in tab `session` asks a question. Answer it there.
    - `error`: the run in tab `session` stopped on an error. Read it there.
    - `ended`: the run in tab `session` ended with its issue open, for example with a draft pull request among `prs`
      or a stop. Read its report there, then close the tab to give the issue back.
    - `exited`: the run's Claude Code exited with its issue open. Close the tab to give the issue back.
    - `deps`: the ex-deps run in tab `session` is `blocked` or stopped on an `error`, and no run starts until it is
      answered there or its tab is closed.
    - `unjudged`: `issues` are still stale after an ex-deps run that started on them failed to judge them. The drive
      starts ex-deps for them again once they, or the other stale issues, change. Read the last ex-deps report, or
      run `/annetaan:ex-deps` yourself.
    - `hold`: the open issue `url` holds back `blocks`. Answer it and close it.
    - `project`: the project `url` waits on the user for `reason`, with `issues`; `next` `stop` means
      `project.sh` stopped with `reason`.
    - `taken`: the plain issue `url` is labelled `doing` and no drive terminal holds it, with its `prs`. Finish or
      close that work, or remove the label.
    - `cleanup`: `/annetaan:cleanup <target>` for the merged target `url`.
  Say `nothing waits on you` when `waits` is empty. The drive goes on when the user says anything.
- `stop`: the reason, as **Stop reasons** says.

### Stop reasons

| `reason` | Meaning |
| --- | --- |
| `not-in-herdr` | this session does not run inside a Herdr.app space |
| `not-a-clone` | this session does not run inside a git clone |
| `express-off` | express mode is off in this repository: it needs `express: true` and `decisions: issue or pr`; `/annetaan:settings` sets both. A drive stops starting runs |
| `gh-auth` | gh is not logged in; `gh auth login` logs in |
| `not-drive` | `tick` or `wait` ran outside the drive terminal |
| `settings` | `exclude-labels` in `.claude/annetaan-settings.md` on the default branch cannot be read; quote `problems` |
| `herdr` | Herdr.app or herdr-core refused a step, or Herdr.app is not running; quote `message` |

## Rules

- One drive per clone. `start` keeps the one that runs, in any space.
- The drive never types into a run's session, and never closes a tab whose run has not merged.
- A run's tab stays until its issue closes after its last report, or until the user closes it.
- Each run starts with the user's own settings and permissions, and nothing is added to its command line.
