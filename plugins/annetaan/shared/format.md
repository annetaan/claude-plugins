# The project issue

One project is one issue labelled **`project`**, filed by `pj-plan`. One `workflow` run carries it in one pull request,
and the merge closes it. This file says what the issue holds and how projects relate.

## Projects

One request to `pj-plan`, usually one initiative, can become several projects, `PJ1, PJ2, …` while `pj-plan` plans them, each an issue of its own.
Every project from one request starts from the same branch.

**A request becomes several projects for three reasons only** (**Where to split** in `judgement.md`): `decision`, a
decision only a person can make sits between the projects; `risk`, the projects carry different risk and one should
reach users first; `parallel`, the projects can run in parallel. **Size alone is never a reason.** Work that can only
go one way, each part waiting on the one before it, stays one project unless `decision` or `risk` holds: a cut there
runs nothing in parallel, and it costs a pull request and a merge to wait for before the next project can start. Each
project carries its reason: `whole` when the request is one project, or `decision: <why>`, `risk: <why>` or
`parallel: <why>` when it is cut into two or more. At `pj-plan`'s approval, a person can still ask for a project to be
cut smaller.

**A request that is a roadmap entry leaves the roadmap through one project, the last of its stages.** `pj-plan`
picks it among the projects of the last stage: the one with the lowest PJ id. With several projects in the last stage,
the entry may leave the roadmap before a sibling merges. That is accepted.

**A project waits on an issue when it is blocked by it**, another project or any issue `ex-deps` orders. That
relationship is the only record of it. `pj-plan` draws an edge in two cases only: the project uses something the other
one makes, or both touch the same area. The reason stays in the conversation, and no body names another project.
**No cycles between projects.**

**A project is merged when its issue is closed as completed.** The pull request of its run closes it with
`Closes #<P>`. An issue closed as not planned is not merged, and a project that waits on it cannot start until the edge
is gone. `project.sh <P>` prints each entry of `waitsOn` with `merged`, and `startable` (`project.sh --help`).

**Stages.** A project that waits on nothing is in stage 1. Every other project is one stage after the latest stage it
waits on. Projects in the same stage can run in parallel.

## Relationships

Dependencies live in GitHub's own blocked-by relationships, so the issue page shows them and a command can read them.
**Never also list them in a body.** Two copies drift apart. `pj-plan` writes the edges between the projects of one
request with `issue.sh project --blocked-by`, each to a project filed before it, and `ex-deps` keeps the edges between
all open issues true afterwards.

## The roadmap file

A repository that plans its work in a roadmap keeps it in one file, at one of the six paths `project.sh --help`
lists. **One initiative is one entry**, a `## <heading>` section, and deeper headings belong to the entry. A file with
no entry is in the format: it is what the last initiative leaves behind.

`project.sh --roadmap` is the only reader of this file. Each reason it prints carries the `fix` to apply.

## The project issue body

The shape is under **Files.** in `project.sh --help`, and `project.sh --lint` names each broken rule with its `fix`. It
does not look at `### Shared state` or at `### Model decisions`. What goes in each part:

- `## Goal`: what is true once the project is merged, in a few sentences.
- `## Design`: the boundaries this project defines and its tasks have to match: contracts, types, schemas, names, why
  a new abstraction is needed if one is added, and **Behaviour kept** below. It may end with `### Shared state` and
  `### Model decisions` (**Shared state and model decisions**).
- `## Decisions`: the decisions only the user can settle, each with its answer (**Decisions**).
- `## Out of scope`: what the request might be read to include and this project leaves alone.

`## Design` holds only the boundaries this project defines. A boundary another project defines stays in that
project's issue. Whoever reads the `## Design` of a project also reads the `## Design` of every project in `waitsOn`.

`From:` names the branch the project starts from and is merged into. The `Roadmap:` line is on one project only, the
one that carries the initiative's roadmap entry. It names the `path` and the `heading` of one entry from
`project.sh --roadmap`. `issue.sh project` files the issue with these lines above the body in one call, and nobody
changes them afterwards. They belong to the main session, and every planner body starts at `## Goal`.

## Behaviour kept

For each kept branch whose assumption the project changes, `## Design`
names the assumption and says who the branch still serves. For a change to shared state it holds the `### Shared state`
list. The rules are **Assumptions** and **Why existing behaviour is there** in `judgement.md`. A branch nobody can be
named for goes through the history lookup first, and becomes a decision only when history is silent. A line that a
person's answer replaced reads `decided in D<k>`, which keeps the boundary in `## Design`.

## Shared state and model decisions

Both are optional subsections at the end of `## Design`.

- **`### Shared state`** appears when the change fires the outward rule of **Assumptions** in `judgement.md`. An entry
  is the state and the write. One indented line per reader follows it: the `symbol` in `path`, the lifetime it assumes,
  and whether that still holds.
- **`### Model decisions`** holds each fork a model settled and a reader would notice: what was chosen over what, why,
  and the evidence. A person overturns an entry with a comment on the issue before its run starts.

## Decisions

**The checkboxes in `## Decisions` are the only checkboxes in the body.** GitHub counts the boxes in an issue list
("1 of 3 tasks"), so that count reads as how many decisions are settled.

- **A decision exists only when it passes **What a human is asked** in `judgement.md`**, and its `Only you know:`
  line names that thing. Its shape is under **Files.** in `project.sh --help`.
- After the question comes why it matters here: what each choice changes in the code, and what else it reaches.
- **An option says what it changes** on indented lines under its box: the behaviour, the names, the files. The
  user decides from the body alone, with no one to ask.
- `(recommended)` marks the option the writer would pick.
- **A decision is settled when exactly one of its boxes is checked.** No box checked means open, and two or more
  checked is a contradiction. The design session of the project's run asks the user about both.
- **The user settles a decision in `pj-plan`'s conversation, or by ticking its box on GitHub.**
- **An answer that is none of the options** is a new option line, ticked.
- A line starting with `Decided:` may follow the options, with the reason in one or two sentences.
- `D<n>` is never renumbered, even when a decision is dropped. Elsewhere a decision is referred to as `#<issue> D<n>`.

**The body holds whichever box is ticked.** `## Design` is written for the recommended option while a decision is open,
and says nothing that another option would make untrue. What an option changes beyond that is under its box.

**A project with no decisions** writes `None.` under `## Decisions`.

## The roadmap task

A project with a `Roadmap:` line has one **roadmap task**, the last task of its run's plan. No other task touches the
roadmap file.

- **What it does.** It deletes the entry the line names, from its `## ` line to the line before the next `## ` line.
  In the other entries it fixes each name of something this initiative renamed or removed, such as
  `retryJob` becoming `runWithRetry`. Nothing else in the roadmap changes, and no code.
- **Its premise.** `project.sh --roadmap` on the base prints an entry with the line's heading. When it prints none, the
  entry has left by another hand, and the plan has no roadmap task.
- **Its acceptance criteria are commands**: `grep -Fxc '## <heading>' <path>` prints `0`, and
  `git grep -w -F <old name> -- <path>` finds nothing for each fixed name.

## Fixed tokens

These stay in English whatever language the repository uses, because the skills and `project.sh` match on them:

- the section headings of the body, and `### D<n>.`
- `(recommended)`, `Decided:`, `Only you know:`, `Try it:` and `None.`
- `### Model decisions` and `### Shared state`
- `From:` in the body's first line, and `Roadmap:` in its second line
- the markers (`between-skills.md`, **Comments**)

Everything else is prose in the repository's language.

## Writing bodies

- **Write in the language the repository uses.** Look at the README and recent issues. Where the repository gives
  nothing to go on, write in the language the user is using. Talk to the user in the user's language.
- **Never point at a file by line number.** Point with a path and a symbol name.
