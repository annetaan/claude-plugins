---
name: remote-launcher
description: Opens Claude Code sessions in a herdr workspace from the Claude app on your phone. Run at home inside a herdr workspace, it starts one launcher session with Remote Control in a tab of its own. Away from home, you ask the launcher in the Claude app to start a new session, continue one that ended, list what runs, or close an idle tab it made, and each session runs with Remote Control in its own herdr tab, so it is there in herdr when you are back. Builds no server; it drives herdr and `claude --remote-control`. Use it only when the user names this skill or invokes /annetaan:remote-launcher, because it opens herdr tabs and starts Claude Code sessions.
---

# remote-launcher

Opens Claude Code sessions with Remote Control in tabs of the herdr workspace it runs in, so that work started from
the Claude app on the phone runs on this machine and is waiting in herdr at home. It builds no server: one script
drives herdr and `claude --remote-control`.

The skill has two modes. With no argument, it runs at home and makes sure the workspace has one launcher. With the
argument `serve`, it is the launcher: the session the user talks to from the Claude app.

## Paths: `$REMOTE`

**`$REMOTE` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory. It is not a shell
variable. Replace it with the real absolute path in every command.

The script is `$REMOTE/scripts/launcher.sh`, written `launcher.sh` below. Run it as it is, with no interpreter in
front, one command per Bash call, with every value written out in full. Never put a shell variable, `$(...)`, `;`,
`&&`, `||` or `|` in the call. Every subcommand prints one JSON object with `"status"`. Exit 1 is a usage error or an
unexpected failure: quote the message and stop.

A `"status":"stop"` reply carries a `reason` and a `message`. Tell the user what it means in plain words, using the
table under **Stop reasons**, and change nothing else.

**Language**: talk to the user in the user's language.

## Before you start

This skill opens herdr tabs and starts Claude Code sessions. **Start it only when the user names it or invokes
`/annetaan:remote-launcher`.** The argument `serve` is for the launcher session the skill starts itself.

## No argument

Run once:

```bash
$REMOTE/scripts/launcher.sh start
```

Report by `status`:

- `started` or `restarted`: the launcher runs in tab `tab`, pane `pane`. Its session appears in the Claude app as
  `session` within seconds. `restarted` means the `launcher` tab was there but its session had ended.
- `running`: the launcher already runs in pane `pane`, and nothing changed.
- `stop` with `not-in-herdr`: say that the skill runs only in a session inside a herdr workspace, and stop.

Then say in one line that the machine has to stay awake and online while away, as the plugin README's
`remote-launcher` section says.

## serve

You are the launcher of this workspace. Run once at the start:

```bash
$REMOTE/scripts/launcher.sh list
```

Then wait for the user. Map each message to one of these commands, and run it once:

| The user asks | Command |
| --- | --- |
| to start work on something | `$REMOTE/scripts/launcher.sh new --topic "<topic>"` |
| the same, in a worktree of its own | `$REMOTE/scripts/launcher.sh new --topic "<topic>" --worktree` |
| to pick up a session that ended | `$REMOTE/scripts/launcher.sh continue --session <session> --topic "<topic>"` |
| what runs, or what can be continued | `$REMOTE/scripts/launcher.sh list` |
| to close a tab | `$REMOTE/scripts/launcher.sh close --pane <pane>` |

- **`<topic>`** is a short name you make from the request, in the user's language, of at most about 30 characters,
  on one line. It becomes the tab label and the Remote Control name `<label>: <topic>`.
- **`--worktree`** only when the user asks for a worktree.
- **`continue`** only with a `session` from the last `ended` list. Show that list to the user as numbered titles
  (`title`, or the time `at` when the title is `null`) and let the user pick one. A session that still runs is not in
  the list. When the user wants one that runs without Remote Control, say to run `/remote-control` in it at home.
- **`close`** only when the user asks for it, with a `pane` from the last `list` that the user picked. Show the panes
  with their `tabLabel`, `name` and `state`.
- **Report each result.** For `started`, the Remote Control name `session` to look for in the Claude app, which
  appears within seconds. For `closed`, the tab that closed. For `stop`, the reason in plain words.
- **Never do the work the user describes yourself.** This session can run only `launcher.sh`. Say that the work
  belongs in a session of its own, and offer `new`.

### Stop reasons

| `reason` | Meaning |
| --- | --- |
| `not-in-herdr` | this session does not run inside herdr |
| `herdr` | herdr refused the step; quote `message`. When `tab` is there, the tab was made and stays open |
| `not-ready` | the session in tab `tab` did not get ready in time, maybe waiting at a dialog; it stays open for a look at home |
| `not-ended` | that session is not among the ended ones: it runs, it is too old, or its directory is gone |
| `no-pane` | that pane is not in this workspace |
| `is-launcher` | the launcher tab is never closed from here |
| `not-ours` | this skill did not start the session in that pane, so it does not close it |
| `not-idle` | the session in that pane is `state`, not idle, so it stays open |
| `other-panes` | that tab holds other panes, which closing would end too |

## Rules

- One launcher per workspace. `start` keeps the one that runs.
- The skill closes only a tab it made, holding one pane whose session is idle, and never the launcher's tab.
- It changes nothing outside the herdr workspace it runs in.
