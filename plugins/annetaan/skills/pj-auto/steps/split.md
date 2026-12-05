# The split step

> This file is read by `pj-auto`'s main session for a `split` step that `project.sh <P> --next` names. The paths it uses are the ones **Paths: `$AUTO`** in `SKILL.md` gives, and `$TMP` is the one from **The drive** in `SKILL.md`.

The split step splits one project that `pj-plan` filed into sub-issues, once every project it waits on is merged. It
designs nothing and writes no issue body: a planner draws the split, one issue writer per task draws that task, and the
main session carries their output onto GitHub in the same step. The user reaches the split only through the parent: a
decision only the user can settle is written into the parent's `## Decisions`, open when it cannot be taken back and
ticked `(by model)` on its recommendation otherwise, and ticked there on GitHub, and a comment on the parent asks for
a change.

At the start of the step, run `git status --porcelain` once and keep its output. Steps 3 and 7 compare against it.
`currentBranch` and `main` come from **The drive** in `SKILL.md`, and the level's `agents` and `runners` from
**The level** in `SKILL.md`.

## The split

This section runs on `split` / `file`: the project has no sub-issue and its parent holds no open decision. The stops
of `issue.sh` are in **Writing to GitHub** in `shared/between-skills.md`.

1. **Read the project and where the code is read.** Read the project, keep its JSON for the planner, and keep
   `parent.updatedAt` as `<since>`. When it fails, quote its message and end the step `stop`.

   ```bash
   <plugin>/scripts/project.sh <P>
   ```

   The planner and the writers draw against `<from>`, `parent.from` in the JSON, as it stands on origin, because the
   base branch is cut from it. Fetch it once:

   ```bash
   git fetch --quiet origin "+refs/heads/<from>:refs/remotes/origin/<from>"
   git status --porcelain
   git rev-parse HEAD origin/<from>
   ```

   When `<from>` is the branch checked out here (`currentBranch`), the tree is clean and both SHAs match, the
   sub-agents read the working tree. Otherwise their prompt says to read the code at `origin/<from>`.
2. **Start the planner.** **Keep it alive for the whole step**: the agent, or on `agy` its `conversationId`. Steps 4
   and 6 reach it through **Sending to the planner** below.

   ```
   Agent(subagent_type: "annetaan:pj-planner", description: "split #<P>",
         model: "<agents.pj-planner.model>", effort: "<agents.pj-planner.effort>",
         prompt: "Read $AUTO/roles/split.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md. Lint a split with <plugin>/scripts/project.sh --split-lint -\n\nParent: #<P>\n\nproject.sh <P>:\n<the JSON>\n\nRead the code: <the working tree | at origin/<from>>\n\nScratch: $TMP/scratch/split")
   ```

   `annetaan:pj-planner` ships with this plugin and takes its model and effort from the level, `agents.pj-planner` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
   When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-planner.fallback`.

   **The planner on agy.** With `runners.pj-planner` `agy`, Write the prompt of the `Agent` block above, the same text with
   `$AUTO`, `<plugin>`, `$TMP`, `<P>`, the `project.sh <P>` JSON and the "Read the code" line filled in, to
   `$TMP/split-prompt.md`, and run this in place of the `Agent` call:

   ```bash
   <plugin>/scripts/agy-agent.sh start --cwd <main> --prompt-file $TMP/split-prompt.md
   ```

   On `ok`, `text` is the split, and keep `conversationId` for the whole step. On `unavailable` or `error`, print
   `pj-planner: agy <status>: <reason>`, run the `Agent` call as written, with its fallback, and the rest of the step
   talks to that agent with `SendMessage`. A non-zero exit is quoted and ends the step `stop`. With `runners.pj-planner` `claude`,
   the `Agent` call runs and nothing of `agy` does.

   **Sending to the planner.** Every later turn of the step reaches the planner this one way. When the planner runs as
   the `annetaan:pj-planner` agent, send it with `SendMessage`. Otherwise Write the message to
   `$TMP/split-reply-<n>.md`, `<n>` counting from 1 within the step, and run:

   ```bash
   <plugin>/scripts/agy-agent.sh resume --id <conversationId> --cwd <main> --prompt-file $TMP/split-reply-<n>.md
   ```

   On `ok`, `text` is the planner's answer, the whole split again. On `unavailable` or `error`, end the step `stop`,
   quoting `reason`, and say nothing was written. A non-zero exit is quoted and ends the step `stop`.
3. **Run `git status --porcelain` again** when the planner returns. When it differs from the output kept at the start of the
   step, end the step `stop` and name the paths. A planner that changed the repository broke its role.
4. **Check the split.** Write the split the planner returned with Write to `$TMP/split.md`, and lint it.

   ```bash
   <plugin>/scripts/project.sh --split-lint "$TMP/split.md"
   ```

   For each `- add #<Q>:` line under `## Edges`, read the project it names.

   ```bash
   <plugin>/scripts/project.sh <Q>
   ```

   It has to succeed, with `parent.state` `OPEN` and `parent.merged` false. When it fails, for instance with `has no
   From: line`, `#<Q>` is no project and gets no edge (`shared/format.md`, **Relationships**). A `#<Q>` that is
   merged needs no edge, and one closed without a merge never merges.

   For the outcomes `tasks` and `decide`, build the parent body that the step writes:

   ```bash
   <plugin>/scripts/project.sh <P> --split-parent "$TMP/split.md" > "$TMP/<P>.md"
   ```

   A failure that names a `D<n>` goes back to the planner, as **Sending to the planner** in step 2 says. Any other
   failure is quoted and ends the step `stop`.

   Send each lint reason, each failed edge check and each numbering failure back to the planner, as **Sending to the
   planner** in step 2 says, and write the split it returns over the same file. Check again until the lint gives
   `ok` and every check holds.
5. **By `outcome`.** The lint names one of four (**The split** in `shared/format.md`).
   - **`no`**: end the step `stop` with the planner's why. Nothing is written.
   - **`wait`**: read again before the first write, as step 7 does. Then one call per `- remove #<Q>:` line, then
     one per `- add #<Q>:` line. `relate add` checks the order itself.

     ```bash
     <plugin>/scripts/issue.sh relate <P> remove <Q>
     <plugin>/scripts/issue.sh relate <P> add <Q>
     ```

     A `cycle` stop has taken the edge back off: report it as a split error and end the step `stop`. A failure that
     starts `project.sh <P> failed` came from the read of the project before the write and wrote nothing, and one
     that starts `took #<P> blocked by #<Q> back off` came after the write and took the edge back off. Say which, and
     end the step `stop`. Otherwise end the step `done`: the next `--next` reads `user` / `waits`.
   - **`decide`**: read again before the first write, as step 7 does. Then write the parent body with its open
     decisions and any `(by model)` ones, then one call per `- remove #<Q>:` line, and end the step `done`.

     ```bash
     <plugin>/scripts/issue.sh edit <P> --since <since> --body "$TMP/<P>.md"
     <plugin>/scripts/issue.sh relate <P> remove <Q>
     ```

     A `moved` stop ends the step `stop` with nothing written: say that the parent changed while the split was drawn.
     The next `--next` reads `user` / `decisions` with `issues` `[<P>]`.
   - **`tasks`**: go on with step 6.
6. **The issue writers.** Start one per task of the split, **all in one message**, so they run at the same time.
   They read the code and write, and none of them touches GitHub.

   ```
   Agent(subagent_type: "annetaan:pj-issue-writer", description: "issue T<k>",
         model: "<agents.pj-issue-writer.model>", effort: "<agents.pj-issue-writer.effort>",
         prompt: "Read $AUTO/roles/issue.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. Lint a body with <plugin>/scripts/project.sh. The judgement rules are in <plugin>/shared/judgement.md.\n\nMode: draft\n\nParent: #<P>\nWaits on: <#Q, #R | none>\n\nThe parent body: $TMP/<P>.md\n\nThe split: $TMP/split.md\n\nRead the code: <the working tree | at origin/<from>>\n\nYour task: T<k>, \"<title>\".\n\nScratch: $TMP/scratch/T<k>")
   ```

   `Waits on:` names the numbers of `parent.waitsOn` less the ones the split's `## Edges` removes. `annetaan:pj-issue-writer` ships with this plugin and takes its model and
   effort from the level, `agents.pj-issue-writer` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by
   instruction. When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with
   `agents.pj-issue-writer.fallback`.

   Each writer sends back a title and a body in the shape of **The sub-issue body** in `shared/format.md`, or a
   statement that the split or the parent does not hold. **Check every body.** Write each one to `$TMP/T<k>.md` as it
   comes back, and lint it.

   ```bash
   <plugin>/scripts/project.sh --lint "$TMP/T<k>.md"
   ```

   A writer may also send back `Parent decisions:`, the reversible decisions its task raised, ticked
   `(recommended) (by model)` (`roles/issue.md`). Write them to `$TMP/T<k>-decisions.md`. Step 9 writes them into the
   parent.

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

   **A writer says the split or the parent does not hold, or two bodies carry the same workaround.** Wait for every
   writer. Then send the live planner what each writer found, or the issues and the passages that carry the
   workaround, as **Sending to the planner** in step 2 says. Its new split goes through step 4, and on by its new
   outcome. For `tasks`, start new writers for the tasks that changed, or for every task when `## Parent` changed.
   This happens once per step: a second statement that the split or the parent does not hold, or a second shared
   workaround, ends the step `stop` with what the writers found and nothing filed.
7. **Read again before the first write.** Run `git status --porcelain`. When it differs from the output kept at the start of the
   step, end the step `stop` and name the paths. Then read what comes next.

   ```bash
   <plugin>/scripts/project.sh <P> --next
   ```

   Anything but `split` / `file` ends the step `stop` with nothing written: a human filed a sub-issue, added a wait
   or wrote a decision into the parent while the step ran, and the next drive reads it.
8. **The parent body.**

   ```bash
   <plugin>/scripts/issue.sh edit <P> --since <since> --body "$TMP/<P>.md"
   ```

   A `moved` stop ends the step `stop` with nothing filed: say that the parent changed while the split was filed. The next drive
   draws the split again from GitHub's text. A `lint` stop is a failure of this step, since `--split-parent` builds
   the body from a linted split.
9. **The parent's edges and the writers' decisions.** One call per `- remove #<Q>:` line of `## Edges`, then read the
   project, and end the step `stop` when `parent.startable` is not true. Then, for each `$TMP/T<k>-decisions.md` in
   task order, append its decisions to the parent with the `parent.updatedAt` of the latest read, and read the
   project again after each.

   ```bash
   <plugin>/scripts/issue.sh relate <P> remove <Q>
   <plugin>/scripts/project.sh <P>
   <plugin>/scripts/issue.sh decisions <P> --since <parent.updatedAt> --body "$TMP/T<k>-decisions.md"
   ```

   A `lint` stop goes back to the writer of `T<k>` with `SendMessage`, and its answer is written over the same file
   and appended again. A `moved` stop is handled as **Writing to GitHub** in `shared/between-skills.md` says for
   `decisions`. Anything else ends the step `stop` with what was written.

10. **The sub-issues, `doing`, `## Order` and the titles.**

    1. **The sub-issues, in dependency order**, so that every `--blocked-by` names an issue that already exists.
       Leave out `--blocked-by` when the task waits on nothing. Keep the mapping from `T<k>` to the `number` it
       prints as you go, because the next `--blocked-by` needs it.

       ```bash
       <plugin>/scripts/issue.sh sub <P> --title "<title>" --blocked-by <n>,<m> --body "$TMP/T<k>.md"
       ```

       A `lint` stop filed nothing: send its `reasons` to the writer of that task, as step 6 does with its own lint,
       and run the call again with the body that comes back.

       **A `cycle` stop**, from `sub` or from `relate` in step 9, means the split's order has a cycle. The edge is off
       again, and an issue `sub` filed stays, with the `number` the stop carries. Report the edge as a split error,
       say what was written, and end the step `stop`.
    2. **The label.** `issue.sh` makes sure `doing` exists.

       ```bash
       <plugin>/scripts/issue.sh label <P> --add doing
       ```

    3. **The run order.** Read the project, then write `## Order` with the parent's `updatedAt` from that read.
       `issue.sh order` writes the body `--order-body` prints (`shared/format.md`, **The run order**): `list` under
       `## Order`, one line `1. #<n>` per number, and when there is no `## Order` yet,
       the list between the `From:` line (or the `Roadmap:` line under it) and `## Goal`
       (`shared/format.md`, **The parent issue body**).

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

Then check the result against the split:

```bash
<plugin>/scripts/project.sh <P>
<plugin>/scripts/project.sh <P> --order
```

The fields are in **Reading a project** in `shared/state.md`. Every task of the split is there, and its
`blockedBy` matches its `After:` line, with `<P>` as the `parent` of every blocker. The decision counts and the lint
match the bodies. Every sub-issue's `title` equals its `wantedTitle`. `parent.orderCheck.ok` is true with `missing`
empty, and `parent.baseExists` is false. `parent.labels` holds `doing`. `--order` finds no cycle. Anything that does
not match ends the step `stop`, naming it.

## Ending the step

Print `step <i> ended done` or `step <i> ended stop <one line>`. The planner and the writers are let go, and an `agy`
planner's `conversationId` is not used again.

The step ends `done` when:

- the sub-issues, `doing`, `## Order` and the titles are written for the outcome `tasks`, and the check against the
  split matches
- the parent body with its open decisions, and its `remove` edges, are written for the outcome `decide`
- the `remove` and `add` edges are written for the outcome `wait`

Every ending not on this list is a stop, the outcome `no` included.

The step's line in the drive's report holds:

- after `tasks`: the parent issue URL with its `doing` label, one line per sub-issue (its URL, title, the issues it
  waits on as `#<n>`, the open decisions by count and the model decisions by count), and that a comment on an issue
  overturns a model decision at the next doctor step, while on an issue labelled `ready` the user also takes `ready`
  off, because the issue step never reads comments. Then one line per model decision the planner added or changed
  under the parent's `### Model decisions`, with the parent's URL, and that a comment on the parent overturns one at
  the next doctor step; once the issues are labelled `ready`, the user also takes `ready` off one of them so that the
  doctor step runs. Then one line per entry of `parent.modelDecisions` the step wrote, as `<parent URL> D<k>
  <question>: <option>`, and that ticking another option on the parent overturns it until the project's pull request
  merges.
- after `decide`: the parent's URL, and one line per new open decision as `<parent URL> D<k> <question>`, then the
  `(by model)` ones as after `tasks`.
- after `wait`: that the project now waits on `#<Q>`.
- after `no`: the planner's why, and that the answer goes on the parent, as an edit or a comment, before
  `/annetaan:pj-auto <P>` runs again.
- after a stop: what was filed and what was not.

## Rules of the step

- **The step designs nothing and writes no issue body.** The planner and the issue writers do. It keeps the
  lines above `## Goal` as they are and writes `## Order`, and adds nothing else. Titles come from the writers and from
  `wantedTitle` only.
- **Nothing reaches GitHub before the split lints with an outcome.**
- **The step creates no branch.** The issue step creates the base branch (`shared/between-skills.md`, **The base branch**).
- **Sub-issue edges stay inside the project.** Never between a parent and a sub-issue, and never between sub-issues
  of different projects.
- **A parent edge changes only through the split's `## Edges`, under the drive's approval, and only while
  `parent.baseExists` is false** (`shared/format.md`, **Projects**).
