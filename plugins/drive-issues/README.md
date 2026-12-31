# drive-issues

Keeps runs going on a repository's open issues, from Annetaan Inc., packaged as one plugin. A drive takes the issues you
marked with [the label `auto`](#the-label-auto), orders them, starts the skill you registered on each one that nothing
blocks, and hands a run that stopped back to you on its issue. It starts no other issue. The skill that carries an issue is yours to choose:
[What a skill must do for the drive to run it](#what-a-skill-must-do-for-the-drive-to-run-it) says what it takes. When
you use the annetaan plugin, read [Using it with annetaan](#using-it-with-annetaan) too.

```
/plugin marketplace add annetaan/claude-plugins
/plugin install drive-issues@annetaan
```

Install it once. To keep up, run `claude plugin marketplace update annetaan` and
`claude plugin update drive-issues@annetaan` in a shell, or turn on auto-update for the `annetaan` marketplace in
`/plugin`.

## What it needs

The plugin needs `git`, `gh` logged in with an account that has write access to the repository, the `claude` command on
your `PATH`, and Bun or Node.js 24 or later. [drive](#drive) and [deps](#deps) ask GitHub which authors have write
access before they start or judge anything, and only an account that has it itself gets an answer. Without either runtime, a script stops with
`drive-issues: needs Bun, or Node.js 24 or later`.

[drive](#drive) also needs Herdr.app, with its command `herdr-app` and herdr-core's `hc` on `PATH`. [deps](#deps) runs
without them.

Both need [the settings file](#the-settings-file) on the default branch, with at least one skill in it, and that skill
installed on each machine that is to run it. [settings](#settings) makes the file.

## Skills

### drive

`/drive-issues:drive [runs=<n>] [keep=<n>]` ([details](skills/drive/SKILL.md)) keeps runs going. A tick is one pass of
the drive: every 2 minutes, and whenever a run's turn ends, it reads GitHub and its tabs, then acts. It goes on ticking
when nothing can start. Run it from a Claude Code session inside a Herdr.app space of the clone, at home or one that
[remote-launcher](../remote-launcher/README.md) started from your phone. It opens the drive in a tab of its own,
`drive-issues`, so the session you ran it from stays free. The drive is a program and no Claude Code session, so the
Claude app does not list it. It prints its reports in its tab, in English. From a phone, the `drive-dashboard` issue on
GitHub shows what goes on.

The drive starts only the issues a person marked with [the label `auto`](#the-label-auto), and the planned parts of such
an issue. What this section says of an issue it can start is said of those.

When such an issue changed since deps last judged it, or carries no label of the [skills](#the-settings-file) when there are
two or more, the drive starts `/drive-issues:deps` in a tab, so that the blocked-by relationships and the records are
current, and picks nothing until that run of deps has ended. When deps fails to judge an issue, the drive first starts
what else is ready, then tries deps once more. After 2 failed tries on one text it leaves that issue to you and goes on
with the others: the digest and the `deps-dashboard` issue name it, and the drive tries again once you edit it. When
only the label is missing, adding one by hand frees the issue too. The drive and the deps it starts can be two versions
of the plugin, and two versions can read one text differently, so that the drive still reads as not judged what deps has
judged. The drive counts its own starts too, and after 2 for one text it does the same: it goes on with the others, and
the digest names the issue and both versions. While any deps run holds its lock, whether a drive or you started it, the
drive starts neither deps nor a run. Before a run starts, the drive claims its issue: it reads the issue once more,
assigns it to your account, reads it again and labels it `driving`. When the first of these reads shows the issue
closed, labelled `ask` or `doing`, or assigned to anybody but you and a silent member it takes over from, the drive
writes nothing on it and starts nothing there. An issue you took by hand meanwhile carries `doing`, and the drive leaves
it to you as it is. When your account was taken off the issue meanwhile, the drive writes nothing more on it. Then it
starts up to `runs` runs at once, two by default, each in a tab of its own with Remote Control named `<space>: #<n>`:
the skill of the issue, called with the issue, also for one labelled `planned`. It picks only marked issues that no open issue
blocks, and leaves alone an issue labelled `doing`. Work already begun goes first: its own runs to take up again, then a
silent machine's issues, then the rest. Within each of these the issue that the most open issues wait for, directly or
through others, goes first. Equal ones go by the fewest others that can start now and are likely to conflict with them,
so that more runs fit side by side, then by number.

Which skill that is comes from the `skills` list of the [settings file](#the-settings-file). It needs the list: without
it no drive opens, and one that runs stops. With one entry it is that entry's skill, and with more it is the one whose
label the issue carries. An issue that carries the labels of two or more entries comes back to you: the drive posts one
`**[drive]** Labels:` comment that names them, and adds `ask`. It starts no deps for an issue it hands back this way.
Keep one of them, remove the others and then `ask`, and the drive starts the skill of the one you kept. When it still
carries several once you remove `ask`, `ask` comes back, with no second comment while nobody has commented since. A run
that already goes is not touched when labels or the list change. When the skill of an issue is not installed on this
machine, the drive leaves the issue to a machine that has it, writes nothing on it and names the skill and the issues in
its report. Install the skill, and it starts them too. An issue it still held from an earlier run it gives back then,
taking your account and `driving` off it, so that another machine can start it. When the installed plugins cannot be
read, the tick fails and is tried again. A `skills` list that cannot be read stops the drive, and `/drive-issues:drive`
opens none.

An issue that few others wait for, or that conflicts with many, could wait for ever that way. So at each tick one
issue, the one that has waited longest, goes before the others of its group once it has waited 12 hours, and while a
drive's run is in its way, no issue of the group likely to conflict with it starts. All others keep the order above,
however long they waited. An issue that waits for a person's work or an issue labelled `ask` does not take that place,
and the next longest wait gets it.

It never starts an issue whose changes are likely to conflict with those of an issue that is worked on, was begun when
it was not, or was picked before it (both change the same section of a file, or one changes it widely), other than in a
file that `settled-files` names, whose conflicts the repository settles without a person. It reads the changes from the
latest comment on the issue that lists them, such as the design a run posted, from the next tick on and while the
issue's title and body stay as they were, and from the deps record otherwise. A file recorded without the part that
changes holds an issue back only when the other one changes that file widely. This saves merge work and is no guarantee:
the records are predictions, a run can change more than its design named, and two drives can pick from different reads.
Each run starts with your own settings and permissions.

An issue that no drive runs can keep others from starting that way, such as one labelled `doing`, one you assigned by
hand, with `auto` or without, or one labelled `ask` that also carries `doing`, or `driving` and an assignee. While the drive has room for a run,
it names each such issue in its report, also while other runs go on: its labels, who is assigned, how many issues it
holds back and which, and what you can do about it or whom it waits on. It says so once, and again when that changes.

When only a run is in the way of an issue, there is nothing for you to do, and the issue can start once the run has
ended. While the drive has room for a run and is not held for usage, its report names each such issue and the run it
waits for, a run of this drive or of another member's. While deps runs, no run starts, and the report says instead
that the drive waits for it. It says each once too, and again when the issues or the runs change.

A run the drive started may find that its issue holds parts that can run in parallel. It may then cut the issue into
issues labelled `planned`, without asking you: `auto` on the issue is your consent for its parts too. The issue stays open and blocked by
those issues, which are its sub-issues. The drive starts them like any other issue, and once all are merged it starts
the first one again: that run builds what is left, or closes the issue when nothing is. An issue is cut once.

Between reports a script runs the ticks itself, and the drive speaks only when something changed: a run started, closed
or was handed back, the report says something new, a run's turn ended, or the time a hold for usage ends came. A run
that ends its turn after its issue closed is over, unless the issue is assigned to another account by then: the drive
closes its tab. It has merged and cleaned up, or, when a person closed the issue before the merge, it merged nothing and
its pull request stays open for you to merge or close. A run that cut its issue ends with the issue open: the drive
takes your account and `driving` off it, closes the tab and writes nothing else on it. Any other run that asks a
question, stops on an error, ends with its issue open, or whose Claude Code exits is handed back to you on its issue.
When the issue is still yours, the drive posts one `**[drive]**` comment there with which kind of stop it was, such as a
question, a permission prompt or the usage limit, the open pull requests, a link to the run's own `**[stopped]**`
comment, and the `claude --resume` command that opens its session. In that comment the run says what it needs from you:
the questions nobody answered, the review findings left open, or why it stopped with no pull request. A run that stops
in another way, such as on an API error, posts none. Nothing on its screen is copied. Then it adds `ask`, takes your
account and `driving` off the issue and closes the tab, leaving draft pull requests and branches as they are. Answer on
the issue and remove `ask` to give it back to the drives. You can also resume the run in its session or a new one. It
then merges nothing by itself, because its drive no longer holds the issue: the pull request stays open, and you merge
it. When nothing can start, the drive prints a digest: the pull requests merged in the last 24 hours and what waits on
you, then goes on ticking. It says that nothing waits on you only when no issue holds back others that way either, and
none lacks `auto` or is kept out for its author.

To end the drive, run `/drive-issues:drive stop` in any Claude Code session of the clone. From then on it starts neither a
run nor deps. It sees its runs through, closing, handing back and cleaning up as always, and ends by itself once none
is left, with a last report. It sees the stop at its next tick, within about 2 minutes. Until the drive has ended,
`/drive-issues:drive` takes the stop back. Afterwards it starts a new drive in a new tab. The old tab then holds a plain
shell, and you can close it. A stop never ends a run that is going.

The drive starts deps and runs only on spare usage. Before a step that would start anything, it reads your 5-hour and
7-day usage windows once, and starts only while each is under its line. A line runs straight from right after a reset to
just before the next: the 5-hour one from 20% to 80% used, and the 7-day one from 50% to 100% less `keep`, 10 by
default, or flat at 100% less `keep` when `keep` is 50 or more. That leaves 20% of the 5-hour window and `keep` percent
of the 7-day one for you. On a plan with no 5-hour limit the 7-day window alone decides. Without room it starts nothing,
says why and until when, and ticks again at that time; runs already going go on and are never stopped. A merged run's
tab still closes. While it is held it reads the usage again every 10 minutes.

The drive moves to a newer version of the plugin by itself, and starts nothing on an old one. At every tick it takes the
newest plugin version it finds: the installed one, and those that the other drives, a running deps run and the last
deps run wrote on GitHub. When the newer version is installed on this machine, the drive goes on in it at its next
tick, in the same tab, and says so once. Its runs go on untouched. When it is not installed and auto-update is on for
the marketplace, in `/plugin` under **Marketplaces**, the drive runs `claude plugin update` first, which updates the
plugin for all your new sessions. When auto-update is off, the update fails or the new version does not come up, the
drive starts neither deps nor a run. It still looks after the runs that go, says which version it needs and why it is
not there, and tries again every 10 minutes after a failure. Update the plugin yourself then, and the drive moves to it.
A drive from a working tree never moves: close it and start it from an installed plugin. A drive never moves to a lower
version.

The drive keeps one open issue labelled `drive-dashboard`, which shows how many issues are ready and not started, what
is in progress, under `Waiting to start` how many open issues carry no `auto` and which marked ones no drive starts for
their author, which issues wait only for a run, or that deps runs, both only while some drive
has room, and which ready issues need a skill that a running drive lacks, which issues that no drive runs hold back
others by a likely conflict, the one that holds back the most first and also while no drive has room, what waits on you,
the pull requests merged in the last 24 hours, and under `Drives` the plugin version of each member's drive: `unknown`
for a drive that writes none, `silent` after a drive that has stopped writing, `(working tree)` after a version that is
not an installed copy, which newer version a drive needs and why it starts nothing until then, which mapped skills a
drive lacks, and that a drive is stopping and what it waits for, or has stopped. A second one, labelled
`queue-dashboard`, lists the issues that are ready and not started, the longest wait first, each with the time its wait
began. A wait goes on while the drives are stopped, hold for usage or are full, and ends when a run starts on the issue
or it can start no more, such as when another issue blocks it or you take it. It is one `**[drive]** Ready: #<n>`
comment there: when you delete one, the wait begins again. The drive creates both issues, or opens them again when
someone closed them, and edits their bodies whenever they changed. It keeps one of each: when several are open, the
lowest number stays and the drive closes the others.

Closing a run's tab by hand gives its issue back: the drive takes your account and `driving` off it, and when you took
the issue by hand meanwhile, it only closes the tab. When GitHub does not take that edit, the drive tries it again at
its next tick. Closing the drive's tab ends its runs too, at once: to let them finish, stop the drive instead. A drive
started again takes over the open issues assigned to your account and labelled `driving` that are still marked, and
leaves work you started by hand alone.

You can take an issue a drive runs: label it `doing` and assign yourself. `doing` outranks `driving`. The drive that
runs it closes its tab at its next tick, within about 2 minutes, and leaves the issue to you, assigned to you and
labelled `doing`, and every tick takes `driving` off an issue that carries `doing`. The run's worktree, branch and pull
request stay, for you to use or to remove. When the run was about to merge, it reads the issue first and merges nothing
once the issue is yours. No drive starts such an issue. To give it back, take your account and `doing` off it, and leave `auto` on.

While a run goes on, the drive keeps its issue's labels right: it puts `driving` back when it is missing, and takes off
an `ask` that another machine's drive added in a return that came too late. An `ask` you add stays.

A Mac that sleeps stops the drive, so after the start the skill gives you `sudo pmset -c sleep 0` to run in your own
terminal, with the command that puts your value back once the drive has stopped or its tab is closed. It gives neither
when sleep on AC power is already off. Keep the lid and Herdr.app open and the power connected while the drive runs.

When something fails on one issue, such as an edit that GitHub does not take, the drive goes on with the others and
tries that issue again about every 2 minutes, for as long as it fails. It tells you once which issue it could not handle
and why, and once more when it is over. Such an issue never stops the drive, and one whose run cannot start leaves its
place to the next issue and is tried again once there is room.

A whole tick can fail too: GitHub or the network does not answer, or Herdr.app's window does not. The drive then keeps
its runs going and tries again 2 minutes later, without a word in its tab unless it was the first tick since the drive
began, or had started or closed something before it failed. While GitHub answers, a failed tick still keeps the drive's
comment on the `drive-dashboard` issue fresh, so no other drive takes over its issues. Once the ticks have failed for 30
minutes, the drive stops and tells the first error. An error of Herdr.app or herdr-core other than a window that does
not answer stops it at once, and so do settings it cannot read.

After such a stop the drive waits in its tab, where `hc ls` shows the state `error`. Its runs go on, but nobody looks
after them: no tab is closed, nothing is handed back, and after 15 minutes the drives of other members take its issues
over. Fix what it names, then run `/drive-issues:drive` in any session of the clone, or type something in the drive's tab
and press Enter. It then ticks again and goes on with its runs. `/drive-issues:drive stop` makes it tick again too, to
end. Ctrl+C in its tab, or Ctrl+D while it waits, ends the program: the next `/drive-issues:drive` then ends its runs and
opens a new drive. While another program runs in that tab, it ends nothing, opens no drive and names the program: end
that program or close the tab first.

One drive runs per clone. Run the skill again to see it, or with `runs=<n>` to change how many runs go at once and
`keep=<n>` to change how much of the 7-day window it keeps for you.

What it needs: Herdr.app with `herdr-app` and `hc`, gh logged in with a GitHub account that has write access to the
repository, and the machine awake and online while it runs.

```
/drive-issues:drive runs=3 keep=20
/drive-issues:drive stop
```

To give every new drive of the repository another number than 2, set `runs` with [settings](#settings), a line in
the front matter of `.claude/drive-issues-settings.md`. It counts once it is merged into the default branch, the only place it is read.
`runs=<n>` still goes first:

```yaml
runs: 1
```

A drive that runs already keeps its number until you give it `runs=<n>`: a changed line counts from the next drive. A
value that is not a whole number from 1, or the line given twice, stops the skill before it opens a drive, also with
`runs=<n>`, and stops nothing else.

#### The label auto

`auto` on an open issue is a person's consent that a drive may start it. A drive starts an issue, and [deps](#deps)
judges it, only when both of these hold, and no setting turns either off:

- **The issue is marked.** It carries `auto`, in any letter case. An issue labelled `planned` whose parent in the same
  repository carries `auto` counts as marked too, so the parts a run cuts its issue into need no `auto` of their own.
  Any other sub-issue needs its own.
- **Its author has write access to the repository**, as write, maintain or admin. The author is the account that filed
  the issue, not the one that added `auto`. A bot, an app and an account that is gone count as having none. To have the
  issue of somebody else done, read it and file an issue of your own.

A drive creates the label when the repository lacks it, and no drive and no run of deps ever puts it on an issue. Until
you mark the first issue, a drive starts nothing. Its report and the `drive-dashboard` issue tell how many open issues
carry no `auto`, and name each marked one that its author keeps out.

Taking `auto` off ends no run: one that goes on the issue goes on to its merge. Take the issue by hand with `doing`, or
close the run's tab, to end it. Afterwards no drive starts the issue, not even one that was started again or takes over
from a silent machine, until you put `auto` back.

**Never set `auto` in an issue template.** Every issue filed from that template would then carry it with nobody having
read the issue.

The two conditions cover who filed the issue and who marked it, not its comments. A run also reads the comments on its
issue, whoever wrote them, so read them before you add `auto`.

**Where anybody can comment, as in a public repository, lock the issue too.** Read the comments,
[lock the conversation](https://docs.github.com/en/communities/moderating-comments-and-conversations/locking-conversations),
look once more for a comment that came in before the lock, then add `auto`. Strangers can no longer comment on a locked
issue. An account with write access still can, which a drive, deps and the runs need.

Lock the `drive-dashboard`, `queue-dashboard` and `deps-dashboard` issues as well, once they exist: drive and deps read
the comments there whoever wrote them.

A lock covers one issue. The planned issues a run files when it cuts its issue are not locked with it, so anybody can
comment on those until you lock them.

### deps

`/drive-issues:deps` ([details](skills/deps/SKILL.md)) keeps the blocked-by relationships between the open issues
you marked with [`auto`](#the-label-auto) true to what each one needs merged first, and records the files each one
changes. One command does it all. It starts a
judge, a Claude session of its own on opus, that reads each issue whose text changed since its last judgement, and the
code at origin's default branch. The command checks the answer, such as that each section the judge names is in the
file, and sends what is wrong back once. It records what the judge found in one
`**[deps]** Dependencies` comment per issue, draws the edges that follow from the needs, and lists what it added
and removed and the issues that wait on you. An issue it could not judge keeps its old record and is named with the
reason, and the others are written all the same. Run again with nothing changed, it starts no judge and changes no
edge, record or label.

When `skills` in [the settings file](#the-settings-file) names two or more skills, deps also labels: an issue that
carries none of their labels gets the one whose `for` fits it, picked by the judge, or the default one when it cannot
decide. It creates a label the repository lacks, and lists the issues it labelled. A label you set yourself stays, and it
takes none off. Take one off, and the next run picks again. With one skill it labels nothing. A missing
file, one without a `skills` list, or a list that cannot be read stops the run before anything is written.

Two issues whose changes are likely to conflict get no edge. Changes are likely to conflict when both issues change
the same section of a file, or one changes it widely, and not when they only add to it or change different sections.
When an issue's text does not say which part of a file changes, its record names the file alone, and that conflicts
only with a wide change.
A comment on the issue can list the files and parts it changes, as the design a run posts does. The latest such list
counts in place of the record's, until the issue's title or body changes. [drive](#drive) compares these files and
does not run such a pair at once, and the dashboard lists the pairs, as of the last run, for you when you pick by hand.
The pairs are a prediction from the issues' texts and the posted lists, so a conflict can be missing.

The skill keeps one open issue labelled `deps-dashboard`, `deps dashboard`, which it creates when it is missing.
Its body shows the state the last run that ended well left: what each issue needs, what waits on you, the pairs
likely to conflict, and the issues not judged yet, or still without the label they need, with how often a run
tried and what went wrong
the last time, as far as the body has room. Its line `Last run:` says who ran it, when, at which commit and with which
plugin version. A run holds a lock there, one `**[deps]** Lock: <login>` comment, which also names the plugin
version, from its read to its last write, so one deps run works at a time, whether you started it or a drive did. A
run that finds the lock held stops, naming who holds it and when it lapses, and writes nothing. A run deletes its lock
when it ends; the lock of a run whose machine stopped lapses 10 minutes after its last refresh. The judge gets 8
minutes: one that takes longer counts as failed, and the issues it was asked about stay unjudged.

It judges the open issues a drive may start, those that [`auto` and their author](#the-label-auto) let in, except the
ones labelled `decision` or `ask` and the dashboards (its own `deps-dashboard`, and the `drive-dashboard` and the
`queue-dashboard` of [drive](#drive)). It gives any other issue no record, no label and no new edge. An edge it drew
stays while one of the two issues is left out only for its missing `auto` or its author, also when the other one is
judged again. So an issue goes on waiting for one it needs. To hold an issue back, block it by an issue labelled `ask`, which the skill creates when the repository lacks it,
and close that issue once you have answered it. It removes only the edges it drew itself, and keeps off an edge you
removed. Such an edge can come back once either issue is judged for a changed title or body. It stays off when that issue
is judged only for its label, or when the other one is left out only for its missing `auto` or its author.

To leave issues out by label although they carry `auto`, set `exclude-labels` with [settings](#settings), a line in the front matter of the
[settings file](#the-settings-file). It is read from the default branch only, and a value
that is not a list of label names stops the run before anything is written:

```yaml
exclude-labels: [wontfix, idea]
```

When the repository settles the conflicts in some files without a person, such as in a file a tool writes, name those
files in a `settled-files` line of the same front matter. Two issues that share only such files do not count as likely
to conflict. Each item matches a whole path, and `*` stands for any run of characters except `/`. The line is read and
checked as `exclude-labels` is:

```yaml
settled-files: [package-lock.json, packages/*/version.json]
```

What it needs: gh logged in with an account that has write access to the repository, and the `claude` command on your
`PATH`.

```
/drive-issues:deps
```

### settings

`/drive-issues:settings` ([details](skills/settings/SKILL.md)) proposes the [settings file](#the-settings-file) that drive
and deps read, the first one too. It shows what the default branch holds and what is wrong with it, then asks how many
runs a new drive starts at once, which labels to leave out, which files count as no conflict, and which skill runs for
which label, with which `args`. It finds each skill you add on your machine, reads its `SKILL.md` against
[the four conditions](#what-a-skill-must-do-for-the-drive-to-run-it) as the skill runs with its `args`, and asks before it
registers one that does not meet them. A skill that is not installed is not registered, and the last one cannot be removed.

The answers land as a pull request from a branch `drive-settings/<stamp>`, with one line per changed setting. You merge
it. The skill changes only the lines of the keys you changed, and works in a worktree of its own, which it removes once
the pull request is open. While such a pull request is open, it gives you its URL and asks nothing. When the push is
refused, or a hook of the repository refuses the commit, the worktree stays with your change, and the skill says where.

What it needs: `gh` logged in with access to push a branch and open a pull request.

```
/drive-issues:settings
```

## The settings file

`.claude/drive-issues-settings.md` holds what the drive and deps read. It is read from the default branch of `origin`
only, so a change in your working tree or on another branch does not count yet. [settings](#settings) writes it in a pull
request, and you can edit it by hand as well. It looks like this:

```markdown
---
skills:
  - label: fix
    skill: acme:fix
    for: A change to the code that a pull request can carry
    default: true
---
```

`skills` is the one key it needs. Without the file, its front matter or the list, or with a list that cannot be read, a
drive does not open, one that runs stops, and deps writes nothing. Each names the file and what is wrong with it.

The list names the skills the drive runs, one entry per GitHub label. With two entries:

```yaml
skills:
  - label: fix
    skill: acme:fix
    for: A change to the code that a pull request can carry
    default: true
  - label: docs
    skill: acme:write-docs
    for: A change to documents only
```

An issue that carries the label gets the `skill`, `<plugin>:<skill>` of a plugin or the `<skill>` of the repository or of
the user. An entry may also hold `args`, a line of text that the drive puts between the skill and the issue URL. With
`args: --fast`, the drive starts `/acme:fix --fast <issue URL>`. drive-issues gives the text no meaning: what it does is
the skill's own. `for` says in one line which issues the skill is for, and exactly one entry has `default: true`. A label has
1 to 50 characters, with no comma and no double quote, stands once in any letter case, and is neither in `exclude-labels`
nor one that drive-issues or a skill it runs uses: `auto`, `doing`, `driving`, `ask`, `decision`, `planned`,
`deps-dashboard`, `drive-dashboard` and `queue-dashboard`.

The other three keys may be left out:

| Key | What it sets | Without it |
| --- | --- | --- |
| `runs` | how many runs a new drive starts at once, a whole number from 1 ([drive](#drive)) | 2 |
| `exclude-labels` | the labels of issues to leave out although they carry `auto`, which it cannot name itself ([deps](#deps)) | none |
| `settled-files` | the files whose conflicts the repository settles without a person, so that they count as no conflict between two issues ([deps](#deps)) | none |

A key of any other name is left alone.

## What a skill must do for the drive to run it

[settings](#settings) reads the `SKILL.md` of each skill you add and checks that the drive can run it with nobody
watching. The skill has to meet the four conditions as it runs with the `args` of its entry. When you edit the list by
hand, check it yourself:

- it takes an issue as its argument
- it carries the issue through to a merge into the default branch, with a pull request that closes the issue
- it works in a worktree of its own, and cleans up when it is done
- it does not count on a person's approval along the way

The drive starts the skill as `/<plugin>:<skill> <args> <issue URL>`, or `/<plugin>:<skill> <issue URL>` when its entry
has no `args`, in a Claude Code session of its own. From then on the two meet on GitHub alone:

- **A run reads its issue before it works.** Its login holds the issue alone when the issue is assigned to that login and
  nobody else and carries `driving` and no `doing`. An open issue that its login holds alone is the drive's, and the run
  changes neither the assignee nor these labels. On any other the run stops. On an open issue that is assigned to its
  login alone, or to nobody and without `ask`, it may go on as a person's run instead: it assigns its login and adds
  `doing`.
- **The issue is held by the assignee and `driving`.** The drive sets both before the run starts, and takes both off
  when it gives the issue back. A run of the drive reads the issue once more right before each try of the merge, and
  merges nothing unless the issue is open and its login still holds it alone. A run that went on as a person's is no
  longer the drive's: the drive ends it, and this read asks nothing of it.
- **A pull request may come into conflict at any time before its merge.** The run settles the conflict or stops. How it
  settles one, and how often it tries, is the skill's own. After a conflict it reads the issue again before it merges.
- **`auto` is a person's consent.** The drive starts only the issues [it lets in](#the-label-auto). A run never adds
  `auto`, neither to its issue nor to one it files. The parts it cuts its issue into need none.
- **`doing` means a person took the issue.** The drive never starts such an issue, and ends its own run on one.
- **`ask` means the issue waits for a person.** The drive never starts an issue that carries it.
- **`decision` marks an issue that only records a choice for a person to look at.** A run may file such issues. The drive
  never starts one, and [deps](#deps) leaves it out.
- **A closed issue is a finished run.** The drive closes the tab once the run's turn has ended and the issue is closed.
  A turn that ends with the issue open is a stop, and the drive hands the issue back with `ask`.
- **A run that stops says why** in a comment on its issue that starts with `**[stopped]**`: what it asks, or what is left
  open. The drive's return comment links the latest one of the run.
- **A run may cut its open issue once, while its login holds it alone**, into issues labelled `planned`, filed as its
  sub-issues that block it. The drive then ends the run without a word on the issue, starts the parts, and starts the
  issue again once they are merged.

A run may also post the files its change touches, so that the drive keeps apart the issues likely to conflict. Any
comment on the issue counts, whatever its first line says, when it has this shape:

```markdown
**[your-skill]** Files

Issue text: <fingerprint>

## Files

- `src/a.ts`: append
- `README.md`: section Install
- `src/b.ts`: wide
```

The third line is `Issue text: ` and the fingerprint of the issue as the run read it: the SHA-256, in lowercase hex, of
the JSON array `[3,<title>,<body>]` in UTF-8, with every carriage return taken out of the body, no spaces between the
items and no line break at the end. The array is written as `JSON.stringify` writes it: only `"`, `\` and control
characters are escaped, and every other character, such as Japanese, `<` or `/`, stands as it is.
The last `## Files` section holds one line per part of a file: `append` for a change that only adds to it,
`section <name>` for one under that heading or in that part, and `wide` for one all over the file. The latest comment of
this shape that was posted for the issue's present title and body counts. A comment with a line of another shape in that
section counts as none.

## Using it with annetaan

[`/annetaan:workflow`](../annetaan/README.md#workflow) of the annetaan plugin, run with its option
[`auto`](../annetaan/README.md#the-option-auto), does all that
[a skill must do for the drive to run it](#what-a-skill-must-do-for-the-drive-to-run-it). The option is not the label
`auto`, which marks an issue. To have the drive run it, add this entry to `skills` in
[the settings file](#the-settings-file), and leave out `default: true` when another entry has it:

```yaml
skills:
  - label: workflow
    skill: annetaan:workflow
    args: auto
    for: A change to the code that a pull request can carry
    default: true
```

**Before the first run**, set `auto: true` and `decisions: issue`, the default, or `decisions: pr` in
`.claude/annetaan-settings.md` ([its settings file](../annetaan/README.md#the-settings-file)). The drive reads neither:
without `auto: true`, or with `decisions: ask`, it still starts runs, each run stops at once, and its issue comes
back to you with `ask`.

**A run posts the files of its design** on its issue, in the shape the section above gives, so that the drive compares
those instead of the deps record.

**A run may cut its issue.** One `**[plan-issues]** Cut` comment on the issue lists the planned issues it filed. A
question on the cut that cannot be taken back comes to you before anything is filed. When the filing fails halfway, the
issue comes back to you with `ask` and a comment that says how to keep what was filed and how to drop it. A later run
that finds nothing left to build closes the issue with the evidence.

**To take an issue a drive runs**, start `/annetaan:workflow` on it without `auto`: it assigns you and adds `doing`. Do not put
`auto` in front of it, which would count as the drive's own run while the issue carries `driving` and no
`doing`. [`/annetaan:cleanup`](../annetaan/README.md#cleanup) removes the worktree and the branch that the drive's run
left, but not while the run's pull request is open.

**A `merge-resolver` settles conflicts without a person**
([the workflow README](../annetaan/skills/workflow/README.md#conflicts)). When `.claude/annetaan-settings.md` has one,
name the files it settles in [`settled-files`](#deps), and no others.

**[`/annetaan:spare-run`](../annetaan/README.md#spare-run) can start the drive** once there is usage to spare, as in
`/annetaan:spare-run /drive-issues:drive`. It draws the same usage lines as the drive, with its `<n>%` in the place of
`keep`. The drive it starts goes by its own `keep`.

## What it writes on GitHub

The labels:

| Label | What it means |
| --- | --- |
| `driving` | A drive of the drive-issues plugin runs this issue. It adds and removes this label. |
| `ask` | A decision only you can make. The issues it blocks wait until you close it. |
| `auto` | A drive of the drive-issues plugin may start this issue. Only a person adds this label. |
| `drive-dashboard` | The issue that shows what the drives do and what waits on you ([drive](#drive)). |
| `queue-dashboard` | The issue that lists what is ready and not started ([drive](#drive)). |
| `deps-dashboard` | The issue that shows what the last run of deps found, and holds its lock ([deps](#deps)). |
| a label of `skills` in [the settings file](#the-settings-file) | Which skill a drive runs on this issue. |

`driving` stays on an issue that closes. A drive reads the labels of `skills` in any letter case.

Every comment starts with the marker of the skill that posts it:

| Marker | Posted by | The comments |
| --- | --- | --- |
| `**[drive]**` | a drive | `Returned:` on the issue of a run that stopped, and `Labels:` on an issue with the labels of two or more entries of `skills`. `Machine: <login>` on the `drive-dashboard` issue, one per machine, where the line `Needs:` names the newer version the drive could not move to yet and why, `Stop:` that it is stopping and what it waits for, or that it has stopped, and `Missing skills:` the skills of the settings file that are not installed there. `Ready: #<n>` on the `queue-dashboard` issue, one per issue that is ready and not started. `Closed as a duplicate of #<n>.` on a second open dashboard, and `Closed: another machine runs #<n> now.` on a pull request of a run that lost its issue |
| `**[deps]**` | deps alone | `Dependencies`, the record of an issue it judged. `Lock: <login>` on the `deps-dashboard` issue, while a run goes on. `Closed as a duplicate of #<n>.` on a second open dashboard |

## Several members

The drive is designed for several members running it at the same time. Its team features (takeover, dealing by usage,
queue order, moving to a newer version) are judged at that scale, not by whether one repository's dashboard shows a
single machine. Each member of a team can run one drive, in their own clone on their own machine, under their own
GitHub account, with gh logged in there; two drives on one account are not supported. The drives build no server and
share no file: what they share lives on GitHub, on the `drive-dashboard` issue, which also shows by whom each issue is
in progress, and on the `queue-dashboard` issue, whose waits belong to no machine and outlast the drive that wrote them.
Each machine keeps one `**[drive]** Machine: <login>` comment on the `drive-dashboard` issue with its plugin version,
the newer one it needs, whether it is stopping or has stopped, the skills of the [settings file](#the-settings-file)
that are not installed on it, its runs, the issues they work on, its free slots, the issues it left to
other members, and the member's 7-day usage window, the spare first, then the values it is computed from: how many
percent is used, when it resets and the member's `keep`, updated every tick. Anyone who can read the repository sees
them. With a free slot a drive also reads the usage while deps runs, at most every 10 minutes, so that the other
members' drives know it. The drive takes no lock: it reads the lock of [deps](#deps) on the `deps-dashboard`
issue.

A drive that finds an issue already taken by another member's drive when it comes to claim it writes nothing there. When
two machines claim one issue at once, so that both read it before either is assigned, the earlier assignment wins and
the other drive takes itself off. When another drive returns the issue while yours claims it, the issue carries `ask`,
and the drive takes your account off it and starts nothing there.

When several members could start an issue, it goes to the one with the most weekly usage to spare: that member takes as
many issues as it has free slots, in the order [above](#drive), then the next one. The spare is what the member may
still use of the 7-day window, `100 - keep - used` percent, divided by the hours left until the window resets, at least
1: a member at 50% with 1.7 hours to its reset goes before one at 0% with 3.5 days to go. A member that is silent, full
or over its usage line is skipped, one that lacks the skill of an issue is skipped for that issue, equal spares go by
login, and the percents are compared as they are, whatever plan each member has. A member whose usage reading is missing
or older than 10 minutes gets no issue until its drive reads the usage again, and the others go on without it. An issue
nobody took 15 minutes after a drive first left it starts on that drive. A drive started again takes its own issues back
at once. Two plugin versions can read one issue differently, so the first member who gets a new version takes the others
along: their drives see it on GitHub and [move](#drive) to it, and one that cannot starts nothing and offers no free
slot until it can.

Who holds an issue shows on the issue itself: its assignee and `driving`. A machine whose comment has not changed for 15
minutes is silent, and another drive takes over the issues assigned to its account and labelled `driving`, whatever the
comment shows, but never an issue labelled `doing`, which a member took up by hand, nor one that
[`auto`](#the-label-auto) no longer lets in. It announces each takeover first, as
`Taking over: #<n> from <login>` in its own comment, and drops it, writing nothing on the issue, when the silent machine
came back or began to give the issue back meanwhile, or the issue was closed, labelled `ask`, assigned to another login
or taken by hand by a person. When the silent machine comes back, it closes the tabs of the issues it no longer holds or
another machine is taking over from it, and writes nothing on those issues. When the takeover was dropped, it starts the
issue again at a later tick. A machine that stops in the middle of a takeover leaves its announcement behind. Until that
machine's next tick, which clears the line, the machine it named does not run the issue, nobody runs it while it is
assigned to nobody, and a third drive may still take it over. Delete its comment when the machine is gone for good.

So two machines may run one issue for a short time, from the moment the silent one wakes to its first tick. The assignee
decides which of them goes on. Each run reads its issue once more right before it merges, and merges nothing when the
issue is closed or the drive that started it no longer holds it. GitHub has no conditional merge, so an issue that is
closed or moves in the moment between that read and the merge is still merged. From the tick after it closed the tab,
the machine that lost the issue cleans up after its run. The run's pull requests are the unmerged ones that your account
opened from this repository after the run started and that close the issue. The machine closes each one, deletes its
branch and removes the worktree that has the branch checked out, with its uncommitted files and its work report. It
deletes a branch, on origin or in the clone, only while its tip is the last commit of the pull request, and never the
default branch. A branch that a worktree still uses, such as one stopped in the middle of a rebase, stays in the clone.
Every other worktree that changed after the run started may belong to another run: the drive only names it in its
report, and you decide what to do with it. That is all that happens to a run that opened no pull request. When a person
took the issue, everything stays. What the machine could not finish it tries again at every tick, also after a restart.

A drive that gives an issue back, for a stopped run, a closed tab, labels that name several skills or a skill its machine
lacks, announces that first too, as `Giving back: #<n>` in
its own comment, and reads the comments again. When another machine is taking the issue over, it writes nothing on the
issue, only closes the tab, and the issue starts again at a later tick when that takeover was dropped. So closing a
run's tab by hand does not give the issue back while another machine is taking it over. No drive takes over an issue
that a silent machine's comment gives back. That lasts until that machine's next tick. When the machine is gone for
good, take its account off the issue yourself: deleting its comment does not free it.

## The model and the replay

`skills/drive/model/coordination.qnt` is a Quint model of how the drives on several machines share one repository.
Its [README](skills/drive/model/README.md) says what it covers. In a clone of this repository, `bash tools/model-check.sh`
searches it, and a broken invariant prints a `Replay:` command that shows the trace.

`bash tools/drive-replay.sh` gives the states of the model's traces to the functions `drive.ts` decides with, and
fails when one decides otherwise than the model. It reads the models, `pnpm-lock.yaml`,
`.github/actions/quint-evaluator/`, `tools/drive-replay.ts` and every file it loads, directly or through
another. A mismatch prints a `Replay:` command that runs its trace again. The model's
[README](skills/drive/model/README.md#the-replay) says what it compares.
