---
name: ex-deps
description: Keeps the native blocked-by relationships between the repository's open issues true to what each issue needs and to the files each one changes, so that two issues free to start at once never change the same file. A judge agent reads each issue whose text changed and the code at origin's default branch, the skill records what it found in one marked comment per issue, and a script derives the edges, writes the difference, and lists what it added and removed, what it held back, and which issues wait on you. Leaves out issues labelled decision or ask, the drive-dashboard issue ex-drive keeps, the sub-issues of a pj project and the labels exclude-labels in .claude/annetaan-settings.md excludes, and asks nothing. Use it only when the user names this skill or invokes /annetaan:ex-deps, because it writes relationships, a label and comments on GitHub.
---

# ex-deps

Orders the open issues of the repository with GitHub's own blocked-by relationships. An issue waits on another when
it needs that one merged first, or when the two change the same file. **Two issues free to start at the same time
then never change the same file**, except the pairs the list names `unordered`.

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
  `drive-dashboard` (the dashboard issue `ex-drive` keeps), a sub-issue whose parent is labelled `project` (`pj-auto`
  orders those inside their project), and an issue carrying a label that `exclude-labels` names in
  `.claude/annetaan-settings.md`. A project parent is in the set as one issue.
- **The setting** is the `exclude-labels` line in the front matter of `.claude/annetaan-settings.md`, read from origin's
  default branch only, such as `exclude-labels: [wontfix, idea]`. The skill reads no other key of the file. No file or
  no line means nothing is excluded, and a file with no front matter stops the run. The user writes the line in a pull
  request, and this skill never writes the file.
- **A hold** is an open issue labelled `ask` or `decision`, or with an excluded label, and never the `drive-dashboard`
  issue, whatever else it carries. Only a person moves one on. An
  issue a hold blocks, directly or through open blockers, waits on the user. The user holds an issue back by blocking
  it by an `ask` issue, and closes the `ask` issue once answered.
- **The record**: one comment per judged issue that starts with `**[ex-deps]** Dependencies`. It says what the
  judgement was made from, the files the issue changes, the issues it needs first and why, the edges this skill drew,
  and the edges a person removed, which stay off until either issue is judged again. Only `deps.sh apply` writes it.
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

- `status` `stop` with `reason` `settings`: the setting does not parse. Quote its `problems`, say that the user fixes
  `.claude/annetaan-settings.md` on the default branch, and stop. Nothing was written.
- `status` `ok`: keep `set` and `stale`. Do not open `<TMP>/issues.json`. It is for the judge.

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

- `status` `stop` with `reason` `judgement` or `cycle`: nothing was written. Send the stop, its `problems` or its
  `cycle`, back to the judge with `SendMessage`, once, and run `apply` again. A second stop is reported as it is, and
  nothing is written.
- `status` `stop` with `reason` `settings`: as in step 1.
- `status` `ok`: go on to the report.

## Report to the user

Name each issue by its full URL, `https://github.com/<owner>/<repo>/issues/<n>`, with only a plain space or a line
break touching either end.

- `added` and `removed`: one line per edge, `<blocked> waits on <by>: <why>`.
- `held`: the edges it would add to or remove from a parent whose base branch exists, with why, for the user to draw
  by hand when they agree.
- `unordered`: the pairs that share files and that no edge orders, with the files.
- `waitsOnYou`: each issue that waits on the user, with the holds it waits on.
- `stale`: the issues whose text changed during the run. The next run judges them.

Say `nothing changed` when `added`, `removed` and `held` are all empty.

## Rules

- Ask the user nothing. A question only the user can answer is an `ask` issue the user files.
- Never write to GitHub except through `deps.sh`.
- Never write `.claude/annetaan-settings.md`.
