---
name: explain-decisions
description: Puts a picture explanation on every open issue labelled `decision` that has none, so the user can tell on a phone which ones to close. One script explains the issues one by one with the eli5 plugin, draws each explanation as an image and posts it on the issue as a comment that starts with `Safe to close` or `Please look` and the reason. It starts an issue only while each usage window is under a line that rises straight from its reset to the next, the 5-hour one from 20% to 80% and the 7-day one from 50% to 90%, so it leaves room for the user's own sessions, and it waits when there is no room. `keep=<n>` sets the percent of the 7-day window left unused, 10 by default, and the 5-hour window always leaves 20%. On a plan with no 5-hour limit the 7-day window alone decides. `hours=<from>-<to>`, such as `hours=22-7`, keeps it to those hours of the day. Runs on macOS, asks the user to turn off sleep on AC power first and to put it back at the end, and closes no issue. Use it only when the user names this skill or invokes /annetaan:explain-decisions, because it posts comments on GitHub and uses the user's Claude usage for hours.
---

# explain-decisions

Puts a picture explanation on every open `decision` issue that has none. You talk to the user at the start and at the
end. Between them one script does all the waiting and the work in the background, and it returns when no issue is
left.

## Paths: `$EXPLAIN`

**`$EXPLAIN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$EXPLAIN/scripts/explain.sh`, written `explain.sh` below. Run it from the user's clone, as it is, with
no interpreter in front, one command per Bash call. Every subcommand prints one JSON object with `"status"`.
`explain.sh --help` gives every field. Exit 1 is a usage error or an unexpected failure: quote the message and stop.

**Language**: talk to the user in the user's language. **A URL you give the user stands on a line of its own**, with
nothing touching either end.

## 1. Check

```bash
$EXPLAIN/scripts/explain.sh check
```

- `stop`: say what is missing, from `message`, and end. Give a command in it on a line of its own.
- `none`: say that no decision issue waits for an explanation, ask for nothing, and end.
- `ready`: `left` issues wait. Keep `sleep` as **the first value** and go on.

## 2. Keep the Mac awake

Say how many issues wait. Then ask the user, in one message:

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
$EXPLAIN/scripts/explain.sh run
```

When the user gave `hours=<from>-<to>`, `keep=<n>` or both, add each as a flag:

```bash
$EXPLAIN/scripts/explain.sh run --hours <from>-<to> --keep <n>
```

Say that it runs and that you report when no issue is left, which can take several usage windows. **Do not poll it**:
the call wakes you when it returns. When the user asks how it goes, read the call's output once. It holds one line per
issue and per wait.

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
