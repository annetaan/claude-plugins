---
name: plan-issues
description: Plans a large request on GitHub. Has a planner cut it, usually one initiative from the repository's roadmap file, into planned issues shown in stages, asks the plan-level questions, and files each as an issue labelled `planned`, holding its Goal, Design, Decisions and Out of scope, with the dependencies between them as native blocked-by relationships. Each planned issue is then carried by one workflow run. Use it only when the user names this skill or invokes /annetaan:plan-issues, or when a workflow run that ex-drive started loads it with `mode=express` to cut its issue without an approval, because it creates issues, relationships and labels on GitHub. Do not use it for a change a reviewer can judge as one pull request.
---

# plan-issues

This skill turns a large request, usually one initiative from the repository's roadmap file (`shared/format.md`, **The roadmap file**), into one or more planned issues, with the
dependencies between them. One `workflow` run carries each one later, and cuts it into tasks then.

You are the main session. **You do not write code, and you do not design on your own.** A planner draws the whole,
and you carry its output to the user and onto GitHub.

## Paths: `$PLAN`

**`$PLAN` below means `${CLAUDE_SKILL_DIR}`**, the absolute path of this skill's directory.

`$PLAN` is not a shell variable. Replace it with the real absolute path when you run bash and when you write a prompt
for a sub-agent. Sub-agents have not read this instruction, so a relative path or a literal `$PLAN` finds them
nothing.

**`<plugin>` below means `$PLAN/../..`**, the plugin's directory. Like `$PLAN`, write it as the real absolute path,
never literally, in the prompts for sub-agents too. Collapse its `..`, so that the command text names
`<plugin>/scripts/settings.sh` and not `$PLAN/../../scripts/settings.sh`. A permission rule matches the text of the command.
The script `<plugin>/scripts/settings.sh` is written `settings.sh` below.

## Read first

Read these sections before anything else:

- **Planned issues** in `<plugin>/shared/format.md`
- **Relationships** in `<plugin>/shared/format.md`
- **The planned issue body** in `<plugin>/shared/format.md`
- **Writing bodies** in `<plugin>/shared/format.md`
- **Commands** in `<plugin>/shared/between-skills.md`
- **Issues in a report** in `<plugin>/shared/between-skills.md`

Read any other section of those files where this file names it.

**Language**: talk to the user in the user's language. Write issue text in the repository's language (**Writing
bodies** in `shared/format.md`).

## Before you start

This skill creates issues, relationships and labels on GitHub. **Start it only when the user names it or invokes
`/annetaan:plan-issues`, or when a `workflow` run that `ex-drive` started loads it with `mode=express` in the args.**
With `mode=express`, read `$PLAN/express.md` now, and again after a context summary: its sections replace the steps of
the same name here, and it files without an approval.

```bash
<plugin>/scripts/worktree.sh start --issues
```

- Act by `status`. **`stop` stops the skill**: say which check failed by `reason` (`not-a-repo`, `no-origin`, `gh`,
  `gh-auth`, `repo` when `gh` cannot read the repository, `issues-off`) and quote `message`. A non-zero exit stops it
  too: quote its message.
- On `ok`, keep `defaultBranch`, written `<default>` below. Every planned issue starts from it and is merged into it.
  **A null `defaultBranch` stops the skill**: say that origin's default branch cannot be read.
- A dirty working tree does not matter. This skill reads the code and changes nothing in it. It creates no branch
  either.
- Run `mktemp -d` once. `$TMP` below is the directory it printed. A shell variable does not outlive one command, so
  write the path in full each time.
- Run `git status --porcelain` and keep its output. Phase 1 compares against it.

### The settings

The repository's settings hold the planner's runner and the level, which picks its model and effort. `<root>` is `main` from
`worktree.sh start --issues`.

```bash
<plugin>/scripts/settings.sh show <root>
```

Read them as `<plugin>/shared/settings.md` says. `issue-planner` can run on `agy`, as step 7 of `<plugin>/shared/settings.md`
says, with `<dir>` `<root>`. `runners.issue-planner` of the kept JSON decides it.

### The roadmap

Read it at the default branch on origin, where every planned issue starts, and nowhere else.

```bash
git fetch --quiet origin "+refs/heads/<default>:refs/remotes/origin/<default>"
<plugin>/scripts/planned-issue.sh --roadmap origin/<default>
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
    - A heading that an open planned issue names on its `Roadmap:` line keeps its text.
    - The fix has to be on the default branch of origin before `/annetaan:plan-issues` runs again.
  - how to check it: `<plugin>/scripts/planned-issue.sh --roadmap` with no ref, run in the repository, checks the file in the
    working tree, and the rewrite is done when `ok` is true.
- The request says that it is an entry of the roadmap, and `entries` lacks it or `none` is kept: stop. Say that the
  roadmap on origin's `<default>` must carry the entry first. An entry only in the working tree or on another branch is
  not there when the run starts.

## Phase 1: the overall design

Hand the user's request to the planner as it was written.

```
Agent(subagent_type: "annetaan:issue-planner", description: "issue plan",
      model: "<agents.issue-planner.model>", effort: "<agents.issue-planner.effort>",
      prompt: "Read $PLAN/roles/plan.md first and follow the role it describes. The issue format is in <plugin>/shared/format.md. The judgement rules are in <plugin>/shared/judgement.md.\n\nThe request:\n<the user's request, verbatim>\n\nThe roadmap, at origin/<default>:\n<the --roadmap JSON | none>\n\nScratch: $TMP/scratch/plan")
```

`annetaan:issue-planner` ships with this plugin and takes its model and effort from the level, `agents.issue-planner` of the `settings.sh` JSON. It is told never to change the repository and to write only under its `Scratch:` directory, by instruction.
When it cannot start, spawn it again as `<plugin>/shared/settings.md` says, with `agents.issue-planner.fallback`.

**The planner on agy.** With `runners.issue-planner` `agy`, write the prompt of the block above, filled in, to
`$TMP/plan-prompt.md`, and start it as `<plugin>/scripts/agy-agent.sh --help` says, with `--cwd <root>`. On `ok`,
`text` is the plan. A non-zero exit stops the skill.

**Sending to the planner.** Every later turn reaches the planner this one way: `SendMessage` to the
`annetaan:issue-planner` agent, or on `agy` `resume` with the turn in `$TMP/plan-reply-<n>.md`, `<n>` counting from 1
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
  `<plugin>/shared/between-skills.md` says. These are the plan-level questions, the ones that change the cut into planned issues, an
  edge between them, or the `## Design` of one. The questions on how one issue is built wait for its `workflow` run. Send the answers to the
  planner. The revised report carries each answer as a settled decision in the `## Decisions` of
  the planned issue it belongs to, as `roles/plan.md` assigns it.

**Keep the planner alive until phase 3 ends**: the agent, or on `agy` its `conversationId`.

## Phase 2: approval

Present the planned issues and the edges between them, then ask for approval. **Nothing has been written to GitHub yet**,
and this is the last point where changing the cut costs nothing.

**Work out the stages first.** A planned issue that waits on nothing is in stage 1. Every other one is one stage after
the highest stage among those it waits on. Send the plan back to the planner, and show the
user nothing yet, when the issues wait on each other in a cycle, or an
edge names one that is not in the plan. Otherwise show and file them by stage, and by `PI` id within a
stage. That is the file order below.

When the planner returned a heading, pick the **carrier** of the roadmap entry: the last-stage issue with the
lowest `PI` id (`shared/format.md`, **Planned issues**).

Show:

- the goal of the whole request, in a few lines
- the plan-level decisions the user settled in phase 1, one line each
- the entries of every `### Model decisions`, one line each with the planned issue it belongs to, and one
  line saying that "Change something first" overturns any of them
- each planned issue as `PI<j> <title>`, its goal in one line, and its cut reason as the planner returned it, in one line:
  `whole`, or `decision`, `risk` or `parallel` with why. Then one line saying that "Change something first" can still
  cut one smaller
- the stages, in this shape, each edge with the planner's reason:

  ```
  Stage 1: PI1 Retry settings / PI3 Logging cleanup
  Stage 2: PI2 Admin screen  (waits on PI1 — needs RetrySettings)
  Stage 3: PI4 ...           (waits on PI2 — needs AdminPage, on PI3 — needs LogFormat)
  ```

  and one line saying that the reasons stay in this conversation. Only the relationship between the issues is
  filed
- one line saying that each planned issue becomes one pull request into `<default>`, the default branch, opened
  by one `workflow` run, that one can start only once every issue it waits on is merged, and that merging is the user's job, or
  `/annetaan:ex-workflow`'s in a repository that turned express mode on
- one line on the roadmap: `PI<j>` carries the roadmap entry `<heading>` of `<path>`, and the last task of its run removes the
  entry; or that the request is no roadmap entry
- the label this run will create, `planned` (**Labels** in `shared/between-skills.md`), or that the repository already
  has it and it will be reused

```
AskUserQuestion: Create these planned issues on GitHub?
  - Create them - N issues
  - Change something first
```

"Change something first" goes to the planner, and the revised plan comes back here. Ask again then.

## Phase 3: filing

`$TMP` is the directory from **Before you start**. Write the planner's body of each planned issue there as `$TMP/PI<j>.md`. Then
file them in the file order from phase 2, one call each.

```bash
<plugin>/scripts/issue.sh planned --title "<title>" --blocked-by <issue>,<issue> --body "$TMP/PI<j>.md"
```

`--blocked-by` names the issues it waits on. Leave it out when it waits on nothing. On the carrier,
add `--roadmap "<path>" "<heading>"`, `<path>` the `path` of the kept JSON and the heading quoted as one argument.
`issue.sh` (`shared/between-skills.md`, **Writing to GitHub**) files the issue labelled `planned` with the planner's body,
and on the carrier the line ``Roadmap: `<path>` <heading>`` above it, in one write, and prints `number` and `url`.
Keep the mapping from `PI<j>` to `number` as you go, because the next `--blocked-by` needs it.

**Every issue another one waits on is filed first.** `--blocked-by` names an issue that is already filed. No branch is
created here.

**A `lint` stop** filed nothing for that one: the body fails `planned-issue.sh --lint`. Send
its `reasons` to the planner, write the body that comes back to `$TMP/PI<j>.md`, and run the call
again.

**When a command fails halfway**, or `issue.sh` stops on a reason this phase does not name, stop and tell the user
what was filed and what was not, with the numbers, which issue has its `Roadmap:` line, and which relationships
were added. Never retry the whole run, or the issues double.

Then check the result once per planned issue, against the plan the user approved:

```bash
<plugin>/scripts/planned-issue.sh <issue>
```

`planned-issue.sh --help` gives the fields. `labels` holds `planned` and `lint` is `[]`. The numbers in `waitsOn` are the
issues this one waits on in the plan. `startable` is true exactly for the issues of stage 1. `roadmap`
has that `path` and `entry` on the carrier and is null on every other one. Report anything that does not match.

## Report to the user

One block per planned issue, in the file order:

- the issue URL
- the issues it waits on, as `#<issue>`
- on the carrier: it carries the roadmap entry `<heading>`, and the last task of its run removes the entry from `<path>` in the
  run's pull request, so the roadmap needs no edit by hand

Then the stages again, with the issue URLs in place of the `PI` ids.

Then the next steps, in this order:

1. `/annetaan:workflow #<issue>` for each planned issue that can start. Those of stage 1 can go in any order. The run asks
   the decisions still open, builds the issue in one pull request, and leaves its merge to the user.
2. Once the pull request of a planned issue is merged, which closes the issue, `/annetaan:cleanup <n>`, `<n>` the number of that
   pull request, tidies up what the run left behind. The issues that waited on it can start then, each with
   `/annetaan:workflow #<issue>`.

## Rules

- **You do not design and you do not write issue bodies.** The planner does. A body you write yourself never passed
  through anyone who read the code. The `Roadmap:` line that `issue.sh planned` writes on the carrier is the one line you add.
- **Nothing reaches GitHub before the phase 2 approval**, except in express mode (`$PLAN/express.md`), which has no
  approval. Labels included.
- **You create no branch and no issue but the planned ones.** A `workflow` run cuts its issue into tasks.
- **Only you write to GitHub, and only through `issue.sh`.** The planner only reads it, so the order and the numbers stay in one
  place.
- **Dependencies between planned issues go into blocked-by only**, never into a body
  (**Relationships** in `shared/format.md`).
- After a context summary, run `<plugin>/scripts/worktree.sh start --issues` again for `main` and `defaultBranch`, then `settings.sh show <root>`.
  When the planner runs on `agy`, take `conversationId` from the conversation.
