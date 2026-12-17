---
name: spare-run
description: Runs one slash command on spare usage. Takes `/annetaan:spare-run [<n>%] <command>`, such as `/annetaan:spare-run 20% /annetaan:explain-decisions hours=22-7`. One script checks the 5-hour and 7-day usage windows at most once an hour and returns when each is under its line, which leaves `<n>%` of the 7-day window, 10% by default, and always 20% of the 5-hour one unused, and then this session starts the command once with the Skill tool. On a plan with no 5-hour limit the 7-day window alone decides. A command whose skill reads the usage itself gets `keep=<n>` too, so it keeps the same margin of the 7-day window while it runs. Use it only when the user names this skill or invokes /annetaan:spare-run, because it starts another skill on the user's Claude usage while the user is away, possibly hours later.
---

# spare-run

Waits until the usage has room, then starts one command in this session. You talk to the user at the start and when
the command starts. Between them one script does the waiting in the background.

## Paths: `$SPARE`

**`$SPARE` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$SPARE/scripts/spare.sh`, written `spare.sh` below. Run it as it is, with no interpreter in front, one
command per Bash call. `spare.sh --help` gives every field. Exit 1 is a usage error or an unexpected failure: quote
the message and stop.

**Language**: talk to the user in the user's language.

## 1. Read the arguments

- The first word is the margin, the percent of the 7-day window left unused, when it is a whole number from 0 to 100
  followed by `%`, such as `20%`. Call the number **keep**. Without it, keep is 10. The 5-hour window always leaves
  20%, whatever keep is. On a plan with no 5-hour limit the 7-day window alone decides.
- The rest is **the command**: a slash command and its arguments, such as `/annetaan:explain-decisions hours=22-7`.
- With no command, or a first word like a percent that is not one from `0%` to `100%`, say how to call this skill,
  `/annetaan:spare-run [<n>%] <command>`, and end.

## 2. Wait for room

As one Bash call with `run_in_background`:

```bash
$SPARE/scripts/spare.sh wait --keep <keep>
```

Say that it waits until every usage window the plan has is under its line, looks at most once an hour, and starts the
command then. The lines leave keep% of the 7-day window and 20% of the 5-hour one, and on a plan with no 5-hour limit
the 7-day window alone decides. **Do not poll it**: the call wakes you when it returns. When the user asks how it
goes, read the call's output once. It holds one line per wait.

## 3. Start the command

When it prints `"status":"room"`, start the command once, in this session, with the Skill tool:
`Skill(skill: "<plugin>:<skill>", args: "<its arguments as given>")`, the skill name without the leading `/`.

**When the skill is in the keep list below**, append `keep=<keep>` to its arguments, so that it keeps the same margin
of the 7-day window while it runs:

- `annetaan:explain-decisions`
- `annetaan:ex-drive`

Then follow the skill you loaded. What it does from there is that skill's; this skill does not start it again.

When `spare.sh` exits 1, say why and end without starting the command.

**When the user stops it early**, stop the background call and end without starting the command.

## Rules

- Start the command at most once.
- Never append `keep=` to a skill that is not in the keep list.
