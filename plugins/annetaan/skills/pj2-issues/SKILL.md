---
name: pj2-issues
description: Takes the project to split from a number given, the project this conversation is on when it can be split, or the only one it could split, and otherwise asks, offering the projects with no sub-issue whose waited-on projects are all merged or closed without a merge, with the lowest-numbered one as the recommended one. Refuses a project that waits on one not yet merged. Has a planner split the project into tasks against the code and posts the split as a split proposal comment on the parent, with the decisions and the File this split box the user ticks on GitHub. On a later run, once they are ticked, has one issue writer per task draw that task in parallel, then files the parent, its blocked-by changes, the sub-issues with the blocked-by relationships inside the project, the run order in the parent's Order list and the titles, and labels the parent doing. The second of four skills, after pj1-plan and before pj3-doctor and pj4-running. Use it only when the user names this skill or invokes /annetaan:pj2-issues, because it creates and edits issues, relationships, labels and comments on GitHub.
---

# pj2-issues

The second of the four pj skills: it splits one project that `pj1-plan` filed into sub-issues, once every project it
waits on is merged.

You are the main session. **You do not design, and you do not write issue bodies.** A planner draws the split as a
split proposal, one issue writer per task draws that task, and you carry their output onto GitHub. **You ask the user
nothing in the conversation.** The user reaches the split only through the proposal on the parent: its decisions and
its `File this split` box are ticked on GitHub, and a comment on the parent asks for a change.

## Paths: `$ISSUES`

**`$ISSUES` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$ISSUES` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a
prompt for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$ISSUES` finds
them nothing.
Collapse the `..` in a path, so that the command text names `<plugin>/scripts/project.sh` and not
`$ISSUES/../../scripts/project.sh`. This holds in the prompts for sub-agents too.

**`<plugin>` below means `$ISSUES/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed, in the prompts for sub-agents too.

**Read `<plugin>/shared/format.md`, `<plugin>/shared/state.md` and `<plugin>/shared/between-skills.md`
before anything else.** `shared/format.md` is the only description of the parent issue, the run order, the sub-issue body,
the decisions, the relationships and the split proposal. `shared/state.md` is how `project.sh` reads a project and what
`--next` says comes next. `shared/between-skills.md` holds the labels, the titles, the comments and picking the project.
Everything below refers to them.

This skill uses these files:

- the script `<plugin>/scripts/project.sh`, written `project.sh` below
- the script `<plugin>/scripts/issue.sh`, written `issue.sh` below, the one writer to GitHub
  (`shared/between-skills.md`, **Writing to GitHub**)
- the script `<plugin>/scripts/level.sh`, written `level.sh` below
- the planner's role file `$ISSUES/roles/split.md`
- the issue writer's role file `$ISSUES/roles/issue.md`
- the judgement rules `<plugin>/shared/judgement.md`, which the planner and the writers read

**Language**: talk to the user in the user's language. Write issue and proposal text in the repository's language, as
`shared/format.md` says.

## Before you start

This skill creates and edits issues, relationships, labels and comments on GitHub. **Start it only when the user names
it or invokes `/annetaan:pj2-issues`.**

```bash
<plugin>/scripts/project.sh --start
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `issues-off`) and quote `message`. A non-zero exit stops it too: quote its message.
- On `ok`, keep `currentBranch` for **Drawing the split** step 1, which **Filing the split** runs too. It is null on a detached HEAD.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it. It creates no branch
  either: `pj4-running` creates the project's base branch (`shared/between-skills.md`, **The base branch**).

## The project

1. Pick it as `shared/between-skills.md` says under **Picking the project**. The project picked is `<P>`. Print
   `project #<P>` once, as **Picking the project** says. Run `mktemp -d` once for the whole run. `$TMP`
   below is the directory it printed. A shell variable does not outlive one command, so write the path in full each
   time. Run `git status --porcelain` once and keep its output. **Drawing the split** and **Filing the split**
   compare against it.
2. Read the project and what comes next (`shared/state.md`, **What comes next**).

   ```bash
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/project.sh <P> --next
   ```

   When either fails, quote its message and stop. Then act by `next` and `why`:

   - **`split` / `draft`**: no proposal yet, or the last one is stale. Go to **Drawing the split**.
   - **`user` / `split-proposal`**: the proposal waits for the user. Print its `url` on a line of its own, and what is
     left on it, from `parent.split`: the open decisions by count (`decisions.open`), the decisions with two boxes
     ticked by count (`decisions.contradictory`), and whether `File this split` is ticked (`approved`). Then end with
     the next action of **Drawing the split** step 6. No agent starts.
   - **`split` / `file`**: the proposal is approved. Go to **Filing the split**.
   - **`user` / `waits`**: list the entries of `parent.waitsOn` that are `OPEN` and not `merged`, say that they have
     to be merged into `<from>` first, and stop.
   - **Anything else**: the project has sub-issues or is closed. Say so. Give `/annetaan:pj3-doctor` as the next step
     when `issues` is not empty, or `/annetaan:cleanup <P>` for `cleanup`, and stop.
3. On the two `split` branches only, read the level before the first agent starts. The repository's level picks the
   model and the effort of the planner and the issue writers. `<root>` is `main` from `project.sh --start`.

   ```bash
   <plugin>/scripts/level.sh show <root>
   ```

   Read it as `<plugin>/shared/level.md` says.

## Drawing the split

This section runs on `split` / `draft`.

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
         prompt: "Read $ISSUES/roles/split.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md. Lint a proposal with <plugin>/scripts/project.sh --proposal-lint -\n\nParent: #<P>\n\nproject.sh <P>:\n<the JSON>\n\nLast proposal: <parent.split.url | none>\n\nWhy: draft\n\nRead the code: <the working tree | at origin/<from>>\n\nScratch: $TMP/scratch/split")
   ```

   `Why:` is `draft` here. **Filing the split** starts the planner with `ticked`, `split` or `parent`.

   `annetaan:pj-planner` ships with this plugin and takes its model and effort from the level, `agents.pj-planner` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
   When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-planner.fallback`.
3. **Run `git status --porcelain` again** when the planner returns. When it differs from the output kept in **The
   project**, stop and name the paths. A planner that changed the repository broke its role.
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
   ends the run with nothing written.
6. **Report.** The proposal's `url` from `ok` on a line of its own, then each task as `T<k> <title>  (after T2, T5)`
   with its `Judged alone:` line, the open decisions by count, the lines of `## Edges` or "none", and whether
   `## Parent` changes the parent body. Then the next action: tick the decisions and `File this split` on the proposal
   on GitHub, then run `/annetaan:pj2-issues <P>` again. A proposal whose `## Approval` reads `None.` (feasibility
   `no`) gives instead: answer on the parent with a comment, which makes the proposal stale, then run
   `/annetaan:pj2-issues <P>` again.

Nothing else reaches GitHub in this section. The planner is let go after the post.

## Filing the split

This section runs on `split` / `file`. The stops of `issue.sh` are in `shared/between-skills.md` under **Writing to
GitHub**.

1. **The proposal.** Keep `parent.updatedAt` as `<since>` and `parent.split.url` as `<url>`, both from the read in
   **The project**. Save the proposal's text, in one command:

   ```bash
   gh api "repos/{owner}/{repo}/issues/<P>/comments" --paginate --jq '.[] | select(.html_url == "<url>") | .body' > "$TMP/proposal.md"
   ```

   Then decide where the planner of step 3 and the writers of step 5 read the code, with the fetch and the
   comparison of **Drawing the split** step 1. A filing is a run of its own, so the draw's answer is not at hand.

2. **An `add` line.** When `## Edges` holds `- add #<Q>:`, the proposal holds no task (`add-with-tasks`). Add the edge,
   which checks the order itself.

   ```bash
   <plugin>/scripts/issue.sh relate <P> add <Q>
   ```

   Report that the project now waits on `#<Q>`, and that `/annetaan:pj2-issues <P>` runs again once `#<Q>` is merged,
   and end. A `cycle` stop has taken the edge back off: report it as a split error. A failure that starts
   `project.sh <P> failed` came from the read of the project before the write and wrote nothing, and one that starts
   `took #<P> blocked by #<Q> back off` came after the write and took the edge back off. Say which.
3. **A ticked option that is not the recommended one.** When a decision of the proposal is settled on a box without
   `(recommended)`, start the planner as **Drawing the split** step 2 does, with `Last proposal: <url>` and
   `Why: ticked`. It returns `holds`, and filing goes on, or a redrawn proposal, which goes through steps 4 and 5 of
   **Drawing the split** and ends the run with its report.
4. **The parent body that filing writes.**

   ```bash
   <plugin>/scripts/project.sh <P> --split-parent > "$TMP/<P>.md"
   ```

   A failure is quoted and stops the run.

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
         prompt: "Read $ISSUES/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. Lint a body with <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: draft\n\nParent: #<P>\nWaits on: <#Q, #R | none>\n\nThe parent body: $TMP/<P>.md\n\nThe split: the approved proposal, $TMP/proposal.md (<url>)\n\nRead the code: <the working tree | at origin/<from>>\n\nYour task: T<k>, \"<title>\".\n\nScratch: $TMP/scratch/T<k>")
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
   proposal goes through steps 4 and 5 of **Drawing the split** and ends the run with its report. Nothing is filed.
7. **Read again before the first write.** Run `git status --porcelain`. When it differs from the output kept in
   **The project**, stop and name the paths. Then read what comes next.

   ```bash
   <plugin>/scripts/project.sh <P> --next
   ```

   Anything but `split` / `file` stops the run with nothing written: a human ticked, commented or filed while the
   writers ran, and the next run reads it.
8. **The parent body.**

   ```bash
   <plugin>/scripts/issue.sh edit <P> --since <since> --body "$TMP/<P>.md"
   ```

   A `moved` stop ends the run with nothing filed: say that the parent changed while the split was filed. The next run
   builds the body again from GitHub's text. A `lint` stop is a failure of this step, since `--split-parent` builds
   the body from a linted proposal.
9. **The parent's edges.** One call per `- remove #<Q>:` line of `## Edges`, then read the project, and stop when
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
       say what was written, and stop.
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
       second one is reported. A `cycle` stop is reported as a split error and stops the run, as in step 10.1.
    4. **The titles** (`shared/between-skills.md`, **Titles**).

       ```bash
       <plugin>/scripts/issue.sh titles <P>
       ```

    No issue gets `ready` here. Only `pj3-doctor` adds it, after it has reviewed the whole project.

**When a command fails halfway**, or `issue.sh` stops on a reason these steps do not name, stop and tell the user what
was filed and what was not, with the numbers, and whether the parent body, its edges, its `doing` label, its `## Order`
and the titles were written. Never retry the whole run, or the issues double. A missing count or a missing `## Order`
is fixed by the next `pj3-doctor` run, and a missing `doing` is named in the report for the user to add to the parent
on GitHub.

Then check the result against the approved proposal:

```bash
<plugin>/scripts/project.sh <P>
<plugin>/scripts/project.sh <P> --order
```

The fields are in `shared/state.md` under **Reading a project**. Every task of the proposal is there, and its
`blockedBy` matches its `After:` line, with `<P>` as the `parent` of every blocker. The decision counts and the lint
match the bodies. Every sub-issue's `title` equals its `wantedTitle`. `parent.orderCheck.ok` is true with `missing`
empty, and `parent.baseExists` is false. `parent.labels` holds `doing`. `--order` finds no cycle. Report anything that
does not match.

## Report to the user

After filing:

- the parent issue URL, and that it carries the `doing` label
- the split proposal's URL, `<url>`, which holds what the parent body and its edges changed
- one line per sub-issue: its URL, title, the issues it waits on as `#<n>`, the open decisions by count and the model
  decisions by count
- one line saying that a comment on an issue overturns a model decision at the next `pj3-doctor` run, and that on an
  issue `pj3-doctor` has since labelled `ready` the user also takes `ready` off, because `pj4-running` never reads
  comments

Then the next steps, in this order:

1. `/annetaan:pj3-doctor`, right away. It reviews the whole project against the code and against each issue, has the
   writers fix what does not hold, and labels `ready` what is clear.
2. The user ticks the open decisions on GitHub. Each option says what it changes, so the body is all they need.
3. `/annetaan:pj3-doctor` again, after ticking.
4. `/annetaan:pj4-running`. It creates the base branch on its first start, works down the parent's `## Order`, and
   stops at the first issue that is not workable.

## After a context summary

Take `<P>` again from the last `project #<P>` line, run `project.sh --start` again for `main`, then
`level.sh show <root>`, and read `project.sh <P> --next`.

- A draw that did not post starts over.
- A filing that wrote nothing starts over.
- A filing that wrote the parent rebuilds where it stood from `project.sh <P>`: the open sub-issues carry their titles,
  so the tasks left are the ones without an issue. A planner or a writer whose handle is gone is started again.

## Rules

- **You do not design and you do not write issue bodies.** The planner and the issue writers do. You keep the
  lines above `## Goal` as they are and write `## Order`, and add nothing else. Titles come from the writers and from
  `wantedTitle` only.
- **You ask the user nothing in the conversation.** The split's decisions and its approval are boxes in the split
  proposal (`shared/format.md`, **The split proposal**).
- **Nothing but the split proposal reaches GitHub before its approval box is ticked.**
- **You create no branch.** `pj4-running` creates the base branch (`shared/between-skills.md`, **The base branch**).
- **Only you write to GitHub, and every write goes through `issue.sh`.** The sub-agents only read it, so the order and
  the numbers stay in one place.
- **Sub-issue edges stay inside the project.** Never between a parent and a sub-issue, and never between sub-issues
  of different projects.
- **A parent edge changes only through the `## Edges` of an approved proposal, and only while `parent.baseExists` is
  false** (`shared/format.md`, **Projects**).
- **Every body edit carries `--since`**, the `updatedAt` of the read the body was drawn against.
