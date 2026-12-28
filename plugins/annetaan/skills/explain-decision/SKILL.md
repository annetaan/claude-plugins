---
name: explain-decision
description: Puts a picture explanation on open issues labelled `decision`, so the user can choose on a phone which ones to accept and which to overturn, and replaces the explanations an older version of the skill wrote. Takes `/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]`: with nothing or `all` every such issue with no explanation of the present version, oldest first, with `#<n>` that one issue in any case, and with `limit=<n>` the oldest `<n>` of them, or the newest with `latest`. One script writes each explanation from the repository, the pull request the decision was made in and the issue behind it, with the architecture, the stage of development and the use cases it touches, and posts it as an image in a comment that starts with what was chosen and why, then the strongest alternative and what it would do better, or that there is no serious one, and ends with the version. It deletes the user's own older explanations once the new one stands. Explaining runs on macOS, asks the user to turn off sleep on AC power first and to put it back at the end, and closes no issue. `/annetaan:explain-decision add-image [#<n>]` instead draws the figures marked `Figure missing` in those issues, or in issue or pull request `<n>`, on any system with a browser. Use it only when the user names this skill or invokes /annetaan:explain-decision, because it posts and deletes comments and edits issues on GitHub, and explaining uses the user's Claude usage for hours.
---

# explain-decision

Puts a picture explanation on the open `decision` issues the user's words select. It is written from the committed
files of origin's default branch, the decision issue, the pull request the decision was made in and the issues that pull
request closes, for a reader who knows none of them.

Two sentences stand above the picture. The first says what was chosen and the main reason. The second names the
strongest alternative, which may be one the decision did not list, and what it would do better, or says that there is no
serious one. The explanation does not judge the decision: whether to accept or overturn it is left to the user.

Each comment ends with the version of the plugin and of the explanation, such as `annetaan 0.178.0 / explain-decision 2`.
An issue waits until it holds an explanation of the present version or a higher one, by anybody. An older one is
replaced: the script posts the new explanation, and once GitHub shows it, deletes the user's own other explanations of
that issue. It deletes no comment of anybody else, and none on a closed issue.

With `add-image` as the first word it explains nothing: it adds the figures a `workflow` run had to leave out.

**When the user's first word is `add-image`, do section 5 and none of sections 1 to 4.**

You talk to the user at the start and at the end. Between them one script does the work in the background, and it
returns when the selection takes no more issues.

## Paths: `$EXPLAIN`

**`$EXPLAIN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. `<plugin>` is
`$EXPLAIN/../..`, the plugin's directory. Neither is a shell variable: replace each with the real absolute path, with the
`..` collapsed.

The script is `$EXPLAIN/scripts/explain.sh`, written `explain.sh` below. Run it from the user's clone, as it is, with
no interpreter in front, one command per Bash call. Every subcommand prints one JSON object with `"status"`.
`explain.sh --help` gives every field. Exit 1 is a usage error or an unexpected failure: quote the message and stop.

**Language**: talk to the user in the user's language.

**A URL you give the user stands between spaces**, as **Issues in a report** in `<plugin>/shared/between-skills.md`
says.

## 1. Check

The user's words after the command are **the selection**: nothing, `all`, `#<n>`, or `limit=<n>` with `old` or
`latest` after it or not. Pass them to `check` and later to `run` as they were typed, **each word in single quotes**,
because the shell reads an unquoted `#111` as a comment. For `/annetaan:explain-decision limit=5 latest`:

```bash
$EXPLAIN/scripts/explain.sh check 'limit=5' 'latest'
```

and for `/annetaan:explain-decision #111`:

```bash
$EXPLAIN/scripts/explain.sh check '#111'
```

- Exit 1 with a message starting `usage:`: say how to call this skill,
  `/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]` or `/annetaan:explain-decision add-image [#<n>]`, and
  end.
- `stop`: say what is missing, from `message`, and end. Give a command in it on a line of its own.
- `none`: say that there is nothing to explain and nothing to delete, ask for nothing, and end.
- `ready` with `left` 0: only old explanations are left to delete, `leftover` of them. Say so, skip section 2 and go on
  with section 3.
- `ready` otherwise: the run explains `left` issues. `outdated` of them hold an explanation already, which it replaces,
  and the rest are explained for the first time. Keep `sleep` as **the first value** and go on.

## 2. Keep the Mac awake

Say how many issues are explained for the first time and how many explanations are replaced. Then ask the user, in one message:

- With `power` `battery`: to connect the power first.
- Unless `sleep` is already 0: to run this in their own terminal:

  ```bash
  sudo pmset -c sleep 0
  ```

  In the same message, give the command that puts the setting back, for when this session ends early, with the first
  value written out:

  ```bash
  sudo pmset -c sleep <the first value>
  ```

- To keep the lid open, the power connected and this session open until you report.

When `sleep` is 0 and `power` is `ac`, only say the last point and go on without waiting for an answer. Otherwise end
the turn. When the user says it is done, run `check` again, and go on only at `sleep` 0 and `power` `ac`. At any other
value say which one is still wrong and ask again.

## 3. Run

As one Bash call with `run_in_background`:

```bash
$EXPLAIN/scripts/explain.sh run <the selection, each word in single quotes>
```

such as `$EXPLAIN/scripts/explain.sh run '#111'`. Say that it runs and that you report when it is through. **Do not
poll it**: the call wakes you when it returns. When the user asks how it goes, read the call's output once. It holds
one line per issue.

## 4. Report

When it returns `ok`:

1. List the `explained` issues in two groups, those explained for the first time and those with `replaced` true, each
   in the order the script gives. Give each issue its `title`, its `choice`, its `alternative` and its `url`, and add no
   judgement of your own. Then the `failed` ones with their `message`, and say that a new run tries those again and that
   an explanation they held is still there.
2. When `undeleted` is not empty, give the `url` of each comment and its `message`, and say that a new run tries to
   delete them again. When the run explained nothing, say how many old explanations it `deleted`.
3. Unless section 2 was skipped or the first value was 0, ask the user to run `sudo pmset -c sleep <the first value>` in their own terminal.
   When they say it is done, run `check` again, confirm that `sleep` is the first value, and end.

When it returns `stop` or exits 1, say why, then do point 3.

**When the user stops it early**, stop the background call and do point 3. What was posted stays, and a new run goes
on with the rest, the old explanations still to delete among it.

## 5. Add missing figures

A decision that `workflow` wrote without one of its figures holds a line `Figure missing` in its place, with the
figure's HTML in a hidden comment. This section draws that HTML and puts the picture there. It runs on any system, and
asks the user for nothing.

As one Bash call with `run_in_background`, with the number in single quotes when the user gave one:

```bash
$EXPLAIN/scripts/explain.sh add-image '#41'
```

With no number it takes every open `decision` issue. With one it takes that issue or pull request, open or closed. **Do
not poll it**: the call wakes you when it returns.

- `ok`: list the figures in `added`, then those in `failed` with their `why`, each with the `url` of its issue or pull
  request. Say that a failed figure is still marked there and that a new run tries it again. When both lists are empty,
  say that no figure is missing.
- `stop`: say what is missing, from `message`, and end.
- Exit 1 with a message starting `usage:`: say how to call it, `/annetaan:explain-decision add-image [#<n>]`, and end.

## Rules

- Never close an issue. The user closes a decision, or changes the code.
- Never run `sudo` yourself. The user runs it in their own terminal.
- Never explain an issue in this session. The script does it in a session of its own that sees neither the user's
  settings nor their memory, because the comment can be public.
