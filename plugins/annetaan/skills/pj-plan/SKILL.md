---
name: pj-plan
description: Starts a project on GitHub. Has a planner design a large request, usually one initiative from the repository's roadmap file, in broad strokes and cut it into projects, asks the plan-level questions, and shows the projects in stages, where the projects of one stage can run in parallel. Per project files a parent issue labelled `project` that holds its Goal, Design, Decisions and Out of scope, with the dependencies between projects as native blocked-by relationships between the parents. Each parent's `From:` line names the branch the user picks, its base branch is `pj/<parent number>`, and pj-auto creates the base branch later. Files no sub-issue. pj-auto splits a project into tasks once every project it waits on is merged. Use it only when the user names this skill or invokes /annetaan:pj-plan, because it creates issues, relationships and labels on GitHub. Do not use it for a change a reviewer can judge as one pull request.
---

# pj-plan

This skill turns a large request, usually one initiative from the repository's roadmap file (`shared/format.md`, **The roadmap file**), into one or more projects, each a parent issue, with the
dependencies between them. `pj-auto` splits each project into sub-issues later.

You are the main session. **You do not write code, and you do not design on your own.** A planner draws the whole,
and you carry its output to the user and onto GitHub. No issue writer runs in this skill.

## Paths: `$PLAN`

**`$PLAN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$PLAN` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a prompt
for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$PLAN` finds them
nothing.

**`<plugin>` below means `$PLAN/../..`**, the plugin's directory. Like `$PLAN`, write it as the real absolute path,
never literally, in the prompts for sub-agents too. Collapse its `..`, so that the command text names
`<plugin>/scripts/level.sh` and not `$PLAN/../../scripts/level.sh`. A permission rule matches the text of the command.
The script `<plugin>/scripts/level.sh` is written `level.sh` below.

**Read `<plugin>/shared/format.md` and `<plugin>/shared/between-skills.md` before anything else.** `shared/format.md` is the only description
of the parent issue, the sub-issue body, the decisions and the relationships. `shared/between-skills.md` holds the labels,
the base branch and picking the project. Everything below refers to them.

**Language**: talk to the user in the user's language. Write issue text in the repository's language, as `shared/format.md`
says.

## Before you start

This skill creates issues, relationships and labels on GitHub. **Start it only when the user names it or invokes
`/annetaan:pj-plan`.**

```bash
<plugin>/scripts/project.sh --start
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `issues-off`) and quote `message`. A non-zero exit stops it too: quote its message.
- On `ok`, keep `defaultBranch` and `currentBranch` for phase 2. `currentBranch` is null on a detached HEAD.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it. It creates no branch
  either: `pj-auto` creates each project's base branch (`shared/between-skills.md`, **The base branch**).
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

```bash
<plugin>/scripts/project.sh --roadmap
```

- `ok` true: keep the JSON for the planner's prompt.
- The only reason is `no-file`: the repository has no roadmap. Keep `none`.
- Anything else: stop, name the reason codes and point the user to `/annetaan:pj-roadmap`. This holds whatever the
  request is.

## Phase 1: the overall design

Hand the user's request to the planner as it was written.

```
Agent(subagent_type: "annetaan:pj-planner", description: "project plan",
      model: "<agents.pj-planner.model>", effort: "<agents.pj-planner.effort>",
      prompt: "Read $PLAN/roles/plan.md first and follow the role it describes. The project format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md.\n\nThe request:\n<the user's request, verbatim>\n\nThe roadmap:\n<the --roadmap JSON | none>\n\nScratch: $TMP/scratch/plan")
```

`annetaan:pj-planner` ships with this plugin and takes its model and effort from the level, `agents.pj-planner` of the `level.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
When it cannot start, spawn it again as `<plugin>/shared/level.md` says, with `agents.pj-planner.fallback`.

**The planner on agy.** With `runners.pj-planner` `agy`, write the prompt of the block above, the same text with `$PLAN`,
`<plugin>`, `$TMP` and the request filled in, to `$TMP/plan-prompt.md`, and run this in place of the `Agent` call:

```bash
<plugin>/scripts/agy-agent.sh start --cwd <root> --prompt-file $TMP/plan-prompt.md
```

On `ok`, `text` is the plan, and keep `conversationId` until phase 3 ends. On `unavailable` or `error`, print
`pj-planner: agy <status>: <reason>` and run the `Agent` call as written, with its fallback. A non-zero exit is quoted
and stops the skill. With `runners.pj-planner` `claude`, the `Agent` call runs and nothing of `agy` does.

**Sending to the planner.** Every later turn reaches the planner this one way. When the planner runs as the
`annetaan:pj-planner` agent, send it with `SendMessage`. Otherwise write the message to `$TMP/plan-reply-<n>.md`, `<n>`
counting from 1 over the whole run, and run:

```bash
<plugin>/scripts/agy-agent.sh resume --id <conversationId> --cwd <root> --prompt-file $TMP/plan-reply-<n>.md
```

On `ok`, `text` is the planner's answer. On `unavailable` or `error`, stop as **When a command fails halfway** in phase
3 says, quoting `reason`. Before phase 3, that means saying nothing was filed. A non-zero exit is quoted and stops the
skill.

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
  edge between projects, or a parent's `## Design`. The questions that split a project into tasks wait for `pj-auto`'s split step. Send the answers to the
  planner. The revised report carries each answer as a settled decision in the `## Decisions` of the parent of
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
- the model decisions of every parent's `### Model decisions`, one line each with the project it belongs to, and one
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

  and one line saying that the reasons stay in this conversation. Only the relationship between the parents is
  filed
- one line saying that each project's base branch `pj/<P>` is created by `pj-auto` on its first start on that
  project, from the tip of the branch picked below, and that `pj-auto` splits a project into tasks only once every
  project it waits on is merged into that branch. Once every sub-issue of a project is closed, `pj-auto` opens
  the pull request that takes its base branch back, and merging it is the user's job
- one line on the roadmap: `PJ<j>` carries the roadmap entry `<heading>` of `<path>`, and its last task removes the
  entry; or that the request is no roadmap entry
- the label this run will create from `shared/between-skills.md`, `project`, or that the repository already has it and it
  will be reused

Ask both questions in one call.

```
AskUserQuestion:
  1. Create these projects on GitHub?
     - Create them - N projects
     - Change something first
  2. Which branch do the projects start from?
     - <default> (recommended) - the default branch
     - <current> - the branch checked out here, offered only when there is one and it is another branch
```

"Change something first" goes to the planner, and the revised plan comes back here. Ask both
questions again then.

The answer to the second question is `<from>`. "Other" takes any branch name. Check that origin has it before
anything else runs, and ask again when it does not:

```bash
git ls-remote --exit-code --heads origin <from>
```

When there is a heading, read the roadmap on `<from>` as well:

```bash
git fetch --quiet origin "+refs/heads/<from>:refs/remotes/origin/<from>"
<plugin>/scripts/project.sh --roadmap origin/<from>
```

It must print `ok` true and an entry with that heading. Otherwise stop with nothing filed. Say what it printed, and
that the roadmap on `<from>` must carry the entry first, through `/annetaan:pj-roadmap` when the reasons are format
codes. Keep `path` from this output.

## Phase 3: filing

`$TMP` is the directory from **Before you start**. Write the planner's parent body of each project there as `$TMP/PJ<j>.md`. Then
file the parents in the file order from phase 2, one call each.

```bash
<plugin>/scripts/issue.sh parent --title "<project title>" --from <from> --blocked-by <Q>,<R> --body "$TMP/PJ<j>.md"
```

`--blocked-by` names the parents of the projects it waits on. Leave it out when it waits on nothing. On the carrier,
add `--roadmap "<path>" "<heading>"`, the heading quoted as one argument. `issue.sh` (`shared/between-skills.md`, **Writing
to GitHub**) files the parent labelled `project` with the line ``From: `<from>` ``, and on the carrier the line
``Roadmap: `<path>` <heading>`` under it, above the planner's body, in one write, and prints `number` and `url`.
Keep the mapping from `PJ<j>` to `number` as you go, because the next `--blocked-by` needs it.

**Every parent a project waits on is filed first.** `--blocked-by` names a parent that is already filed, and
`project.sh` reads an open blocker of a parent as a project only when it carries the `project` label and its body has
the `From:` line. No branch is created here.

**A `lint` stop** filed nothing for that parent: the body with its two lines fails `project.sh --parent-lint`. Send
its `reasons` to the planner, write the body that comes back to `$TMP/PJ<j>.md`, and run the call
again.

No issue gets `ready` here, and no title carries a count. A parent's title never does.

**When a command fails halfway**, or `issue.sh` stops on a reason this phase does not name, stop and tell the user
what was filed and what was not, with the numbers, which parent has its `Roadmap:` line, and which relationships
were added. Never retry the whole run, or the issues double.

Then check the result once per parent, against the plan the user approved:

```bash
<plugin>/scripts/project.sh <P>
<plugin>/scripts/project.sh <P> --order
```

The fields are in **Reading a project** in `<plugin>/shared/state.md`. `parent.base` is `pj/<P>`, `parent.from` is
`<from>`, `parent.baseExists` is false, and `issues` is `[]`. The numbers in `parent.waitsOn` are the parents of the
projects this one waits on in the plan. `parent.startable` is true exactly for the projects of stage 1. `--order`
succeeds and prints empty lists. `parent.roadmap` has that `path` and `entry` on the carrier, with `tasks` empty,
`task` null and `onBase` null, because the base branch does not exist yet, and is null on every other parent. Report
anything that does not match.

## Report to the user

One block per project, in the file order:

- the parent issue URL
- the base branch `pj/<P>` and `<from>`, saying the branch is not created yet
- the parents of the projects it waits on, as `#<Q>`
- on the carrier: it carries the roadmap entry `<heading>`, and its last task removes the entry from `<path>` in the
  project's pull request, so the roadmap needs no edit by hand

Then the stages again, with the parent issue URLs in place of the `PJ` ids.

Then the next steps, in this order:

1. `/annetaan:pj-auto <P>` for each project that can start. The projects of stage 1 can go in any order. The drive
   splits the project and files its sub-issues, and stops for the user only on a decision only the user can settle
   that cannot be taken back, ticked on the parent, going ahead on its recommendation for one that can, then goes on
   until it needs the user.
2. Once a project's pull request into `<from>` is merged, `/annetaan:cleanup <P>` closes the parent and names the
   projects that can start next, as `/annetaan:pj-auto <P>`.

## Rules

- **You do not design and you do not write issue bodies.** The planner does. A body you write yourself never passed
  through anyone who read the code. The `From:` line and the `Roadmap:` line that `issue.sh parent` writes are the lines you add, and you add
  nothing else.
- **Nothing reaches GitHub before the phase 2 approval.** Labels included.
- **You create no branch.** `pj-auto` creates every base branch (`shared/between-skills.md`, **The base branch**).
- **You file no sub-issue.** `pj-auto` splits each project.
- **Only you write to GitHub, and only through `issue.sh`.** The planner only reads it, so the order and the numbers stay in one
  place.
- **Dependencies between projects go into blocked-by between the parents only**, never into a body. See
  `shared/format.md`.
- After a context summary, run `<plugin>/scripts/project.sh --start` again for `main`, then `level.sh show <root>`.
  When the planner runs on `agy`, take `conversationId` from the conversation.
