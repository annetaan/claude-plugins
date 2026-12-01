---
name: remote-launcher
description: Opens Claude Code sessions in a Herdr.app space from the Claude app on your phone. Run at home inside a Herdr.app space, it starts one launcher session with Remote Control in a tab of its own. Away from home, you ask the launcher in the Claude app to start a new session, continue one that ended, list what runs, or close an idle tab it made, and each session runs with Remote Control in its own Herdr.app tab, so it is there in Herdr.app when you are back. Builds no server; it drives Herdr.app, herdr-core and `claude --remote-control`. Use it only when the user names this skill or invokes /annetaan:remote-launcher, because it opens Herdr.app tabs and starts Claude Code sessions.
---

# remote-launcher

Opens Claude Code sessions with Remote Control in tabs of the Herdr.app space it runs in, so that work started from
the Claude app on the phone runs on this machine and is waiting in Herdr.app at home. It builds no server: one script
drives Herdr.app (`herdr-app`), herdr-core (`hc`) and `claude --remote-control`.

The skill has two modes. With no argument, it runs at home and makes sure the space has one launcher. With the
argument `serve`, it is the launcher: the session the user talks to from the Claude app.

## Paths: `$REMOTE`

**`$REMOTE` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$REMOTE/scripts/launcher.sh`, written `launcher.sh` below. Run it as it is, with no interpreter in
front, one command per Bash call, with every value written out in full and in single quotes. Write a `'` inside a
value as `'\''`. Put no shell syntax outside single quotes: no shell variable, `$(...)`, `;`, `&&`, `||` or `|`.
Inside single quotes those characters and newlines are text and stay as they are. Every subcommand prints one JSON
object with `"status"`. Exit 1 is a usage error or an unexpected failure: quote the message and stop.

A `"status":"stop"` reply carries a `reason` and a `message`. Tell the user what it means in plain words, using the
table under **Stop reasons**, and change nothing else.

**Language**: talk to the user in the user's language.

## Before you start

This skill opens Herdr.app tabs and starts Claude Code sessions. **Start it only when the user names it or invokes
`/annetaan:remote-launcher`.** The argument `serve` is for the launcher session the skill starts itself.

## No argument

Run once:

```bash
$REMOTE/scripts/launcher.sh start
```

Report by `status`:

- `started` or `restarted`: the launcher runs in tab `tab`, terminal `terminal`. Its session appears in the Claude
  app as `session` within seconds. `restarted` means a launcher was there but its Claude Code had ended, so its
  terminal was ended and a new `launcher` tab opened.
- `running`: the launcher already runs in terminal `terminal`, and nothing changed.
- `stop` with `not-in-herdr`: say that the skill runs only in a session inside a Herdr.app space, and stop.

Then say in one line that the machine has to stay awake and online, and Herdr.app open, while away, as the plugin
README's `remote-launcher` section says.

## serve

You are the launcher of this space. Run once at the start:

```bash
$REMOTE/scripts/launcher.sh list
```

Then wait for the user. Map each message to one of these commands, and run it once:

| The user asks | Command |
| --- | --- |
| to start work on something | `$REMOTE/scripts/launcher.sh new --topic '<topic>' --prompt '<request>'` |
| the same, in a worktree of its own | `$REMOTE/scripts/launcher.sh new --topic '<topic>' --worktree --prompt '<request>'` |
| to pick up a session that ended | `$REMOTE/scripts/launcher.sh continue --session <session> --topic '<topic>'` |
| what runs, or what can be continued | `$REMOTE/scripts/launcher.sh list` |
| to close a tab | `$REMOTE/scripts/launcher.sh close --terminal <terminal>` |

- **`<topic>`** is a short name you make from the request, in the user's language, of at most about 30 characters,
  on one line. It becomes the tab name and the Remote Control name `<space>: <topic>`.
- **`<request>`** is the user's words for the work, word for word, in the user's language, with the newlines kept.
  Leave out only what the user said to you, the launcher: to start a session, to use a worktree, the topic named as
  such. Never reword, summarise or translate it. When nothing is left beyond the topic, leave `--prompt` out and the
  session starts empty. The new session takes `<request>` as its first message.
- **`--worktree`** only when the user asks for a worktree.
- **`continue`** only with a `session` from the last `ended` list. Show that list to the user as numbered titles
  (`title`, or the time `at` when the title is `null`) and let the user pick one. A session that still runs is not in
  the list. When the user wants one that runs without Remote Control, say to run `/remote-control` in it at home.
- **`close`** only when the user asks for it, with a `terminal` from the last `list` that the user picked. Show the
  terminals with their `tab`, `agent` and `state`.
- **Report each result.** For `started`, the Remote Control name `session` to look for in the Claude app, which
  appears within seconds. After `--prompt`, say that the session is already working on the request. For `closed`,
  the tab that closed. For `stop`, the reason in plain words.
- **Never do the work the user describes yourself.** This session can run only `launcher.sh`. Say that the work
  belongs in a session of its own, and offer `new` with the request as `--prompt`.

### Stop reasons

| `reason` | Meaning |
| --- | --- |
| `not-in-herdr` | this session does not run inside a Herdr.app space |
| `herdr` | Herdr.app or herdr-core refused the step, or Herdr.app is not running; quote `message`. When `terminal` is there, the tab was made and stays open, and `session` names it in the Claude app |
| `not-ready` | the session in tab `tab` reports `state` after the wait. `blocked` is either a dialog at start-up, such as the folder trust dialog, which holds the request until someone answers it at home, or a question the session asks while working on the request, which the user answers in the Claude app under `session`. Tell the user to look for `session` in the app first. The tab stays open |
| `not-ended` | that session is not among the ended ones: it runs, it is too old, or its directory is gone |
| `no-terminal` | that terminal is not a live terminal of this space |
| `is-launcher` | the launcher is never closed from here |
| `not-ours` | this skill did not start that terminal, so it does not close it |
| `not-idle` | the session in that terminal is `state`, not idle, so it stays open |

## Rules

- One launcher per space. `start` keeps the one that runs.
- The skill closes only a terminal it started whose session is idle, and never the launcher. Other panes of the tab
  stay.
- It changes nothing outside the Herdr.app space it runs in.
