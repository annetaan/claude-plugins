# Express mode

> This file is read by the main session of an express `workflow` run that loaded this skill with `mode=express #<n>` in its args, `<n>` the run's issue. `$PLAN` and `<plugin>` are the ones **Paths: `$PLAN`** in SKILL.md gives. `<WT>` and `<WORKDIR>` are the run's.

The run's design session found parts of issue `#<n>` that can run in parallel. This mode files them as planned issues that block `#<n>`, and asks the user only a question that cannot be taken back. `#<n>` stays open: once they are merged, a run on it builds what is left, or closes it.

Each section below replaces the step of the same name in `SKILL.md`. Every other step runs as written, except **The roadmap**, **Report to the user** and any step that hands something to the user or stops the skill: such a stop ends as `whole` below.

## How it ends

The mode ends in one of three ways, and the run goes on from there as **A cut, or nothing left** in `<plugin>/skills/workflow/standalone.md` says.

- **`cut`**: `issue.sh cut` printed `ok`. The planned issues are filed.
- **`whole`**: nothing was filed, because the plan has no parallel parts or something failed before the first write. The run builds the issue whole. When `git status --porcelain` in `<WT>` differs from the output kept before the planner started, put the paths it names back first, because the run commits that tree.
- **`halfway`**: `issue.sh cut` failed after its first write to `#<n>`. Keep its `message`.

## Before you start

Only a run that `ex-drive` started loads this mode, and `issue.sh cut` stops with `not-driven` unless the issue is assigned to your login alone and carries `driving` and no `doing`. Starting `ex-drive` in a repository with `express: true` is the user's consent to file these issues without an approval.

Run the steps of `SKILL.md` from `<WT>`, with `<root>` as `<WT>`, whose tree is the default branch as the run started from it.

## The settings

Run `<plugin>/scripts/settings.sh show <WT> <level>`, `<level>` the level of the run. The planner takes its model, effort and runner from it, as `SKILL.md` says.

## Phase 1: the overall design

Give the planner the prompt of `SKILL.md` with these two parts written as follows, and `none` as the roadmap. No planned issue of a cut carries a `Roadmap:` line: `#<n>` is still open, and its last run is the one that can take an entry out.

```
The request:
issue #<n>. Read it with `gh issue view <n> --json title,body,comments`. The design session of its run found these parts: <the design session's `Cut:` line>

Express: this run asks the user only a question that cannot be taken back, and cuts only into parts that can run in parallel.
```

When the plan comes back, check the tree and the `Only you know:` lines as `SKILL.md` says. Then, for each open question:

- **`Answered: <option> (by model)`**: ask nothing. The planner ticked that option in `## Decisions` of the planned issue, with a `Decided:` line that ends in `(by model)`, and the run of that issue reports the answer as its own.
- **`Cannot be taken back: <what>`**: write it into `<WORKDIR>/questions.md` and ask it, as **A question to the user** in `<plugin>/skills/workflow/SKILL.md` says. Nothing is filed until the answer is there. `ex-drive` returns `#<n>` with the question when nobody answers. An answer goes to the planner, as in `SKILL.md`.
- **Neither line**: back to the planner.

Getting it wrong: the planner asks which of two layouts a screen gets and recommends one, and the session asks the user. A layout can be changed later, so the recommended answer stands.

## Phase 2: approval

Ask for no approval. Work out the stages, and send a cycle or an unknown id back to the planner, as `SKILL.md` says. A plan of one planned issue, or one in which every issue waits on the one before it, ends as `whole`. Otherwise print the goal, each planned issue with its cut reason, the stages with their edges, and each answer the planner took, and go on.

## Phase 3: filing

Write the planner's bodies to `$TMP/PI<j>.md` and the plan to `$TMP/cut.json`, with `body` as an absolute path and `waitsOn` from the edges:

```json
{ "parts": [{ "id": "PI1", "title": "<title>", "body": "<$TMP>/PI1.md", "waitsOn": [] }] }
```

One call files all of them. Never file one with `issue.sh planned`, which blocks nothing and lets a drive start it at once.

```bash
<plugin>/scripts/issue.sh cut <n> --plan <$TMP>/cut.json
```

- **`ok`**: print each entry of `issues`, as **Issues in a report** in `<plugin>/shared/between-skills.md` says, and end as `cut`.
- **`lint`** or **`malformed`**: nothing was filed. Send `reasons` or `lines` to the planner, write what comes back, and run the call again.
- **`halfway`**: end as `halfway`. Never run the call again, and repair nothing by hand.
- **`cut-before`**, or a non-zero exit: take **Whether it was cut** below.
- **Any other `stop`**, `not-parallel` among them: nothing was filed. Quote its message and end as `whole`.

## Whether it was cut

The `**[plan-issues]** Cut` comment on `#<n>` says what was filed, also after a context summary:

```bash
gh issue view <n> --json comments
```

- **No such comment**: nothing was filed. After a non-zero exit, quote its message and end as `whole`. After a context summary, go on where the summary says this mode stood, or from **Phase 1: the overall design**.
- **`**[plan-issues]** Cut: complete`**: end as `cut`.
- **`**[plan-issues]** Cut: filing <k> of <total>`**: end as `halfway`. Without the `message` of `issue.sh cut`, write one that names the issues the comment lists and both ways on. To keep them, check that each blocks `#<n>` and is its sub-issue, then remove `ask` from them and from `#<n>`. To drop them, close them as not planned and remove `ask` from `#<n>`.
- **`gh` fails**: nobody knows what was filed. End as `halfway`, with its error as the `message`.

An issue with this comment is never designed whole by this run, because its parts would be built twice.
