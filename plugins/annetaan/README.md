# annetaan

Claude Code skills from Annetaan Inc., packaged as one plugin.

```
/plugin marketplace add annetaan/claude-plugins
/plugin install annetaan@annetaan
```

Install it once. As skills get added, run `claude plugin marketplace update annetaan` and
`claude plugin update annetaan@annetaan` in a shell to keep up, or turn on auto-update for the `annetaan`
marketplace in `/plugin`.

## What it needs

The plugin needs `git`, `gh` 2.99.0 or later, and Bun or Node.js 24 or later. Without either runtime, a script
stops with `annetaan: needs Bun, or Node.js 24 or later`.

The Antigravity CLI `agy` is optional. Each agent that can run on it has a [runner](#the-settings-file), `agy` or `claude`. By
default `workflow`'s design review and `plan-issues`'s planner run on `agy` when it is on `PATH` and signed in, and on
Claude otherwise. The design session of `workflow` runs on Claude by default, and on `agy` when its runner says so.

[explain-decision](#explain-decision) runs on macOS only, and also needs Google Chrome. No other skill
uses it.

## How the skills fit together

### workflow is the core

`workflow` runs one implementation for one request: a design and a plan of tasks, then each task implemented, reviewed and committed, and
at the end a pull request. Everything in this plugin that writes code goes through it. While it runs, its state lives in
the session and in its work report under `work-reports/` on disk. Nothing reaches GitHub until the finish step pushes
and opens a pull request, apart from the run's one issue: the one the request names, or the request filed as a new one,
assigned to you and labelled `doing`, or `driving` when a [drive](../drive-issues/README.md#drive) started the run. It works in a
worktree of its own.

### plan-issues cuts larger work

`plan-issues` is for work that is more than one pull request. It cuts the work into planned issues, each an
issue labelled `planned` and blocked by the issues it waits on. It writes no code. From there a planned issue is carried like
any other: `/annetaan:workflow #<issue>` carries it in one run and one pull request, one commit per task, the merge closes
the issue, and `/annetaan:cleanup` tidies up after the run. In a repository that turned express mode on, `ex-workflow`
or a drive of the [drive-issues](../drive-issues/README.md) plugin runs it without you. A run that a drive started may also call `plan-issues` itself, to cut its
issue into parts that run in parallel.

`cleanup` also tidies up after a `settings` or `.worktreeinclude` proposal.

Which skill to start with:

- A change a reviewer can judge as one pull request: `/annetaan:workflow`, or `/annetaan:ex-workflow` to have it
  merged once its checks pass, in a repository that turned [express mode](#ex-workflow) on.
- Anything that needs several pull requests, usually one initiative from your roadmap file ([Task, planned issue, initiative](#task-planned-issue-initiative)): `/annetaan:plan-issues`,
  then `/annetaan:workflow #<issue>` per planned issue, or `/annetaan:ex-workflow #<issue>`.
- Everything open on GitHub, run without you: `/drive-issues:drive` of the [drive-issues](../drive-issues/README.md)
  plugin, from a session in Herdr.app. It starts the skill its settings file maps the issue to, such as `ex-workflow`, on each issue that nothing blocks, and keeps looking every 2 minutes; the runs of `ex-workflow`
  need [express mode](#ex-workflow) on, and each member can run one
  drive on their own machine.

`try-it` serves the questions of `workflow` and `plan-issues`: when a question is about how something looks or feels,
it builds each option as a small page or command you try before you choose.
`experience-video` stands apart from the other skills. It touches neither GitHub nor your code. `pr-humans` looks back at pull requests that `workflow` opened, or any other, and records on each how people took part.
`explain-decision` reads the `decision` issues that `workflow` files and posts a picture explanation on each, so that
you can go through them quickly.
`spare-run` waits for spare usage and then starts any one of these, such as `explain-decision`.

### Task, planned issue, initiative

Work is split at three levels, from fine to coarse.

| Level | What it is | Where it lives |
| --- | --- | --- |
| task | one implement, review and commit unit | a commit of the run's pull request |
| planned issue | what one `workflow` run carries, in one pull request | an issue labelled `planned` |
| initiative | the input of one `plan-issues` run, which cuts it into one or more planned issues | an entry in the roadmap file, a `## ` section. On GitHub only as the `Roadmap:` line of one of its planned issues |

The design of a `workflow` run splits its request into tasks, each one a reviewer can judge on its own; a request with
nothing to gain from a split is one task. An issue that was not planned is carried the same way.

Stages are an order, not a level: a stage groups the planned issues of one `plan-issues` run
that need nothing from each other.

Keep your initiatives in a roadmap file, and put on GitHub only the planned issues of the initiatives you are working on.

- The file is `roadmap.md` or `ROADMAP.md`, at the root of the repository or under `doc/` or `docs/`, and there is
  exactly one.
- Each initiative is one `## ` section with a unique heading, and the rest is free
  ([format.md](shared/format.md), The roadmap file).
- `plan-issues` reads the file on the default branch of `origin` and checks it with a script. When it is
  not in that shape, `plan-issues` stops, shows each problem with its fix, and says what a rewrite has to keep.
  You fix the file, or ask Claude to, and merge it into the default branch before you run `plan-issues` again.
- When you start an initiative, hand its entry to `/annetaan:plan-issues`, quoted or by its heading.
- You do not edit the roadmap when the initiative is done. The last task of one of its planned issues deletes the entry and
  fixes the names in other entries that the initiative renamed or removed, and that reaches your branch in that
  issue's pull request.
- A repository with no roadmap file, or a request that is no entry of it, is planned the same way, with nothing
  written to a roadmap.

### GitHub holds the state

| What | On GitHub |
| --- | --- |
| a planned issue | an issue, label `planned` ([format.md](shared/format.md)) |
| the initiative's roadmap entry | the `Roadmap:` line on one planned issue |
| your decisions on a planned issue | ticked checkboxes in it; one whose `Decided:` line ends in `(by model)` is a model's |
| an issue waiting on another | blocked-by |
| a person's run took it | `doing` label, assigned to that person |
| a drive runs it | `driving` label, assigned to that member |
| a run's design | the `**[workflow]** Design` comment on the issue |
| a finished run | one pull request that closes the issue |
| a planned issue is merged | the issue, closed as completed |

What a run does before its pull request opens is on the machine that runs it, in its worktree under
`.claude/worktrees/`, where a later session can take it up again. Everything else is on GitHub, so which work is open,
who has it and what it waits on is the same from every session and every machine.

The work report of each run is a record, not state. It stays local. Only its `log.md` reaches GitHub, as the pull
request's body.

```mermaid
flowchart TB
    you(["you"])
    subgraph gh["GitHub"]
        direction LR
        planned["planned issues"] --- other["other issues"]
    end
    plan["plan-issues"]
    deps["deps of drive-issues"]
    wf["workflow, ex-workflow"]
    drive["drive of drive-issues"]
    you -.->|"tick decisions, merge"| gh
    plan -->|"files planned issues"| gh
    deps <-->|"blocked-by"| gh
    gh -->|"one issue"| wf
    wf -->|"one pull request"| gh
    drive -->|"starts"| deps
    drive -->|"starts"| wf
    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class you human
```

## Skills

A skill whose `description` matches a request normally starts without being named. The ones here do not. Each one
writes to your clone, git or GitHub, as its own section says, so each skill here starts only when you name it or invoke its slash form. One request is the exception: asking to resolve the conflicts of a pull request, in any words, starts
`workflow`, because the request itself says what to do
([Conflicts](skills/workflow/README.md#conflicts)).

### workflow

`/annetaan:workflow` ([details](skills/workflow/README.md))

Runs one implementation: a design and a plan of tasks, then each task implemented, reviewed and committed, then a pull request, and an
issue labelled `decision` for each design decision a person should read, with `decisions: pr` in the
[settings file](#the-settings-file) each one written into the pull request body instead, or with `decisions: ask` your approval
of each one before the pull request
([How a run goes](skills/workflow/README.md#how-a-run-goes), [Decisions](skills/workflow/README.md#decisions)). Use it
for a change that fits one pull request, however many tasks it takes, and for a planned issue `plan-issues` filed. It asks for no approval, only what it
cannot go on without. It works in `.claude/worktrees/run-<stamp>`, so your clone may be dirty, and it leaves a work
report that `/annetaan:cleanup` moves into your clone
([The worktree and cleaning up](skills/workflow/README.md#the-worktree-and-cleaning-up)). The design session runs on
`annetaan:workflow-design`, or on `agy` when its [runner](#the-settings-file) is `agy` and `agy` can take its first turn. A later
turn that fails on `agy` stops the run. Once the design is written, one design reviewer reads the issue, then the
design and the code, and the design session answers each finding once, taking it or rejecting it with a reason. The
reviewer runs on `agy` by default, and on `annetaan:workflow-design-reviewer` when its runner is `claude` or `agy`
cannot take the turn. The settled design, with how it answered the review, is posted on the issue as one comment,
rewritten in place when the design changes later, and the start message lists the findings it rejected.

Every run works from one issue. Given one, the run takes it, and stops when the issue is assigned to someone else, or is
labelled `ask` and assigned to nobody. Otherwise it files your request as a new issue, in the repository's language,
without asking. The run labels the issue `doing`, assigns it to you and closes it from the pull request, which is
assigned to you too. In a run that a [drive](../drive-issues/README.md#drive) started, the drive has assigned the issue and labelled it
`driving` before, and the run changes neither. Given a `planned` issue, the run takes it the same way,
and carries it in one run, one commit per task.

A run that stops with no pull request leaves one entry in `IMPOSSIBLE.md` at the root of your clone, kept out of git
through `/IMPOSSIBLE.md` in `.git/info/exclude`: what it tried, why it stopped, what was missing, and the models it ran
on ([What it leaves behind](skills/workflow/README.md#what-it-leaves-behind)). When `/annetaan:settings` researches the level, it
lists the entries that ran on other models than the choice gives.

A run whose session ended goes on in a new one: ask to resume the workflow run, and it reads where the run stands
from its worktree, asks once whether to go on as planned or change the plan, and picks it up there.

What it needs: a clone with an `origin` remote on GitHub, and `gh` 2.99.0 or later, logged in
([What you need](skills/workflow/README.md#what-you-need)).

```
/annetaan:workflow add filter conditions to the search form
```

### ex-workflow

`/annetaan:ex-workflow` ([details](skills/ex-workflow/SKILL.md)) runs `workflow` in express mode, then merges its pull
request into the default branch once every check on it passes, and cleans up as `/annetaan:cleanup` would. Express
mode asks you only a question that cannot be taken back, such as one about data, money or a contract. Every other
question takes its recommended answer, marked `(by model)` in the design, and each one becomes an issue labelled
`decision`, linked from the pull request under `## Decision issues`, so you read them afterwards. With
`decisions: pr` each one is written in full into the pull request body under `## Run decisions` instead. An express run
always starts from the default branch. When the review does not approve within its round cap, the change goes up as
a draft pull request headed `## Not approved`, and nothing merges it. A repository turns express mode on with
`express: true` and `decisions: issue`, the default, or `decisions: pr` in its [settings file](#the-settings-file), which `/annetaan:settings` asks about. Without them, `ex-workflow` stops
before it makes a worktree. When the pull request conflicts with the default branch, also because that branch moved
while the checks ran, `ex-workflow` resolves the conflict as `/annetaan:workflow` does for an open pull request, then
tries the merge again, up to 3 times. After that, or when a resolution pushes nothing, the pull request stays open for
you. `mode=express` in the args of `/annetaan:workflow` runs express mode without the merge. A run that
a [drive](../drive-issues/README.md#drive) started may end with nothing to merge, because it cut its issue into planned issues, or because
those had already done all of it.

What it needs: what `workflow` needs, and push access to the default branch.

```
/annetaan:ex-workflow add filter conditions to the search form
```

### plan-issues

`/annetaan:plan-issues` ([details](skills/plan-issues/SKILL.md)) cuts an initiative, a piece of work that is more than one pull
request, into planned issues, and files each one as an issue labelled `planned` that holds its goal, its design, the
decisions you made and what it leaves alone. One that needs something another one makes is blocked by it, through GitHub's own
blocked-by relationship, and those with no need between them can go in any order. Two of them may still be likely to
conflict: a [drive](../drive-issues/README.md#drive) does not run such a pair at once, and when you start runs by hand, the
`deps-dashboard` issue of [deps](../drive-issues/README.md#deps) lists the pairs.

It starts with a planner session. The planner runs on `agy` when its [runner](#the-settings-file) is `agy`, the default, and on `annetaan:issue-planner` when `agy` cannot take its first turn. A later turn that fails on `agy` stops the run, and before the approval nothing is filed. Its input is usually one initiative from your roadmap file, by heading or quoted. It draws the whole in
broad strokes and cuts it into planned issues, with the dependencies between them. It cuts for three reasons only: a decision only you can make sits between the
parts, the parts carry different risk and one should reach users first, or the parts can run in parallel. So a chain of work that can only go one way stays one planned issue unless a decision or a risk sits in it. Size alone is never a reason, and each issue shows its reason when you approve, where you can still ask for one to be cut smaller. The design is
drawn as if the request had always been required and moves existing code, contracts included, where that gives the
better shape, and what moves is in the design you approve.

You answer the plan-level questions and see the planned issues in stages, with the reason for each wait. Nothing reaches
GitHub before you approve them, except when a run that a drive started cuts its own issue. Every one starts from the default branch and becomes one pull request into it. When
the request is a roadmap entry, one planned issue of the last stage, the one with the lowest number, carries a
`Roadmap:` line naming the file and the entry, and the last task of its run takes the entry out.

Each question only you can answer is a decision, a few options as checkboxes with one recommended, and each option says
what it changes. A decision about how something looks or feels may also say what would be built to try each option, on a
`Try it:` line ([try-it](#try-it)). A decision still open in the issue is asked when its run starts, and one
you ticked on GitHub counts as answered. When a run that a drive started cuts its issue, the planner ticks
the recommended option of each decision that can be taken back, with a `Decided:` line that ends in `(by model)`. What a model settled from the code, the history or an experiment is under
`### Model decisions` in the issue's design. You overturn one with a comment on the issue before its run starts.

`/annetaan:workflow #<issue>` then carries a planned issue. Start it once every issue it waits on is merged, which is when they
are closed as completed. [format.md](shared/format.md) describes the planned issue, and
[between-skills.md](shared/between-skills.md) the labels and the comments the skills share.

```
/annetaan:plan-issues add CSV export to every report screen
/annetaan:workflow #<issue>
/annetaan:cleanup <PR number>
```

```mermaid
flowchart TD
    req(["your request"]) --> plan["plan-issues<br/>planner cuts the work into<br/>planned issues, cut only for a decision,<br/>a risk or parallel work,<br/>with the waits between them"]
    plan --> approve(["you approve the planned issues and their stages"]) --> filed["the planned issues,<br/>labelled planned,<br/>blocked-by between them"]
    filed --> run["workflow, per planned issue<br/>once what it waits on is merged<br/>one commit per task"]
    run --> pr["one pull request"]
    pr --> done(["you merge it,<br/>which closes the issue"]) --> cleanup["cleanup<br/>removes the run's worktree and branch,<br/>brings your branch up to date"]
    done -.->|"an issue that waits on it"| run
    classDef human fill:#fff,stroke:#888,stroke-dasharray: 5 5
    class req,approve,done human
```

### settings

`/annetaan:settings` ([details](skills/settings/SKILL.md)) proposes your repository's settings: the level it runs at, the
runners, whether express mode is on and `decisions` (see **The settings file** under **Agents**).

With a valid settings file, it shows the current settings and asks right away, in one call: keep the level or research a
recommendation, which agents run on `agy`, whether express mode is on, and whether a run files its decisions as issues,
writes them into the pull request body or asks you. It asks once more when you picked both express mode and asking.

Keep the level, and it writes only what you changed and leaves the `evaluated` and `review-by` dates alone, or ends
when nothing changed.

When you ask for a recommendation, or when there is no valid settings file, it researches the level, which takes
minutes. It reads the `Level:` and `Phase:` lines of the pull requests merged since the settings file's `evaluated`
date, which of those pull requests were reverted or fixed on the same lines within 14 days, both also per runner of the
design session, how each standalone run's design answered its design review and which rejected findings a fix pull
request proved right within 14 days, and an evaluator reads the code for how tidy the design is and how hard the problems are. Each
number comes with a note when ten or fewer runs stand behind it, since ten runs is not enough to compare two designs. It shows the proposal with its
reasons and asks which level to use, with the other questions when it has not asked them yet. It also
lists the runs in your clone's `IMPOSSIBLE.md` that stopped on other models than the choice gives, so you can pick some to run again.

It works in a
[worktree of its own](skills/workflow/README.md#the-worktree-and-cleaning-up), writes `.claude/annetaan-settings.md`,
commits it on a new branch, pushes it and opens a pull request into the default branch. It never merges, and never touches your working tree
except for adding your answers to `.worktreeinclude`, which it proposes in a pull request of its own.
`/annetaan:cleanup` removes the worktree and the branch after you merge it.

What it needs: push access to origin, and gh logged in.

```
/annetaan:settings
```

### cleanup

`/annetaan:cleanup` ([details](skills/cleanup/SKILL.md)) cleans up after a workflow run, or a `settings` or `.worktreeinclude` proposal.
It takes a pull request number. Without a number, it lists the `run-*` and `propose-*`
worktrees whose pull request is merged or closed, and those that have none, which is a run that stopped or one still
going in another session. When the only candidate has a merged or closed pull request, it takes that one. Otherwise, with several candidates or one with no pull request, it asks which, because a run with no pull request may still be going and is cleaned up only when you pick it. It shows what it will do and goes on without asking. Then it moves the work
reports into `work-reports/` in your clone, removes the worktree and the review seats beside it, deletes the branch locally and on origin,
fast-forwards your local base after a merge, and deletes the work reports in `work-reports/` beyond the 100 newest, by
the time stamp in their name.

A run's branch with commits origin does not have, or one checked out elsewhere, is kept and named in the report. A
branch kept for its commits also keeps its copy on origin.

It never switches your branch, stashes or resets. When your copy of the base holds an uncommitted file whose content is already what the merge brings, it stages that file so the fast-forward goes through and the file ends clean, and any other uncommitted change still stops the fast-forward. Work that nothing else holds is removed only when you choose to
discard it. That means uncommitted changes, unless the pull request merged and the branch it merged into already holds them, compared change by change, what a submodule in the worktree holds on its own (its uncommitted changes and the commits no remote of the submodule has), commits that are on no other branch on origin, the commits on a detached HEAD that no ref on origin holds, and the branch of a closed
pull request. An open pull request is never touched.

What it needs: beyond [What it needs](#what-it-needs), git 2.43 or later to tell that the merged branch already holds a
change to a file it also changed elsewhere. With an older git the skill asks about that change as about any other.

```
/annetaan:cleanup 57
```

### experience-video

`/annetaan:experience-video` ([details](skills/experience-video/SKILL.md))

Makes a video of under one minute about what your service is like to use. It follows one customer through a bad
evening, the first meeting with the service, the moment they say "wow", and the better evening after. The idea is
"sell the experience, not the product", from Carmine Gallo's *The Presentation Secrets of Steve Jobs*. You need no
pictures, no footage and no music to start.

It runs in four steps and asks you twice.

1. **Interview.** A few rounds of numbered questions, each with a recommended answer. They end in a Brief and a list
   of scenes. You approve both.
2. **Story.** The skill writes `story.md`, which holds the Brief and one section per scene. A producer agent adds
   the cuts, the fragments and the music.
3. **Preview.** The producer renders a half-size preview, looks at the key frames of every scene, and fixes
   overflowing text and weak timing. You watch the preview and approve a full render, or ask for changes.
4. **Full render.** `out.mp4` lands next to `story.md`.

`story.md` is the whole video, as text. Edit it, or ask for a change in words. Only the cuts that changed are
rendered again. A picture or a clip you have not supplied shows as a placeholder card with its prompt and the path
to drop a file at. The next render uses the file.

The music is your own track, when you give a file and its BPM, or a track the producer synthesizes from a script
and lands its peak on the peak of the story.

```
/annetaan:experience-video
```

Give the path of an existing `story.md` after it, and the skill skips the interview and starts from rendering.

What it needs: node 20 or later, `ffmpeg` and `ffprobe` on the PATH, and the network on the first run, for the
packages and a headless browser. Narration uses the macOS `say` command and works on macOS only. It is tested on
macOS.

The formats are in [`story-format.md`](skills/experience-video/story-format.md),
[`scenes.md`](skills/experience-video/scenes.md) and [`music.md`](skills/experience-video/music.md).

### pr-humans

`/annetaan:pr-humans` ([details](skills/pr-humans/SKILL.md)) records how people took part in a pull request, open,
merged or closed, as one comment on it. The comment has three parts: where the work came from, what a person decided
(boxes a person ticked in a planned issue's Decisions, a design approved, a question answered) and what a person edited or
reviewed by hand. Each line says whether it is confirmed or inferred and from what, and a part with nothing to go on
says it does not know.

It reads the pull request and the issues it works on from GitHub, with the edit history of their bodies, the Claude
Code conversation logs on your machine that opened it or name it, and workflow's work reports. Claude acts through your
GitHub account, so a login alone counts for nothing: a box-only edit of an issue, a commit without a
`Co-Authored-By: Claude` trailer, or a turn in a conversation log does. The comment summarises and never quotes, and
holds no local path, session id or mention.

Without a number it records the pull request of the current session or branch. It also takes several numbers, a
range, a GitHub search, or every pull request not yet recorded, and asks once when
there are two or more. Run again, it rewrites its own comment and keeps the lines whose conversation log or work
report has since gone. A pull request that another account has recorded is left out.

What it needs: gh logged in, with access to comment on the pull requests.

```
/annetaan:pr-humans
/annetaan:pr-humans #60-#73
/annetaan:pr-humans every PR that is not recorded yet
```

### try-it

`/annetaan:try-it` ([details](skills/try-it/SKILL.md)) lets you try the options of a question about how something
looks or feels before you choose one. One builder agent per option builds the smallest thing that shows it, such as
an HTML page with the draft screen that opens from a file, or a command to run, and the skill lists where each one
is.

A question that can be tried carries a `Try it:` line, which says what would be built for each option. When a
`workflow` run or `plan-issues` asks you such a question, it adds the option `Try it before deciding`, and your pick after
trying is the answer. For an open decision of a planned issue, run it yourself with the issue and the
decision, as in `/annetaan:try-it 42 D1` for D1 of issue #42, try the options, and tick the box there. It writes nothing to GitHub, and nothing it builds is committed:
it stays in the run's work report, or in a temporary directory.

```
/annetaan:try-it 42 D1
```

### explain-decision

`/annetaan:explain-decision [all | #<n> | limit=<n> [old|latest]]` ([details](skills/explain-decision/SKILL.md)) puts
a picture explanation on open issues labelled `decision`, so you can tell on your phone which ones to close. Each
comment starts with `Safe to close` or `Please look` and the reason in one sentence, with the picture below it. It never
closes an issue.

The picture is written for somebody who did not follow the change. It shows the conclusion, the architecture with the
part in question marked, where the decision sits in development, the use cases it touches, what to know first, the
options compared, and what happens if it stays or is overturned. A drawing leads every part after the conclusion, and
the text under it says what to notice. The reason and the picture are a model's reading of the committed files of
origin's default branch, the decision issue, the pull request the decision was made in and the issues of this
repository which that pull request closes. No comment is part of that material.

The last line of a comment says what wrote it, such as `annetaan 0.178.0 / explain-decision 2`: the version of the
plugin, and the version of the explanations, which goes up when what they hold changes. An issue waits until it holds
an explanation of the present version or a higher one, whoever posted it. So after an update that raised it, the next
run replaces the explanations of the issues still open: it posts the new one, and once GitHub shows it, deletes your
older ones on that issue. A comment another member posted stays, and so does every comment on a closed issue.

What it takes:

| Call | Issues |
| --- | --- |
| nothing, or `all` | every open `decision` issue that waits, oldest first |
| `#<n>` | issue `<n>`, open and labelled `decision`, even when it does not wait, to redo one |
| `limit=<n>`, or `limit=<n> old` | the oldest `<n>` that wait |
| `limit=<n> latest` | the newest `<n>` that wait, newest first |

It explains one issue after another until the selection takes no more, and an issue that failed counts toward
`limit=<n>`. It decides nothing about when to use your usage. To run it on what your usage windows have left over, start it with [spare-run](#spare-run).

A Mac that sleeps stops the work, so the skill asks you at the start to run `sudo pmset -c sleep 0` in your own
terminal and to keep the lid open, the power connected and the session open. At the end it asks you to put the value
back. You can stop it at any time: what was posted stays, and a new run goes on with the rest.

What it needs: macOS, Google Chrome, gh logged in, with access to comment on the issues.

```
/annetaan:explain-decision limit=5 latest
```

### spare-run

`/annetaan:spare-run [<n>%] <command>` ([details](skills/spare-run/SKILL.md)) runs one slash command on spare usage.
It checks the 5-hour and 7-day usage windows at most once an hour, and when each is under its line, it starts the
command in the same session, with exactly the arguments you gave it. Each line runs straight from right after one reset
to just before the next. `<n>`, 10 by default, is the percent of the 7-day window kept for you and does not move the
5-hour line, which always keeps 20%. At `<n>` 50 or more the 7-day line is flat at 100% less `<n>`:

| Window | Usage stays under | By the time left until the reset |
| --- | --- | --- |
| 5-hour | a line from 20% to 80% | 20% at 5 hours, 44% at 3 hours, 68% at 1 hour, 80% just before |
| 7-day | a line from 50% to 100% − `<n>` | at `<n>` 10: 50% at 7 days, 72% at 3 days, 84% at 1 day, 90% just before |

On a plan with no 5-hour limit the 7-day window alone decides. Nothing spreads the use within a day then: right after
the weekly reset, work can go on up to 50% of the week, and only `<n>`% is left for you.

It starts the command once and leaves the rest to it. Once started, the command runs to its end and spare-run does not
watch it, so a long one, such as explain-decision with many issues, can use more than the room spare-run waited for.
Stop it when you want, or keep one start small, such as explain-decision with `limit=<n>`.

```
/annetaan:spare-run 20% /annetaan:explain-decision limit=5
```

## The drive moved to drive-issues

`/annetaan:ex-drive` and `/annetaan:ex-deps` are now `/drive-issues:drive` and `/drive-issues:deps`, in a plugin of
their own, [drive-issues](../drive-issues/README.md). The keys `drive-runs`, `exclude-labels` and `merge-resolver-files`, and
the list `skills`, moved with them from `.claude/annetaan-settings.md` to `.claude/drive-issues-settings.md`.
End the drive before you update this plugin, and follow
[Coming from `/annetaan:ex-drive`](../drive-issues/README.md#coming-from-annetaanex-drive).

## Agents

These are the sub-agents the skills spawn. Anything under `agents/` becomes callable as `annetaan:<name>`.
The frontmatter holds the model and the effort. For the five agents in the table of **The settings file** below, those are the values at the
default level, `standard`, `workflow-reviewer`'s those of seat a, and `workflow` and `plan-issues` pass the values of the
repository's level with each call. Every other agent runs as its frontmatter says. When a Fable agent cannot start, the skill spawns it again on
opus at the same effort. At `standard` the review has one seat; at `high` it has two, on different models. A seat that returns no report is a
dropout: the round goes on with the seats that reported.
Three agents can run on `agy` when their runner is `agy` (see [The settings file](#the-settings-file)): `annetaan:workflow-design`, in
`workflow`, `annetaan:workflow-design-reviewer`, in its standalone design review, and `annetaan:issue-planner`, in
`plan-issues`. `agy` then uses the model of its own settings, not the level's.

| Agent | Model | Effort | Role |
| --- | --- | --- | --- |
| `annetaan:workflow-design` | opus | medium | design. writes the design, its acceptance criteria and the files and parts it plans to touch into the run's work directory, with the plan of tasks and the detail of each task in turn, and tries a doubtful point in a throwaway experiment. |
| `annetaan:workflow-design-reviewer` | opus | medium | design review of a standalone run. reads the issue before the design, then the design and the code, and returns what the design misreads and which of its premises about the code a command shows false. writes no file |
| `annetaan:workflow-worker` | opus | medium | implementation, one session for the whole run, through each task of the plan in turn. picks the files and steps of each task, shows each acceptance criterion by running it and writes the evidence file |
| `annetaan:workflow-reviewer` | opus | high | review, one session per seat the level runs, for the whole run: each task, a merge, and for seat a the decisions at the finish. tries to break the change and proves each finding by a run of a probe it wrote |
| `annetaan:issue-planner` | opus | medium | planning for `plan-issues`. the planned issues, their designs and the waits between them. tries a doubtful point in a throwaway experiment |
| `annetaan:experience-video-producer` | fable | medium | production for `experience-video`. fills in the cuts, fragments and music of a story, renders it, and checks its frames |
| `annetaan:pr-humans-writer` | sonnet | medium | one comment for `pr-humans`. reads only the gathered files. drafts how people took part in one pull request |
| `annetaan:try-it-builder` | opus | medium | one option for `try-it`. builds the smallest page or command that shows it, and changes nothing in the repository |
| `annetaan:settings-evaluator` | opus | high | evaluation for `settings`. reads the code and the review counts and proposes a level |

`annetaan:workflow-design` and `annetaan:issue-planner` can write files, and their roles confine that to a scratch directory, and for `annetaan:workflow-design` also to the run's files in the work directory. The reviewers write only their probes and their seat file, and run code only through `flow.sh`.

`try-it` runs one `annetaan:try-it-builder` per option, and its
role confines the files it writes to that option's directory.

`cleanup` has no agents of its own.

The agent definitions are thin. The substance of each role lives in the skill's `roles/*.md`, and an agent reads
that path out of the prompt the main session hands it.

### The settings file

`.claude/annetaan-settings.md` holds a repository's settings. Every key of it is read from the default branch of `origin` only, so a change in
your working tree or on another branch does not count yet. The one exception is `merge-resolver`, which a merge reads from
the worktree as the merge left it.
`level` says how much model the design, the planning, the implementation and the review
get. With no file, the level is `standard`. A file whose level is not `standard` or `high` is ignored with a warning, and the run goes on at `standard`. `level=<level>`, `standard` or `high`, in the args of `workflow`
sets it for one run. A file past its `review-by` date still counts, with a warning.
The file may also carry a `runners:` block, one indented `<role>: agy` or `<role>: claude` line for each of
`workflow-design`, `workflow-design-reviewer` and `issue-planner`. `agy` runs that agent on the
Antigravity CLI `agy` when `agy` can take the run, and on the Claude agent of the level otherwise. `claude` never uses
`agy`. A role the block leaves out, or every role when there is no file, gets its default: `claude` for
`workflow-design` and `agy` for the other two. A file with a top-level `runner:` line, one of these
roles named twice or a value other than `agy` or `claude` for one of them is ignored with a warning, as a bad level is,
and the run goes on at `standard` with the default runners. A line for any other role is skipped alone, with a warning
that names the roles you can use, and the rest of the file counts. `level=<level>` does not change the runners, and
`/annetaan:settings` sets them.
The file may also carry `express: true`, which lets [ex-workflow](#ex-workflow),
the runs a [drive](../drive-issues/README.md#drive) starts with it and `mode=express` run, or
`express: false`, the same as no line. Any other value is ignored with a warning, as a bad level is.
It may also carry `decisions: issue`, `decisions: pr` or `decisions: ask`, how a run settles the decisions it makes on
its own. `issue`, the same as no line, files each one as an issue labelled `decision`. `pr` works as `issue` does, but files no issue: it writes each one in full into the pull
request body under `## Run decisions`. `ask` asks you instead: a workflow run asks each fork in technology, infrastructure, database or delivery
at its design and each such decision the change makes that the design does not settle during review, before the pull
request. Express mode needs `decisions: issue` or
`decisions: pr`: with `express: true` and `decisions: ask`, express mode does not run. Any other value is ignored with a warning.
It may also carry `merge-resolver`, which a merge of the base runs (see
[the workflow README](skills/workflow/README.md)), and `/annetaan:settings` keeps every key it does not set.

```yaml
---
level: standard
runners:
  workflow-design: claude
  workflow-design-reviewer: agy
  issue-planner: agy
express: false
decisions: issue
evaluated: 2026-11-23
review-by: 2027-02-21
---
```

Each workflow run ends its pull request body with a `Level:` line: the level it ran at, its source, the runner of its
design session, and how many review rounds and findings it had, after one `Phase:` line per phase with its start and end.
When `/annetaan:settings` researches the level, it proposes one from those lines and the code.
`settings.sh history <dir> [--since <YYYY-MM-DD>]`, run from the plugin's `scripts/`, prints what it reads in one JSON
object: the `Level:` lines grouped by level and source, the revert and 14-day fix rates per design runner in
`designRunners`, and per run the taken and rejected answers in the `## Design review` section of its issue's
`**[workflow]** Design` comment, with the rejected ones a fix pull request changed a path of within 14 days as
`missed`, the time per phase, the revert rate and the rate of fix pull
requests that change the same lines within 14 days, each with a sample-size note at ten or fewer,
and `impossible`: the entries of the clone's `IMPOSSIBLE.md`, the runs that stopped with no pull request, each with
the `Model:` it ran on, beside the `Model:` each level gives under `agy` and under `claude` now.
Without `--since` it starts at the settings file's `evaluated` date.

| Agent | standard | high |
| --- | --- | --- |
| `workflow-design` | opus / medium | fable / medium |
| `workflow-design-reviewer` | opus / medium | fable / medium |
| `issue-planner` | opus / medium | fable / medium |
| `workflow-worker` | opus / medium | opus / high |
| seat `a` | opus / high | opus / high |
| seat `b` | - | fable / medium |

`workflow-reviewer` runs each review seat on that seat's values. `-` means the level does not run that agent or seat.

## Credits

Several of the judgement rules in [`shared/judgement.md`](shared/judgement.md) were learned from
pstack in [cursor/plugins](https://github.com/cursor/plugins) (MIT): ask a person only what a person knows, show work
by running it, fix the cause and not the symptom, remove before adding, question what two failed fixes share, turn a
repeated lesson into a check, design a requirement as if it was always there, and keep the reader's load low. Two more shape the review: a panel of seats that
run their probes in worktrees of their own, and a finding that counts only when a command proves it. Three more
shape how work is split, in `Where to split` and `No transitional code`: finish work that
is coupled in code as one task with one owner, however large; move the callers and delete the old path in the same
task, with no compatibility layer kept between tasks; and cut work into parts only where a reviewer can judge each
on its own. They are written here in our own words, and nothing of pstack is
loaded at run time.

## Adding a skill

Create `skills/<name>/SKILL.md`. Everything under `skills/` is picked up on its own.

Users get a change only through a new `version` in the plugin's `plugin.json`, and without one they keep the cached
copy, so every change under `plugins/<name>/` needs one in `plugins/<name>/.claude-plugin/plugin.json`.
`bash tests/plugin-version.sh` checks every plugin and fails until each changed plugin's version is above the default
branch's, and `bash tests/plugin-version.sh --bump`, run from the repository root, writes every version that needs
it. A plugin new on the branch passes with the version it was created with. Nobody edits a version by hand.

`bash tests/run.sh` installs the dev dependencies when `node_modules` lacks them, then runs the type check, oxlint,
oxfmt and the tests in parallel. With no argument it runs the `ci` and `full` tiers, plus the race tests
(`race-*.test.ts`) when the branch changes the lock, clock, fetch or worktree scripts, and the model check and the
replay, each when the branch changes what it reads. `bash tests/run.sh ci` runs the quick tier, plus the model check
under the same condition. `bash tests/run.sh pr` runs what `ci` runs, plus the replay under its condition.
`bash tests/run.sh full` runs what no argument runs but never the model check or the replay, and `bash tests/run.sh all`
runs every test but those two. Every `tests/*.test.ts` and check script needs an entry in `tests/tiers.ts`, or the run
fails and names it. `pnpm exec oxfmt` formats the `.ts` files. The tests run through
`plugins/annetaan/scripts/ts.sh --test`, which gives each test 600 s under Bun (`bun test --timeout 600000`). A test
file sets no timeout of its own.

The model check, `bash tests/model-check.sh`, searches the Quint models (`*.qnt`), and the replay,
`bash tests/ex-drive-replay.sh`, compares the traces of one with the code. The README of the `drive-issues` plugin says
what each reads ([The model and the replay](../drive-issues/README.md#the-model-and-the-replay)). The first search
downloads Quint's evaluator into `~/.quint`.

Test a decision as a pure function. A test that runs the whole script is for the calls it makes and their order, for what
it writes, and for a call that fails. Getting it wrong: a new rule for which issue goes first gets another round in
`tests/ex-drive.test.ts`. It belongs in `tests/ex-drive-pick.test.ts`. The fake commands of a script test go through
`tests/fake-commands.ts`, which answers them in the process that calls them.

On each pull request, CI runs `bash tests/run.sh pr` under Node.js, `bash tests/run.sh full` on Linux under Bun, and the
`old-node` check. On each push to `main`, it runs `bash tests/run.sh all` on Linux and macOS under Node.js and Bun. A
pull request that changes `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `ts.sh`, the
workflows or the test runner also runs `bash tests/run.sh full` on Linux under Node.js. Only the `ci` job can select the
model check and the replay. It fetches Quint's evaluator before the tests with the workflow run's token, because
Quint's own download sends none.

mise is optional, and neither the plugin nor `tests/run.sh` calls it. With mise, `mise install` at the repository root
installs lefthook and the Node.js that `mise.toml` pins, the version CI's jobs set up, which `tests/mise-node.test.ts`
checks. `node` then runs that version in the repository and in every worktree under it. Without mise, install lefthook
another way. `lefthook install`, run once per clone, sets the git hooks for every worktree of the clone: pre-commit
runs `bash tests/run.sh ci`, and pre-push runs `bash tests/run.sh` and skips a push that only deletes branches. With
`bun` on the `PATH`, `ts.sh` runs the tests under Bun, locally and in the hooks. pnpm takes its version from
`packageManager` in `package.json`. For mise to provide it as well, set `idiomatic_version_file_enable_tools = ["pnpm"]`
under `[settings]` in your global mise config.

The slash form is `/annetaan:<directory name>`. The plugin name is prefixed for you, so a directory never needs an
`annetaan-` in front of it.

Agent names share one namespace across every skill in the plugin. Prefix an agent with the skill that owns it
(`workflow-design`, `workflow-worker`) and the second skill will not have to rename anything.

### Pointing at a bundled file

Never write an absolute path like `~/.claude/skills/...` when a skill reads a script or a document it ships with.
Installed as a plugin, the real location is under `~/.claude/plugins/cache/annetaan/annetaan/<version>/...`.

Write `${CLAUDE_SKILL_DIR}` instead. Claude Code replaces it in the body of a SKILL.md with the absolute path of
the skill's directory. Each skill here gives that path a short name near the top (`workflow` calls it `$FLOW`) and
uses the name from there on.

The replacement happens only in SKILL.md. A file the skill hands to a sub-agent, such as `workflow/roles/*.md`, is
read as plain text. It has to work the path out from where it was read, or take it from the prompt.

A file the main session reads on the skill's behalf, such as `workflow/standalone.md`, has
no replacement either. Its SKILL.md names it with its full path, and the file uses the short name SKILL.md
gives. A file that uses that name says so in one line at its top.

A skill that reads another skill's file goes through its own directory, as `settings` reads
`$SETTINGS/../workflow/worktree.md`.

The documents several skills read sit in `plugins/annetaan/shared/`. A SKILL.md that names one declares `<plugin>`
in its Paths section as `$<NAME>/../..`, beside `<skills>` when it also names another skill's file, writes it as the
real absolute path, and names the file `<plugin>/shared/<file>` with the `..` collapsed. A role file, or a file the
main session reads, takes the path from its prompt or from the name its SKILL.md declares, and writes
`shared/<file>` when it only labels it. `tests/references.test.ts` resolves `<plugin>/` and `shared/` and checks
that the target exists.

An entry more than one skill runs sits in `plugins/annetaan/scripts/`, with its modules in `scripts/pure/`, and a
skill names it `<plugin>/scripts/<entry>`, as `<plugin>/scripts/planned-issue.sh`. An entry one skill runs stays in that
skill's `scripts/`.
