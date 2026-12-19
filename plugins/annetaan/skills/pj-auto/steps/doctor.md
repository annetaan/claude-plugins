# The doctor step

> This file is read by `pj-auto`'s main session for a `doctor` step that `project.sh <P> --next` names. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives, and `$TMP` is the one from **The drive** in `SKILL.md`.

The doctor step reviews a filed project after the user has ticked its boxes, fixes what no longer holds, rewrites the
run order, and labels the issues `ready`. It decides nothing and never writes an issue body: the user decides by
ticking boxes on GitHub, the reviewer reads the whole project, an issue writer reads the code and redraws one issue,
and the main session carries their output onto GitHub. The level's `agents` and `runners` come from **The level** in
`SKILL.md`.

## The review

For the whys `waits-closed`, `decision-changed`, `order`, `blocker`, `stub`, `not-ready` and `blocked`. On
`decision-changed` the user ticked another option over a `(by model)` one on the parent (`shared/state.md`, **What
comes next**), and the reviewer's `decision-changed` finding carries it through the project as phase 2 says. The reviewer's `edge` finding
returns `remove #<P> blocked by #<Q>` for a `waitsOn` entry `CLOSED` and not `merged`, and phase 4 writes it while
`parent.baseExists` is false, so `waits-closed` needs no section of its own.

At the start of the review, run `git status --porcelain` once and keep its output. Step 4 of phase 1 compares against
it after every reviewer return.

### Phase 1: the diagnosis

1. Read the project.

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/project.sh <P> --order
   ```

   Read `project.sh`'s output whole, as **Commands** in `shared/between-skills.md` says.

   When `project.sh` fails, for instance with `has no From: line` or `is blocked by #<X>, which is no project`, quote
   its message and end the step `stop`. On `is blocked by #<X>`, a human has to remove that relationship on
   GitHub. **When `--order`
   fails on a cycle**, within the project or between projects, show the user the cycle it names and end the step `stop`. Nothing
   can be ordered until a human removes an edge.
2. **Check every open sub-issue** whose `pr` is not merged, in one call with every such number. An open issue whose
   pull request merged is waiting for the issue step to close it. Leave it alone. When no number is left, make no call.

   ```bash
   <plugin>/scripts/project.sh <P> --check <k1> <k2> ...
   ```

   It prints one JSON object per line, in that order.

3. **Start the reviewer.**

   ```
   Agent(subagent_type: "annetaan:pj-reviewer", description: "review #<P>",
         model: "<agents.pj-reviewer.model>", effort: "<agents.pj-reviewer.effort>",
         prompt: "Read $AUTO/roles/review.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The state of a project is in <plugin>/shared/state.md. The agreements between the skills are in <plugin>/shared/between-skills.md. The judgement rules are in <plugin>/shared/judgement.md.\n\nParent: #<P>\n\nproject.sh <P>:\n<the JSON>\n\nproject.sh <P> --check, per issue:\n<each JSON>")
   ```

   `annetaan:pj-reviewer` ships with this plugin, takes its model and effort from the level, `agents.pj-reviewer` of the `level.sh` JSON, and has code changes disabled.
   On `agy` the runner's preamble forbids the file-editing tool, and the prompt names no `Scratch:` directory.
   When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-reviewer.fallback`.
   **With `decisions` `ask`** in the `level.sh` JSON, the prompt of the reviewer and of every issue writer of this
   step, phase 3 and **The roadmap task** included, on `agy` too, ends with one more line, after a blank one:
   `Decisions: ask. No question counts as one that can be taken back: leave every decision unticked for the user.`
   **Keep it alive until phase 4 ends**: the agent, or on `agy` its `conversationId`. Phase 3 reaches it through
   **Sending to the reviewer** below.

   **The reviewer on agy.** With `runners.pj-reviewer` `agy`, Write the prompt of the `Agent` block above, filled in,
   to `$TMP/review-prompt.md`, and start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <main>`. On
   `ok`, `text` is review 1. A non-zero exit ends the step `stop`.

   **Sending to the reviewer.** Review 2 to review 5 reach the reviewer this one way: `SendMessage` to the
   `annetaan:pj-reviewer` agent, or on `agy` `resume` with the turn in `$TMP/review-<k>.md`, `<k>` the number of the
   review it asks for, whose `text` is review k. A failed turn on `agy` ends the step `stop`, saying nothing was
   written: every review comes before phase 4.
4. **Run `git status --porcelain` again** when the reviewer returns. When it differs from the output kept at the start
   of **The review**, end the step `stop`, name the paths, and say nothing was written. A reviewer that changed the
   repository broke its role.
5. **Print the diagnosis**, one line per open sub-issue, in `--order` order:
   - number and title, and `ready`, `blocker` or `stub` when it is one
   - the open decisions, by count, and the contradictory ones
   - the reviewer's findings, in a few words each
   - `clear` when the reviewer found nothing and the check passed

   Then one line for each parent with a finding, and the edges the reviewer would change.

**When nothing has a finding and no open decision is left**, go to phase 4 with no writers. Only the titles, the labels
and the run order may still change. A sub-issue whose only findings are `two-ticked`, a parent whose only findings are
`ruled-out`, and a parent with a `two-ticked` finding count as having nothing for a writer.

### Phase 2: what needs the user

This phase asks the user nothing. **Never ask a task decision in the conversation.** An open decision is ticked on
GitHub, and a question the reviewer raised that passes **What a human is asked** in `shared/judgement.md` becomes a
new decision in the issue (`question` in `roles/review.md`). A question a model can settle is settled by the writer
(`settleable`) and never asked. Two findings need the user, `two-ticked` and `ruled-out`, and with `decisions` `ask`
`two-tasks` is a third. They and the ones next to them end as follows.

- **`two-ticked`** goes to no writer. The step's report line lists it, as **Ending the step** says. The issue gets no `ready`,
  because its lint fails with `decisions-contradictory` (`shared/format.md`, **What the lint checks**), and
  `project.sh <P> --next` reads it as `user` / `contradictory` (`shared/state.md`, **What comes next**).
- **`ruled-out`** on a sub-issue goes to the issue's writer with the other findings on it. The
  writer appends one open decision for it, as `roles/issue.md` says. The issue gets no `ready`, because
  its lint fails with `decisions-open`, and an issue that had `ready` loses it with a marked comment, as phase 4 step
  6 says.
  The report lists the new decision among the decisions left for the user.
- **`two-tasks`** goes to the issue's writer too, and needs no user. The writer returns the split, whose parts 2 to N
  and edges phase 4 files in this step, or one body whose `### Model decisions` says that the parts stay one task
  (`two-tasks` in `roles/issue.md`). A decision that cannot be taken back sits open in the one part that needs it,
  and that part alone waits for the tick, without `blocker` (phase 4 step 6).
- **`two-tasks` with `decisions` `ask`**: a finding that gives a reason ends as `ruled-out` does, with the open split
  decision the writer appends. After the user ticks `Split as proposed`, the next doctor step's reviewer reports
  `ticked-not-held` on the issue, its writer returns the split as **What to return** in `roles/issue.md` says, and
  phase 4 files parts 2 to N and their edges.
- **`decision-changed`** needs no user: the user already answered by ticking. It goes to the parent's writer, which
  redraws `## Design` for the new option, takes `(by model)` off the old one, and returns a rework stub for each
  closed sub-issue the finding names. The open sub-issues it reaches go to their writers with their findings. Once
  phase 4 writes the parent, `parent.decisions.overturned` reads 0 again.
- **A reversible question** a writer raises goes back as `Parent decisions:` (`roles/issue.md`), and phase 4 appends
  it to the parent ticked `(by model)`. It needs no user either.
- **`ruled-out` on a parent's decision** goes to no writer. A writer never appends a decision to a parent, so it is a finding left
  in the report, and the next step for it is the user's.
- **A parent with a `two-ticked` finding** gets no writer at all, because a body with both boxes kept fails the parent
  lint and `issue.sh edit` refuses it. Every finding on that parent is a finding left in the report, and the next
  step is the user's: leave one box ticked, then run `/annetaan:pj-auto <P>` again.

Every other point that needs the user, such as a `roadmap entry not found` premise failure or a fix that belongs to
the parent, is a finding left in the report, and the issue gets no `ready`.

### Phase 3: the writers

**Start one issue writer per issue with a finding**, the parents included, all in one message.

```
Agent(subagent_type: "annetaan:pj-issue-writer", description: "revise #<n>", run_in_background: true,
      model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
      prompt: "Read $AUTO/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. project.sh is <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: revise\n\nParent: #<P>\nIssue: #<n>\n\nproject.sh <P>:\n<the JSON>\n\nproject.sh <P> --check <n>:\n<the JSON, or none for a parent>\n\nThe review's findings on #<n>:\n<the findings>\n\nScratch: $TMP/scratch/<n>")
```

`annetaan:pj-issue-writer` ships with this plugin and takes its model and effort from the level, `agents.pj-issue-writer` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
**Keep each writer alive until phase 4 ends.**

**Each writer writes its own issue only.** A finding a writer says belongs to another issue goes to that issue's
writer with `SendMessage`. Start one when that issue has none yet.

**Lint each body that comes back.** Write it to `$TMP/<n>.md`, and of a split part 1 to `$TMP/<n>.md` and each part
2 to N to `$TMP/<n>-part<k>.md`. A sub-issue body, each part's included, takes the lint, and a parent body the parent
lint.

```bash
<plugin>/scripts/project.sh --lint "$TMP/<n>.md"
<plugin>/scripts/project.sh --lint "$TMP/<n>-part<k>.md"
<plugin>/scripts/project.sh --parent-lint "$TMP/<n>.md"
```

Accept a sub-issue body on a clear lint, `decisions-open`, `decisions-contradictory`, or both of those two.
`decisions-open` holds while a decision is still open, and `decisions-contradictory` while a decision the user left
with two boxes ticked is still so. Accept a parent body on a clear parent lint, and read it for what that lint has no
code for: no line numbers, its `From:` line and its `Roadmap:` line reading as they do on GitHub
(**The parent issue body** in `shared/format.md`), its `## Order` too (**The run order** in `shared/format.md`), and its text in the repository's language (**Writing bodies** in
`shared/format.md`). Send a body that fails back to its writer with `SendMessage` and say what to fix.

**When a writer could not fix something**, it goes into the report as a finding left, and that issue gets no `ready`.

When every writer has returned, send the rewritten bodies to the reviewer, as **Sending to the reviewer** in phase 1
step 3 says, together with the `Parent decisions:` their writers returned and the parts of each split, each part named
`#<n> part <k>` with its title and the edges its writer gave it. The reviewer uses the same name in its findings and
under **clear**, and a finding on `#<n> part <k>` goes to the writer of `#<n>`. Its return is review 2. Then run the check of phase 1 step 4.

**The reviewer reads at most five times in a step** (phase 1 is the first). When review k (2 <= k < 5) has findings for a
writer, send them to each issue's writer with `SendMessage` (start one with the `Agent` call above when there is none),
lint the bodies that come back as above, and send **only the bodies, parts and `Parent decisions:` changed since the
reviewer last got them**, as **Sending to the reviewer** in phase 1 step 3 says, making review k+1. Then run the check of phase 1 step 4.

It ends on a return with no finding for a writer, or on the fifth return. **The fifth return is the last word for this
step.** Findings left stay open; that issue goes into the report line without `ready`, and the next doctor step picks it up.

**A `two-ticked` finding, in any return, goes to no writer**, and neither does a `ruled-out` finding on a parent's
decision. Both stay findings left. A parent with a `two-ticked` finding gets no writer for its other findings either,
and they stay findings left. A `ruled-out` or `two-tasks` finding on a sub-issue goes to that issue's writer as every
other finding does.

Print one line `#<k> rewritten` each time a body comes back (in the rounds after the first too), and `review <k> done`
each time the reviewer returns (k from 2 to 5), so the step's lines show where it stood.

### Phase 4: writing

**Check each parent edge to add before you print anything**, so that the summary lists only edges that step 3
writes. When `parent.baseExists` of `<P>` is true, drop every parent edge to add, and say so. Otherwise run
`project.sh <Q>` for each `add #<P> blocked by #<Q>`. When it fails, for instance with `has no From: line`, `#<Q>` is
no project. Drop the edge, and say so. When its `parent.state` is `CLOSED` and it is not `merged`, `#<Q>` was closed
without a merge and never merges. Drop that edge too, and say so. Keep `parent.merged` of each `#<Q>` that is left.

```bash
<plugin>/scripts/project.sh <Q>
```

**Print what will be written**, then write it. Nothing is asked: the drive's approval covered it.

- each body to rewrite, as `#<n>`, with what changed in one line
- the new issues: the parts of a split and the stubs
- the sub-issue edges to add and remove
- the parent edges to add and remove, each as `#<P> blocked by #<Q>`. For an added one whose `#<Q>` is not `merged`,
  one more line: the issue step does not start this project until `#<Q>` is merged
- the blockers to close
- the titles to change, as `#<n> <title> -> <wantedTitle>`. An issue rewritten or filed in this step has no
  `wantedTitle` yet: its title takes ` (<settled>/<total>)` from `decisions` in the output of `project.sh --lint`
  on its body file, while `settled` is below `total` (`shared/format.md`, **The title**)
- `ready` to add, and `ready` and `blocker` to take off, each with why
- the new `## Order`, one line per issue as it will read

**`ready` goes on an issue** when it is open and all of these hold:

- the step 6 `--check` has a clear lint, no premise failure (`premises.mode` `none` has none), no entry in `breakage.unclosed`, and an empty `roadmap.several-tasks`
- no review finding is left on it: the reviewer's last return lists it as clear, a part filed in this step as
  `#<n> part <k>`

`ready` stays on an issue that still meets this. **`ready` comes off** an issue that had it and no longer meets this.

Write in this order. The bodies come first because every later write to an issue, a comment, an edge or a stub
filed blocking it, moves its `updatedAt`, and the guard of `issue.sh edit` would then stop on the step's own work. The
stops of `issue.sh` are in **Writing to GitHub** in `shared/between-skills.md`. **When a command fails halfway**,
or `issue.sh` stops on a reason these steps do not name, end the step `stop` and tell the user what was written and what was not,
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

   Then append the `Parent decisions:` each writer returned, one file per writer, `$TMP/<n>-decisions.md`, each
   with the `parent.updatedAt` of a read just before it.

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/issue.sh decisions <P> --since <parent.updatedAt> --body "$TMP/<n>-decisions.md"
   ```

   A `lint` stop goes back to that writer, as the lint of phase 3 does. A `moved` stop is handled as
   **Writing to GitHub** in `shared/between-skills.md` says for `decisions`.

2. **File what is new.** For a split, file parts 2 to N and keep a map from each part to the `number` it prints. A
   stub is filed blocking the issue it was found in. A rework stub the parent's writer returned for a closed
   sub-issue is filed with no `--blocking`, since a closed issue waits on nothing. All go under `<P>`, each with the
   title its writer returned. Step 5 gives it its count.

   ```bash
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --body "$TMP/<n>-part<k>.md"
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --blocking <n> --body "$TMP/stub.md"
   <plugin>/scripts/issue.sh sub <P> --title "<title>" --body "$TMP/rework<k>.md"
   ```

   A `lint` stop filed nothing: send its `reasons` to the writer of that part or stub, as the lint of phase 3 does,
   and run the call again with the body that comes back.

3. **Change the edges**, one call each, with the part numbers from step 2. Each `relate` runs the cycle check after
   an edge it adds, and takes the edge back off when it made a cycle.

   **Sub-issue edges** run only between sub-issues of `<P>`. An edge whose other end is not a sub-issue of `<P>` is
   never added. One that already exists is removed, as `edge` in `roles/review.md` says.

   **Parent edges**, `#<P> blocked by #<Q>`, change only while `parent.baseExists` is false (`shared/format.md`,
   **Projects**). Write only the ones the summary showed. The check before the summary dropped the rest, and the
   report line names them with why.

   ```bash
   <plugin>/scripts/issue.sh relate <a> add <b>
   <plugin>/scripts/issue.sh relate <a> remove <b>
   <plugin>/scripts/issue.sh relate <P> add <Q>
   <plugin>/scripts/issue.sh relate <P> remove <Q>
   ```

   **A `cycle` stop**, from `relate`, from `sub` in step 2 or from `order` in step 7, is a split error. The edge is off
   again, and an issue `sub` filed stays, with the `number` the stop carries. The report line names the edge and what was
   written, and the step ends `stop`.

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

   **An issue that carries `blocker` and waits only on the user's tick loses `blocker` alone**: the only lint reason is
   `decisions-open`, and everything else **`ready` goes on an issue** asks for holds. The user comes first there, and
   while `blocker` stays, `--next` stops at the issue instead of going on with the others.

   ```bash
   <plugin>/scripts/issue.sh label <k> --remove blocker
   ```

   **Whoever takes `ready` off leaves a comment** (`shared/between-skills.md`, **Labels**). It starts with
   `**[pj-auto]**` and says what changed and why.

   ```bash
   <plugin>/scripts/issue.sh label <k> --remove ready
   <plugin>/scripts/issue.sh comment <k> --body "$TMP/<k>-comment.md"
   ```

7. **The run order.** Read it again, now that the edges and the issues have changed. `issue.sh order` writes `list`
   under the parent's `## Order`, one line per number as `1. #<n>`, through `--order-body`, and `project.sh --help` says
   what it keeps.

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/project.sh <P> --order
   <plugin>/scripts/issue.sh order <P> --since <parent.updatedAt>
   ```

   Skip the write when the list reads the same: compare `--order`'s `list` with `parent.order`, and run `order` only
   when they differ, with `parent.updatedAt` of the read just before. A `moved` stop: read `project.sh <P>` again and
   run `order` again once, with the new `parent.updatedAt`. A second one ends the step `stop`. Then run `project.sh <P>` and
   confirm that `parent.orderCheck.ok` is true and `missing` is empty.

## The roadmap task

For why `roadmap-task` (`shared/state.md`, **What comes next**: every sub-issue closed, none in any state listing
`parent.roadmap.path`, `onBase` true). Every other sub-issue is closed, so
there is no review and no writer in revise mode: one writer drafts the roadmap task (`shared/format.md`, **The
roadmap task**) against the base branch, and this section files it.

1. **Read the project** with `project.sh <P>`, then **fetch the base branch**, so that `origin/<base>` holds the
   merge of the last sub-issue the writer reads past. `<base>` is `parent.base`.

   ```bash
   git fetch --quiet origin "+refs/heads/<base>:refs/remotes/origin/<base>"
   ```

   A failure ends the step `stop`: quote it, with nothing written.

   **Start one issue writer** in draft mode. `<closed>` is every sub-issue of `<P>`, one line each as `#<k> <title>`,
   from that read, and `Waits on:` names the issues in `parent.waitsOn`.

   ```
   Agent(subagent_type: "annetaan:pj-issue-writer", description: "draft roadmap task",
         model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
         prompt: "Read $AUTO/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. Lint a body with <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: draft\n\nParent: #<P>\nWaits on: <#Q, #R | none>\n\nThe parent body: read it with gh issue view <P> --json body\n\nThe closed sub-issues:\n<closed>\n\nRead the code: at origin/<base>\n\nYour task: the roadmap task, the entry \"<entry>\" of <path>.\n\nScratch: $TMP/scratch/roadmap")
   ```

   `<entry>` and `<path>` are `parent.roadmap.entry` and `parent.roadmap.path`.

2. **Lint the body** that comes back, written to `$TMP/roadmap.md`, as phase 3 does, and send a body that fails back
   to the writer with `SendMessage`.

   ```bash
   <plugin>/scripts/project.sh --lint "$TMP/roadmap.md"
   ```

3. **Print what will be written**, and ask nothing: the title, the entry the body deletes and the names it fixes,
   one line each, and the new `## Order`, one line per issue as it will read.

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

## Ending the step

Print `step <i> ended done` or `step <i> ended stop <one line>`. The reviewer, the agent or on `agy` its
`conversationId`, and the writers are let go, and an `agy` reviewer's `conversationId` is not used again.

The step ends `done` when:

- phase 4 wrote everything, or there was nothing to write, and `parent.orderCheck.ok` is true with `missing` empty
- **The roadmap task** filed the roadmap task and wrote the order

Every ending not on this list is a stop: a failure halfway, a `cycle` stop and a second `moved` on the order among them.

The step's line in the drive's report holds:

- every open sub-issue, one line each, in the new run order: `ready`, or not ready with why. An issue left without
  `ready` gives the findings the last review left as the reason
- **the decisions left for the user**, one line each, as `<issue URL> D<k> <question>`, the decisions a writer
  appended in this step among them
- **the contradictory decisions**, one line each, as `<issue URL> D<k> <question>` with the ticked options, the
  recommended one first
- **the model decisions added or changed in this step**, one line each, as `<issue URL>` and the decision. A comment on
  the issue overturns one, and the next doctor step works the comment in. On an issue labelled `ready` in this step,
  the user also takes `ready` off, because the issue step never reads comments
- the issues filed, the sub-issue and parent edges changed, the blockers closed, the parents rewritten and the
  titles changed
- the roadmap task filed in **The roadmap task**, with its URL, and `ready`, or the failures its check left
- the parent edges dropped before the summary, each with why
- the findings left, by issue

## Rules of the step

- **The step decides nothing.** The user decides, the reviewer finds, and the writer writes.
- **Never ask a task decision in the conversation.** It goes into the issue as a box to tick.
- **The main session never writes a body itself**, except the `## Order` list of the parent. Titles it writes come
  from `wantedTitle` or from a writer.
- **Each writer writes its own issue only.** Only the main session writes to GitHub, and only in phase 4 or **The
  roadmap task**.
- The roadmap task is filed only in **The roadmap task**, and it gets no edge.
- **Sub-issue edges stay inside the project.** A parent edge this step writes runs only between two parents, only while
  `parent.baseExists` is false, and only in phase 4. Never an edge between a parent and a sub-issue.
- **Every write goes through `issue.sh`, and every body edit carries `--since`.** `issue.sh` refuses to post a comment
  without a marker (`shared/between-skills.md`, **Comments**).
- **A sub-issue body goes out only after its lint passes**, and a parent's only after its parent lint passes and the
  main session read it for what that lint does not check.
