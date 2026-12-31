# Claude Code plugins by Annetaan

A [Claude Code](https://claude.com/claude-code) plugin marketplace from
Annetaan Inc.

We use these plugins in our own work, and we publish them for anyone to use.
They work in whatever language you talk to Claude in.
If something breaks for you, please open an issue. [Pull requests](CONTRIBUTING.md) are welcome too.

## Install

Add the marketplace once, then install the plugins you want:

```
/plugin marketplace add annetaan/claude-plugins
/plugin install annetaan@annetaan
/plugin install drive-issues@annetaan
/plugin install remote-launcher@annetaan
```

annetaan needs `git`, `gh` 2.99.0 or later, and Bun or Node.js 24 or later. drive-issues needs `git`, `gh`, Bun or
Node.js 24 or later, and Herdr.app with herdr-core
([what it needs](plugins/drive-issues/README.md#what-it-needs)). remote-launcher needs Bun or Node.js 24
or later, and Herdr.app with herdr-core ([what it needs](plugins/remote-launcher/README.md#what-it-needs)).

Installed plugins stay at their version until you update them. To pick up later changes, run this in a shell,
then `/reload-plugins` in any session that is already open:

```
claude plugin marketplace update annetaan
claude plugin update annetaan@annetaan
claude plugin update drive-issues@annetaan
claude plugin update remote-launcher@annetaan
```

Or let Claude Code do it. Open `/plugin`, go to Marketplaces, pick `annetaan` and choose Enable auto-update.

## Plugins

| Plugin | Install | Skills |
| --- | --- | --- |
| [annetaan](plugins/annetaan) | `/plugin install annetaan@annetaan` | [9 skills](plugins/annetaan/README.md#skills) |
| [drive-issues](plugins/drive-issues) | `/plugin install drive-issues@annetaan` | [3 skills](plugins/drive-issues/README.md#skills) |
| [remote-launcher](plugins/remote-launcher) | `/plugin install remote-launcher@annetaan` | [1 skill](plugins/remote-launcher/README.md#skills) |

- [workflow](plugins/annetaan/skills/workflow) runs one implementation, from design to pull request, in a worktree of its own, and
  [cleanup](plugins/annetaan/README.md#cleanup) tidies up after it.
  With [`auto`](plugins/annetaan/README.md#the-option-auto) in front of the request it asks only what cannot be taken
  back, and merges and cleans up once the checks pass, in a repository that turned `auto` on.
- [plan-issues](plugins/annetaan/README.md#plan-issues) cuts larger work into planned issues on GitHub, and one
  workflow run carries each in one pull request.
- [settings](plugins/annetaan/README.md#settings) proposes the repository's settings, through a pull request: the
  level, which sets how much model the design, the implementation and the review get, the runners and whether `auto` is on.
- [experience-video](plugins/annetaan/README.md#experience-video) interviews you about your customer's experience and
  renders a video of under one minute from it.
- [pr-humans](plugins/annetaan/README.md#pr-humans) records on a pull request, open or closed, how people took part
  in it: where it came from, what they decided and what they edited by hand.
- [try-it](plugins/annetaan/README.md#try-it) builds each option of a question about how something looks or feels,
  as a small page or command, so you can try them before you choose.
- [explain-decision](plugins/annetaan/README.md#explain-decision) puts a picture explanation on every open
  `decision` issue, one you name or the oldest or newest few. It names the strongest alternative to what was chosen, so
  you can choose between them.
  `/annetaan:explain-decision add-image` adds the figures that a workflow run had to leave out of a decision.
- [spare-run](plugins/annetaan/README.md#spare-run) waits until your usage windows have room to spare, then starts
  the slash command you gave it.
- [drive](plugins/drive-issues/README.md#drive), of the drive-issues plugin, keeps starting deps, and the skill your
  settings file maps an issue's label to, on the open issues you marked with the label `auto`, in Herdr.app tabs and reads GitHub again at each tick, every 2 minutes, starting runs
  only while your usage windows have room to spare. Each member can run one on their own machine; the drives share two
  issues, one with what each works on and one with the issues that are ready and not started. It hands a run that
  stopped back to you on its issue, and tells you what merged and what waits on you.
- [deps](plugins/drive-issues/README.md#deps), of the same plugin, keeps the blocked-by relationships between those
  issues true to what each one needs merged first, and records the files each one changes. Its dashboard issue lists the
  pairs whose changes are likely to conflict, because both change the same section of a file or one changes it widely,
  and drive does not run those at once. The files that `settled-files` in your
  settings file names are the exception.
- [settings](plugins/drive-issues/README.md#settings), of the same plugin, proposes the file drive and deps read, through a
  pull request: how many runs go at once, which issues to leave out, and which skill runs for which label.
- [start](plugins/remote-launcher/README.md#start), the skill of the remote-launcher plugin, opens Claude Code
  sessions in a Herdr.app space from the Claude app on your phone, and the same sessions show in Herdr.app when you
  are back.

[How the skills fit together](plugins/annetaan/README.md#how-the-skills-fit-together) explains how workflow, plan-issues
and the others relate.

## License

MIT. See [LICENSE](LICENSE).
