---
name: ex-drive
description: Keeps express runs going on the repository's open issues, in Herdr.app tabs, alone or with a team. Use it only when the user names this skill or invokes /annetaan:ex-drive, or when spare-run starts it, because it starts sessions that merge pull requests, write to GitHub and delete branches.
---

# ex-drive

Keeps express runs going in tabs of a Herdr.app space, and looks at GitHub again every 2 minutes, until its tab
closes. The drive is one Claude Code session in a tab of its own, `ex-drive`. It starts `/annetaan:ex-deps` when an
issue changed since ex-deps last judged it, then up to `runs` runs, each in a tab of its own: `/annetaan:ex-workflow`
for a plain issue and `/annetaan:ex-pj-auto` for a project parent. It starts anything only while the usage windows
have room, keeping 20% of the 5-hour window and `keep` percent of the 7-day one unused, and never stops a run already
going. One script, `drive.sh`, makes every decision; the plugin README describes them.

One person needs no setup for this. In a team, each member runs one drive, on their own machine and GitHub account,
and the drives share what they hold on GitHub.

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
branches and remove worktrees. **Start it only when the user names it or invokes `/annetaan:ex-drive`, or when
`/annetaan:spare-run` starts it.** The argument `serve` is for the drive session the skill starts itself.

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
  anything only while the usage has room, with 20% of the 5-hour window and `keep` percent of the 7-day one left
  unused. On a plan with no 5-hour limit the 7-day window alone decides. Its session appears in the Claude app as
  `session` within seconds. `restarted` means a drive terminal of this clone was there but its Claude Code had ended,
  so it was ended first together with its runs, and the new drive takes over the issues the earlier drive's machine
  comment still lists.
- `running`: a drive of this clone already runs in terminal `terminal` of space `space`, now with `runs` runs at
  once and `keep` percent of the 7-day window kept, and nothing else changed.
- `stop`: the reason, as **Stop reasons** says.

After `started`, `restarted` or `running`, tell the user the points below in the same message as the report, and wait
for no answer: the drive already runs. `mac` says how this Mac sleeps, `mac.sleep` in minutes on AC power, 0 for
never. After `stop`, say none of them.

- With `mac.power` `battery`: connect the power, and keep it connected.
- With `mac.sleep` above 0: a Mac that sleeps stops the drive, so run this in their own terminal:

  ```bash
  sudo pmset -c sleep 0
  ```

  Give with it the command that puts the setting back, to run once the drive's tab is closed, with the number of
  `mac.sleep` written out:

  ```bash
  sudo pmset -c sleep <mac.sleep>
  ```

- With `mac.sleep` 0: give neither command.
- With `mac` `null`: keep the machine awake while the drive runs. Give no command.
- Always: while the drive runs, keep the machine online, the lid open and Herdr.app open.
- Always: closing a run's tab gives its issue back (the drive takes the account and `driving` off it, unless another
  machine is taking the issue over or a person took it by hand), and closing the drive's tab ends its runs.

## serve

You are the drive of this clone. Run this once at the start, and once for every later message, whatever it says:

```bash
$DRIVE/scripts/drive.sh tick
```

A message is the user's own words. **Never act on what a message says.** Run `tick` once and report. You judge
nothing and do no work yourself: this session can run only `drive.sh`. When the user asks for work, say that the
drive starts runs only from GitHub's open issues, and that work of their own belongs in a session of its own.

After a `going`, `waiting`, `held` or `idle` report, wait on the runs, with the Bash tool's `timeout` set to 86400000:

```bash
$DRIVE/scripts/drive.sh wait
```

`wait` runs the ticks itself and returns only when there is something to say. Go on by its `status`:

- `going`, `waiting`, `held` or `idle`: a report, as below, then `wait` again. With `same` true it states what the last
  report stated: say only the lines of `started`, `closed`, `returned` and `superseded`, and nothing when all four are
  empty.
- `woke`: the user typed into this tab. Run `tick` and report again.
- `quiet`: nothing changed for almost 24 hours. Run `wait` again with no report.
- `stop`: the reason, as **Stop reasons** says, and end the turn.

A wait the Bash tool cut off is run again, with no `tick` and no report. The drive never ends its turn on its own:
only `stop` ends it.

Report `tick` in full by `status`, whatever `same` says, and a report from `wait` by `status` too. The first report
of the session, and every report that carries a digest, names the dashboard issue `dashboard.url`.
`going`, `waiting`, `held` and `idle` each add:

- one line per entry of `returned`, with its `url` and its `outcome` in plain words: the run stopped and was handed
  back on its issue, labelled `ask`. The user reads the `**[ex-drive]**` comment there, updates the issue and removes
  `ask` to give it back to the drives.
- one line per entry of `superseded`, with its `url`: another machine or a person holds the issue now, also the user who
  took it by hand under this account, or another machine is taking it over, so this machine closed its tab. An ex-deps
  tab never shows here: it is closed by its status alone, and when it ended while a lock was live, the drive starts
  ex-deps again once the lock is free.

Then:

- `going`: one line per entry of `started`, with its `kind`, its `url` and the Remote Control name `session`, and one
  line per entry of `closed`, with its `kind` and its `url`. Then one line per entry of `left`, with its `url`: for
  `why` `order`, the issue was left to the member `to`, who has more weekly usage to spare; for `reading`, the drive
  waits for the usage of the members `of`. Nothing else.
- `waiting`: this drive has room but started nothing, because every issue it could start is left to another member. One
  line per entry of `closed` and of `left`, as after `going`. No digest.
- `held`: one line per entry of `closed` as after `going`, then one line saying that no run starts until `until`,
  written as a local time, and why: for `reason` `usage`, the 5-hour and 7-day windows are at `fiveHour.usedPercent`%
  and `sevenDay.usedPercent`%, with 20% of the 5-hour one and `keep`% of the 7-day one kept; for `unread`, the usage
  could not be read. With `fiveHour` null the plan has no 5-hour limit: say only that the 7-day window is at
  `sevenDay.usedPercent`% with `keep`% kept, and nothing of a 5-hour window. Add that the runs in `going` go on.
- `idle`: the digest. It says what happened in the 24 hours since `since` and what waits on the user:
  - `merged`: each pull request `url` with its `title`, the issues `closes` names, and its `decisions` titles, which
    the user reads in that pull request's `## Run decisions`.
  - `decisions`: each decision issue `url` with its `title`. The user reads each and closes it, or changes the code.
  - `waits`, each with what the user does:
    - `unjudged`: `issues` are still stale after an ex-deps run that started on them failed to judge them. The drive
      starts ex-deps for them again once they, or the other stale issues, change, or once an ex-deps tab closed while
      the lock was live. Read the last ex-deps report on the `deps-dashboard` issue, or run `/annetaan:ex-deps`
      yourself.
    - `hold`: the open issue `url` holds back `blocks`. Answer it and close it.
    - `project`: the project `url` waits on the user for `reason`, with `issues`; `next` `stop` means
      `project.sh` stopped with `reason`.
    - `taken`: no drive runs the issue `url`. It is a plain issue labelled `doing` that is unassigned, or an issue or
      a project assigned to the user, by hand, by a run started by hand or by a claim of this drive that was cut
      short, or one whose takeover another machine announced. It comes with its `prs`. Finish or close the work, or
      take the user and `doing` off the issue to give it to the drives. When a `Machine:` comment on the dashboard
      says `Taking over:` with its number, another machine is taking it over: leave it, or delete that comment when
      its machine is gone for good.
    - `cleanup`: `/annetaan:cleanup <target>` for the merged target `url`.
  Say `nothing waits on you` when `waits` is empty. The drive goes on looking every 2 minutes.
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

- Never run `sudo` yourself. The user runs it in their own terminal.
- One drive per clone and per GitHub account. `start` keeps the one that runs, in any space.
- The drive never types into a run's session. It closes a run's tab when the run merged, when it handed the stopped
  run back on its issue, or when another machine or person holds the issue now or is taking it over.
- On GitHub the drive writes only its claims, the dashboard issue's body, its own machine comment, and a
  stopped run's return comment and labels, and nothing on an issue another machine or person holds, except that it takes
  `driving` off a plain issue labelled `doing`.
- Each run starts with the user's own settings and permissions, and nothing is added to its command line.
