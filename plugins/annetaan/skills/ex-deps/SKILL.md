---
name: ex-deps
description: Keeps the native blocked-by relationships between the repository's open issues true to what each issue needs merged first, and records which files each one changes, so that ex-drive can keep apart the issues whose changes are likely to conflict (both change the same section of a file, or one changes it widely). A judge agent reads each issue whose text changed and the code at origin's default branch, the skill records what it found in one marked comment per issue, and a script derives the edges, writes the difference, and lists what it added and removed, what it held back, and which issues wait on you. Shows the current needs, likely conflicts and unjudged issues on a deps-dashboard issue of its own, whose lock comment lets one run work at a time. Leaves out issues labelled decision or ask, the two dashboard issues (deps-dashboard and drive-dashboard), the sub-issues of a pj project and the labels exclude-labels in .claude/annetaan-settings.md excludes, and asks nothing. Use it only when the user names this skill or invokes /annetaan:ex-deps, because it writes relationships, a label, comments and its dashboard issue on GitHub.
---

# ex-deps

Orders the open issues of the repository with GitHub's own blocked-by relationships. **An issue waits on another only
when it needs that one merged first.** Two issues whose changes to a file are likely to conflict, because both change
the same section or one changes the file widely, get no relationship: the skill records the files each issue changes,
and `ex-drive` compares the records and does not run the two at once. The dashboard lists those pairs for a person who
picks by hand. That list is a prediction from the issues' texts: it can miss a conflict, and name one that never
comes.

You read the issues with a script, have one judge agent judge the issues whose text changed since their last
judgement, and let the script write the edges and the records. **You judge nothing yourself**, and you hold nothing
but the two summaries and the list, so a long-running caller stays thin.

## Paths: `$DEPS`

**`$DEPS` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command and in the judge's prompt.

The script is `$DEPS/scripts/deps.sh`, written `deps.sh` below. Run it as it is, from inside the clone, with no
interpreter in front. Each call prints one JSON object. Exit 1 is a usage error or an unexpected failure: quote the
message and stop. `deps.sh --help` gives every field.

**Language**: talk to the user in the user's language.

## What is ordered

- **The set** is the open issues, except an issue labelled `decision`, an issue labelled `ask`, an issue labelled
  `deps-dashboard` (this skill's dashboard) or `drive-dashboard` (the dashboard issue `ex-drive` keeps), a sub-issue
  whose parent is labelled `project` (`pj-auto` orders those inside their project), and an issue carrying a label that
  `exclude-labels` names in `.claude/annetaan-settings.md`. A project parent is in the set as one issue.
- **The settings** are two lines in the front matter of `.claude/annetaan-settings.md`, read from origin's default
  branch only. `exclude-labels: [wontfix, idea]` leaves issues out by label.
  `merge-resolver-files: [package-lock.json, packages/*/version.json]` names the files the repository's
  `merge-resolver` settles, which count as no conflict between two issues: each item matches a whole path, and `*` any
  run of characters except `/`. The skill reads no other key of the file. No file or no line means nothing is excluded
  and no file is settled, and a file with no front matter stops the run. The user writes the lines in a pull request,
  and this skill never writes the file.
- **A hold** is an open issue labelled `ask` or `decision`, or with an excluded label, and never a dashboard issue,
  whatever else it carries. Only a person moves one on. An issue a hold blocks, directly or through open blockers,
  waits on the user. The user holds an issue back by blocking it by an `ask` issue, and closes the `ask` issue once
  answered.
- **The record**: one comment per judged issue that starts with `**[ex-deps]** Dependencies`. It says what the
  judgement was made from, the files the issue changes and how much of each, the issues it needs first and why, the
  edges this skill drew, and the edges a person removed, which stay off until either issue is judged again. Only
  `deps.sh apply` writes it.
- **The dashboard** is one open issue labelled `deps-dashboard`, titled `ex-deps dashboard`. Its body shows the state
  the last run that ended `ok` left: the needs, what waits on the user, the held edges, the pairs likely to conflict,
  and under `Stale` the issues not judged yet. `deps.sh read` keeps the lowest open one, reopens a closed one or
  creates one, and closes any other open one as a duplicate.
- **The attempts** are counted under `Stale` on the dashboard, per issue and text. `deps.sh read` counts one for every
  stale issue before the judge starts, so a run that fails or crashes is counted too. A drive starts this skill for
  one text at most 2 times. From then on the issue waits on the user, until it is edited or the user runs this skill.
  Every run judges every stale issue, whatever its count.
- **The lock** is one comment on the dashboard, `**[ex-deps]** Lock: <login> (updated <time>)`. `deps.sh read` posts
  it, `deps.sh apply` refreshes it, and the run that posted it deletes it when the run ends. It lapses
  10 minutes after its last refresh (read or apply), so a run whose machine stopped holds no one back for longer. One
  run holds the lock at a time, whether a person started it or `ex-drive` did, also among the runs of one login, and a
  drive starts nothing while the lock is live.
- **An edge a person or another skill drew is never removed.** An edge on a parent whose base branch `pj/<n>` exists
  is never changed, only listed `held`.

## Before you start

This skill writes to GitHub. **Start it only when the user names it or invokes `/annetaan:ex-deps`.**

```bash
git rev-parse --show-toplevel
gh auth status
```

Either one failing stops the skill. Say which one and stop.

## 1. Read

Run `mktemp -d` once. `<TMP>` below is the directory it printed. A shell variable does not outlive one command, so
write the path in full each time.

```bash
$DEPS/scripts/deps.sh read --out <TMP>
```

- `status` `stop` with `reason` `settings`: a setting does not parse. Quote its `problems`, say that the user fixes
  `.claude/annetaan-settings.md` on the default branch, and stop. Nothing was written.
- `status` `stop` with `reason` `locked`: another run holds the lock. Say that ex-deps is already running, by
  `holder`, that its lock lapses at `lapses` unless that run goes on, and give `url`, then stop. Nothing was written.
  When `holder` is null, no live lock showed once the run posted its own: say that the lock could not be taken and
  stop.
- `status` `ok`: the run holds the lock. Keep `set`, `stale` and `dashboard`. Do not open `<TMP>/issues.json` or
  `<TMP>/lock.json`. They are for the judge and for `apply`.

## 2. Judge

When `stale` is empty, skip this step. Otherwise start one `annetaan:ex-deps-judge` with this prompt:

```
Role instructions: $DEPS/roles/judge.md (read it first)
Issues: <TMP>/issues.json
Write the judgement to <TMP>/judgement.json.
```

Keep the one line it returns.

## 3. Apply

```bash
$DEPS/scripts/deps.sh apply --out <TMP>
```

Run it soon after the judge: the lock lapses 10 minutes after `read` or the last `apply`.

- `status` `stop` with `reason` `judgement` or `cycle`: nothing was written, and the run keeps the lock for one more
  `apply`. Send the stop, its `problems` or its `cycle`, back to the judge with `SendMessage`, once, and run `apply`
  again. A second stop is reported as it is, nothing is written, and the lock is released.
- `status` `stop` with `reason` `lost`: the lock lapsed, or another run, `holder`, holds it now. Nothing was written.
  Say so and stop. The next run judges the same issues again.
- `status` `stop` with `reason` `settings`: as in step 1. The lock is released.
- `status` `ok`: the edges, the records and the dashboard are written, and the lock is released. Go on to the report.

## Report to the user

Name each issue by its full URL, `https://github.com/<owner>/<repo>/issues/<n>`, with only a plain space or a line
break touching either end.

- `added` and `removed`: one line per edge, `<blocked> waits on <by>: <why>`.
- `held`: the edges it would add to or remove from a parent whose base branch exists, with why, for the user to draw
  by hand when they agree.
- `waitsOnYou`: each issue that waits on the user, with the holds it waits on.
- `stale`: the issues whose text changed during the run. The next run judges them.

Say `nothing changed` when `added`, `removed` and `held` are all empty. End with the dashboard's `url`, which also
lists every need and the pairs likely to conflict.

## Rules

- Ask the user nothing. A question only the user can answer is an `ask` issue the user files.
- Never write to GitHub except through `deps.sh`. Never post, edit or delete a lock comment by hand.
- Never write `.claude/annetaan-settings.md`.
