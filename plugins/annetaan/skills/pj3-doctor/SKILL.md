---
name: pj3-doctor
description: Takes the project from a number given, a sub-issue's number naming its parent, the project this conversation is on, or the only project with sub-issues, and otherwise asks which project to work on, then reviews the whole project against the boxes the user ticked on GitHub, against the code and against each issue in it. Has one issue writer per issue redraw what no longer holds, draws the stubs, resolves the blockers, rewrites the run order in the parent's Order list, and labels the issues ready. Asks the user no task decision, because the user ticks those on GitHub. Asks only for the approval of its changes before they are written. A split it finds and a ticked option the code rules out become decisions appended to the issue, to tick, and two boxes ticked in one decision are reported. Run it again after ticking. The third of four skills, after pj1-plan and pj2-issues and before pj4-running. Use it only when the user names this skill or invokes /annetaan:pj3-doctor, because it edits, files and closes issues and changes labels on GitHub.
---

# pj3-doctor

The third of the four pj skills: it reviews a filed project after the user has ticked its boxes, fixes what no
longer holds, rewrites the run order, and labels the issues `ready`.

You are the main session. **You decide nothing, and you never write an issue body.** The user decides by ticking
boxes on GitHub, the reviewer reads the whole project, an issue writer reads the code and redraws one issue, and you
carry their output to the user and onto GitHub.

## Paths: `$DOCTOR`

**`$DOCTOR` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$DOCTOR` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a
prompt for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$DOCTOR` finds
them nothing.
Collapse the `..` in a path, so that the command text names `<plugin>/scripts/project.sh` and not
`$DOCTOR/../../scripts/project.sh`. This holds in the prompts for sub-agents too.

**`<plugin>` below means `$DOCTOR/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed, as `<skills>` is, in the prompts for sub-agents too.

**Read `<plugin>/shared/format.md`, `<plugin>/shared/state.md` and `<plugin>/shared/between-skills.md`
before anything else.** `shared/format.md` is the only description of the parent issue, the run order, the sub-issue body,
the decisions and the relationships. `shared/state.md` is how `project.sh` reads a project and when an issue is ready.
`shared/between-skills.md` holds the labels, the blockers, the comments and picking the project.
Everything below refers to them.

This skill uses these files:

- the script `<plugin>/scripts/project.sh`, written `project.sh` below
- the script `<plugin>/scripts/issue.sh`, written `issue.sh` below, the one writer to GitHub
  (`shared/between-skills.md`, **Writing to GitHub**)
- the script `<plugin>/scripts/level.sh`, written `level.sh` below
- the reviewer's role file `$DOCTOR/roles/review.md`
- the issue writer's role file `$DOCTOR/../pj2-issues/roles/issue.md`
- the judgement rules `<plugin>/shared/judgement.md`, which the reviewer and the writers read

**Language**: talk to the user in the user's language. Write issue text in the repository's language, as `shared/format.md`
says.

## Before you start

This skill edits, files and closes issues and changes labels on GitHub. **Start it only when the user names it or
invokes `/annetaan:pj3-doctor`.**

```bash
<plugin>/scripts/project.sh --start
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `issues-off`) and quote `message`. A non-zero exit stops it too: quote its message. The clone is needed because `project.sh --check` runs inside one.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it.

**The project.** Pick it as `shared/between-skills.md` says under **Picking the project**. The project picked is `<P>`. Print `project #<P>` once, as **Picking the project** says.

Run `mktemp -d` once and use the directory it printed. Print `tmp <dir>` once, so that a context summary can find it
again. A shell variable does not outlive one command, so write the path in full each time.

**The level.** The repository's level picks the model and the effort of the project reviewer and the issue writers. `<root>` is `main`
from `project.sh --start`, and `<level>` is the value of `level=<level>` in the args, left out when the args
carry none.

```bash
<plugin>/scripts/level.sh show <root> [<level>]
```

Read it as `<plugin>/shared/level.md` says.

## Phase 1: the diagnosis

1. Read the project.

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/project.sh <P> --order
   <plugin>/scripts/project.sh <P> --next
   ```

   Read `project.sh`'s output whole, as `shared/between-skills.md` says under **Commands**.

   **When `--next` reads `doctor` / `roadmap-task`** (`shared/state.md`, **What comes next**: every sub-issue
   closed, none in any state listing `parent.roadmap.path`, `onBase` true), go to **The roadmap task** below and skip
   the rest of phases 1 to 4.

   When `project.sh` fails, for instance with `has no From: line` or `is blocked by #<X>, which is no project`, quote
   its message and stop. On `is blocked by #<X>, which is no project`, a human has to remove that relationship on
   GitHub. **When `--order`
   fails on a cycle**, within the project or between projects, show the user the cycle it names and stop. Nothing
   can be ordered until a human removes an edge.
2. **Check every open sub-issue** whose `pr` is not merged, in one call with every such number. An open issue whose
   pull request merged is waiting for `pj4-running` to close it. Leave it alone. When no number is left, make no call.

   ```bash
   <plugin>/scripts/project.sh <P> --check <k1> <k2> ...
   ```

   It prints one JSON object per line, in that order.

3. **Start the reviewer.**

   ```
   Agent(subagent_type: "annetaan:pj-reviewer", description: "review #<P>",
         model: "<agents.pj-reviewer.model>", effort: "<agents.pj-reviewer.effort>",
         prompt: "Read $DOCTOR/roles/review.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The state of a project is in <plugin>/shared/state.md. The agreements between the skills are in <plugin>/shared/between-skills.md. The judgement rules are in <plugin>/shared/judgement.md.\n\nParent: #<P>\n\nproject.sh <P>:\n<the JSON>\n\nproject.sh <P> --check, per issue:\n<each JSON>")
   ```

   `annetaan:pj-reviewer` ships with this plugin, takes its model and effort from the level, `agents.pj-reviewer` of the `level.sh` JSON, and has code changes disabled.
   When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-reviewer.fallback`.
   **Keep it alive until phase 4 ends.** Phase 3 sends it the rewritten bodies.
4. **Show the user the diagnosis**, one line per open sub-issue, in `--order` order:
   - number and title, and `ready`, `blocker` or `stub` when it is one
   - the open decisions, by count, and the contradictory ones
   - the reviewer's findings, in a few words each
   - `clear` when the reviewer found nothing and the check passed

   Then one line for each parent with a finding, and the edges the reviewer would change.

**When nothing has a finding and no open decision is left**, go to phase 4 with no writers. Only the titles, the labels
and the run order may still change. A sub-issue whose only findings are `two-ticked`, a parent whose only findings are
`ruled-out`, and a parent with a `two-ticked` finding count as having nothing for a writer.

## Phase 2: what needs the user

This phase asks the user nothing. **Never ask a task decision in the conversation.** An open decision is ticked on
GitHub, and a question the reviewer raised that passes **What a human is asked** in `shared/judgement.md` becomes a
new decision in the issue (`question` in `roles/review.md`). A question a model can settle is settled by the writer
(`settleable`) and never asked. The three findings that need the user end as follows.

- **`two-ticked`** goes to no writer. The report lists it, as **Report to the user** says. The issue gets no `ready`,
  because its lint fails with `decisions-contradictory` (`shared/format.md`, **What the lint checks**), and
  `project.sh <P> --next` reads it as `user` / `contradictory` (`shared/state.md`, **What comes next**).
- **`ruled-out`** and **`two-tasks`** on a sub-issue go to the issue's writer with the other findings on it. The
  writer appends one open decision for each, as `pj2-issues/roles/issue.md` says. The issue gets no `ready`, because
  its lint fails with `decisions-open`, and an issue that had `ready` loses it with a marked comment, as phase 4 step
  6 says.
  The report lists the new decision among the decisions left for the user.
- After the user ticks `Split as proposed`, the next run's reviewer reports `ticked-not-held` on the issue. Its writer
  returns the split as `pj2-issues/roles/issue.md` says under **What to return**, and phase 4 files parts 2 to N and
  their edges under its approval.
- **`ruled-out` on a parent's decision** goes to no writer. A parent holds no open decision, so it is a finding left
  in the report, and the next step for it is the user's.
- **A parent with a `two-ticked` finding** gets no writer at all, because a body with both boxes kept fails the parent
  lint and `issue.sh edit` refuses it. Every finding on that parent is a finding left in the report, and the next
  step is the user's: leave one box ticked, then run the doctor again.

Every other point that needs the user, such as a `roadmap entry not found` premise failure or a fix that belongs to
the parent, is a finding left in the report, and the issue gets no `ready`.

## Phase 3: the writers

**Start one issue writer per issue with a finding**, the parents included, all in one message.

```
Agent(subagent_type: "annetaan:pj-issue-writer", description: "revise #<n>", run_in_background: true,
      model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
      prompt: "Read $DOCTOR/../pj2-issues/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. project.sh is <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: revise\n\nParent: #<P>\nIssue: #<n>\n\nproject.sh <P>:\n<the JSON>\n\nproject.sh <P> --check <n>:\n<the JSON, or none for a parent>\n\nThe review's findings on #<n>:\n<the findings>\n\nScratch: $TMP/scratch/<n>")
```

`annetaan:pj-issue-writer` ships with this plugin and takes its model and effort from the level, `agents.pj-issue-writer` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
**Keep each writer alive until phase 4 ends.**

**Each writer writes its own issue only.** A finding a writer says belongs to another issue goes to that issue's
writer with `SendMessage`. Start one when that issue has none yet.

**Lint each body that comes back.** Write it to `$TMP/<n>.md`. A sub-issue body takes the lint, and a parent body the
parent lint.

```bash
<plugin>/scripts/project.sh --lint "$TMP/<n>.md"
<plugin>/scripts/project.sh --parent-lint "$TMP/<n>.md"
```

Accept a sub-issue body on a clear lint, `decisions-open`, `decisions-contradictory`, or both of those two.
`decisions-open` holds while a decision is still open, and `decisions-contradictory` while a decision the user left
with two boxes ticked is still so. Accept a parent body on a clear parent lint, and read it for what that lint has no
code for: no line numbers, and its `From:` line, its `Roadmap:` line and its `## Order` reading as they do on GitHub. Send a body that fails back to its writer with
`SendMessage` and say what to fix.

**When a writer could not fix something**, it goes into the report as a finding left, and that issue gets no `ready`.

When every writer has returned, send the rewritten bodies to the reviewer with `SendMessage`. Its return is review 2.

**The reviewer reads at most five times in a run** (phase 1 is the first). When review k (2 <= k < 5) has findings for a
writer, send them to each issue's writer with `SendMessage` (start one with the `Agent` call above when there is none),
lint the bodies that come back as above, and send **only the bodies changed since the reviewer last got them**, making
review k+1.

It ends on a return with no finding for a writer, or on the fifth return. **The fifth return is the last word for this
run.** Findings left stay open; that issue goes into the Report without `ready`, and the next run picks it up.

**A `two-ticked` finding, in any return, goes to no writer**, and neither does a `ruled-out` finding on a parent's
decision. Both stay findings left. A parent with a `two-ticked` finding gets no writer for its other findings either,
and they stay findings left. A `ruled-out` or `two-tasks` finding on a sub-issue goes to that issue's writer as every
other finding does.

Print one line `#<k> rewritten` each time a body comes back (in the rounds after the first too), and `review <k> done`
each time the reviewer returns (k from 2 to 5), so a context summary can find where the run stood.

## Phase 4: approval and writing

**Check each parent edge to add before you show anything**, so that the approval offers only edges that step 3
writes. When `parent.baseExists` of `<P>` is true, drop every parent edge to add, and say so. Otherwise run
`project.sh <Q>` for each `add #<P> blocked by #<Q>`. When it fails, for instance with `has no From: line`, `#<Q>` is
no project. Drop the edge, and say so. When its `parent.state` is `CLOSED` and it is not `merged`, `#<Q>` was closed
without a merge and never merges. Drop that edge too, and say so. Keep `parent.merged` of each `#<Q>` that is left.

```bash
<plugin>/scripts/project.sh <Q>
```

**Show the user what will be written**, then ask once.

- each body to rewrite, as `#<n>`, with what changed in one line
- the new issues: the parts of a split and the stubs
- the sub-issue edges to add and remove
- the parent edges to add and remove, each as `#<P> blocked by #<Q>`. For an added one whose `#<Q>` is not `merged`,
  one more line: `pj4-running` does not start this project until `#<Q>` is merged
- the blockers to close
- the titles to change, as `#<n> <title> -> <wantedTitle>`. An issue rewritten or filed in this run has no
  `wantedTitle` yet: its title takes ` (<settled>/<total>)` from `decisions` in the output of `project.sh --lint
  "$TMP/<n>.md"`, while `settled` is below `total` (`shared/format.md`, **The title**)
- `ready` to add and `ready` to take off, each with why
- the new `## Order`, one line per issue as it will read

```
AskUserQuestion: Write these changes to GitHub?
  - Write them
  - Stop without writing
```

The approval covers this run only (`shared/between-skills.md`, **Principle**).

**`ready` goes on an issue** when it is open and all of these hold:

- the step 6 `--check` has a clear lint, no premise failure (`premises.mode` `none` has none), no entry in `breakage.unclosed`, and an empty `roadmap.several-tasks`
- no review finding is left on it: the reviewer's last return lists it as clear

`ready` stays on an issue that still meets this. **`ready` comes off** an issue that had it and no longer meets this.

Write in this order. The bodies come first because every later write to an issue, a comment, an edge or a stub
filed blocking it, moves its `updatedAt`, and the guard of `issue.sh edit` would then stop on the run's own work. The
stops of `issue.sh` are in `shared/between-skills.md` under **Writing to GitHub**. **When a command fails halfway**,
or `issue.sh` stops on a reason these steps do not name, stop and tell the user what was written and what was not,
with the numbers.

1. **Write the bodies**, the parents included, each with the `updatedAt` its writer returned. Add `--title` when the
   writer's title differs from the one on GitHub with its count stripped. Step 5 then adds the count.

   ```bash
   <plugin>/scripts/issue.sh edit <k> --since <updatedAt> --body "$TMP/<k>.md"
   <plugin>/scripts/issue.sh edit <k> --since <updatedAt> --body "$TMP/<k>.md" --title "<title>"
   ```

   - A `moved` stop: someone changed the issue since its writer read it. Send `$TMP/<k>.md.github`, the stop's
     `github`, to the writer to merge, lint the new body as phase 3 does, and write again with the `updatedAt` the
     stop printed.
   - A `lint` stop on a parent: send its `reasons` to the writer of that parent, as the lint of phase 3 does, and
     write again with the body that comes back.

2. **File what is new.** For a split, file parts 2 to N and keep a map from each part to the `number` it prints. A
   stub is filed blocking the issue it was found in. Both go under `<P>`, each with the title its writer returned.
   Step 5 gives it its count.

   ```bash
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --body "$TMP/part<k>.md"
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --blocking <n> --body "$TMP/stub.md"
   ```

   A `lint` stop filed nothing: send its `reasons` to the writer of that part or stub, as the lint of phase 3 does,
   and run the call again with the body that comes back.

3. **Change the edges**, one call each, with the part numbers from step 2. Each `relate` runs the cycle check after
   an edge it adds, and takes the edge back off when it made a cycle.

   **Sub-issue edges** run only between sub-issues of `<P>`. An edge whose other end is not a sub-issue of `<P>` is
   never added. One that already exists is removed, as `edge` in `roles/review.md` says.

   **Parent edges**, `#<P> blocked by #<Q>`, change only while `parent.baseExists` is false (`shared/format.md`,
   **Projects**). Write only the ones the approval showed. The check before the approval dropped the rest, and the
   report names them with why.

   ```bash
   <plugin>/scripts/issue.sh relate <a> add <b>
   <plugin>/scripts/issue.sh relate <a> remove <b>
   <plugin>/scripts/issue.sh relate <P> add <Q>
   <plugin>/scripts/issue.sh relate <P> remove <Q>
   ```

   **A `cycle` stop**, from `relate`, from `sub` in step 2 or from `order` in step 7, is a split error. The edge is off
   again, and an issue `sub` filed stays, with the `number` the stop carries. The report names the edge and what was
   written, and the run stops.

4. **Close a blocker that needs no code.** The marked comment points at the rewritten issue, and `issue.sh` posts it
   and closes the stub in one call.

   ```bash
   <plugin>/scripts/issue.sh close <b> --reason completed --comment "$TMP/<b>-comment.md"
   ```

5. **The titles** (`shared/between-skills.md`, **Titles**), now that the bodies, the new issues and the closed
   blockers are written. Every issue that gets `ready` in the next step then has a title with no count.

   ```bash
   <plugin>/scripts/issue.sh titles <P>
   ```

6. **The labels.** `issue.sh` makes sure each label it adds exists.

   Check again, in one call before any label goes on, the same issues as step 2 of phase 1 (every open sub-issue whose
   `pr` is not merged), plus the issues step 2 of this phase filed, because the bodies and the edges just changed. An issue whose
   pull request merged is left alone, and `ready` stays as it is on it. When no number is left, make no call.

   ```bash
   <plugin>/scripts/project.sh <P> --check <k1> <k2> ...
   ```

   Then, for each issue whose check is clear, the second form where it carries `blocker`:

   ```bash
   <plugin>/scripts/issue.sh label <k> --add ready
   <plugin>/scripts/issue.sh label <k> --add ready --remove blocker
   ```

   **An issue that carries `blocker` loses it in the same call.** A check whose lint or premises fail, or
   whose `breakage.unclosed` or `roadmap.several-tasks` is not empty, leaves `ready` off, and the report names the failures.

   **Whoever takes `ready` off leaves a comment** (`shared/between-skills.md`, **Labels**). It starts with
   `**[pj3-doctor]**` and says what changed and why.

   ```bash
   <plugin>/scripts/issue.sh label <k> --remove ready
   <plugin>/scripts/issue.sh comment <k> --body "$TMP/<k>-comment.md"
   ```

7. **The run order.** Read it again, now that the edges and the issues have changed. `issue.sh order` writes `list`
   under the parent's `## Order`, one line per number as `1. #<n>`, through `--order-body`, and `shared/state.md`
   says what it keeps.

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/project.sh <P> --order
   <plugin>/scripts/issue.sh order <P> --since <parent.updatedAt>
   ```

   Skip the write when the list reads the same: compare `--order`'s `list` with `parent.order`, and run `order` only
   when they differ, with `parent.updatedAt` of the read just before. A `moved` stop: read `project.sh <P>` again and
   run `order` again once, with the new `parent.updatedAt`. A second one is reported. Then run `project.sh <P>` and
   confirm that `parent.orderCheck.ok` is true and `missing` is empty.

## The roadmap task

Phase 1 step 1 sends the run here when `--next` reads `doctor` / `roadmap-task`. Every other sub-issue is closed, so
there is no review and no writer in revise mode: one writer drafts the roadmap task (`shared/format.md`, **The
roadmap task**) against the base branch, and this section files it.

1. **Fetch the base branch**, so that `origin/<base>` holds the merge of the last sub-issue the writer reads past.
   `<base>` is `parent.base`.

   ```bash
   git fetch --quiet origin "+refs/heads/<base>:refs/remotes/origin/<base>"
   ```

   A failure stops the run: quote it, with nothing written.

   **Start one issue writer** in draft mode. `<closed>` is every sub-issue of `<P>`, one line each as `#<k> <title>`,
   from the phase 1 read, and `Waits on:` names the parents in `parent.waitsOn`.

   ```
   Agent(subagent_type: "annetaan:pj-issue-writer", description: "draft roadmap task",
         model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
         prompt: "Read $DOCTOR/../pj2-issues/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. Lint a body with <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: draft\n\nParent: #<P>\nWaits on: <#Q, #R | none>\n\nThe parent body: read it with gh issue view <P> --json body\n\nThe closed sub-issues:\n<closed>\n\nRead the code: at origin/<base>\n\nYour task: the roadmap task, the entry \"<entry>\" of <path>.\n\nScratch: $TMP/scratch/roadmap")
   ```

   `<entry>` and `<path>` are `parent.roadmap.entry` and `parent.roadmap.path`.

2. **Lint the body** that comes back, written to `$TMP/roadmap.md`, as phase 3 does, and send a body that fails back
   to the writer with `SendMessage`.

   ```bash
   <plugin>/scripts/project.sh --lint "$TMP/roadmap.md"
   ```

3. **Show the user what will be written**, then ask once with phase 4's question: the title, the entry the body
   deletes and the names it fixes, one line each, and the new `## Order`, one line per issue as it will read.

4. **Write it**, in this order. A failure halfway is handled as phase 4 says.

   ```bash
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --body "$TMP/roadmap.md"
   <plugin>/scripts/issue.sh titles <P>
   <plugin>/scripts/project.sh <P> --check <task>
   ```

   `<task>` is the `number` that `sub` printed. When the check is clear as phase 4 step 6 defines clear, label it:

   ```bash
   <plugin>/scripts/issue.sh label <task> --add ready
   ```

   Then write the run order as phase 4 step 7 does.

## Report to the user

- every open sub-issue, one line each, in the new run order: `ready`, or not
  ready with why. An issue left without `ready` gives the findings the last review left as the reason
- **the decisions left for the user**, one line each, as `<issue URL> D<k> <question>`, the decisions a writer
  appended in this run among them. This is the user's next step: tick them on GitHub, then run
  `/annetaan:pj3-doctor` again
- **the contradictory decisions**, one line each, as `<issue URL> D<k> <question>` with the ticked options, the
  recommended one first. The next step: leave one box ticked on GitHub, then run `/annetaan:pj3-doctor` again
- **the model decisions added or changed in this run**, one line each, as `<issue URL>` and the decision. A comment on
  the issue overturns one, and the next run works the comment in. On an issue labelled `ready` in this run, the user
  also takes `ready` off, because `pj4-running` never reads comments
- the issues filed, the sub-issue and parent edges changed, the blockers closed, the parents rewritten and the
  titles changed
- the roadmap task filed in **The roadmap task**, with its URL, and `ready`, or the failures its check left
- the parent edges dropped before the approval, each with why
- the findings left, by issue
- the next step: `/annetaan:pj3-doctor` again only when a decision or a finding is left, never just to put
  `ready` on. `/annetaan:pj4-running` when the first open issue of the run order is `ready`. It works down the
  order and stops at the first issue that is not workable. When `parent.baseExists` is false and a project in
  `parent.waitsOn` is not `merged`, add one sentence: `pj4-running` starts this project after each such `#<Q>` is
  merged into `<from>`.

## Rules

- **You decide nothing.** The user decides, the reviewer finds, and the writer writes.
- **Never ask a task decision in the conversation.** It goes into the issue as a box to tick.
- **Besides picking the project, the phase 4 approval and its use in The roadmap task are the only questions.**
- **You never write a body yourself**, except the `## Order` list of the parent. Titles you write come from
  `wantedTitle` or from a writer.
- **Each writer writes its own issue only. Only you write to GitHub**, and only after the phase 4 approval. Every
  comment you post starts with `**[pj3-doctor]**`.
- The roadmap task is filed only in **The roadmap task**, and it gets no edge.
- **Sub-issue edges stay inside the project.** A parent edge runs only between two parents, only while
  `parent.baseExists` is false, and only after the phase 4 approval. Never an edge between a parent and a sub-issue.
- **Every write goes through `issue.sh`, and every body edit carries `--since`.** `issue.sh` refuses to post a comment
  without a marker (`shared/between-skills.md`, **Comments**).
- **A sub-issue body goes out only after its lint passes**, and a parent's only after its parent lint passes and you
  read it for what that lint does not check.
- After a context summary, take `<P>` again from the last `project #<P>` line, `$TMP` from the last `tmp` line, and the level from the last `level` line, running `project.sh --start` again for `main`, then `level.sh show` again with that level when the line says `override` and without one otherwise, and rebuild where the run stood from the
  progress lines (the review count is the largest k of `review <k> done`) and `project.sh <P>`. A writer or a reviewer whose handle is gone is started again.
