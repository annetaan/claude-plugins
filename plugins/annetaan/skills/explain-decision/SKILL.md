---
name: explain-decision
description: Puts a picture explanation on open issues labelled `decision`, so the user can tell on a phone which ones to close. Takes `/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]`: with nothing or `all` every such issue that has no explanation, oldest first, with `#<n>` that one issue even when it has one, and with `limit=<n>` the oldest `<n>` without one, or the newest with `latest`. One script explains the issues one by one from the repository, the pull request the decision was made in and the issue behind it, with the architecture, the stage of development and the use cases it touches, draws each explanation as an image and posts it on the issue as a comment that starts with `Safe to close` or `Please look` and the reason. Runs on macOS, asks the user to turn off sleep on AC power first and to put it back at the end, and closes no issue. Use it only when the user names this skill or invokes /annetaan:explain-decision, because it posts comments on GitHub and uses the user's Claude usage for hours.
---

# explain-decision

Puts a picture explanation on the open `decision` issues the user's words select. It is written from the committed
files of origin's default branch, the decision issue, the pull request the decision was made in and the issues that pull
request closes, for a reader who knows none of them.

You talk to the user at the start and at the end. Between them one script does the work in the background, and it
returns when the selection takes no more issues.

## Paths: `$EXPLAIN`

**`$EXPLAIN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$EXPLAIN/scripts/explain.sh`, written `explain.sh` below. Run it from the user's clone, as it is, with
no interpreter in front, one command per Bash call. Every subcommand prints one JSON object with `"status"`.
`explain.sh --help` gives every field. Exit 1 is a usage error or an unexpected failure: quote the message and stop.

**Language**: talk to the user in the user's language. **A URL you give the user stands on a line of its own**, with
nothing touching either end.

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
  `/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]`, and end.
- `stop`: say what is missing, from `message`, and end. Give a command in it on a line of its own.
- `none`: say that the selection takes no decision issue, ask for nothing, and end.
- `ready`: `left` issues wait. Keep `sleep` as **the first value** and go on.

## 2. Keep the Mac awake

Say how many issues the selection takes. Then ask the user, in one message:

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

When it returns `done`:

1. List the `explained` issues, those with `verdict` `look` first, each with its `title`, its `line` and its `url`.
   Then the `failed` ones with their `message`, and say that a new run tries those again.
2. Unless the first value was 0, ask the user to run `sudo pmset -c sleep <the first value>` in their own terminal.
   When they say it is done, run `check` again, confirm that `sleep` is the first value, and end.

When it returns `stop` or exits 1, say why, then do point 2.

**When the user stops it early**, stop the background call and do point 2. What was posted stays, and a new run goes
on with the rest.

## Rules

- Never close an issue. The user closes a decision, or changes the code.
- Never run `sudo` yourself. The user runs it in their own terminal.
- Never explain an issue in this session. The script does it in a session of its own that sees neither the user's
  settings nor their memory, because the comment can be public.
