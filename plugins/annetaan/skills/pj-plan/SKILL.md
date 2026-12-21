---
name: pj-plan
description: Starts a project on GitHub. Has a planner cut a large request, usually one initiative from the repository's roadmap file, into projects shown in stages that can run in parallel, asks the plan-level questions, and files one issue labelled `project` per project, holding its Goal, Design, Decisions and Out of scope, with the dependencies between projects as native blocked-by relationships. Each project is then carried by one workflow run. Use it only when the user names this skill or invokes /annetaan:pj-plan, because it creates issues, relationships and labels on GitHub. Do not use it for a change a reviewer can judge as one pull request.
---

# pj-plan

This skill turns a large request, usually one initiative from the repository's roadmap file (`shared/format.md`, **The roadmap file**), into one or more projects, each one issue, with the
dependencies between them. One `workflow` run carries each project later, and cuts it into tasks then.

You are the main session. **You do not write code, and you do not design on your own.** A planner draws the whole,
and you carry its output to the user and onto GitHub.

## Paths: `$PLAN`

**`$PLAN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$PLAN` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a prompt
for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$PLAN` finds them
nothing.

**`<plugin>` below means `$PLAN/../..`**, the plugin's directory. Like `$PLAN`, write it as the real absolute path,
never literally, in the prompts for sub-agents too. Collapse its `..`, so that the command text names
`<plugin>/scripts/level.sh` and not `$PLAN/../../scripts/level.sh`. A permission rule matches the text of the command.
The script `<plugin>/scripts/level.sh` is written `level.sh` below.

## Read first

Read these sections before anything else:

- **Projects** in `<plugin>/shared/format.md`
- **Relationships** in `<plugin>/shared/format.md`
- **The project issue body** in `<plugin>/shared/format.md`
- **Writing bodies** in `<plugin>/shared/format.md`
- **Commands** in `<plugin>/shared/between-skills.md`
- **Issues in a report** in `<plugin>/shared/between-skills.md`

Read any other section of those files where this file names it.

**Language**: talk to the user in the user's language. Write issue text in the repository's language (**Writing
bodies** in `shared/format.md`).

## Before you start

This skill creates issues, relationships and labels on GitHub. **Start it only when the user names it or invokes
`/annetaan:pj-plan`.**

```bash
<plugin>/scripts/project.sh --start
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `issues-off`) and quote `message`. A non-zero exit stops it too: quote its message.
- On `ok`, keep `defaultBranch`, written `<default>` below. Every project starts from it and is merged into it.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it. It creates no branch
  either.
- Run `mktemp -d` once. `$TMP` below is the directory it printed. A shell variable does not outlive one command, so
  write the path in full each time.
- Run `git status --porcelain` and keep its output. Phase 1 compares against it.

### The level

The repository's level picks the model and the effort of the planner. `<root>` is `main` from
`project.sh --start`.

```bash
<plugin>/scripts/level.sh show <root>
```

Read it as `<plugin>/shared/level.md` says. `pj-planner` can run on `agy`, as step 7 of `<plugin>/shared/level.md`
says, with `<dir>` `<root>`. `runners.pj-planner` of the kept JSON decides it.

### The roadmap

Read it at the default branch on origin, where every project starts, and nowhere else.

```bash
git fetch --quiet origin "+refs/heads/<default>:refs/remotes/origin/<default>"
<plugin>/scripts/project.sh --roadmap origin/<default>
```

- A non-zero exit of either stops the skill: quote its message.
- `ok` true: keep the JSON for the planner's prompt and for phase 3.
- The only reason is `no-file`: the repository has no roadmap. Keep `none`.
- Anything else: stop, whatever the request is, and do not rewrite the file yourself. Tell the user:
  - each entry of `reasons`: its `code`, its `line` and `heading` where it has them, and its `fix` as printed. On
    `several-files`, name the paths in `files` too.
  - what a rewrite has to respect, all four every time:
    - One initiative is one `## ` section with a unique heading.
    - Only the structure changes, and every sentence stays.
    - A heading that an open project names on its `Roadmap:` line keeps its text.
    - The fix has to be on the default branch of origin before `/annetaan:pj-plan` runs again.
  - how to check it: `<plugin>/scripts/project.sh --roadmap` with no ref, run in the repository, checks the file in the
    working tree, and the rewrite is done when `ok` is true.
- The request says that it is an entry of the roadmap, and `entries` lacks it or `none` is kept: stop. Say that the
  roadmap on origin's `<default>` must carry the entry first. An entry only in the working tree or on another branch is
  not there when the project starts.

## Phase 1: the overall design

Hand the user's request to the planner as it was written.

```
Agent(subagent_type: "annetaan:pj-planner", description: "project plan",
      model: "<agents.pj-planner.model>", effort: "<agents.pj-planner.effort>",
      prompt: "Read $PLAN/roles/plan.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md.\n\nThe request:\n<the user's request, verbatim>\n\nThe roadmap, at origin/<default>:\n<the --roadmap JSON | none>\n\nScratch: $TMP/scratch/plan")
```

`annetaan:pj-planner` ships with this plugin and takes its model and effort from the level, `agents.pj-planner` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-planner.fallback`.

**The planner on agy.** With `runners.pj-planner` `agy`, write the prompt of the block above, filled in, to
`$TMP/plan-prompt.md`, and start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <root>`. On `ok`,
`text` is the plan. A non-zero exit stops the skill.

**Sending to the planner.** Every later turn reaches the planner this one way: `SendMessage` to the
`annetaan:pj-planner` agent, or on `agy` `resume` with the turn in `$TMP/plan-reply-<n>.md`, `<n>` counting from 1
over the whole run. A failed turn on `agy` stops as **When a command fails halfway** in phase 3 says. Before phase 3,
that means saying nothing was filed.

When the plan comes back:

- **Run `git status --porcelain` again.** When it differs from the output kept before you started, stop and name the
  paths. A planner that changed the repository broke its role.
- **If feasibility is "no" or "conditional"**, hand that to the user and wait.
- **When the plan comes back with `Roadmap: <heading>` and no entry of the kept JSON has that heading**, send it back
  to the planner, saying the heading is no entry of the roadmap.
- **An open question with no `Only you know:` line** goes back to the planner, to be decided and recorded under
  `### Model decisions` (`shared/judgement.md`, **What a human is asked**).
- **Ask the open questions now**, with `AskUserQuestion`, **four to a call**, in as many calls as it takes, in the
  order the planner gives them, and a question that carries a `Try it:` line as **A question to try** in
  `<plugin>/shared/between-skills.md` says. These are the plan-level questions, the ones that change the cut into projects, an
  edge between projects, or a project's `## Design`. The questions on how one project is built wait for its `workflow` run. Send the answers to the
  planner. The revised report carries each answer as a settled decision in the `## Decisions` of
  the project it belongs to, as `roles/plan.md` assigns it.

**Keep the planner alive until phase 3 ends**: the agent, or on `agy` its `conversationId`.

## Phase 2: approval

Present the projects and the edges between them, then ask for approval. **Nothing has been written to GitHub yet**,
and this is the last point where changing the cut costs nothing.

**Work out the stages first.** A project that waits on nothing is in stage 1. Every other project is one stage after
the highest stage among the projects it waits on. Send the plan back to the planner, and show the
user nothing yet, when the projects wait on each other in a cycle, or an
edge names a project that is not in the plan. Otherwise show and file the projects by stage, and by `PJ` id within a
stage. That is the file order below.

When the planner returned a heading, pick the **carrier** of the roadmap entry: the last-stage project with the
lowest `PJ` id (`shared/format.md`, **Projects**).

Show:

- the goal of the whole request, in a few lines
- the plan-level decisions the user settled in phase 1, one line each
- the model decisions of every project's `### Model decisions`, one line each with the project it belongs to, and one
  line saying that "Change something first" overturns any of them
- each project as `PJ<j> <title>`, its goal in one line, and its cut reason as the planner returned it, in one line:
  `whole`, or `decision`, `risk` or `parallel` with why. Then one line saying that "Change something first" can still
  cut a project smaller
- the stages, in this shape, each edge with the planner's reason:

  ```
  Stage 1 (parallel): PJ1 Retry settings / PJ3 Logging cleanup
  Stage 2: PJ2 Admin screen  (waits on PJ1 — needs RetrySettings)
  Stage 3: PJ4 ...           (waits on PJ2, PJ3 — conflict: src/worker/)
  ```

  and one line saying that the reasons stay in this conversation. Only the relationship between the issues is
  filed
- one line saying that each project becomes one pull request into `<default>`, the default branch, opened
  by one `workflow` run, that a project can start only once every project it waits on is merged, and that merging is the user's job, or
  `/annetaan:ex-workflow`'s in a repository that turned express mode on
- one line on the roadmap: `PJ<j>` carries the roadmap entry `<heading>` of `<path>`, and the last task of its run removes the
  entry; or that the request is no roadmap entry
- the label this run will create, `project` (**Labels** in `shared/between-skills.md`), or that the repository already
  has it and it will be reused

```
AskUserQuestion: Create these projects on GitHub?
  - Create them - N projects
  - Change something first
```

"Change something first" goes to the planner, and the revised plan comes back here. Ask again then.

## Phase 3: filing

`$TMP` is the directory from **Before you start**. Write the planner's body of each project there as `$TMP/PJ<j>.md`. Then
file the projects in the file order from phase 2, one call each.

```bash
<plugin>/scripts/issue.sh project --title "<project title>" --blocked-by <Q>,<R> --body "$TMP/PJ<j>.md"
```

`--blocked-by` names the issues of the projects it waits on. Leave it out when it waits on nothing. On the carrier,
add `--roadmap "<path>" "<heading>"`, `<path>` the `path` of the kept JSON and the heading quoted as one argument.
`issue.sh` (`shared/between-skills.md`, **Writing to GitHub**) files the issue labelled `project` with the planner's body,
and on the carrier the line ``Roadmap: `<path>` <heading>`` above it, in one write, and prints `number` and `url`.
Keep the mapping from `PJ<j>` to `number` as you go, because the next `--blocked-by` needs it.

**Every project another one waits on is filed first.** `--blocked-by` names an issue that is already filed. No branch is
created here.

**A `lint` stop** filed nothing for that project: the body fails `project.sh --lint`. Send
its `reasons` to the planner, write the body that comes back to `$TMP/PJ<j>.md`, and run the call
again.

**When a command fails halfway**, or `issue.sh` stops on a reason this phase does not name, stop and tell the user
what was filed and what was not, with the numbers, which project has its `Roadmap:` line, and which relationships
were added. Never retry the whole run, or the issues double.

Then check the result once per project, against the plan the user approved:

```bash
<plugin>/scripts/project.sh <P>
```

`project.sh --help` gives the fields. `labels` holds `project` and `lint` is `[]`. The numbers in `waitsOn` are the
issues of the projects this one waits on in the plan. `startable` is true exactly for the projects of stage 1. `roadmap`
has that `path` and `entry` on the carrier and is null on every other project. Report anything that does not match.

## Report to the user

One block per project, in the file order:

- the issue URL
- the projects it waits on, as `#<Q>`
- on the carrier: it carries the roadmap entry `<heading>`, and the last task of its run removes the entry from `<path>` in the
  project's pull request, so the roadmap needs no edit by hand

Then the stages again, with the issue URLs in place of the `PJ` ids.

Then the next steps, in this order:

1. `/annetaan:workflow #<P>` for each project that can start. The projects of stage 1 can go in any order. The run asks
   the decisions still open, builds the project in one pull request, and leaves its merge to the user.
2. Once a project's pull request is merged, which closes its issue, `/annetaan:cleanup <n>`, `<n>` the number of that
   pull request, tidies up what the run left behind. The projects that waited on it can start then, each with
   `/annetaan:workflow #<P>`.

## Rules

- **You do not design and you do not write issue bodies.** The planner does. A body you write yourself never passed
  through anyone who read the code. The `Roadmap:` line that `issue.sh project` writes on the carrier is the one line you add.
- **Nothing reaches GitHub before the phase 2 approval.** Labels included.
- **You create no branch and no issue but the projects.** A `workflow` run cuts its project into tasks.
- **Only you write to GitHub, and only through `issue.sh`.** The planner only reads it, so the order and the numbers stay in one
  place.
- **Dependencies between projects go into blocked-by between their issues only**, never into a body
  (**Relationships** in `shared/format.md`).
- After a context summary, run `<plugin>/scripts/project.sh --start` again for `main` and `defaultBranch`, then `level.sh show <root>`.
  When the planner runs on `agy`, take `conversationId` from the conversation.
