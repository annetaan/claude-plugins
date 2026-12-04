# remote-launcher

Opens Claude Code sessions in a [Herdr.app](https://herdr.dev) space from the Claude app on your phone, from Annetaan
Inc.

```
/plugin marketplace add annetaan/claude-plugins
/plugin install remote-launcher@annetaan
```

To pick up later changes, run `claude plugin marketplace update annetaan` and
`claude plugin update remote-launcher@annetaan` in a shell, or turn on auto-update for the `annetaan` marketplace in
`/plugin`.

## Moving from the annetaan plugin

remote-launcher used to be a skill of the annetaan plugin. Install it with `/plugin install remote-launcher@annetaan`
and run `/remote-launcher:start` where you ran `/annetaan:remote-launcher`. A launcher the old skill started keeps
running the old skill: close its `launcher` tab in Herdr.app, then run `/remote-launcher:start`.

## What it needs

- Bun, or Node.js 24 or later. Without either, the script stops with
  `remote-launcher: needs Bun, or Node.js 24 or later`.
- Herdr.app with herdr-core, and the skill run from a session inside a Herdr.app space.
- Remote Control, which needs a claude.ai subscription. On Team and Enterprise, an Owner turns it on first.
- A Mac that does not sleep on power: System Settings > Battery > Options, or `caffeinate -s` in a terminal.
- Herdr.app left open while away. With Herdr.app quit, the launcher can open no tab, and every command stops and says
  so.

## Skills

The skill starts only when you name it or invoke its slash form, because it opens tabs and starts sessions on your
machine.

### start

`/remote-launcher:start` ([details](skills/start/SKILL.md)) lets you start Claude Code sessions on your Mac from the
Claude app on your phone, in a Herdr.app space, and find them in Herdr.app when you are back. It builds no server. It
drives Herdr.app, herdr-core and Claude Code's Remote Control.

1. At home, run it in a session inside a Herdr.app space. It opens a tab named `launcher` and starts a session with
   Remote Control in it, named `<space>: launcher`. Run it again and it keeps the launcher that runs, or ends the old
   one and opens a new `launcher` tab when its Claude Code has ended.
2. Away from home, open that session in the Claude app and say what you want: start work on something, pick up a
   session that ended, turn on Remote Control in a session that already runs in the space, such as one started at
   home without it, under the name `<space>-<topic>` in ASCII, see what runs, or close a tab. The launcher does none
   of the work itself. It can run only the skill's script.
3. Each session it starts runs in a new tab of the space, named by the topic, with Remote Control under the name
   `<space>: <topic>`, so you go on with it in the app. A new session starts with your request already sent, so it is
   working on it by the time it shows in the app. A session it picks up resumes in its own directory.
4. Back home, the sessions are in their tabs in Herdr.app, with the same conversation the app shows.

It closes only a terminal it started whose session is idle, and never the launcher. Other panes of the tab stay.
It types into a session it did not start only to turn on Remote Control, when that session is idle and its prompt
line is empty.

```
/remote-launcher:start
```

After a long network drop, a restart of the Mac, or a closed `launcher` tab, the launcher has ended. Run
`/remote-launcher:start` again at home. Herdr.app keeps the tabs after a restart, but each holds a shell, not Claude
Code.

The launcher session runs in Claude Code's restricted mode. It can run only the skill's script, and it reads none of
your settings files.
