# The cut

> This file is read by the main session of a run in mode `driven`, when its design session answers `Cut:`, and again after a context summary (`recover.md`). The paths it uses are the ones **Paths: `$FLOW`** in SKILL.md gives. `<n>` is the run's issue.

`Cut:` says that parts of issue `#<n>` can run in parallel and are unlikely to conflict. A planner cuts them into planned issues that block `#<n>`, and you file them. `#<n>` stays open: once they are merged, a run on it builds what is left, or closes it. You do not cut and you write no issue body: the planner does, because it read the code.

## When it runs

Only when `<WORKDIR>/prompts/design.md` holds a `Cut: allowed` line and no cut ended as `whole` in this run. Otherwise send the design session `The issue is not cut: design it whole` through **Sending to the design session** in `SKILL.md`, and go on at "When the design comes back" of **Design** in `from-issue.md`.

It asks for no approval: starting a drive in a repository with `express: true` is the user's consent to file these issues. `issue.sh cut` stops with `not-driven` unless `#<n>` is assigned to your login alone and carries `driving` and no `doing`.

## The planner

1. Run `git status --porcelain` in `<WT>` and keep its output. The planner reads the code there, at the default branch as the run started from it.
2. Run this, `<level>` the `level` of `<plugin>/scripts/flow.sh status <WT>`:

   ```bash
   <plugin>/scripts/settings.sh show <WT> <level>
   ```

   A non-zero exit ends as `whole`.

3. Start the planner with this prompt, every path written out. The roadmap is `none` because `#<n>` is still open, and its last run is the one that can take a roadmap entry out.

   ```
   Read <plugin>/skills/plan-issues/roles/plan.md first and follow the role it describes. The issue format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md.

   The request:
   issue #<n>. Read it with `gh issue view <n> --json title,body,comments`. The design session of its run found these parts: <the design session's `Cut:` line>

   Express: this run asks the user only a question that cannot be taken back, and cuts only into parts that can run in parallel and are unlikely to conflict.

   The roadmap, at origin/<base>:
   none

   Scratch: <WORKDIR>/scratch/plan
   ```

`runners.issue-planner` of the JSON picks how it starts:

- **`claude`**: `Agent(subagent_type: "annetaan:issue-planner", description: "issue plan", ...)` with that prompt and the `model` and `effort` of `agents.issue-planner`, and with its `fallback` when it cannot start, as `<plugin>/shared/settings.md` says. When that cannot start either, end as `whole`.
- **`agy`**: Write the prompt to `<WORKDIR>/cut/prompt.md` and start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <WT>`. A start that is `unavailable` or `error` goes to the `Agent` call above. A non-zero exit ends as `whole`.

**Every later turn goes the same way**: `SendMessage` to the agent, or on `agy` `resume` with the turn in `<WORKDIR>/cut/reply-<i>.md`, `<i>` one past the highest there, from 1. A failed turn on `agy` ends as `whole`. Keep the planner alive until the filing is over.

## The plan that comes back

Read every report of the planner this way, a revised one too:

1. **Run `git status --porcelain` in `<WT>` again.** When it differs from the output you kept, name the paths and end as `whole`.
2. **A feasibility of "no" or "conditional"** ends as `whole`.
3. **An open question with no `Only you know:` line** goes back to the planner, to be decided and recorded under `### Model decisions`.
4. **Each other open question** goes by the line that follows it:
   - `Answered: <option> (by model)`: ask nothing. The planner ticked that option in `## Decisions` of the planned issue, and the run of that issue reports the answer as its own.
   - `Cannot be taken back: <what>`: post it on `#<n>` and ask it, as **A question to the user** in `SKILL.md` says, and one with a `Try it:` line also as **A question to try** in `<plugin>/shared/between-skills.md` says. Nothing is filed until the answer is there. Send the answer to the planner, which returns the whole plan again. When nobody answers, the drive returns `#<n>` with a link to the question.
   - Neither line: back to the planner.
5. **Work out the stages.** A planned issue that waits on nothing is in stage 1, and every other one is one stage after the highest stage among those it waits on. Issues that wait on each other in a cycle, or an edge that names an id not in the plan, go back to the planner.
6. **A plan of one planned issue, or one in which every issue waits on the one before it**, ends as `whole`.
7. **Print the plan and go on to the filing**, without waiting for an answer: the goal, each planned issue with its cut reason, the stages with their edges, and each answer the planner took.

Getting it wrong: the planner asks which of two layouts a screen gets and recommends one, and the session asks the user. A layout can be changed later, so the recommended answer stands.

## Filing

Write the planner's bodies to `<WORKDIR>/cut/PI<j>.md` and the plan to `<WORKDIR>/cut/cut.json`, with `body` as an absolute path, `waitsOn` from the edges and `files` the lines of the planner's `Files:`, unchanged:

```json
{ "parts": [{ "id": "PI1", "title": "<title>", "body": "<WORKDIR>/cut/PI1.md", "waitsOn": [], "files": ["- `src/a.ts`: section readA", "- `src/b.ts`: wide"] }] }
```

One call files all of them. Never file one with `issue.sh planned`, which makes it no part of `#<n>`: it blocks nothing, and no drive starts it, because it does not take over the label `auto` of `#<n>`.

```bash
<plugin>/scripts/issue.sh cut <n> --plan <WORKDIR>/cut/cut.json
```

- **`ok`**: print each entry of `issues`, as **Issues in a report** in `<plugin>/shared/between-skills.md` says, and end as `cut`.
- **`lint`** or **`malformed`**: nothing was filed. Send `reasons` or `lines` to the planner, write what comes back, and run the call again.
- **`conflicting`**: nothing was filed. Send `pairs` to the planner to join, read what comes back as **The plan that comes back** says, write it, and run the call again. A second `conflicting` in the run ends as `whole`.
- **`halfway`**: end as `halfway`. Never run the call again, and repair nothing by hand.
- **`cut-before`**, or a non-zero exit: take **Whether it was cut** below.
- **Any other `stop`**, `not-parallel` among them: nothing was filed. Quote its message and end as `whole`.

## How it ends

- **`cut`**: the planned issues are filed, and the run did what it was for. Take **Ending with nothing changed** in `worktree.md`, which posts no reason here. Say which planned issues were filed, and that `#<n>` stays open and starts again once they are merged.
- **`whole`**: nothing was filed, and the run builds the issue whole. When `git status --porcelain` in `<WT>` differs from the output kept before the planner started, put the paths it names back first, because the run commits that tree. Then send the design session `The issue is not cut: design it whole` through **Sending to the design session** in `SKILL.md`, and go on at "When the design comes back" of **Design** in `from-issue.md`.
- **`halfway`**: `issue.sh cut` failed after its first write to `#<n>`. Take **Saying why the run stopped** in `from-issue.md` with the `message`, then **Report to the user** there. Remove nothing.

## Whether it was cut

The `**[plan-issues]** Cut` comment on `#<n>` says what was filed, also after a context summary:

```bash
gh issue view <n> --json comments
```

- **No such comment**: nothing was filed. After a non-zero exit of `issue.sh cut`, quote its message and end as `whole`. After a context summary that says the cut was under way, go on where it says the cut stood, or from **The planner**. Otherwise ask the design session for `<WORKDIR>/design.md` through **Sending to the design session** in `SKILL.md`.
- **`**[plan-issues]** Cut: complete`**: end as `cut`.
- **`**[plan-issues]** Cut: filing <k> of <total>`**: end as `halfway`. Without the `message` of `issue.sh cut`, write one that names the issues the comment lists and both ways on. To keep them, check that each blocks `#<n>` and is its sub-issue, then remove `ask` from them and from `#<n>`. To drop them, close them as not planned and remove `ask` from `#<n>`.
- **`gh` fails**: nobody knows what was filed. End as `halfway`, with its error as the `message`.

An issue with this comment is never designed whole by this run, because its parts would be built twice.
