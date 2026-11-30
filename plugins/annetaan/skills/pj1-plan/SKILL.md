---
name: pj1-plan
description: Starts a project on GitHub. Has a planner design a large request, usually one initiative from the repository's roadmap file, in broad strokes and cut it into projects, asks the plan-level questions, and shows the projects in stages, where the projects of one stage can run in parallel. Per project files a parent issue labelled `project` that holds its Goal, Design, Decisions and Out of scope, with the dependencies between projects as native blocked-by relationships between the parents. Each parent's `From:` line names the branch the user picks, its base branch is `pj/<parent number>`, and pj4-running creates the base branch later. Files no sub-issue. pj2-issues splits a project into tasks once every project it waits on is merged. The first of four skills, followed by pj2-issues, pj3-doctor and pj4-running. Use it only when the user names this skill or invokes /annetaan:pj1-plan, because it creates issues, relationships and labels on GitHub. Do not use it for a change a reviewer can judge as one pull request.
---

# pj1-plan

The first of the four pj skills: it turns a large request, usually one initiative from the repository's roadmap file (`shared/format.md`, **The roadmap file**), into one or more projects, each a parent issue, with the
dependencies between them. `pj2-issues` splits each project into sub-issues later.

You are the main session. **You do not write code, and you do not design on your own.** A planner draws the whole,
and you carry its output to the user and onto GitHub. No issue writer runs in this skill.

## Paths: `$PLAN`

**`$PLAN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$PLAN` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a prompt
for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$PLAN` finds them
nothing.
Collapse the `..` in a path to a sibling skill, so that the command text names `<skills>/workflow/scripts/level.sh` and not
`<skills>/pj1-plan/../workflow/scripts/level.sh`. A permission rule matches the text of the command. This holds in the prompts for
sub-agents too. `<skills>` means the directory that holds `$PLAN`. Like `$PLAN`, write it as the real absolute path, never
literally. One file of the `workflow` skill is used from here: the script `<skills>/workflow/scripts/level.sh`, written
`level.sh` below.

**`<plugin>` below means `$PLAN/../..`**, the plugin's directory. Write it as the real absolute path with the `..`
collapsed, as `<skills>` is, in the prompts for sub-agents too.

**Read `<plugin>/shared/format.md` and `<plugin>/shared/between-skills.md` before anything else.** `shared/format.md` is the only description
of the parent issue, the sub-issue body, the decisions and the relationships. `shared/between-skills.md` holds the labels,
the base branch and picking the project. Everything below refers to them.

**Language**: talk to the user in the user's language. Write issue text in the repository's language, as `shared/format.md`
says.

## Before you start

This skill creates issues, relationships and labels on GitHub. **Start it only when the user names it or invokes
`/annetaan:pj1-plan`.**

```bash
$PLAN/scripts/project.sh --start
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `issues-off`) and quote `message`. A non-zero exit stops it too: quote its message.
- On `ok`, keep `defaultBranch` and `currentBranch` for phase 2. `currentBranch` is null on a detached HEAD.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it. It creates no branch
  either: `pj4-running` creates each project's base branch (`shared/between-skills.md`, **The base branch**).
- Run `mktemp -d` once. `$TMP` below is the directory it printed. A shell variable does not outlive one command, so
  write the path in full each time.
- Run `git status --porcelain` and keep its output. Phase 1 compares against it.

### The level

The repository's level picks the model and the effort of the planner. `<root>` is `main` from
`project.sh --start`.

```bash
<skills>/workflow/scripts/level.sh show <root>
```

Keep the JSON, and print `level <level> (<source>)` once and `warning` on a line of its own when it is set, as
**The level** in `workflow/SKILL.md` says. A non-zero exit stops the skill: quote its message.

### The roadmap

```bash
$PLAN/scripts/project.sh --roadmap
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
**When its model is `fable` and it cannot start** (a weekly limit, a rate limit, the model is unavailable),
spawn it again with the same prompt, `model: "opus"` and the same `effort`.

When the plan comes back:

- **Run `git status --porcelain` again.** When it differs from the output kept before you started, stop and name the
  paths. A planner that changed the repository broke its role.
- **If feasibility is "no" or "conditional"**, hand that to the user and wait.
- **When the plan comes back with `Roadmap: <heading>` and no entry of the kept JSON has that heading**, send it back
  with `SendMessage`, saying the heading is no entry of the roadmap.
- **An open question with no `Only you know:` line** goes back with `SendMessage`, to be decided and recorded under
  `### Model decisions` (`shared/judgement.md`, **What a human is asked**).
- **Ask the open questions now**, with `AskUserQuestion`, **four to a call**, in as many calls as it takes, in the
  order the planner gives them. These are the plan-level questions, the ones that change the cut into projects, an
  edge between projects, or a parent's `## Design`. The questions that split a project into tasks wait for `pj2-issues`. Send the answers back with
  `SendMessage`. The revised report carries each answer as a settled decision in the `## Decisions` of the parent of
  the project it belongs to, as `roles/plan.md` assigns it.

**Keep the planner alive until phase 3 ends.**

## Phase 2: approval

Present the projects and the edges between them, then ask for approval. **Nothing has been written to GitHub yet**,
and this is the last point where changing the cut costs nothing.

**Work out the stages first.** A project that waits on nothing is in stage 1. Every other project is one stage after
the highest stage among the projects it waits on. Send the plan back to the planner with `SendMessage`, and show the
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
- each project as `PJ<j> <title>`, its goal in one line, and why it is a project of its own, in one line
- the stages, in this shape, each edge with the planner's reason:

  ```
  Stage 1 (parallel): PJ1 Retry settings / PJ3 Logging cleanup
  Stage 2: PJ2 Admin screen  (waits on PJ1 — needs RetrySettings)
  Stage 3: PJ4 ...           (waits on PJ2, PJ3 — conflict: src/worker/)
  ```

  and one line saying that the reasons stay in this conversation. Only the relationship between the parents is
  filed
- one line saying that each project's base branch `pj/<P>` is created by `pj4-running` on its first start on that
  project, from the tip of the branch picked below, and that `pj2-issues` splits a project into tasks only once every
  project it waits on is merged into that branch. Once every sub-issue of a project is closed, `pj4-running` opens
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

"Change something first" goes to the planner with `SendMessage`, and the revised plan comes back here. Ask both
questions again then.

The answer to the second question is `<from>`. "Other" takes any branch name. Check that origin has it before
anything else runs, and ask again when it does not:

```bash
git ls-remote --exit-code --heads origin <from>
```

When there is a heading, read the roadmap on `<from>` as well:

```bash
git fetch --quiet origin "+refs/heads/<from>:refs/remotes/origin/<from>"
$PLAN/scripts/project.sh --roadmap origin/<from>
```

It must print `ok` true and an entry with that heading. Otherwise stop with nothing filed. Say what it printed, and
that the roadmap on `<from>` must carry the entry first, through `/annetaan:pj-roadmap` when the reasons are format
codes. Keep `path` from this output.

## Phase 3: filing

`$TMP` is the directory from **Before you start**. Write the planner's parent body of each project there as `$TMP/PJ<j>.md`. Then
file the parents in the file order from phase 2, one call each.

```bash
$PLAN/scripts/issue.sh parent --title "<project title>" --from <from> --blocked-by <Q>,<R> --body "$TMP/PJ<j>.md"
```

`--blocked-by` names the parents of the projects it waits on. Leave it out when it waits on nothing. On the carrier,
add `--roadmap "<path>" "<heading>"`, the heading quoted as one argument. `issue.sh` (`shared/between-skills.md`, **Writing
to GitHub**) files the parent labelled `project` with the line ``From: `<from>` ``, and on the carrier the line
``Roadmap: `<path>` <heading>`` under it, above the planner's body, in one write, and prints `number` and `url`.
Keep the mapping from `PJ<j>` to `number` as you go, because the next `--blocked-by` needs it.

**Every parent a project waits on is filed first.** `--blocked-by` names a parent that is already filed, and
`project.sh` reads a blocker of a parent as a project only when its body has the `From:` line. No branch is created
here.

**A `lint` stop** filed nothing for that parent: the body with its two lines fails `project.sh --parent-lint`. Send
its `reasons` to the planner with `SendMessage`, write the body that comes back to `$TMP/PJ<j>.md`, and run the call
again.

No issue gets `ready` here, and no title carries a count. A parent's title never does.

**When a command fails halfway**, or `issue.sh` stops on a reason this phase does not name, stop and tell the user
what was filed and what was not, with the numbers, which parent has its `Roadmap:` line, and which relationships
were added. Never retry the whole run, or the issues double.

Then check the result once per parent, against the plan the user approved:

```bash
$PLAN/scripts/project.sh <P>
$PLAN/scripts/project.sh <P> --order
```

The fields are in `<plugin>/shared/state.md` under **Reading a project**. `parent.base` is `pj/<P>`, `parent.from` is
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

1. `/annetaan:pj2-issues`. It recommends the lowest-numbered project that can start. The projects of stage 1 can go
   in any order.
2. Per project, once `pj2-issues` has filed its sub-issues: `/annetaan:pj3-doctor`, then the user ticks the open
   decisions on GitHub, then `/annetaan:pj3-doctor` again, then `/annetaan:pj4-running`.
3. Once a project's pull request into `<from>` is merged, `/annetaan:cleanup <P>` closes the parent and names the
   projects that can start now, as `/annetaan:pj2-issues <P>`.

## Rules

- **You do not design and you do not write issue bodies.** The planner does. A body you write yourself never passed
  through anyone who read the code. The `From:` line and the `Roadmap:` line that `issue.sh parent` writes are the lines you add, and you add
  nothing else.
- **Nothing reaches GitHub before the phase 2 approval.** Labels included.
- **You create no branch.** `pj4-running` creates every base branch (`shared/between-skills.md`, **The base branch**).
- **You file no sub-issue.** `pj2-issues` splits each project.
- **Only you write to GitHub, and only through `issue.sh`.** The planner only reads it, so the order and the numbers stay in one
  place.
- **Dependencies between projects go into blocked-by between the parents only**, never into a body. See
  `shared/format.md`.
- After a context summary, run `$PLAN/scripts/project.sh --start` again for `main`, then `level.sh show <root>`.
