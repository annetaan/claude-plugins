# The split step

> This file is read by `pj-auto`'s main session for a `split` step that `project.sh <P> --next` names. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives, and `$TMP` is the one from **The drive** in `SKILL.md`.

The split step splits one project that `pj1-plan` filed into sub-issues, once every project it waits on is merged. It
designs nothing and writes no issue body: a planner draws the split as a split proposal, one issue writer per task
draws that task, and the main session carries their output onto GitHub. The user reaches the split only through the
proposal on the parent: its decisions and its `File this split` box are ticked on GitHub, and a comment on the parent
asks for a change.

At the start of either section, run `git status --porcelain` once and keep its output. Steps 3 and 7 compare against
it. `currentBranch` and the level's `agents` come from **The drive** and **The level** in `SKILL.md`.

## Drawing the split

This section runs on `split` / `draft`: no proposal yet, or the last one is stale.

Read the project, and keep its JSON for the planner. When it fails, quote its message and end the step `stop`.

```bash
<plugin>/scripts/project.sh <P>
```

1. **Where the code is read.** The planner and the writers draw against `<from>`, `parent.from` in the JSON, as it
   stands on origin, because the base branch is cut from it. Fetch it once:

   ```bash
   git fetch --quiet origin "+refs/heads/<from>:refs/remotes/origin/<from>"
   git status --porcelain
   git rev-parse HEAD origin/<from>
   ```

   When `<from>` is the branch checked out here (`currentBranch`), the tree is clean and both SHAs match, the
   sub-agents read the working tree. Otherwise their prompt says to read the code at `origin/<from>`.
2. **Start the planner.**

   ```
   Agent(subagent_type: "annetaan:pj-planner", description: "split #<P>",
         model: "<agents.pj-planner.model>", effort: "<agents.pj-planner.effort>",
         prompt: "Read $AUTO/roles/split.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md. Lint a proposal with <plugin>/scripts/project.sh --proposal-lint -\n\nParent: #<P>\n\nproject.sh <P>:\n<the JSON>\n\nLast proposal: <parent.split.url | none>\n\nWhy: draft\n\nRead the code: <the working tree | at origin/<from>>\n\nScratch: $TMP/scratch/split")
   ```

   `Why:` is `draft` here. **Filing the split** starts the planner with `ticked`, `split` or `parent`.

   `annetaan:pj-planner` ships with this plugin and takes its model and effort from the level, `agents.pj-planner` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
   When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-planner.fallback`.
3. **Run `git status --porcelain` again** when the planner returns. When it differs from the output kept at the start of the
   step, end the step `stop` and name the paths. A planner that changed the repository broke its role.
4. **Check the proposal.** Write the body the planner returned with Write to `$TMP/proposal.md`, and lint it.

   ```bash
   <plugin>/scripts/project.sh --proposal-lint "$TMP/proposal.md"
   ```

   For each `- add #<Q>:` line under `## Edges`, read the project it names.

   ```bash
   <plugin>/scripts/project.sh <Q>
   ```

   It has to succeed, with `parent.state` `OPEN` and `parent.merged` false. When it fails, for instance with `has no
   From: line`, `#<Q>` is no project and gets no edge (`shared/format.md`, **Relationships**). A `#<Q>` that is
   merged needs no edge, and one closed without a merge never merges. Send each lint reason and each failed edge
   check back to the planner with `SendMessage`, and write the body it returns over the same file. Check again until
   the lint gives `ok` and every `add` line holds.
5. **Post it.** The stops are in `shared/between-skills.md` under **Writing to GitHub**.

   ```bash
   <plugin>/scripts/issue.sh proposal <P> --body "$TMP/proposal.md"
   ```

   A `lint` stop sends its `reasons`, `numbering` included, to the planner with `SendMessage`. Write the body it
   returns over the same file, check it as step 4 does, and post again. A `closed` or a `split` stop is reported, and
   ends the step `stop` with nothing written.
6. **The report line.** The proposal's `url` from `ok` on a line of its own, then each task as `T<k> <title>  (after T2, T5)`
   with its `Judged alone:` line, the open decisions by count, the lines of `## Edges` or "none", and whether
   `## Parent` changes the parent body. A proposal whose `## Approval` reads `None.` (feasibility `no`) carries its
   own next action: answer on the parent with a comment, which makes the proposal stale, then run
   `/annetaan:pj-auto <P>` again. End the step `done`.

Nothing else reaches GitHub in this section.

## Filing the split

This section runs on `split` / `file`: the proposal is approved. The stops of `issue.sh` are in
`shared/between-skills.md` under **Writing to GitHub**.

1. **The proposal.** Read the project with `project.sh <P>`, and keep `parent.updatedAt` as `<since>` and
   `parent.split.url` as `<url>`. Save the proposal's text, in one command:

   ```bash
   gh api "repos/{owner}/{repo}/issues/<P>/comments" --paginate --jq '.[] | select(.html_url == "<url>") | .body' > "$TMP/proposal.md"
   ```

   Then decide where the planner of step 3 and the writers of step 5 read the code, with the fetch and the
   comparison of **Drawing the split** step 1. A filing is a step of its own, so the draw's answer is not at hand.

2. **An `add` line.** When `## Edges` holds `- add #<Q>:`, the proposal holds no task (`add-with-tasks`). Add the edge,
   which checks the order itself.

   ```bash
   <plugin>/scripts/issue.sh relate <P> add <Q>
   ```

   End the step `done`, with a report line that says the project now waits on `#<Q>`: the next `--next` reads
   `user` / `waits`. A `cycle` stop has taken the edge back off: report it as a split error and end the step `stop`. A failure that starts
   `project.sh <P> failed` came from the read of the project before the write and wrote nothing, and one that starts
   `took #<P> blocked by #<Q> back off` came after the write and took the edge back off. Say which, and end the step `stop`.
3. **A ticked option that is not the recommended one.** When a decision of the proposal is settled on a box without
   `(recommended)`, start the planner as **Drawing the split** step 2 does, with `Last proposal: <url>` and
   `Why: ticked`. It returns `holds`, and filing goes on, or a redrawn proposal, which goes through steps 4 and 5 of
   **Drawing the split** and ends the step `done` with its report line.
4. **The parent body that filing writes.**

   ```bash
   <plugin>/scripts/project.sh <P> --split-parent > "$TMP/<P>.md"
   ```

   A failure is quoted and ends the step `stop`.

   **A filing that stopped after step 8 with no `remove` line** reads `split` / `file` again, with the parent already
   written. When a `### D<k>.` heading of the proposal's `## Decisions` already stands under the parent's
   `## Decisions`, write the body as GitHub has it to `$TMP/<P>.md` in place of `--split-parent`, which would append
   the same decisions a second time, and skip step 8.

   ```bash
   gh issue view <P> --json body --jq .body > "$TMP/<P>.md"
   ```

   `issue.sh proposal` refuses a `D<n>` not above the parent's highest, so only step 8 can have put one there.
5. **The issue writers.** Start one per task of the proposal, **all in one message**, so they run at the same time.
   They read the code and write, and none of them touches GitHub.

   ```
   Agent(subagent_type: "annetaan:pj-issue-writer", description: "issue T<k>",
         model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
         prompt: "Read $AUTO/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. Lint a body with <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: draft\n\nParent: #<P>\nWaits on: <#Q, #R | none>\n\nThe parent body: $TMP/<P>.md\n\nThe split: the approved proposal, $TMP/proposal.md (<url>)\n\nRead the code: <the working tree | at origin/<from>>\n\nYour task: T<k>, \"<title>\".\n\nScratch: $TMP/scratch/T<k>")
   ```

   `Waits on:` names the numbers of the proposal's `Waits on:` line less the ones its `## Edges` removes. `annetaan:pj-issue-writer` ships with this plugin and takes its model and
   effort from the level, `agents.pj-issue-writer` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by
   instruction. When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with
   `agents.pj-issue-writer.fallback`.

   Each writer sends back a title and a body in the shape `shared/format.md` gives a sub-issue, or a statement that
   the split or the parent does not hold. **Check every body.** Write each one to `$TMP/T<k>.md` as it comes back, and
   lint it.

   ```bash
   <plugin>/scripts/project.sh --lint "$TMP/T<k>.md"
   ```

   Accept a body only when the lint reports no reason, or `decisions-open` alone. Then read it for what the lint
   cannot see: no line number in a form the lint does not catch, such as `line 42`, no checkbox outside
   `## Decisions`, no dependencies written into the body, lines under every option saying what it changes, and a
   `### Shared state` list in a body whose task writes shared state (**Assumptions** in `shared/judgement.md`). Send
   a body that fails back to its writer with `SendMessage` and say what to fix. Write the fixed body over the same
   file. Step 10 sends a `lint` stop of `issue.sh sub` back the same way.

   Once every writer has returned, read the bodies against each other. Two or more bodies that carry the same
   workaround (the same caveat, toast, user-facing note or special case for one state) for one consequence of the
   parent's design are the parent not holding, even though no writer said so. You only route this, and the planner
   decides the fix.
6. **A writer says the split or the parent does not hold, or two bodies carry the same workaround.** Wait for every
   writer. Then start the planner as **Drawing the split** step 2 does, with `Last proposal: <url>`, `Why: split` or
   `Why: parent`, and what each writer found, or the issues and the passages that carry the workaround. Its redrawn
   proposal goes through steps 4 and 5 of **Drawing the split** and ends the step `done` with its report line. Nothing is filed.
7. **Read again before the first write.** Run `git status --porcelain`. When it differs from the output kept at the start of the
   step, end the step `stop` and name the paths. Then read what comes next.

   ```bash
   <plugin>/scripts/project.sh <P> --next
   ```

   Anything but `split` / `file` ends the step `stop` with nothing written: a human ticked, commented or filed while the
   writers ran, and the next drive reads it.
8. **The parent body.**

   ```bash
   <plugin>/scripts/issue.sh edit <P> --since <since> --body "$TMP/<P>.md"
   ```

   A `moved` stop ends the step `stop` with nothing filed: say that the parent changed while the split was filed. The next drive
   builds the body again from GitHub's text. A `lint` stop is a failure of this step, since `--split-parent` builds
   the body from a linted proposal.
9. **The parent's edges.** One call per `- remove #<Q>:` line of `## Edges`, then read the project, and end the step `stop` when
   `parent.startable` is not true.

   ```bash
   <plugin>/scripts/issue.sh relate <P> remove <Q>
   <plugin>/scripts/project.sh <P>
   ```

10. **The sub-issues, `doing`, `## Order` and the titles.**

    1. **The sub-issues, in dependency order**, so that every `--blocked-by` names an issue that already exists.
       Leave out `--blocked-by` when the task waits on nothing. Keep the mapping from `T<k>` to the `number` it
       prints as you go, because the next `--blocked-by` needs it.

       ```bash
       <plugin>/scripts/issue.sh sub <P> --title "<title>" --blocked-by <n>,<m> --body "$TMP/T<k>.md"
       ```

       A `lint` stop filed nothing: send its `reasons` to the writer of that task, as step 5 does with its own lint,
       and run the call again with the body that comes back.

       **A `cycle` stop**, from `sub` or from `relate` in step 9, means the split's order has a cycle. The edge is off
       again, and an issue `sub` filed stays, with the `number` the stop carries. Report the edge as a split error,
       say what was written, and end the step `stop`.
    2. **The label.** `issue.sh` makes sure `doing` exists.

       ```bash
       <plugin>/scripts/issue.sh label <P> --add doing
       ```

    3. **The run order.** Read the project, then write `## Order` with the parent's `updatedAt` from that read.
       `issue.sh order` writes the body `--order-body` prints: `list` under `## Order`, one line `1. #<n>` per
       number, and when there is no `## Order` yet, the list between the `From:` line (or the `Roadmap:` line under
       it) and `## Goal` (`shared/format.md`, **The run order**).

       ```bash
       <plugin>/scripts/project.sh <P>
       <plugin>/scripts/issue.sh order <P> --since <parent.updatedAt>
       ```

       A `moved` stop: read `project.sh <P>` again and run `order` again once, with the new `parent.updatedAt`. A
       second one is reported. A `cycle` stop is reported as a split error and ends the step `stop`, as in step 10.1.
    4. **The titles** (`shared/between-skills.md`, **Titles**).

       ```bash
       <plugin>/scripts/issue.sh titles <P>
       ```

    No issue gets `ready` here. Only the doctor step adds it, after it has reviewed the whole project.

**When a command fails halfway**, or `issue.sh` stops on a reason these steps do not name, end the step `stop` and tell the user what
was filed and what was not, with the numbers, and whether the parent body, its edges, its `doing` label, its `## Order`
and the titles were written. Never retry the whole step, or the issues double. A missing count or a missing `## Order`
is fixed by the next doctor step, and a missing `doing` is named in the report for the user to add to the parent
on GitHub.

Then check the result against the approved proposal:

```bash
<plugin>/scripts/project.sh <P>
<plugin>/scripts/project.sh <P> --order
```

The fields are in `shared/state.md` under **Reading a project**. Every task of the proposal is there, and its
`blockedBy` matches its `After:` line, with `<P>` as the `parent` of every blocker. The decision counts and the lint
match the bodies. Every sub-issue's `title` equals its `wantedTitle`. `parent.orderCheck.ok` is true with `missing`
empty, and `parent.baseExists` is false. `parent.labels` holds `doing`. `--order` finds no cycle. Anything that does
not match ends the step `stop`, naming it.

## Ending the step

Print `step <i> ended done` or `step <i> ended stop <one line>`. The planner and the writers are let go.

The step ends `done` when:

- `issue.sh proposal` printed `ok`, also for a proposal whose tasks read `None.`
- the sub-issues, `doing`, `## Order` and the titles are written, and the check against the approved proposal matches
- an `add` edge was written, in **Filing the split** step 2
- a redrawn proposal was posted, because a ticked option or a writer reshaped the split

Every ending not on this list is a stop.

The step's line in the drive's report holds, after a draw, the proposal's `url` and the lines of **Drawing the split**
step 6, and for feasibility `no` its own next action. After a filing it holds the parent issue URL with its `doing`
label, the split proposal's URL, one line per sub-issue (its URL, title, the issues it waits on as `#<n>`, the open
decisions by count and the model decisions by count), and that a comment on an issue overturns a model decision at the
next doctor step, while on an issue labelled `ready` the user also takes `ready` off, because the issue step never
reads comments. After an `add` edge it says the project now waits on `#<Q>`. After a stop it says what was filed and
what was not.

## Rules of the step

- **The step designs nothing and writes no issue body.** The planner and the issue writers do. It keeps the
  lines above `## Goal` as they are and writes `## Order`, and adds nothing else. Titles come from the writers and from
  `wantedTitle` only.
- **Nothing but the split proposal reaches GitHub before its approval box is ticked.**
- **The step creates no branch.** The issue step creates the base branch (`shared/between-skills.md`, **The base branch**).
- **Sub-issue edges stay inside the project.** Never between a parent and a sub-issue, and never between sub-issues
  of different projects.
- **A parent edge changes only through the `## Edges` of an approved proposal, and only while `parent.baseExists` is
  false** (`shared/format.md`, **Projects**).
