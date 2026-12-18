---
name: ex-drive
description: Keeps starting express runs in Herdr.app tabs, looking at GitHub every 2 minutes also when nothing can start. Run from a session inside a Herdr.app space of the clone, it opens one drive session with Remote Control in a tab of its own. Each member runs one drive on their own machine and GitHub account. A drive claims an issue by assigning it before its run starts, and one drive-dashboard issue shows every machine's status and lets a drive take over a silent machine's issues. The drive starts ex-deps when an issue changed and no ex-deps run holds its lock, then up to two runs at once (runs=<n> sets another count), each in a tab of its own with Remote Control, ex-workflow for a plain issue and ex-pj-auto for a project parent, picking only issues no open issue blocks. It starts anything only while the usage windows have room, keeping 20% of any 5-hour one and keep=<n>%, 10 by default, of the 7-day one unused. It closes the tab of a run that merged, hands a stopped run back on its issue labelled ask with what it needs from you, and when nothing can start, prints a digest of what merged, the decisions and what waits on you. Closing the drive's tab ends its runs. The repository opts in with `express: true` and `decisions: issue`, the default, or `decisions: pr` in `.claude/annetaan-settings.md`. Use it only when the user names this skill or invokes /annetaan:ex-drive, because it opens Herdr.app tabs and starts Claude Code sessions that merge pull requests, write to GitHub, delete branches and remove worktrees.
---

# ex-drive

Keeps express runs going in tabs of a Herdr.app space, and looks at GitHub again every 2 minutes, until its tab
closes. The drive is one Claude Code session in a tab of its own, `ex-drive`. In a tick it starts `/annetaan:ex-deps`
in a tab only when an issue in its set changed since ex-deps last judged it, and picks nothing while an ex-deps runs
on any machine. Then it starts up to `runs` runs, each in a tab of its own: `/annetaan:ex-workflow` for a plain issue
and `/annetaan:ex-pj-auto` for a project parent. When drives run on several machines, an issue goes to the member
with the most weekly usage to spare. Before a tick starts anything, it runs `room.sh check` once, and starts nothing
while the 5-hour or 7-day usage window is over its line. With a free slot it also reads the usage while ex-deps runs,
at most every 10 minutes, so that the other drives know it. While it is held, it reads the usage again every 10
minutes. The lines leave 20% of the 5-hour window and `keep` percent of the 7-day one unused. On a plan with no 5-hour
limit the 7-day window alone decides. Runs already going are never stopped. Between reports the script runs the
ticks itself, every 2 minutes and whenever a run's turn ends or the time `room.sh` names comes, and wakes the session
only when a run's turn ended, the time a hold for usage ends came, the user typed into the tab, or the report
changed. It builds no server and keeps no file: what it shares with the drives of other machines lives on GitHub,
and one script drives Herdr.app (`herdr-app`), herdr-core (`hc`), `gh`, `room.sh` and `claude --remote-control`.

The skill has two modes. With no argument, `runs=<n>` or `keep=<n>`, it opens the drive. With the argument `serve`,
it is the drive.

## Several machines

Each member runs one drive, in their own clone on their own machine, under their own GitHub account. Two drives on
one account are not supported. The drives share their state on GitHub:

- **The claim.** Before a run's tab opens, the drive reads the issue again and writes nothing when a person took it by
  hand meanwhile. Then it assigns the issue to its account, reads it once more, and labels it `driving`. When two
  machines assign it at once, the earlier assignment on the issue's timeline wins, and the other drive takes its own
  account off the issue and opens no tab. It does the same when the issue carries `ask` by then, because another drive
  returned it meanwhile. `doing` on a plain issue means a person took it: when the issue carries it by then, the drive
  leaves the account and the label to that person and opens no tab. It writes nothing more either when its account is no
  longer on the issue.
- **A take by hand.** `/annetaan:workflow` on an issue, or a person, labels it `doing`, and `doing` outranks `driving`.
  No drive starts or takes over such a plain issue, and a drive that runs it closes its tab at its next tick. Each tick
  takes `driving` off every plain issue that carries both. On a project parent `doing` only says that the project was
  split.
- **The dashboard.** One open issue labelled `drive-dashboard` shows what is in progress and by whom, what waits on a
  person, and the pull requests merged in the last 24 hours. A drive creates it, or reopens it when a person closed
  it. Each machine keeps one `**[ex-drive]** Machine: <login>` comment there with its runs, the issues it holds and
  its free slots, updated every tick. The comment also shows, to anyone who can read the repository, the member's
  7-day usage window as a line such as
  `Weekly: used 50%, resets 2026-12-18T11:00:00.000Z, keep 10, spare 23.53%/h (read 2026-12-18T09:18:00.000Z)`, and
  the issues the drive left to others.
- **The order.** An issue goes to the member with the most weekly usage to spare, the lowest number first: that member
  takes as many issues as its free slots, then the member with the next most. A member's spare is `100 - keep - used`
  divided by the hours from its reading to the 7-day window's reset, at least 1, in percent per hour, and every drive
  computes it from the comment's `used`, `resets`, `keep` and `read`. A member at 0% used with 3.5 days to its reset
  spares about 1.07%/h, and one at 50% used with 1.7 hours to its reset about 23.53%/h, so the second goes first. A
  member that is silent, full or over its usage line is skipped. Equal spares go by login, and the percents are
  compared as they are, whatever plan each member has. While another member's reading is missing or older than 10
  minutes, the drive leaves the issues until that member's next tick brings one. An issue a drive first left 15
  minutes ago or more starts on that drive at its next tick, whatever the order says. A drive starts the issues its own
  comment still lists at once, whatever is left. A drive of an older plugin version writes no reading in this form and
  claims at once, which holds the others up to 15 minutes per issue, so each member updates the plugin.
- **The ex-deps lock.** ex-deps holds a lock of its own, a `**[ex-deps]** Lock: <login>` comment on its
  `deps-dashboard` issue, so one ex-deps run works at a time, whether a person started it or a drive did. The drive
  takes no lock: it reads that comment every tick, and while a lock is live it starts neither ex-deps nor a run. The
  lock lapses 10 minutes after its last refresh, so a run whose machine stopped holds no drive back for longer. The
  drive edits the dashboard's body whenever it changed, with no lock.
- **Takeover.** A machine whose comment was last updated 15 minutes ago or more is silent. Another drive takes over the
  issues that comment lists, and never a plain issue labelled `doing`, which a member took up by hand. It first writes
  `Taking over: #<n> from <login>` into its own comment and reads the comments again. When the silent machine updated
  its comment or began to give the issue back meanwhile, or a person took the issue by hand, the takeover is dropped and
  nothing is written on the issue. Every drive updates its comment at the start of a tick, before it reads anything it
  decides from. A silent machine that comes back closes the tabs of the issues it no longer holds, and of the ones
  another comment announces it takes from this machine, and writes nothing to GitHub for them. When an announced
  takeover was dropped, it starts the issue again at a later tick. When a machine stops in the middle of a takeover, its
  comment goes on announcing the issue. Meanwhile the login it names does not run the issue, no drive starts it while it
  is assigned to nobody, and a third drive may still take it over. The next tick of the stopped machine clears the line.
  When that machine is gone for good, delete its comment.
- **Giving back.** Before a drive hands a stopped run back or releases the issue of a closed tab, it writes `Giving
  back: #<n>` into its own comment and reads the comments again. When another comment announces it takes the issue from
  this machine, the drive writes nothing on the issue, closes the tab and keeps the issue listed, and the issue starts
  again at a later tick when the takeover was dropped. While a silent machine's comment says `Giving back:`, no drive
  takes that issue over, because the machine may still finish the edit when it wakes. Its next tick clears the line.
  When a machine is gone for good with that line in its comment, take its account off the issue: deleting the comment
  does not free it. When a person took the issue by hand meanwhile, the drive writes nothing on it and only closes the
  tab.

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
